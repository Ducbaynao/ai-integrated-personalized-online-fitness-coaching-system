import { Pressable, Text, View } from '@/design-system/surfaces';
import { useProposalAcceptance } from '@/features/workout-schedule-proposals/useProposalAcceptance';
import moment from 'moment-timezone';
import {AppIcon} from '@/design-system/components/AppIcon';
import {plannerColors} from '../daily-diary/components/plannerColors';
import {getAuthSessionBinding} from '@/services/apiClient';
import {ProposalAcceptanceSheet} from './ProposalAcceptanceSheet';
import {calendarModel,sessionTitle} from './proposalCalendarModel';
import {ProposalFrame, ProposalButton, ConfirmationSheet, ui} from './ProposalUi';
import {proposalSessionDisplay} from './proposalSessionDisplay';
import {resolveDiaryTimezone} from '../daily-diary/dailyDiaryCalendar';
import {useDiaryScope} from '../daily-diary/useDiaryScope';
import { formatTimezoneDisplay } from '../shared/timezoneUtils';
import { ProposalSummary, ProposalSessions, ProposalNotes } from '../workout-schedule-proposals/ProposalSummary';
import React, { useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { createCommandKey } from '@/services/coachingApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { workoutScheduleQueryKeys } from '@/features/workout-schedule/workoutScheduleQueries';
import { WorkoutState } from '@/features/workout-plan/components/WorkoutUi';
import { colors, getSemanticColors } from '@/design-system/tokens/colors';
import { ApiError } from '@/types/auth';
import type { DecideWorkoutScheduleProposalRequest, WorkoutScheduleDecision } from '@/types/workoutScheduleProposal';
import { proposalErrorMessage, proposalStatusLabels } from './proposalPresentation';
import { useAcceptancePreview, useWorkoutScheduleProposalDetail, workoutScheduleProposalQueryKeys } from './workoutScheduleProposalQueries';

type Command = { proposalId: string; body: DecideWorkoutScheduleProposalRequest };

export function StudentScheduleProposalDetailScreen({ proposalId }: { proposalId: string }) {
  const { user, activeCapability } = useAuth();
  const binding=getAuthSessionBinding();
  const key=JSON.stringify([user?.id,activeCapability,binding.authEpoch,binding.capabilityEpoch,proposalId]);
  return <StudentDecision key={key} proposalId={proposalId}/>;
}

function StudentDecision({proposalId}:{proposalId:string}) {
  const {user,activeCapability}=useAuth();
  const binding=getAuthSessionBinding();
  const router = useRouter();
  const scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const studentId = user?.id ?? '';
  const allowed = activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);
  const query = useWorkoutScheduleProposalDetail(studentId, proposalId, allowed);
  const live = useDiaryScope(JSON.stringify([studentId, proposalId]),allowed);
  const proposal = query.data?.studentId === studentId && query.data.proposalId === proposalId ? query.data : undefined;
  const blocked = useProposalAcceptance(allowed ? studentId : '', proposal);
  const [decisionToReview, setConfirmation] = useState<WorkoutScheduleDecision | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [retryCommand, setRetryCommand] = useState<Command | null>(null);
  const [refreshingConflict, setRefreshingConflict] = useState(false);
  const [permissionLost, setPermissionLost] = useState(false);
  const program = proposal?.libraryProgram === true;
  const pending = proposal?.status === 'PENDING' && !proposal.supersededByProposalId;
  const [acceptedPreview,setAcceptedPreview]=useState<ReturnType<typeof useAcceptancePreview>['data']>();
  const [savedId,setSavedId]=useState<string|null>();
  const [focus,setFocus]=useState<{date:string}>();
  const [choice,setChoice]=useState<{token:string;save:boolean}>();
  const [stale,setStale]=useState(false);
  const impact=useAcceptancePreview(studentId,proposalId,proposal?.proposalVersion ?? -1,
    allowed && pending && !program && !blocked && !permissionLost && !query.isError,binding);
  const data=impact.data;
  const preview=!program && pending && !impact.isError && data?.proposalId===proposalId &&
    data.proposalVersion===proposal?.proposalVersion && data.previewToken && data.sessionCount===proposal.items.length
    ? data : undefined;
  const zone=preview?.timezone ?? resolveDiaryTimezone(user?.timezone);
  const display=React.useMemo(()=>{
    const items=proposal?.items ?? [];
    if (!zone || !moment.tz.zone(zone) || zone===proposal?.timezone) return proposalSessionDisplay(items,zone);
    return proposalSessionDisplay(items.map(item=>{
      const start=moment.parseZone(item.localStart+item.startUtcOffset).tz(zone);
      const end=moment.parseZone(item.localEnd+item.endUtcOffset).tz(zone);
      if (!start.isValid() || !end.isValid()) return item;
      return {...item,localStart:start.format('YYYY-MM-DDTHH:mm:ss'),startUtcOffset:start.format('Z'),
        localEnd:end.format('YYYY-MM-DDTHH:mm:ss'),endUtcOffset:end.format('Z')};
    }),zone);
  },[proposal,zone]);
  const named=preview && {...preview,days:preview.days.map(day=>({...day,incoming:day.incoming.map(entry=>{
    const index=display.ordered.findIndex(row=>row.key===entry.clientItemId);
    return {...entry,name:sessionTitle(display.ordered[index]?.item.sourceSessionName,proposal?.sourcePlanName,index)};
  })}))};
  const blocker=preview?.blocker;
  const checkedToken=preview?.previewToken;
  const [previousToken,setPreviousToken]=useState(checkedToken);
  if (checkedToken && checkedToken!==previousToken) {
    setPreviousToken(checkedToken);
    setChoice(undefined);
    setRetryCommand(null);
    setConfirmation(null);
  }
  const save=choice && choice.token===preview?.previewToken ? choice.save : true;
  const unavailable=!!blocked || (!program && (!preview || !!blocker || impact.isFetching || stale));
  const submitting = useRef(false);
  const [reviewed, setReviewed] = useState('');
  const revision = JSON.stringify([studentId, proposalId, proposal?.proposalVersion, proposal?.status,
    proposal?.sourcePlanVersionId, proposal?.timezone, proposal?.items, proposal?.supersededByProposalId]);
  const identity=(decision:WorkoutScheduleDecision|null)=>decision==='ACCEPT'?revision+preview?.previewToken:revision;
  const confirmation = identity(decisionToReview) === reviewed ? decisionToReview : null;

  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({queryKey:['planner-proposals',studentId]}),
      client.invalidateQueries({queryKey:['daily-diary','planner-history',studentId]}),
      client.invalidateQueries({queryKey:['planner-week'],predicate:({queryKey})=>
        typeof queryKey[1]==='string' && queryKey[1].startsWith(JSON.stringify(
          [studentId,activeCapability,binding.authEpoch,binding.capabilityEpoch,studentId]).slice(0,-1)+',')}),
      client.invalidateQueries({queryKey:['planner-student-workouts'],predicate:({queryKey})=>
        queryKey[2]===studentId && queryKey[5]===binding.authEpoch && queryKey[6]===binding.capabilityEpoch}),
      ...[
        ['monthly-planner-templates',studentId,binding.authEpoch,binding.capabilityEpoch,'unified'],
        ['monthly-planner-month',studentId,binding.authEpoch,binding.capabilityEpoch],
        ['monthly-planner-active-selection',studentId,binding.authEpoch,binding.capabilityEpoch],
        ['daily-diary','planner-schedule',studentId],['daily-diary','month-schedule',studentId],
        workoutScheduleProposalQueryKeys.trainer(proposal?.trainerId ?? '',studentId),
      ].map(queryKey=>client.invalidateQueries({queryKey})),
      client.invalidateQueries({ queryKey: workoutScheduleProposalQueryKeys.student(studentId) }),
      client.invalidateQueries({ queryKey: workoutScheduleQueryKeys.student(studentId) }),
    ]);
  };

  const mutation = useMutation({
    mutationFn: (command: Command) => workoutScheduleProposalApi.decide(command.proposalId, command.body),
    onSuccess: async (result, command) => {
      if (!live() || result.proposal.studentId!==studentId || result.proposal.proposalId!==proposalId) return;
      scroll.current?.scrollTo?.({y:0,animated:false});
      setRetryCommand(null);
      setConfirmation(null);
      setDecisionError(null);
      if (result.proposal.status==='ACCEPTED' && named) setAcceptedPreview({...named,replacedDays:0,restDays:0,
        previewToken:'',days:named.days.map(day=>({...day,current:[]}))});
      setSavedId(result.savedTemplateId);
      setFocus(undefined);
      client.setQueryData(workoutScheduleProposalQueryKeys.detail(studentId, command.proposalId), result.proposal);
      await refresh();
      AccessibilityInfo.announceForAccessibility(command.body.decision === 'ACCEPT'
        ? result.proposal.libraryProgram ? 'Đã lưu vào Kho giáo án.' : 'Đã chấp nhận toàn bộ đề xuất và tạo lịch tập.' : 'Đã từ chối đề xuất lịch tập.');
    },
    onError: async (error) => {
      if (!live()) return;
      const status = error instanceof ApiError ? error.status : undefined;
      const code=error instanceof ApiError ? error.errorResponse?.errorCode : undefined;
      setDecisionError(program && code==='WORKOUT_SCHEDULE_SOURCE_MISMATCH'
        ? 'Giáo án chưa hợp lệ. Hãy nhờ HLV kiểm tra và gửi lại.'
        : proposalErrorMessage(error));
      if (code==='WORKOUT_SCHEDULE_COPY_FAILED') {setRetryCommand(null);return;}
      if (code==='WORKOUT_SCHEDULE_PREVIEW_STALE' || code==='WORKOUT_SCHEDULE_REPLACEMENT_CONFIRMATION_REQUIRED') {
        setRetryCommand(null);
        setConfirmation(null);
        setStale(true);
        setChoice(undefined);
        return;
      }
      if (status === 409 || status === 403 || status === 404) {
        setRetryCommand(null);
        setConfirmation(null);
        if (status === 403 || status === 404) setPermissionLost(true);
        setRefreshingConflict(true);
        try { await refresh(); if(!program && status===409 && live()) await impact.refetch(); }
        finally { setRefreshingConflict(false); }
      } else if (status !== 0 && (status !== undefined && status < 500)) {
        setRetryCommand(null);
      }
    },
    onSettled: () => { submitting.current = false; },
  });

  const openConfirmation = (decision: WorkoutScheduleDecision) => {
    if (decision === 'ACCEPT' && unavailable) return;
    if (!live() || proposal?.supersededByProposalId || proposal?.status !== 'PENDING' || submitting.current || query.isFetching || refreshingConflict || permissionLost) return;
    setReviewed(identity(decision));
    setConfirmation(decision);
    setDecisionError(null);
  };
  const sendDecision = () => submitDecision(confirmation);
  const submitDecision = (confirmation:WorkoutScheduleDecision|null) => {
    if (!live() || !proposal || proposal.supersededByProposalId || proposal.status !== 'PENDING' || !confirmation || (confirmation === 'ACCEPT' && unavailable) || submitting.current || mutation.isPending
      || query.isFetching || query.isError || refreshingConflict || permissionLost) return;
    const intent:Partial<DecideWorkoutScheduleProposalRequest>=confirmation==='ACCEPT' && preview ? {
      previewToken:preview.previewToken,
      ...(preview.replacedDays ? {replacementMode:'REPLACE_PERSONAL_RANGE',savePersonalCopy:save} : {}),
    } : {};
    if (intent.savePersonalCopy && !preview?.canSaveCopy) return;
    const command:Command = retryCommand?.proposalId === proposalId && retryCommand.body.expectedProposalVersion === proposal.proposalVersion && retryCommand.body.decision === confirmation && retryCommand.body.previewToken===intent.previewToken
      ? retryCommand
      : { proposalId, body: { ...intent, expectedProposalVersion: proposal.proposalVersion, decision: confirmation, commandKey: createCommandKey() } };
    submitting.current = true;
    setRetryCommand(command);
    setDecisionError(null);
    mutation.mutate(command);
  };

  if (!allowed) return <WorkoutState title="Chỉ dành cho Học viên" message="Hãy chuyển sang hồ sơ Học viên để xem đề xuất." />;

  const count = display.ordered.length;
  const firstDay = program ? undefined : proposal?.startDate ?? (display.last?.calendarDate && display.first?.calendarDate);
  const accepting = confirmation === 'ACCEPT';
  const disabled = mutation.isPending || query.isFetching || refreshingConflict;
  const cancel = () => {
    if (submitting.current) return;
    setConfirmation(null);
    setDecisionError(null);
  };
  const visible = proposal && !query.isError && !permissionLost;
  const model=calendarModel(display.ordered,preview?.startDate ?? proposal?.startDate,preview?.endExclusive ?? proposal?.endExclusive);
  const problem=blocker && (blocker.code==='EXISTING_END_UNKNOWN'?'Thiếu giờ kết thúc':blocker.code==='DAY_LOCKED'?'Kiểm tra lại thời gian':'Trùng buổi đã có');
  const review=async()=>{
    setRefreshingConflict(true);
    try {
      await refresh();
      if (live()) {
        await impact.refetch();
        setStale(false);
        setDecisionError(null);
      }
    } finally {setRefreshingConflict(false);}
  };
  const footer = !visible ? null : pending ? <>
    {!blocked && !program && (stale ? <ProposalButton secondary label="Xem lại" disabled={disabled} onPress={()=>void review()}/> :
      impact.isError || (!preview && !impact.isPending) ? <>
        <Text accessibilityRole="alert" style={{color:theme.textPrimary}}>{impact.error?proposalErrorMessage(impact.error):'Chưa tải được lịch.'}</Text>
        <ProposalButton secondary label="Thử lại" disabled={impact.isFetching} onPress={()=>void impact.refetch()}/>
      </> : !preview ? <Text style={{color:theme.textPrimary}}>Đang kiểm tra lịch…</Text> :
        blocker ? <View style={ui.row}>
          <Text accessibilityRole="alert" style={{flex:1,color:theme.textPrimary}}>{problem+' · '+moment.utc(blocker.date).format('DD/MM')+(blocker.time?', '+blocker.time:'')}</Text>
          <ProposalButton secondary label="Xem ngày" onPress={()=>{
            if (blocker.date<model.start || blocker.date>model.last) router.push(('/personalize?focusDate='+blocker.date) as never);
            else {setFocus({date:blocker.date});scroll.current?.scrollTo?.({y:0,animated:false});}
          }}/>
        </View> : null)}
    {program && !blocked && <Text style={{color:theme.textSecondary,textAlign:'center'}}>Bạn chọn ngày bắt đầu khi áp dụng.</Text>}
    {!!blocked && <Text accessibilityRole="alert" style={{color:theme.textPrimary}}>{blocked}</Text>}
    <View style={ui.row}>
      <View style={{flex:2}}><ProposalButton testID="proposal-reject" label="Từ chối" secondary disabled={disabled} onPress={()=>openConfirmation('REJECT')}/></View>
      <View style={{flex:3}}><ProposalButton testID="proposal-accept" label={program ? 'Nhận vào kho' : 'Nhận '+count+' buổi'} disabled={unavailable || disabled}
        onPress={()=>program ? submitDecision('ACCEPT') : openConfirmation('ACCEPT')}/></View>
    </View>
  </> : program && proposal.status==='ACCEPTED' && !proposal.applied ? <View style={{gap:8}}>
    <Text accessibilityRole="alert" style={{color:plannerColors.success,fontWeight:'700',textAlign:'center'}}>Đã lưu vào Kho giáo án</Text>
    <View style={ui.row}>
      <View style={{flex:2}}><ProposalButton secondary label="Để sau" onPress={()=>router.replace('/personalize' as never)}/></View>
      <View style={{flex:3}}><ProposalButton testID="program-apply-now" label="Áp dụng ngay"
        onPress={()=>router.push(('/planner-library?applyProposal='+encodeURIComponent(proposalId)) as never)}/></View>
    </View>
  </View> : proposal.status==='ACCEPTED' ? <ProposalButton testID="proposal-open-calendar" icon="calendar"
    label={firstDay?'Xem tuần đầu tiên':'Về Cá nhân hóa'}
    onPress={()=>router.push((firstDay?'/personalize?focusDate='+firstDay:'/personalize') as never)}/> : null;
  return <ProposalFrame testID="student-schedule-proposal-detail" scroll={scroll} back="/personalize" footer={footer}
    title={visible ? proposal.sourcePlanName?.trim() || 'Chưa có tên kế hoạch' : 'Đề xuất lịch'}
    coach person={visible ? proposal.trainerDisplayName?.trim() || 'Chưa có tên huấn luyện viên' : undefined}
    status={visible && <ProposalSummary proposal={proposal} coach
      status={proposal.supersededByProposalId?'Đề xuất đã được cập nhật':proposalStatusLabels[proposal.status]}/>}
    zone={visible && proposal.timezone!==user?.timezone ? formatTimezoneDisplay(user?.timezone ? zone : proposal.timezone) : undefined}
    model={visible ? model : undefined}>
    {query.isPending ? <WorkoutState busy title="Đang tải đề xuất" message="Vui lòng chờ trong giây lát." /> : null}
    {query.isError ? <WorkoutState testID="proposal-detail-error" title="Không thể xem đề xuất" message={proposalErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {permissionLost ? <WorkoutState testID="proposal-permission-lost" title="Không còn quyền xem đề xuất" message="Đề xuất không còn khả dụng. Hãy quay lại danh sách để tải dữ liệu mới." /> : null}
    {visible && <>
      {proposal.supersededByProposalId && proposal.supersededByProposalId !== proposal.proposalId &&
        (proposal.latestProposalStatus === 'WITHDRAWN' ?
          <View style={[ui.card,{backgroundColor:theme.surface,borderColor:theme.border}]}><Text style={{color:theme.textPrimary}}>Bản mới nhất đã được HLV rút.</Text></View> :
          <ProposalButton secondary label="Xem đề xuất mới" onPress={() => router.replace(('/workout-schedule-proposals/' + proposal.supersededByProposalId) as never)} />)}
      {stale && <Text accessibilityRole="alert" style={[ui.name,{color:theme.textPrimary}]}>Lịch đã thay đổi</Text>}
      {!!decisionError && !stale && !confirmation && <WorkoutState testID="proposal-decision-error" title="Chưa thể xử lý đề xuất" message={decisionError}/>}
      {!program && proposal.status==='ACCEPTED' && !!savedId && <Pressable testID="proposal-open-copy" accessibilityRole="button"
        style={[ui.row,{backgroundColor:colors.success[100],minHeight:48,padding:12,borderRadius:15}]}
        onPress={()=>router.push(('/planner-library?savedTemplateId='+encodeURIComponent(savedId)) as never)}>
        <Text style={{fontSize:18}}>📁</Text>
        <Text style={{color:plannerColors.success,fontWeight:'700',flex:1}}>Đã lưu lịch cũ vào Kho giáo án</Text>
        <AppIcon name="chevron" size={16} color={plannerColors.success}/>
      </Pressable>}
      <ProposalSessions key={proposalId+proposal.status} proposal={proposal} display={display} model={model}
        student preview={proposal.status==='ACCEPTED'?acceptedPreview:stale || blocked?undefined:named} focus={focus}/>
      {(proposal.status!=='ACCEPTED' || !!proposal.decisionNote) && <ProposalNotes proposal={proposal}/>}
      {accepting && named && <ProposalAcceptanceSheet preview={named} save={save} cancel={cancel}
        toggle={()=>{setChoice({token:named.previewToken,save:!save});setDecisionError(null);}}
        uncertain={!!retryCommand} confirm={sendDecision} busy={mutation.isPending} disabled={disabled || unavailable}
        error={blocked || decisionError} retry={!!decisionError}/>}
      {confirmation==='REJECT' && pending && <ConfirmationSheet testID="proposal-confirmation" cancelID="proposal-cancel"
        title="Từ chối đề xuất?" message="Lịch hiện tại của bạn sẽ được giữ nguyên."
        cancel={cancel} errorID="proposal-decision-error" error={decisionError}
        action={{testID:'proposal-confirm-decision',label:retryCommand && decisionError?'Thử lại':'Xác nhận từ chối',
          danger:true,busy:mutation.isPending,disabled,onPress:sendDecision}}/>}
    </>}
  </ProposalFrame>;
}
