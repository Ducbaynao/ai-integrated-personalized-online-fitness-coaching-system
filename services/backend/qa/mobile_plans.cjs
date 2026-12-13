// Run by plans_smoke.py only. The isolated integration listener uses +100.
// Use the real Mobile services. Replace native bindings and only the loopback port.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const ts = require(require.resolve('typescript',{paths:[process.cwd()]}));
const ticket = JSON.parse(fs.readFileSync(0,'utf8'));
const modules = {'expo-file-system':{},'react-native':{}};
const transport = (url, options) => {
  assert.ok(url.startsWith('http://127.0.0.1:18080/'));
  return fetch(url.replace(':18080/',':18180/'),options);
};
function source(name) {
  const code=fs.readFileSync(path.join('src',name+'.ts'),'utf8');
  const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const result={};
  Function('require','exports','__DEV__','process','fetch',js)(key=>{
    if(!(key in modules))throw Error(key);
    return modules[key];
  },result,true,{env:{EXPO_PUBLIC_CHATGIHIHI_QA:'usb-v1'}},transport);
  return result;
}
modules['@/types/auth']=source('types/auth');
const qa=modules['./agentQa']=modules['@/services/agentQa']=source('services/agentQa');
modules['./apiClient']=modules['@/services/apiClient']={request:qa.qaRequest,getAuthSessionBinding:()=>({authEpoch:1,capabilityEpoch:1})};
const agent=modules['./aiAgentApi']=source('services/aiAgentApi');
const planner=modules['./monthlyPlannerApi']=source('services/monthlyPlannerApi');
const library=source('services/plannerLibraryApi').plannerLibraryApi;
async function main(){
  qa.bindQa(ticket);
  await qa.verifyQa(ticket);
  const api=agent.aiAgentApi;
  const {conversationId:id}=await api.createConversation({actorRole:'STUDENT',title:'Mobile HTTP'});
  for(const message of ['Tạo thực đơn chay cho tôi trong 9 ngày tới.','Đồng ý','Đổi bữa sáng ngày thứ ba sang 7h30.']){
    const turn=await api.sendTurn(id,message,undefined,{turnId:randomUUID(),operationKey:randomUUID()});
    assert.equal(turn.status,'SUCCEEDED');
  }
  const route='/ai/qa-plans/'+id;
  const plan=await qa.qaRequest(route);
  assert.equal(plan.revision,2);
  await qa.qaRequest(route+'/save',{method:'POST',body:{id:plan.id,revision:plan.revision}});
  const tpl=(await library.list({},true)).find(t=>t.id===plan.id);
  assert.equal(Object.keys(tpl.days).length,9);
  const date=new Date(plan.start);
  date.setUTCMonth(date.getUTCMonth()+4,1);
  const startDate=date.toISOString().slice(0,10);
  const month=startDate.slice(0,7);
  const p=planner.monthlyPlannerApi;
  const sel=await p.activeSelection();
  const version=(await p.month(month)).version;
  await library.apply(tpl.id,{expectedVersion:version,templateVersion:tpl.version,month,timezone:tpl.timezone,
    commandKey:randomUUID(),expectedSelectionVersion:sel.selectionVersion,expectedMonthVersions:{[month]:version},
    scopeMode:'REPLACE_ALL',startDate,replaceConfirmed:true,useSuggestedTimes:true});
  assert.equal((await p.month(month)).days['3'].meals[0].time,'07:30');
  assert.equal((await api.getConversation(id)).turns.length,3);
  console.log('Mobile adapters -> Spring -> PostgreSQL -> month and conversation readback PASS');
}
main().catch(e=>{console.error('Mobile HTTP failure',e.name,e.status,String(e.stack).split('\n').find(l=>l.includes('mobile_plans.cjs:')));process.exitCode=1;});
