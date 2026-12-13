import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import moment from 'moment-timezone';
import { observeQaJob, qaJobsEnabled, qaJob, qaRequest } from '@/services/agentQa';
import { monthlyPlannerApi, type PlannerDays } from '@/services/monthlyPlannerApi';
import { lightSemanticColors as colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { DatedRangeCalendar } from '../daily-diary/components/DatedRangeCalendar';
import { ReadOnlyScheduleCalendar } from '../daily-diary/components/ReadOnlyScheduleCalendar';
import { PlannerDaySummary } from '../daily-diary/components/PlannerDaySummary';
import { HomeScheduleTimeline } from '../daily-diary/components/HomeScheduleTimeline';
import { PlannerLibrary } from '../daily-diary/components/PlannerLibrary';
import { useAuth } from '../auth/AuthContext';

type Plan = {phase:string; id?:string; name:string; revision:number; start:string; days:PlannerDays};
const zone='Asia/Ho_Chi_Minh';

function Action({label,onPress}:{label:string;onPress:()=>void}){
 return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{padding:9}}>
   <Text style={[typography.body,{color:colors.primary}]}>{label}</Text>
 </Pressable>;
}

export function QaProgress({chat}:{chat:string}){
 const [progress,update]=useState(0);
 useEffect(()=>observeQaJob((target,job)=>{if(chat===target)update(job.progress??0);}),[chat]);
 return progress?<Text>Đã xử lý {progress} phần</Text>:null;
}

export function QaDraft({chat,confirm,edit}:{chat:string;confirm:()=>void;edit:()=>void}){
 const [plan,setPlan]=useState<Plan>();
 const [selected,select]=useState('');
 const [error,fail]=useState('');
 const [attempt,retry]=useState(0);
 const [saving,setSaving]=useState(false);
 const lock=useRef(false);
 const [job,setJob]=useState<Awaited<ReturnType<typeof qaJob>>>();
 const path='/ai/qa-plans/'+chat;
 useEffect(()=>{
   const controller=new AbortController();
   const load=async()=>{
     if(qaJobsEnabled){
       const end=Date.now()+120000;
       let latest=await qaJob(chat,undefined,controller.signal);
       while(latest?.id&&['QUEUED','RUNNING'].includes(latest.state??'')){
         if(controller.signal.aborted)return;
         if(Date.now()>end)throw new Error('timeout');
         setJob(latest);
         await new Promise(resolve=>setTimeout(resolve,900));
         latest=await qaJob(chat,latest.id,controller.signal);
       }
       if(!controller.signal.aborted)setJob(latest);
     }
     const result=await qaRequest<Plan>(path,{signal:controller.signal});
     if(!controller.signal.aborted){setPlan(result);fail('');}
   };
   load().catch(()=>{if(!controller.signal.aborted)fail('Chưa tải được bản nháp.');});
   return ()=>controller.abort();
 },[path,chat,attempt]);
 const save=async()=>{
   if(!plan?.id||lock.current)return;
   lock.current=true;
   setSaving(true);
   try{
     const result=await qaRequest<Plan>(path+'/save',{method:'POST',body:{id:plan.id,revision:plan.revision}});
     if(result.phase!=='SAVED')throw new Error();
     setPlan(result);fail('');
   }catch{fail('Chưa xác nhận lưu. Hãy tải lại bản nháp và kiểm tra kho.');}
   finally{lock.current=false;setSaving(false);}
 };
 if(error)return <View><Text>{error}</Text><Action label="Tải lại" onPress={()=>retry(x=>x+1)}/></View>;
 if(job?.id&&['QUEUED','RUNNING'].includes(job.state??''))return <View>
   <Text>Đang xử lý · {job.progress??0} phần đã xong</Text>
   <Action label="Hủy" onPress={()=>void qaRequest('/ai/conversations/'+chat+'/turns/'+job.id+'/cancel',{method:'POST'}).catch(()=>fail('Chưa xác nhận hủy.'))}/>
 </View>;
 const outcome=job?.state==='CANCELLED'?'Đã hủy.':job?.state==='FAILED'?
   (job.reason==='MANUAL_CONFLICT'?'Đã giữ chỉnh sửa của bạn. Hãy chọn ngày cụ thể.':'Chưa hoàn tất. Hãy kiểm tra bản gần nhất.'):'';
 if(plan?.phase==='AWAITING_CONFIRMATION')return <View style={{flexDirection:'row',flexWrap:'wrap'}}>
   {outcome?<Text>{outcome}</Text>:null}
   <Action label="Tạo giáo án" onPress={confirm}/><Action label="Điều chỉnh" onPress={edit}/>
 </View>;
 if(!plan?.id||!['DRAFT_READY','SAVED'].includes(plan.phase))return outcome?<Text>{outcome}</Text>:null;
 const dates=Object.keys(plan.days).sort();
 const end=moment.utc(plan.start).add(dates.length,'days').format('YYYY-MM-DD');
 return <View style={{padding:10,borderRadius:14,borderColor:colors.primary,borderWidth:1}}>
   {outcome?<Text>{outcome}</Text>:null}
   <Text style={typography.body}>{plan.name}</Text>
   <Text>{moment.utc(plan.start).format('DD/MM/YYYY')} – {moment.utc(dates[dates.length-1]).format('DD/MM/YYYY')}</Text>
   <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center'}}>
     <Action label="Xem giáo án" onPress={()=>select(plan.start)}/>
     <Action label="Chỉnh sửa" onPress={edit}/>
     {plan.phase==='SAVED'?<Text>Đã lưu vào kho</Text>:saving?<ActivityIndicator/>:<Action label="Lưu vào kho" onPress={save}/>}
   </View>
   {selected?<Modal onRequestClose={()=>select('')}>
     <SafeAreaView style={{flex:1,padding:16}}>
      <Action label="Quay lại hội thoại" onPress={()=>select('')}/>
      <ScrollView>
       <Text style={typography.body}>{plan.name}</Text>
       <DatedRangeCalendar startDate={plan.start} endExclusive={end} selectedDate={selected}
         plannedByDate={Object.fromEntries(dates.map(k=>[k,Boolean(plan.days[k].meals.length||plan.days[k].exercises.length)]))}
         onSelectDate={select} readOnly/>
       {plan.days[selected]?.meals.length>0?<Text>Dinh dưỡng chưa xác minh</Text>:null}
       {plan.days[selected]&&<PlannerDaySummary day={plan.days[selected]}/>}
      </ScrollView>
     </SafeAreaView>
   </Modal>:null}
 </View>;
}

export function QaNavigation(){
 const [library,open]=useState(false);
 const [screen,show]=useState('');
 const [date,select]=useState(()=>moment.tz(zone).format('YYYY-MM-DD'));
 const [notice,notify]=useState('');
 return <>
  <View style={{flexDirection:'row',justifyContent:'center',flexWrap:'wrap'}}>
   <Action label="Kho giáo án" onPress={()=>open(true)}/>
   <Action label="Dashboard" onPress={()=>show('Dashboard')}/>
   <Action label="Cá nhân hóa" onPress={()=>show('Cá nhân hóa')}/>
  </View>
  {library&&<PlannerLibrary onClose={()=>open(false)} onApplied={(month,_,start)=>{
    open(false);select(start||month+'-01');notify('Đã áp dụng giáo án');show('Cá nhân hóa');
  }}/>}
  {screen&&<Schedule screen={screen} date={date} select={select} notice={notice} close={()=>{show('');notify('');}}/>}
 </>;
}

function Schedule({screen,date,select,close,notice}:{screen:string;date:string;select:(day:string)=>void;close:()=>void;notice:string}){
 const {user}=useAuth();
 const [data,setData]=useState<{month:string;days:PlannerDays}>();
 const [failure,error]=useState('');
 const [attempt,retry]=useState(0);
 const month=date.slice(0,7);
 useEffect(()=>{
   let live=true;
   monthlyPlannerApi.month(month).then(value=>{
     if(live){setData(value);error('');}
   }).catch(()=>{if(live)error(month);});
   return ()=>{live=false;};
 },[month,attempt]);
 const days=data?.month===month?data.days:{};
 const day=days[String(Number(date.slice(8)))];
 const buckets=Object.fromEntries(Object.entries(days).map(([key,value])=>{
   const dateKey=month+'-'+key.padStart(2,'0');
   return [dateKey,{dateKey,hasPlanned:Boolean(value.exercises.length||value.meals.length),hasLoggedWorkout:false,plannedOccurrences:[],actualExecutions:[]}];
 }));
 const reload=()=>retry(x=>x+1);
 return <Modal onRequestClose={close}><SafeAreaView style={{flex:1,padding:14}}>
   <Action label="Quay lại hội thoại" onPress={close}/>
   <ScrollView>
    <Text style={typography.body}>{screen} · QA</Text>
    {notice&&data?.month===month?<Text>{notice}</Text>:null}
    <ReadOnlyScheduleCalendar year={Number(date.slice(0,4))} monthIndex={Number(date.slice(5,7))-1}
     today={moment.tz(zone).format('YYYY-MM-DD')} selected={date} buckets={buckets} distinguishPast
     loading={data?.month!==month&&failure!==month} error={failure===month} onRetry={reload}
     onMonth={delta=>select(moment.utc(date).add(delta,'months').startOf('month').format('YYYY-MM-DD'))} onSelect={select}/>
    {screen==='Dashboard'?<HomeScheduleTimeline actor={user!.id} timezone={zone} date={date} now={new Date()} occurrences={[]}
      plannedDay={day} loading={data?.month!==month} error={failure===month} enabled onRetry={reload}/>:
      day?<PlannerDaySummary day={day}/>:null}
   </ScrollView>
 </SafeAreaView></Modal>;
}
