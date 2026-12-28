import { TextInput, Pressable, Text, View } from '@/design-system/surfaces';
import {ProposalButton, ProposalFrame, ConfirmationSheet, ui, useProposalTheme} from './ProposalUi';
import {Exercises} from './ProposalSummary';
import {ProposalCalendar} from './ProposalCalendar';
import {ProposalSessionSheet, ProposalStartPicker} from './ProposalSessionSheet';
import {
  calendarModel, civilDate, elapsedSession, firstWeek, initialDraft, moveDraft,
  nearestDay, proposalDays, scheduleIssue, sessionTitle,
} from './proposalCalendarModel';
import {usePlannerClock} from '../daily-diary/usePlannerClock';
import {plannerColors as c} from '../daily-diary/components/plannerColors';
import {useDiaryScope} from '../daily-diary/useDiaryScope';
import {proposalSessionDisplay} from './proposalSessionDisplay';
import {markProposalSent} from './proposalReceipt';
import { useWorkoutPlanVersion } from '../workout-plan/workoutPlanQueries';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import moment from 'moment-timezone';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { WorkoutState } from '@/features/workout-plan/components/WorkoutUi';
import { monthlyPlannerApi, type PlannerTemplate } from '@/services/monthlyPlannerApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { createCommandKey } from '@/services/coachingApi';
import { ApiError } from '@/types/auth';
import { invalidatePlanner } from '../shared/useCoachingRefresh';
import { resolveNewRecordDefaultTimezone, formatTimezoneDisplay } from '../shared/timezoneUtils';
import { workoutScheduleProposalQueryKeys } from './workoutScheduleProposalQueries';
import { rowKey, exercisesFor, templateSlots, type Row } from './templateSlots';
import { proposalErrorMessage } from './proposalPresentation';
import { isPrivateProposalSource, samePendingSource } from './proposalSource';

type Command = Parameters<typeof workoutScheduleProposalApi.fromTemplate>[1];
type Intent = {periodId?:string; grantVersion?:number|null; command:Command; send:()=>ReturnType<typeof workoutScheduleProposalApi.fromTemplate>};

type Editor = {kind:'discard'} | {kind:'edit';key:string;warning?:string};

function TemplateCard({template,date,now,zone,choose}:{
  template:PlannerTemplate; date?:string; now:number; zone:string; choose:(instant:number)=>void;
}) {
  const theme=useProposalTheme();
  const {origin,rows,slots}=initialDraft(template,date,now,zone);
  const display=proposalSessionDisplay(slots.map((slot,i)=>slot ?? {day:rows[i].day,sessionId:rows[i].sessionId}));
  const datedEnd=template.templateKind==='DATED_RANGE' && template.startDate && template.endExclusive
    ? moment.utc(origin).add(moment.utc(template.endExclusive).diff(moment.utc(template.startDate),'days'),'days').format('YYYY-MM-DD') : undefined;
  const model=calendarModel(display.ordered,origin,datedEnd);
  return <Pressable accessibilityRole="button" testID={'template-'+template.id} onPress={()=>choose(Date.now())}
    style={({pressed})=>[ui.card,{backgroundColor:theme.surface,borderColor:theme.border,gap:11,opacity:pressed?0.8:1}]}>
    <View style={ui.row}>
      <View style={{flex:1,gap:4}}>
        <Text style={[ui.name,{color:theme.ink}]}>{template.name}</Text>
        <Text style={[ui.note,{color:theme.muted}]}>{rows.length?model.library:'Chưa có buổi tập để gửi'}</Text>
        {!!rows.length && <Text style={[ui.note,{color:theme.muted}]}>{rows.reduce((n,row)=>n+exercisesFor(template.days[row.day],row.sessionId).length,0)} bài{Object.values(template.days).some(day=>day.meals?.length)?' · Chỉ gửi lịch tập':''}</Text>}
      </View>
      <AppIcon name="chevron" color={theme.accent} size={18}/>
    </View>
    {rows.length>1 && <View style={[ui.row,{gap:4}]}>
      {firstWeek(origin,rows).map(({date,label,active})=><Text key={date}
        accessibilityLabel={label+(active?', có buổi tập':', không có buổi tập')}
        style={{flex:1,fontSize:11,textAlign:'center',fontWeight:active?'700':'500',paddingVertical:6,
          overflow:'hidden',borderRadius:7,color:active?c.violet:theme.muted,backgroundColor:active?c.soft:theme.surfaceSubtle}}>
        {label}
      </Text>)}
    </View>}
  </Pressable>;
}

export function LibraryProposal({relationshipId, date, revisionId}: {revisionId?: string; relationshipId: string; date?: string}) {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const theme = useProposalTheme();
  const relationship = useRelationshipDetail(relationshipId);
  const sharing = useSharingSummary(relationshipId);
  const person = relationship.data?.relationship;
  const student = person?.studentId;
  const period=relationship.data?.currentPeriod;
  const grant=sharing.data?.items.find(g=>g.dataScope==='WORKOUT_PLAN');
  const permits=(detail:typeof relationship.data,summary:typeof sharing.data)=>{
    const rel=detail?.relationship, now=detail?.currentPeriod;
    const permission=summary?.items.find(g=>g.dataScope==='WORKOUT_PLAN');
    return !!user && activeCapability==='TRAINER' && rel?.trainerId===user.id && rel.id===relationshipId &&
      rel.studentId===student && rel.status==='ACTIVE' && now?.mode==='HUMAN_COACH' && !now.endedAt &&
      now.id===period?.id && now.relationshipId===relationshipId && now.trainerId===user.id &&
      summary?.relationshipId===relationshipId && summary.relationshipStatus==='ACTIVE' &&
      permission?.version===grant?.version && permission?.state==='ALLOWED' &&
      ['MANAGE','CONTRIBUTE'].includes(permission.accessLevel??'');
  };
  const allowed=!relationship.isError && !sharing.isError && permits(relationship.data,sharing.data);
  const library = useQuery({
    queryKey: ['proposal-library', user?.id, activeCapability, relationshipId],
    queryFn: () => monthlyPlannerApi.templates(undefined, {includeDated: true}),
    enabled: !revisionId && !!allowed, gcTime: 0,
  });
  const revision = useQuery({
    queryKey: ['edit-proposal', user?.id, student, relationshipId, revisionId],
    queryFn: () => workoutScheduleProposalApi.detail(revisionId!),
    enabled: !!allowed && !!revisionId, gcTime: 0,
  });
  const original = revision.data;
  const editable = allowed && original?.status === 'PENDING' && original.studentId === student &&
    original.trainerId === user?.id && original.proposalId === revisionId &&
    original.coachingPeriodId === period?.id && !original.supersededByProposalId;
  const snapshot = useWorkoutPlanVersion(student ?? '', original?.planId ?? '', original?.sourcePlanVersionId ?? '', !!editable);
  const privateSource = isPrivateProposalSource(sharing.data, snapshot.error, snapshot.data?.version);
  const source = privateSource || snapshot.isError ? undefined : snapshot.data;
  const [loaded, setLoaded] = useState<typeof original>();
  const [search, setSearch] = useState('');
  const zone = original?.timezone ?? resolveNewRecordDefaultTimezone();
  const clock=usePlannerClock();
  const [checkedAt,setCheckedAt]=useState(0);
  const now=Math.max(clock.getTime(),checkedAt);
  const {today,tomorrow}=proposalDays(now,zone);
  const [start,setStart]=useState('');
  const [chosen, setChosen] = useState<PlannerTemplate>();
  const [rows, setRows] = useState<Row[]>([]);
  const [selected,select]=useState<string>();
  const [editor,setEditor]=useState<Editor>();
  const [dirty,setDirty]=useState(false);
  const [denied,setDenied] = useState(false);
  const retry = useRef<Intent | null>(null);
  const [replaying,setReplaying]=useState(false);
  const clearRetry=()=>{
    retry.current=null;
    setReplaying(false);
  };
  const live = useDiaryScope(JSON.stringify([user?.id,student,relationshipId,revisionId]),allowed && !denied);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const changeRows = (next:Row[]) => {
    if (sending.current) return;
    clearRetry();
    setError('');
    setRows(next);
  };
  if (editable && original && loaded === undefined) {
    setRows(original.items.slice().sort((a,b) => a.localStart.localeCompare(b.localStart)).map(item => ({
      day: item.clientItemId, date: moment.utc(item.localStart.slice(0,10)).format('DD/MM/YYYY'),
      start: item.localStart.slice(11,16), end: item.localEnd.slice(11,16),
    })));
    setLoaded(original);
  }
  React.useEffect(() => { scroll.current?.scrollTo?.({y: 0, animated: false}); }, [chosen]);
  const name = person?.counterparty.displayName?.trim();
  const shortName = name?.split(/\s+/).pop();
  const back='/coaching/'+relationshipId+'/schedule-proposals';
  const frame=(content:React.ReactNode)=><ProposalFrame back={back} backLabel="Đề xuất giáo án" scroll={scroll}
    title={revisionId?'Chỉnh sửa đề xuất':'Chọn giáo án'} person={allowed && !denied ? name || 'Học viên' : undefined}>
    {content}
  </ProposalFrame>;
  if (relationship.isPending || sharing.isPending) return frame(<WorkoutState busy title="Đang tải" message="" />);
  if (denied || !allowed || !student || !user) return frame(<WorkoutState title="Không thể tạo đề xuất" message="Kiểm tra quan hệ huấn luyện hiện tại." />);
  if (revisionId) {
    if (revision.isPending || (editable && (snapshot.isPending || loaded === undefined)))
      return frame(<WorkoutState busy title="Đang mở đề xuất" message="" />);
    if (!editable || !original || revision.isError || !loaded || !samePendingSource(loaded,original) ||
        !original.items.length || !original.planId || !original.sourcePlanVersionId ||
        !Number.isSafeInteger(original.observedPlanAggregateVersion) ||
        new Set(original.items.map(item => item.clientItemId)).size !== original.items.length ||
        !original.items.every(item => item.clientItemId && item.planSessionId) ||
        (!privateSource && (!source?.version.lockedAt || source.version.effectiveUntil !== null ||
          source.version.id !== original.sourcePlanVersionId ||
          !original.items.every(item => source.sessions.some(session => session.id === item.planSessionId)))))
      return frame(<WorkoutState title="Không thể chỉnh sửa" message="Đề xuất hoặc giáo án đã thay đổi. Hãy mở lại từ danh sách." />);
  }
  if (!revisionId && library.isPending) return frame(<WorkoutState busy title="Đang mở Kho giáo án" message="" />);
  if (library.isError && !chosen) return frame(<WorkoutState title="Chưa tải được Kho giáo án" message="" onRetry={() => void library.refetch()} />);
  const libraryError = (message: string) => {
    scroll.current?.scrollTo?.({y: 0});
    setError(message);
  };
  const warning = error ? <Text accessibilityRole="alert" style={{color:theme.dangerText,backgroundColor:theme.surface,padding:10,borderRadius:12}}>{error}</Text> : null;
  if (!chosen && !original) {
    const templates=library.data?.filter(t=>t.name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
    const choose=(template:PlannerTemplate,instant:number)=>{
      const {origin,rows:next}=initialDraft(template,date,instant,zone);
      if (!next.length) return libraryError('Chưa có buổi tập để gửi');
      const missing=next.flatMap(row=>exercisesFor(template.days[row.day],row.sessionId))
        .filter(e=>e.source==='CUSTOM' || (!e.catalogVariationId && !e.id));
      if (missing.length) return libraryError('Hãy liên kết các bài sau trong Kho giáo án trước khi gửi: '+missing.map(e=>e.name).join(', '));
      setCheckedAt(instant);
      setStart(origin);
      changeRows(next);
      setChosen(template);
    };
    return frame(<>
      {warning}
      {(library.data?.length ?? 0)>5 && <TextInput accessibilityLabel="Tìm giáo án" placeholder="Tìm giáo án"
        placeholderTextColor={theme.muted} value={search} onChangeText={setSearch}
        style={{minHeight:46,borderRadius:14,color:theme.ink,paddingHorizontal:14,backgroundColor:theme.surface}}/>}
      {!templates.length && <WorkoutState title={library.data?.length?'Không tìm thấy giáo án':'Kho giáo án còn trống'} message=""/>}
      {templates.map(template=><TemplateCard key={template.id} template={template} date={date} now={now} zone={zone}
        choose={instant=>choose(template,instant)}/>)}
      <Pressable accessibilityRole="button" style={{minHeight:44,justifyContent:'center',alignItems:'center'}}
        onPress={()=>router.push('/personalize' as never)}>
        <Text style={{color:theme.accent,fontWeight:'700'}}>＋ Tạo giáo án</Text>
      </Pressable>
    </>);
  }
  // Only the presentation is sorted. Validation and both commands use the source rows.
  const origin = chosen ? moment.utc(start, 'YYYY-MM-DD', true) : undefined;
  const rangeOrigin=origin?.format('YYYY-MM-DD');
  const dated=chosen?.templateKind==='DATED_RANGE' && chosen.startDate && chosen.endExclusive;
  const minDate=dated ? undefined : rangeOrigin;
  const sourceEnd=dated ? origin?.clone().add(moment.utc(chosen.endExclusive).diff(moment.utc(chosen.startDate),'days'),'days').format('YYYY-MM-DD') : original?.endExclusive;
  const beforeStart = rows.map(row => !dated && !!origin && moment.utc(row.date, 'DD/MM/YYYY', true).isBefore(origin, 'day'));
  const candidates = templateSlots(rows, zone);
  const expired=!!chosen && !replaying && (start<today || elapsedSession(candidates,now)>=0);
  const todayRows=chosen && start!==today ? moveDraft(rows,start,today)?.rows : undefined;
  const blockedToday=elapsedSession(todayRows ? templateSlots(todayRows,zone) : candidates,now)>=0;
  const display = proposalSessionDisplay(candidates.map((slot,i)=>slot ?? {day:rows[i].day,sessionId:rows[i].sessionId}),user.timezone);
  const model=calendarModel(display.ordered,rangeOrigin ?? original?.startDate,sourceEnd);
  const bounds=sourceEnd && model.last ? {
    startDate:model.start, endExclusive:moment.utc(model.last).add(1,'day').format('YYYY-MM-DD'),
  } : {};
  const fail = (message:string,index?:number) => {
    setError(index===undefined ? message : '');
    if(index!==undefined && index>=0) {
      const row=rows[index];
      select(civilDate(row.date));
      setEditor({kind:'edit',key:rowKey(row),warning:message});
      scroll.current?.scrollTo?.({y:0,animated:false});
    }
    return null;
  };
  // Check again after permission refetch. A lost reply must replay the exact original command.
  const stale=(slots:ReturnType<typeof templateSlots>,instant:number)=>{
    if (!chosen || (start>=proposalDays(instant,zone).today && elapsedSession(slots,instant)<0)) return false;
    setCheckedAt(instant);
    setError('');
    return true;
  };
  const review = (instant:number):Intent|null => {
    if (!rows.length) return fail('Cần ít nhất một buổi tập.');
    const early = beforeStart.indexOf(true);
    if (early >= 0) return fail('',early);
    if (chosen && rows.some(r => exercisesFor(chosen.days[r.day],r.sessionId).some(e => e.source === 'CUSTOM' || (!e.catalogVariationId && !e.id))))
      return fail('Có bài tự nhập chưa liên kết với thư viện bài tập. Hãy chọn bài trong thư viện trước khi gửi.');
    const slots = candidates.filter(slot => slot !== null);
    if (stale(candidates,instant)) return null;
    const past=original ? elapsedSession(candidates,instant) : -1;
    if (past>=0) return fail('Chọn giờ bắt đầu trong tương lai.',past);
    const issue=scheduleIssue(candidates,instant);
    if (issue) return fail(issue.message,issue.index);
    if (original) {
      const anchors = slots.map(slot => moment.utc(slot.localStart).startOf('isoWeek')
        .subtract(original.items.find(item => item.clientItemId === slot.day)!.weekNumber - 1, 'weeks').format('YYYY-MM-DD'));
      const mismatch = anchors.findIndex(anchor => anchor !== anchors[0]);
      if (mismatch >= 0) return fail('Buổi tập lệch tuần. Hãy giữ khoảng cách giữa các tuần của giáo án.',mismatch);
    }
    if (sourceEnd && moment.utc(model.last).diff(moment.utc(model.start),'days')>=90)
      return fail('Khoảng ngày giáo án không được quá 90 ngày.');
    const command:Command = {...(dated ? {rangeOrigin,...bounds} : {}),templateId:chosen?.id ?? original!.planId,
      templateVersion:chosen?.version ?? original!.proposalVersion,commandKey:createCommandKey(),timezone:zone,slots};
    // Capture the reviewed source version and identities even if queries refetch on retry.
    const send = original ? () => workoutScheduleProposalApi.revise(student, original.proposalId, original.proposalVersion, {
        ...bounds, planId: original.planId, sourcePlanVersionId: original.sourcePlanVersionId,
        expectedPlanAggregateVersion: original.observedPlanAggregateVersion,
        commandKey: command.commandKey, timezone: zone,
        weekAnchorDate: moment.utc(command.slots[0].localStart).startOf('isoWeek')
          .subtract(original.items.find(item => item.clientItemId === command.slots[0].day)!.weekNumber - 1, 'weeks').format('YYYY-MM-DD'),
        items: command.slots.map(({day, ...times}) => {
          const {clientItemId, planSessionId, weekNumber, dayNumber, sequenceNumber, appointmentId} =
            original.items.find(item => item.clientItemId === day)!;
          return {clientItemId, planSessionId, weekNumber, dayNumber, sequenceNumber, appointmentId, ...times};
        }),
      }) : () => workoutScheduleProposalApi.fromTemplate(student,command);
    return {periodId:period?.id,grantVersion:grant?.version,command,send};
  };
  const submit = async (readTime:()=>number) => {
    if (!live() || sending.current || (original && revision.isFetching)) return;
    const intent = retry.current ?? review(readTime());
    if (!intent) return;
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const [detail,summary] = await Promise.all([relationship.refetch(),sharing.refetch()]);
      if (!live()) return;
      if (detail.isError || summary.isError || intent.periodId!==period?.id ||
          intent.grantVersion!==grant?.version || !permits(detail.data,summary.data)) {
        clearRetry();
        setError('Quyền hoặc kỳ huấn luyện đã thay đổi. Hãy kiểm tra lại.');
        return;
      }
      // When exercises are private, verify the authorized schedule again. The
      // revision endpoint checks the locked version atomically. A replay must
      // keep the original command even if the first response was lost.
      if (original && privateSource && !retry.current) {
        await revision.refetch({throwOnError:true});
        if (!live()) return;
      }
      const latest = original ? client.getQueryData<typeof original>(['edit-proposal',user.id,student,relationshipId,revisionId]) : undefined;
      const template = chosen ? client.getQueryData<PlannerTemplate[]>(['proposal-library',user.id,activeCapability,relationshipId])
        ?.find(t=>t.id===chosen.id) : undefined;
      if (original ? !samePendingSource(original,latest) || latest?.proposalVersion!==intent.command.templateVersion :
        template?.version!==intent.command.templateVersion) {
        clearRetry();
        setError('Nguồn đã thay đổi. Hãy mở lại đề xuất hoặc chọn lại giáo án.');
        return;
      }
      if (!retry.current && stale(intent.command.slots,readTime())) return;
      retry.current=intent;
      const result = await intent.send();
      if (!live()) return;
      clearRetry();
      const id=result.proposal.proposalId;
      void invalidatePlanner(client);
      void client.invalidateQueries({queryKey:workoutScheduleProposalQueryKeys.trainer(user.id,student)});
      client.setQueryData(workoutScheduleProposalQueryKeys.trainerDetail(user.id,student,id),result.proposal);
      markProposalSent(client,user.id,relationshipId,id);
      router.replace(('/coaching/'+relationshipId+'/schedule-proposals/'+id) as never);
    } catch (reason) {
      if (!live()) return;
      setError(proposalErrorMessage(reason));
      if (reason instanceof ApiError) {
        if (reason.status>0 && reason.status<500) clearRetry();
        if (reason.status===409) void (original ? revision.refetch() : library.refetch());
        if (reason.status===403 || reason.status===404) setDenied(true);
      }
      setReplaying(!!retry.current);
    } finally {
      sending.current=false;
      setBusy(false);
    }
  };
  const title=chosen?.name ?? original?.sourcePlanName;
  const sessions=display.ordered.map(view=>{
    const row=rows[view.sourceIndex];
    const key=rowKey(row);
    const item=original?.items.find(entry=>entry.clientItemId===key);
    const session=source?.sessions.find(entry=>entry.id===item?.planSessionId);
    const data=chosen?.days[row.day];
    const day=data?{title:data.title,exercises:exercisesFor(data,row.sessionId)}:undefined;
    return {...view,title:sessionTitle(day?.title ?? item?.sourceSessionName,title,view.sourceIndex),
      supervised:!!(item?.coachRequired || item?.appointmentId || session?.supervisionRequirement==='COACH_REQUIRED'),
      day,session};
  });
  const editing=editor?.kind==='edit' ? sessions.find(view=>view.key===editor.key) : undefined;
  const sendLabel=original ? 'Gửi bản sửa · '+rows.length+' buổi' :
    shortName && shortName.length<=12 && (name?.length ?? 0)<=40 ?
      'Gửi '+rows.length+' buổi cho '+shortName : 'Gửi đề xuất · '+rows.length+' buổi';
  const close=()=>setEditor(undefined);
  const reset=()=>{
    changeRows([]);
    setStart('');
    select(undefined);
    setChosen(undefined);
    setDirty(false);
    close();
  };
  const update=(next:Row[],date?:string)=>{
    changeRows(next);
    select(date);
    setDirty(true);
    close();
    scroll.current?.scrollTo?.({y:0,animated:false});
  };
  const changeStart=(next:string)=>{
    if (!chosen || sending.current || next===start) return;
    const instant=Date.now();
    setCheckedAt(instant);
    const moved=moveDraft(rows,start,next,selected);
    if (!moved || next<proposalDays(instant,zone).today) return fail('Hãy chọn lại ngày bắt đầu.');
    const slots=templateSlots(moved.rows,zone);
    if (elapsedSession(slots,instant)>=0)
      return fail('Đã qua giờ tập. Hãy chọn ngày bắt đầu muộn hơn.');
    setStart(next);
    update(moved.rows,moved.selected);
    const issue=scheduleIssue(slots,instant);
    if (issue) setError(issue.message);
    else if (dated && moment.utc(model.last).diff(moment.utc(model.start),'days')>=90)
      setError('Khoảng ngày giáo án không được quá 90 ngày.');
  };
  return <ProposalFrame scroll={scroll} title={title?.trim() || 'Chưa có tên kế hoạch'} person={name || 'Học viên'}
    back={back} backLabel={original?'Hủy chỉnh sửa':'Đổi giáo án'} model={chosen ? {...model,frequency:model.summary} : model}
    zone={zone!==user.timezone ? formatTimezoneDisplay(zone) : undefined}
    onBack={busy ? ()=>{} : original ? undefined : ()=>dirty ? setEditor({kind:'discard'}) : reset()}
    footer={<>
      {!editor && (expired ? <>
        {warning ?? <Text accessibilityRole="alert" style={{color:theme.dangerText}}>Đã qua giờ tập</Text>}
        {start!==tomorrow && <ProposalButton secondary testID="proposal-shift-tomorrow" disabled={busy}
          label="Dời cả giáo án sang ngày mai" onPress={()=>changeStart(tomorrow)}/>}
      </> : warning)}
      <ProposalButton testID="library-proposal-submit" icon="send" label={sendLabel} busy={busy}
        disabled={busy || !!editor || expired} onPress={()=>{if(!editor) void submit(Date.now);}}/>
    </>}>
    <View pointerEvents={busy?'none':'auto'} accessibilityElementsHidden={busy}
      importantForAccessibility={busy?'no-hide-descendants':'auto'} style={{gap:11}}>
      {chosen && <Text style={{color:theme.muted}}>Ngày bắt đầu gợi ý cho học viên</Text>}
      {chosen && <ProposalStartPicker start={start} today={today} tomorrow={tomorrow}
        blocked={blockedToday} expired={expired} onChange={changeStart}/>}
      <ProposalCalendar sessions={sessions} model={model} selected={selected} select={select}
        draft={!!chosen} edit={row=>setEditor({kind:'edit',key:row.key})}
        exercises={row=>{
          const view=sessions.find(entry=>entry.key===row.key)!;
          return privateSource ? <Text style={{color:theme.muted}}>Chi tiết bài tập chưa được chia sẻ.</Text> : <>
            <Exercises draft={view.day?.exercises} items={view.session?.prescriptions}/>
            {!!view.session?.notes && <Text style={[ui.note,{color:theme.muted}]}>{view.session.notes}</Text>}
          </>;
        }}/>
    </View>
    {editor?.kind==='discard' && <ConfirmationSheet title="Đổi giáo án?" cancel={close}
      message="Các chỉnh sửa riêng của đề xuất này sẽ không được giữ lại."
      action={{label:'Đổi giáo án',testID:'discard-draft',onPress:reset}}/>}
    {editor?.kind==='edit' && editing && <ProposalSessionSheet key={editing.key}
      row={rows[editing.sourceIndex]} title={editing.title} zone={zone} minDate={minDate}
      warning={editor.warning ?? ''} close={close}
      save={draft=>{
        const prev=rows[editing.sourceIndex];
        if (prev.date===draft.date && prev.start===draft.start && prev.end===draft.end) return close();
        update(rows.map(row=>rowKey(row)===editing.key ? draft : row),civilDate(draft.date));
      }}
      remove={rows.length>1 ? ()=>update(rows.filter(row=>rowKey(row)!==editing.key),
        nearestDay(sessions.filter(row=>row.key!==editing.key),editing.localDate)) : undefined}/>}
  </ProposalFrame>;
}
