import { useAppearance } from '@/design-system/appearance';
import { Pressable, Text, View } from '@/design-system/surfaces';
import { SentProposalList, compactRange, sentInstant, type SentEntry } from './SentProposalList';
import {proposalSessionDisplay} from '../../workout-schedule-proposals/proposalSessionDisplay';
import {formatTimezoneDisplay} from '../../shared/timezoneUtils';
import {colors} from '@/design-system/tokens/colors';
import {endedLabels} from '../../workout-schedule-proposals/proposalHistory';
import {plannerColors as c} from './plannerColors';
import {s as ui} from './PlannerUi';
import {shortDay} from '../plannerDates';
import moment from 'moment-timezone';
import type { CoachingRelationship } from '@/types/coaching';
import type { PlannerPerson } from '../plannerRoster';
import { GymStarSheet } from './GymStarSheet';
import { readPlannerProposals, readProposalContext } from '@/features/workout-schedule-proposals/studentProposalReads';
import { workoutRecurrenceApi } from '@/services/workoutRecurrenceApi';
import { workoutScheduleChangeProposalApi } from '@/services/workoutScheduleChangeProposalApi';
import { useWorkoutPlanVersion } from '@/features/workout-plan/workoutPlanQueries';
import { localRange, scheduleSummary, weeklySlot } from '@/features/workout-schedule/scheduleSummary';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useQuery, useQueries } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { AppButton } from '@/design-system/components/AppButton';
import { AuthSessionBinding, getAuthSessionBinding } from '@/services/apiClient';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { queryReadScope, assertQueryReadScope } from '@/features/shared/queryReadScope';
import { proposalStatusLabels } from '@/features/workout-schedule-proposals/proposalPresentation';

export { readPlannerProposals };
type Entry = SentEntry & {
  plan?:boolean;
  repeat?: {starts:string[];zone:string;weeks:number};
  dates: string[]; pending: boolean;
  source?: { planId: string; version: string; session: string };
};

// The server repeats a block every planWeeks in its original local zone.
// Expand only the visible month and its two boundary weeks.
export function markerDates(row:Pick<Entry,'dates'|'repeat'>,month:string|undefined,zone:string){
  const repeat=row.repeat;
  if(!repeat || !month || !Number.isInteger(repeat.weeks) || repeat.weeks<1) return row.dates;
  const start=moment.tz(month+'-01',zone).subtract(7,'days');
  const stop=moment.tz(month+'-01',zone).add(1,'month').add(7,'days');
  return repeat.starts.flatMap(local=>{
    const first=moment.tz(local,repeat.zone);
    const iteration=Math.max(0,Math.floor(start.diff(first,'weeks')/repeat.weeks)-1);
    const dates:string[]=[];
    for(let i=iteration;i<iteration+12;i++){
      const next=first.clone().add(i*repeat.weeks,'weeks');
      if(!next.isBefore(stop)) break;
      if(!next.isBefore(start)) dates.push(next.tz(zone).format('YYYY-MM-DD'));
    }
    return dates;
  });
}

// A refresh may invalidate all pages already opened in the trainer inbox.
function createReaderPool(){
  let active=0;
  const queue:(()=>void)[]=[];
  return async (read:()=>Promise<Entry[]>)=>{
    if(active>=3) await new Promise<void>(resolve=>queue.push(resolve));
    else active++;
    try{return await read();}
    finally{
      const next=queue.shift();
      if(next) next(); else active--;
    }
  };
}

async function collect<T>(read: (page: number) => Promise<{items:T[]; totalPages:number}>, scope: ReturnType<typeof queryReadScope>) {
  const items: T[] = [];
  for (let page = 0; ; page++) {
    assertQueryReadScope(scope);
    const batch = await read(page);
    assertQueryReadScope(scope);
    items.push(...batch.items);
    if (Number.isInteger(batch.totalPages) && page + 1 >= batch.totalPages) return items;
    if (!batch.items.length || !Number.isInteger(batch.totalPages)) throw new Error('Thiếu trang đề xuất');
  }
}

async function readSource(actor: string, binding: AuthSessionBinding, source: number,
  context: {rel:CoachingRelationship;period:{id:string}}, sent:boolean, zone:string, signal?: AbortSignal) {
  const {rel, period} = context;
  const scope = queryReadScope(binding, signal);
  assertQueryReadScope(scope);
  const student = sent ? rel.studentId : actor;
  const base = '/coaching/'+rel.id+'/';
  const plans = source !== 0 ? [] : sent
    ? await collect(page=>workoutScheduleProposalApi.listTrainer(student,page),scope)
    : await readPlannerProposals(actor,binding,signal);
  const changes = source === 1 ? await collect(page => sent ? workoutScheduleChangeProposalApi.listTrainer(student,page)
    : workoutScheduleChangeProposalApi.listMine(page),scope) : [];
  const series = source === 2 ? await collect(page => sent ? workoutRecurrenceApi.listTrainer(student,page)
    : workoutRecurrenceApi.listMine(page),scope) : [];
  const date = (start:string, offset:string) => moment.parseZone(start+offset).tz(zone).format('YYYY-MM-DD');
  assertQueryReadScope(scope);
  const rows = new Map<string,Entry>();
  const coach = rel.counterparty?.displayName || (sent?'Học viên':'Huấn luyện viên');
  const add = (row:Entry) => { if (!rows.has(row.route)) rows.set(row.route, row); };
  for (const p of plans) {
    if (p.studentId !== student || p.coachingPeriodId !== period.id || p.trainerId !== rel.trainerId) continue;
    const display=proposalSessionDisplay(p.items,zone);
    const stamp=sentInstant(p.proposedAt);
    const ended=Array.from(new Set(p.endedSessions?.map(item=>endedLabels[item.status])));
    const replacement=p.latestProposalStatus==='WITHDRAWN'?'Bản mới đã rút':'Đã cập nhật';
    add({key:p.proposalId, plan:true,proposedAt:stamp,
      result:p.supersededByProposalId?'UPDATED':p.status, applied:p.applied,
      summary:sent ? compactRange(display.first?.date,display.last?.date)+' · '+p.items.length+' buổi'+
        (p.timezone && p.timezone!==zone?' · '+formatTimezoneDisplay(p.timezone):'') : undefined,
      dates:display.ordered.flatMap(i=>i.calendarDate?[i.calendarDate]:[]),
      route:(sent?base+'schedule-proposals/':'/workout-schedule-proposals/')+p.proposalId, title:'Lịch tập mới',
      name:p.sourcePlanName || display.first?.item.sourceSessionName || 'Buổi tập', coach:sent?coach:p.trainerDisplayName?.trim() || coach,
      time:p.items.length+' buổi · '+display.range+(p.timezone && p.timezone!==zone?' · '+formatTimezoneDisplay(p.timezone):''),
      pending:p.status === 'PENDING' && !p.supersededByProposalId, status:p.supersededByProposalId ? replacement :
        [p.libraryProgram && p.status==='ACCEPTED' ? (p.applied?'Đã áp dụng':'Đã nhận giáo án') : proposalStatusLabels[p.status],...ended].join(' · ')});
  }
  for (const p of changes) {
    if (p.studentId !== student || p.coachingPeriodId !== period.id || p.trainerId !== rel.trainerId) continue;
    const next = p.destination;
    add({result:p.status,proposedAt:sentInstant(p.proposedAt),key:'change-'+p.proposalId,dates:[moment(p.oldPlannedStartAt).tz(zone).format('YYYY-MM-DD'),...(next?[date(next.localStart,next.startUtcOffset)]:[])],
      route:(sent?base+'change-proposals/':'/workout-change-proposals/')+p.proposalId,
      title:p.changeType === 'CANCEL' ? 'Hủy lịch tập' : 'Đổi lịch tập', name:p.sourceSessionName || p.sourcePlanName || 'Buổi tập',coach,
      time:scheduleSummary(p.oldPlannedStartAt,p.oldPlannedEndAt,p.oldTimezone) +
        (next ? '\n→ '+localRange(next.localStart,next.localEnd) : ''),
      pending:p.status === 'PENDING',status:p.status === 'ACCEPTED' ? 'Đã chấp nhận' : p.status === 'REJECTED' ? 'Đã từ chối' : 'Đã rút'});
  }
  for (const p of series) {
    if (p.studentId !== student || p.coachingPeriodId !== period.id || p.proposingTrainerId !== rel.trainerId) continue;
    const first = p.items[0];
    add({result:p.status==='ACTIVE'?'ACCEPTED':p.status,proposedAt:sentInstant(p.createdAt),key:'series-'+p.seriesId,repeat:{starts:p.items.map(i=>i.firstLocalStart),zone:p.timezone,weeks:p.planWeeks},
      dates:p.items.map(i=>moment.tz(i.firstLocalStart,p.timezone).tz(zone).format('YYYY-MM-DD')),
      route:(sent?base+'planned-workout-series/':'/planned-workout-series/')+p.seriesId,title:'Lịch tập định kỳ',name:'Buổi tập',coach,
      source:first && {planId:p.planId,version:p.sourcePlanVersionId,session:first.planSessionId},
      time:p.items.map(slot=>weeklySlot(slot.firstLocalStart,slot.firstLocalEnd)).join('\n'),
      pending:p.status === 'PENDING',status:({ACTIVE:'Đang áp dụng',REJECTED:'Đã từ chối',WITHDRAWN:'Đã rút',STOPPED:'Đã dừng',PAUSED_SOURCE:'Tạm dừng',PENDING:'Chờ duyệt'})[p.status]});
  }
  return [...rows.values()];
}

function SessionName({actor,source}: {actor:string;source:NonNullable<Entry['source']>}) {
  const version = useWorkoutPlanVersion(actor,source.planId,source.version,true);
  return <Text style={ui.main}>{!version.isError && version.data?.sessions.find(s => s.id === source.session)?.name || 'Buổi tập'}</Text>;
}

export type PendingByDay=Record<string,string[]>;

export function PendingProposalsButton({count, disabled, onPress}: {
  count: number; disabled?: boolean; onPress: () => void;
}) {
  const {dark} = useAppearance();
  const label = 'Đang chờ phản hồi (' + count + ')';
  return <Pressable testID="trainer-pending-proposals" accessibilityRole="button"
    accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={({pressed})=>[styles.pending, {opacity: disabled ? (dark ? 0.8 : 0.52) : pressed ? 0.8 : 1}]}>
    <AppIcon name="inbox" size={19} color={c.pending}/>
    <Text style={[ui.main, ui.grow, {color:c.pending}]}>{label}</Text>
    <AppIcon name="chevron" size={18} color={c.pending}/>
  </Pressable>;
}

function ScopeFilter({labels,index,select}:{labels:string[];index:number;select:(index:number)=>void}){
  return <View style={styles.filters}>{labels.map((label,i)=>
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{selected:i===index}} onPress={()=>select(i)}
      style={[styles.filter,i===index && {backgroundColor:c.soft}]}>
      <Text numberOfLines={2} style={[ui.secondary,{fontWeight:'700',color:i===index?c.violet:c.dim}]}>{label}</Text>
    </Pressable>)}</View>;
}

/** Scope inside the sheet never changes the calendar's subject or its badge. */
export function PlannerProposals({actor,enabled,trainer=false,people=[],selected,month,timezone='UTC',more,retry,loading=false,
  onPending,disabled,dayFilter,closeDayFilter,trainerAction}:{
  actor:string;enabled:boolean;trainer?:boolean;people?:PlannerPerson[];selected?:PlannerPerson;timezone?:string;
  more?:()=>void;retry?:()=>void;loading?:boolean;disabled?:boolean;
  month?:string;onPending?:(markers:PendingByDay,ready:boolean)=>void;
  dayFilter?:string;closeDayFilter?:(navigating:boolean)=>void;
  trainerAction?:React.ReactNode;
}) {
  const router=useRouter(), binding=getAuthSessionBinding();
  const [history,setHistory]=useState(false);
  const [open,setOpen]=useState(false);
  const [pendingOnly,setPendingOnly]=useState(false);
  const close=(navigating=false)=>{
    setOpen(false);
    if(dayFilter)closeDayFilter?.(navigating);
  };
  const [limit,setLimit]=useState(3);
  const [read]=useState(createReaderPool);
  const key=['planner-proposals',actor,binding.authEpoch,binding.capabilityEpoch];
  const query=useQuery({queryKey:[...key,'context'],queryFn:({signal})=>readProposalContext(actor,binding,signal),
    enabled:enabled && !!actor && !trainer,gcTime:0,refetchOnReconnect:'always'});
  const roster=selected ? [selected] : people;
  const contexts=trainer ? roster.slice(0,limit).map(rel=>({rel,period:{id:rel.periodId}})) :
    !query.isError && query.data ? [query.data] : [];
  const sources=useQueries({queries:contexts.flatMap(context=>[0,1,2].map(source=>({
    queryKey:[...key,trainer,context.rel.id,context.period.id,timezone,source],
    queryFn:({signal}:{signal:AbortSignal})=>read(()=>readSource(actor,binding,source,context,trainer,timezone,signal)),
    enabled,gcTime:0,retry:false,refetchOnReconnect:'always' as const,
  })))});
  const wide=!selected;
  const busy=(wide && loading) || sources.some(q=>q.isPending || q.isFetching);
  const incomplete=busy || (wide && (!!more || !!retry || roster.length>limit)) ||
    (!trainer && (!query.isSuccess || query.isFetching)) || sources.some(q=>q.isError);
  const collectRows=(from:typeof sources)=>Array.from(new Map(from.flatMap(q=>q.isError?[]:q.data??[]).map(row=>[row.route,row])).values());
  const rows=collectRows(sources);
  const pending=(selected?collectRows(sources.slice(0,3)):rows).filter(row=>row.pending);
  const badgeReady=selected?sources.slice(0,3).every(q=>q.isSuccess && !q.isFetching):!incomplete;
  const byDate:PendingByDay={};
  for(const row of pending)for(const date of new Set(markerDates(row,month,timezone))){
    (byDate[date]??=[]).push(row.route);
  }
  const markers=JSON.stringify(byDate);
  const markersReady=enabled && badgeReady && (!selected || sources.length>=3);
  React.useLayoutEffect(()=>{onPending?.(JSON.parse(markers),markersReady);},[markers,markersReady,onPending]);
  const comparable=pending.length>1 && pending.every(row=>row.plan && Number.isFinite(row.proposedAt));
  const newest=(a:Entry,b:Entry)=>(b.proposedAt??0)-(a.proposedAt??0);
  const visible=rows.filter(row=>dayFilter?byDate[dayFilter]?.includes(row.route):history!==row.pending);
  if(comparable && (!history || dayFilter)) visible.sort(newest);
  const title=trainer?'Đề xuất đã gửi':'Đề xuất từ HLV';
  // A background refresh leaves the last complete student count visible. A
  // partial/error response must still hide it, and never relax trainer guards.
  const completeStudent = !trainer && query.isSuccess && sources.length===3 && sources.every(q=>q.isSuccess);
  const selectedSources=sources.slice(0,3);
  const trainerReady=enabled && selectedSources.length===3 && selectedSources.every(q=>q.isSuccess);
  const showSent=(onlyPending:boolean)=>{
    setPendingOnly(onlyPending);
    setOpen(true);
  };
  const badge=(badgeReady || completeStudent) && pending.length>0;
  const featured=enabled && completeStudent && !incomplete && !dayFilter &&
    (pending.length===1 && pending[0].plan || comparable && new Set(pending.map(p=>p.proposedAt)).size===pending.length)
    ? pending.slice().sort(newest)[0] : undefined;
  const feedback=sources.map((source,index)=>source.isError ?
    <AppButton key={index} label={'Thử lại '+['đề xuất mới','thay đổi','lịch lặp'][index%3]+(trainer && !selected?' · '+contexts[Math.floor(index/3)].rel.counterparty.displayName:'')} variant="secondary" onPress={() => void source.refetch()} /> :
    source.isPending ? <Text key={index} style={ui.secondary}>Đang tải {['đề xuất mới','thay đổi','lịch lặp'][index%3]}…</Text> : null);
  const pagination=<>
    {wide && retry && <AppButton label="Tải lại học viên" onPress={retry}/>}
    {wide && (roster.length>limit || more) && <AppButton label="Tải thêm học viên" disabled={busy} onPress={()=>{
      if(roster.length<=limit) more?.();
      setLimit(n=>n+3);
    }}/>}
  </>;
  const sentList=trainer && !dayFilter;
  return <>
    {trainer && selected ? <>
      <View style={ui.row}>
        <View style={ui.grow}>{trainerAction}</View>
        <Pressable accessibilityRole="button" testID="planner-proposals" accessibilityLabel={title}
          accessibilityHint="Xem tất cả đề xuất đã gửi"
          disabled={disabled} onPress={()=>showSent(false)} style={styles.history}>
          <AppIcon name="history" color={c.violet} size={20}/>
        </Pressable>
      </View>
      {trainerReady && pending.length>0 &&
        <PendingProposalsButton count={pending.length} disabled={disabled} onPress={()=>{
          if(pending.length===1) router.push(pending[0].route as never);
          else showSent(true);
        }}/>}
      {selectedSources.some(q=>q.isError) &&
        <AppButton label="Tải lại đề xuất đang chờ" variant="secondary" disabled={disabled}
          onPress={()=>selectedSources.forEach(q=>{if(q.isError)void q.refetch();})}/>}
    </> : featured ? <View style={styles.featured}>
      <Pressable testID="planner-proposals" accessibilityRole="button" disabled={disabled}
        accessibilityLabel={[title,featured.name,featured.coach,featured.time,pending.length+' chờ'].join(', ')}
        style={[ui.row,{minHeight:56}]} onPress={()=>router.push(featured.route as never)}>
        <View style={ui.grow}>
          <Text style={ui.main}>{featured.name}</Text>
          <Text style={ui.secondary}>{featured.coach}</Text>
          <Text style={ui.secondary}>{featured.time}</Text>
        </View>
        <AppIcon name="chevron" color={c.violet} size={20}/>
      </Pressable>
      <View style={[ui.row,{justifyContent:'space-between'}]}>
        <Text accessibilityLabel="Số đề xuất lịch tập chờ duyệt" style={[styles.count,{color:c.pending,backgroundColor:colors.warning[100]}]}>{pending.length} chờ</Text>
        <Pressable accessibilityRole="button" testID="planner-proposals-more" disabled={disabled}
          onPress={()=>{setHistory(pending.length===1);setOpen(true);}} style={{minHeight:44,justifyContent:'center',paddingHorizontal:6}}>
          <Text style={[ui.secondary,{color:c.violet,fontWeight:'700'}]}>{pending.length===1?'Đã xử lý':'Xem tất cả ('+pending.length+')'}</Text>
        </Pressable>
      </View>
    </View> : <Pressable style={styles.card} testID="planner-proposals" accessibilityRole="button" disabled={disabled}
      accessibilityLabel={title+(badge?', '+pending.length+' chờ':'')} onPress={()=>showSent(false)}>
      <View style={styles.tile}><AppIcon name={trainer?'plane':'inbox'} color={c.violet} size={20}/></View>
      <View style={ui.grow}><Text style={ui.main}>{title}</Text>
          {!trainer && !query.isError && query.data?.rel?.counterparty?.displayName &&
            <Text style={ui.secondary} numberOfLines={1}>{query.data.rel.counterparty.displayName}</Text>}
        </View>
      {badge && <Text accessibilityLabel="Số đề xuất lịch tập chờ duyệt" style={styles.count}>{pending.length} chờ</Text>}
      <AppIcon name="chevron" size={18} color={c.dim}/>
    </Pressable>}
    {(open || !!dayFilter) && <GymStarSheet bottom customBody={sentList} title={dayFilter?'Đang chờ · '+shortDay(dayFilter):title}
      onOpenProposal={trainer ? undefined : ()=>close(true)} onClose={()=>close()}>
    {!sentList && !dayFilter && <ScopeFilter labels={['Chờ duyệt','Đã xử lý']} index={Number(history)} select={i=>setHistory(!!i)}/>}
    {sentList ? <SentProposalList rows={rows} zone={timezone} showRecipient={!selected}
      pendingOnly={pendingOnly} incomplete={incomplete}
      onOpen={route=>{close(true);router.push(route as never);}}>
      {feedback}
      {pagination}
    </SentProposalList> : <>
    {feedback}
    {!trainer && query.isPending ? <Text style={ui.secondary}>Đang tải đề xuất…</Text> : !trainer && query.isError ? <><Text accessibilityRole="alert" style={ui.secondary}>Không tải được đề xuất.</Text><AppButton label="Thử lại đề xuất" variant="secondary" onPress={() => void query.refetch()} /></> : incomplete && !visible.length ? null : !visible.length ? <Text style={ui.secondary}>{history && !dayFilter ? 'Chưa có đề xuất đã xử lý.' : 'Chưa có đề xuất chờ duyệt.'}</Text> : visible.map(row =>
      <Pressable key={row.route} testID={'planner-proposal-'+row.key} accessibilityRole="button"
        onPress={() => {close(true);router.push(row.route as never);}} style={styles.entry}>
        <View style={ui.grow}>
          {row.source && !trainer ? <SessionName actor={actor} source={row.source}/> : <Text style={ui.main}>{row.name}</Text>}
          <Text style={ui.secondary}>{row.coach} · {row.title}</Text>
          <Text style={ui.secondary}>{row.time}</Text>
        </View>
        <Text style={[styles.status,{color:row.pending?c.pending:
          (row.status==='Đã chấp nhận' || row.status==='Đang áp dụng')?c.success:c.dim}]}>
          {row.pending?'Chờ phản hồi':row.status}
        </Text>
        <AppIcon name="chevron" color={c.dim} size={16}/>
      </Pressable>)}
    {pagination}
    </>}
    </GymStarSheet>}
  </>;
}
const styles=StyleSheet.create({
  history:{minWidth:44,minHeight:44,borderWidth:1,borderColor:c.line,borderRadius:13,
    backgroundColor:'white',alignItems:'center',justifyContent:'center'},
  pending:{...ui.row,minHeight:48,borderRadius:14,paddingHorizontal:14,paddingVertical:10,backgroundColor:colors.warning[100]},
  featured:{paddingHorizontal:14,paddingTop:12,paddingBottom:3,borderRadius:20,borderWidth:1,borderColor:c.line,backgroundColor:'white'},
  card:{...ui.row,minHeight:62,paddingHorizontal:12,paddingVertical:9,borderRadius:21,borderWidth:1,borderColor:c.line,backgroundColor:'white'},
  tile:{backgroundColor:c.soft,width:40,height:40,borderRadius:13,alignItems:'center',justifyContent:'center'},
  count:{...ui.secondary,fontWeight:'700',color:c.violet,paddingVertical:5,paddingHorizontal:9,borderRadius:20,backgroundColor:c.soft},
  filters:{flexDirection:'row',gap:6},
  filter:{flex:1,minHeight:44,justifyContent:'center',alignItems:'center',borderRadius:13,paddingHorizontal:6},
  entry:{...ui.row,gap:5,borderBottomWidth:1,borderColor:c.line,paddingBottom:10,minHeight:60},
  status:{...ui.secondary,fontWeight:'700',maxWidth:'31%',textAlign:'right'},
});
