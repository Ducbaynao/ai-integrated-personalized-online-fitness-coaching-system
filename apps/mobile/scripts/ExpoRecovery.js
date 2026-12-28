// Standalone synthetic Expo Go test entry. Never import in the production app.
import {registerRootComponent} from 'expo';
import Constants from 'expo-constants';
import {Platform, Text, View} from 'react-native';
import React from 'react';
import {aiAgentApi as api} from '../src/services/aiAgentApi';
import {API_BASE_URL} from '../src/config/env';
import {tokenStorage} from '../src/services/storage';

const base='http://127.0.0.1:18260/'+Constants.expoConfig?.extra?.v25;
async function verifyRecovery(row,token){
  const uuid=()=>'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>((Math.random()*16 & (c==='x'?15:3)) | (c==='x'?0:8)).toString(16));
  async function call(path,body){
    const res=await fetch(API_BASE_URL+'/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    row.steps.push([path,res.status]);
    const text=await res.text();
    if(!res.ok) throw Error(res.status+' '+text.slice(0,80));
    return text?JSON.parse(text):{};
  }
  row.steps=[];
  const draft=async()=>(await call('ai/workflows/conversations/'+row.cid+'/drafts'))[0];
  let d=await draft();
  const url='ai/workflows/drafts/'+d.draftId;
  for(const selection of [{preferredDaysPerWeek:4},{preferredSessionMinutes:60},{equipment:['DUMBBELL','BENCH'],allowBodyweight:true,bodyweightOnly:false},{noLimitations:true}]){
    if(d.status==='DRAFT_READY'||d.clarification?.graphAction==='ASK_ALLERGY')break;
    try {
      await call(url+'/clarify',{expectedRevision:d.revision,commandKey:uuid(),clarificationType:'PROVIDE_RANGE_PREFERENCES',selection});
    } catch(e){
      if(row.id!=='2029-07'||!selection.noLimitations||!String(e.message).includes('WF_PROVIDER_TIMEOUT')) throw e;
      row.workoutFault=true;
      await call('ai/conversations/'+row.cid+'/turns',{message:'Thử lại',operationKey:uuid()});
    }
    d=await draft();
    row.steps.push([d.revision,d.clarification?.graphAction]);
  }
  const month=row.id,path='planner/months/'+month;
  const before=JSON.stringify(d.payload.days);
  const id=d.draftId;
  if(d.payload.validationStatus!=='PASSED'||!before) throw Error('workout missing');
  row.recovery=[];
  async function send(message){
    const a=await call('ai/conversations/'+row.cid+'/turns',{message,operationKey:uuid()});
    d=await draft();
    const same=d.draftId===id&&JSON.stringify(d.payload.days)===before;
    row.recovery.push({message,answer:a.clarificationQuestion||a.assistantMessage,revision:d.revision,
      status:d.status,checkpoint:d.payload.agentRecovery,keptWorkout:same,reason:a.reasonCode,run:a.aiRunId});
    if(!same)throw Error('replaced workout');
  }
  await send('Không dị ứng thực phẩm');
  if(month!=='2029-07'){
    if(d.status!=='NEEDS_INPUT'||d.payload.agentRecovery?.attempts!==1||
       !d.payload.pendingMealProfile?.noAllergiesReported)throw Error('missing checkpoint');
    await send('Thử lại');
    if(month==='2029-06'){
      const rev=d.revision;
      if(!d.payload.agentRecovery?.stopped)throw Error('loop not stopped');
      await send('Thử lại');
      if(d.revision!==rev||d.status!=='NEEDS_INPUT')throw Error('unexpected retry');
      row.ok=true; row.safelyStopped=true;return;
    }
  } else if(!row.workoutFault)throw Error('workout failure not observed');
  const days=Object.keys(d.payload.days||{}).sort();
  if(d.status!=='DRAFT_READY'||days.length!==7||days[0]!==month+'-06'||!d.payload.nutritionPlan||d.payload.agentRecovery)throw Error('invalid draft '+d.status);
  const m=await call(path);
  if(Object.values(m.days||{}).some(x=>x?.exercises?.length||x?.meals?.length))throw Error('occupied month');
  const name='V25 '+uuid().slice(0,8);
  await call(url+'/decision',{expectedRevision:d.revision,commandKey:uuid(),action:'ACCEPT',saveMode:'SAVE_AS_NEW_TEMPLATE',templateName:name});
  const t=(await call('planner/templates?includeDated=true')).find(x=>x.name===name);
  const a=await call('planner/active-selection');
  await call('planner/templates/'+t.id+'/apply-range',{expectedVersion:m.version,templateVersion:t.version,month,timezone:t.timezone||'Asia/Ho_Chi_Minh',commandKey:uuid(),expectedSelectionVersion:a.active?a.selectionVersion:0,expectedMonthVersions:{[month]:m.version},scopeMode:'REPLACE_ALL',startDate:days[0],replaceConfirmed:true,useSuggestedTimes:true});
  const read=await call(path);
  if((await call('planner/active-selection')).templateId!==t.id)throw Error('wrong selection');
  row.days=days.map(day=>{
    const x=read.days[Number(day.slice(-2))];
    const sig=es=>JSON.stringify(es.map(e=>[e.catalogVariationId,e.time,+e.sets,+e.count,e.restSeconds]).sort());
    if(sig(x.exercises)!==sig(d.payload.days[day].exercises)||x.meals.length!==3||
      JSON.stringify(x.meals.map(y=>y.name+y.time).sort())!==JSON.stringify(d.payload.nutritionPlan.days[day].meals.map(y=>y.title+(y.time||y.suggestedTime)).sort()))throw Error('readback '+day);
    return [day,x.exercises.length,x.meals.length];
  });
  row.ok=row.days.filter(x=>x[1]).length===4;
}
async function run(update) {
  if (Platform.OS !== 'android' || 
    API_BASE_URL !== 'http://10.0.2.2:18327/api/v1') throw Error('Wrong sandbox '+API_BASE_URL);
  const data=await (await fetch(base+'/jobs')).json();
  // Keep the synthetic session in this JS runtime only.
  tokenStorage.getAccessToken=async()=>data.token;
  let i=0, done=0;
  async function worker(){
    while(i<data.jobs.length){
      const job=data.jobs[i++];
      const row={id:job.id, os:Platform.OS, runtime:Constants.executionEnvironment || 'Expo Go', turns:[]};
      const opts={retryOn401:false};
      try{
        const c=await api.createConversation({actorRole:'STUDENT',title:'Expo '+data.label+' '+job.id},opts);
        row.cid=c.conversationId;
        for(const msg of job.messages){
          const start=Date.now();
          const a=await api.sendTurn(row.cid,msg,undefined,{...opts, operationKey:'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>((Math.random()*16 & (c==='x'?15:3)) | (c==='x'?0:8)).toString(16))});
          const ms=Date.now()-start;
          const ds=await api.listConversationWorkflowDrafts(row.cid,opts);
          const d=ds[0]||{};
          row.turns.push({ms,run:a.aiRunId,reason:a.reasonCode,status:a.status,answer:(a.clarificationQuestion||a.assistantMessage||'').slice(0,260),
            count:ds.length,draft:d.draftId,rev:d.revision,phase:d.status,missing:d.missingData,step:d.clarification?.graphAction});
          if(!ds.length) break;
        }
        await verifyRecovery(row,data.token);
      }catch(e){row.error=String(e.status||e.message).slice(0,100)}
      const res=await fetch(base+'/row',{method:'POST',body:JSON.stringify(row)});
      if(!res.ok) throw Error('Check runner '+job.id+' '+row.error);
      update(data.label+'    '+ (++done)+' / '+data.jobs.length+'\n'+row.id+'  '+row.turns.at(-1)?.answer);
    }
  }
  await Promise.all(Array.from({length:data.parallel},worker));
}
let running=false;
function Bench(){
  const [status,set]=React.useState('Đang kết nối');
  React.useEffect(()=>{if(!running){running=true;run(set).catch(e=>set(String(e)))}},[]);
  return <View style={{padding:32,paddingTop:120}}><Text style={{fontSize:24}}>GymStar · Expo Go Android</Text><Text style={{fontSize:18}}>{status}</Text></View>;
}
registerRootComponent(Bench);
