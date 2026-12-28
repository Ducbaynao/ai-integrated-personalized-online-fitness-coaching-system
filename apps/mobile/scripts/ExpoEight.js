// Standalone synthetic Expo Go test entry. Never import in the production app.
import {registerRootComponent} from 'expo';
import Constants from 'expo-constants';
import {Platform, Text, View} from 'react-native';
import React from 'react';
import {aiAgentApi as api} from '../src/services/aiAgentApi';
import {API_BASE_URL} from '../src/config/env';
import {tokenStorage} from '../src/services/storage';

const base='http://127.0.0.1:18250/'+Constants.expoConfig?.extra?.v24;
async function verify24(row,token){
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
  for(const selection of [{preferredDaysPerWeek:7},{preferredSessionMinutes:60},{equipment:['DUMBBELL','RESISTANCE_BAND'],allowBodyweight:true,bodyweightOnly:false},{noLimitations:true}]){
    if(d.status==='DRAFT_READY'||d.clarification?.graphAction==='ASK_ALLERGY')break;
    await call(url+'/clarify',{expectedRevision:d.revision,commandKey:uuid(),clarificationType:'PROVIDE_RANGE_PREFERENCES',selection});
    d=await draft();
    row.steps.push([d.revision,d.clarification?.graphAction]);
  }
  const path='planner/months/2026-12';
  const m=await call(path);
  row.old=[25,27,29].map(i=>m.days[i].exercises.map(e=>e.time));
  if(row.old.some(times=>times[0]!=='07:00')) throw Error('missing old sessions');
  const log=()=>({revision:d.revision,status:d.status,missing:d.missingData,validation:d.payload.validationStatus,
    hours:Object.entries(d.payload.days||{}).map(([day,x])=>[day,x.exercises[0]?.time,x.estimatedDurationMinutes])});
  row.generated=log();
  row.followups=[];
  for(const message of ['lên cả thực đơn đi','lên thêm thực đơn cho tôi','thì kiểm tra giờ đi','Không dị ứng thực phẩm']){
    const a=await call('ai/conversations/'+row.cid+'/turns',{message,operationKey:uuid()});
    d=await draft();
    row.followups.push({message,answer:(a.clarificationQuestion||a.assistantMessage||'').slice(0,250),...log()});
    if(d.status==='DRAFT_READY')break;
  }
  const days=Object.keys(d.payload.days||{}).sort();
  if(d.status!=='DRAFT_READY'||days.length!==8||days[0]!=='2026-12-24'||!d.payload.nutritionPlan)throw Error('invalid draft '+d.status);
  for(const [day,time,minutes] of log().hours){
    if(!time||minutes<48||minutes>60)throw Error('duration '+day);
    const [h,min]=time.split(':').map(Number);
    if([25,27,29].includes(+day.slice(-2))&&h*60+min+minutes>420)throw Error('overlap '+day);
  }
  const month='2026-12';
  const name='V24 '+uuid().slice(0,8);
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
  row.ok=row.days.filter(x=>x[1]).length===8;
}
async function run(update) {
  if (Platform.OS !== 'android' || 
    API_BASE_URL !== 'http://10.0.2.2:18425/api/v1') throw Error('Wrong sandbox '+API_BASE_URL);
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
          row.turns.push({ms,run:a.runId,reason:a.reasonCode,status:a.status,answer:(a.clarificationQuestion||a.assistantMessage||'').slice(0,260),
            count:ds.length,draft:d.draftId,rev:d.revision,phase:d.status,missing:d.missingData,step:d.clarification?.graphAction});
          
        }
        if(job.id==='v24')await verify24(row,data.token);
      }catch(e){row.error=String(e.status||e.message).slice(0,100)}
      const res=await fetch(base+'/row',{method:'POST',body:JSON.stringify(row)});
      if(!res.ok||row.error) throw Error('Check runner '+job.id+' '+row.error);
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
