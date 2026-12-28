import { View, Text } from '@/design-system/surfaces';
import { formatTimezoneDisplay } from '../shared/timezoneUtils';
import { ProposalSummary, ProposalSessions, ProposalNotes } from '../workout-schedule-proposals/ProposalSummary';
import {calendarModel} from './proposalCalendarModel';
import {ProposalFrame, ProposalButton, ConfirmationSheet, ui} from './ProposalUi';
import {proposalSessionDisplay} from './proposalSessionDisplay';
import {takeProposalReceipt} from './proposalReceipt';
import {useDiaryScope} from '../daily-diary/useDiaryScope';
import { invalidatePlanner } from '@/features/shared/useCoachingRefresh';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { WorkoutState } from '@/features/workout-plan/components/WorkoutUi';
import { createCommandKey } from '@/services/coachingApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { ApiError } from '@/types/auth';
import type { WithdrawWorkoutScheduleProposalRequest } from '@/types/workoutScheduleProposal';
import { proposalErrorMessage, trainerProposalStatusLabels } from './proposalPresentation';
import { useTrainerWorkoutScheduleProposalDetail, workoutScheduleProposalQueryKeys } from './workoutScheduleProposalQueries';

export function TrainerScheduleProposalDetailScreen({ relationshipId, proposalId }: { relationshipId: string; proposalId: string }) {
  const { activeCapability, user } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const sharingQuery = useSharingSummary(relationshipId);
  const relationship = relationshipQuery.data?.relationship;
  const studentId = relationship?.studentId ?? '';
  const trainerId = user?.id ?? '';
  const permission = sharingQuery.data?.items.find((item) => item.dataScope === 'WORKOUT_PLAN');
  const canView = activeCapability === 'TRAINER' && relationship?.trainerId === trainerId && relationship.status === 'ACTIVE'
    && permission?.state === 'ALLOWED' && ['VIEW', 'CONTRIBUTE', 'MANAGE'].includes(permission.accessLevel ?? '');
  const canWithdraw = canView && ['CONTRIBUTE', 'MANAGE'].includes(permission?.accessLevel ?? '');
  const [concealed, setConcealed] = useState(false);
  const query = useTrainerWorkoutScheduleProposalDetail(trainerId, studentId, proposalId, canView && !concealed);
  const proposal = query.data?.proposalId === proposalId && query.data.studentId === studentId && query.data.trainerId === trainerId ? query.data : null;
  const live = useDiaryScope(JSON.stringify([trainerId,studentId,relationshipId,proposalId]),canView);
  const display = React.useMemo(()=>proposalSessionDisplay(proposal?.items ?? [],user?.timezone),[proposal,user?.timezone]);
  const [sent,setSent] = useState('');
  useEffect(()=>{
    let active=true;
    queueMicrotask(()=>{
      if(active && takeProposalReceipt(client,trainerId,relationshipId,proposalId)) setSent(proposalId);
    });
    return ()=>{active=false;};
  },[client,trainerId,relationshipId,proposalId]);
  const [reviewed, setReviewed] = useState<number>();
  const confirming = reviewed !== undefined && reviewed === proposal?.proposalVersion;
  const [error, setError] = useState<string | null>(null);
  const [retryBody, setRetryBody] = useState<WithdrawWorkoutScheduleProposalRequest | null>(null);
  const submitting = useRef(false);
  const denied = query.error instanceof ApiError && [403, 404].includes(query.error.status);

  useEffect(() => {
    let active = true;
    if (denied) queueMicrotask(() => { if (active) setConcealed(true); });
    if (studentId && (!canView || denied || concealed)) client.removeQueries({ queryKey: workoutScheduleProposalQueryKeys.trainer(trainerId, studentId) });
    return () => { active = false; };
  }, [canView, client, concealed, denied, studentId, trainerId]);

  const refresh = async () => {
    void invalidatePlanner(client);
    await client.invalidateQueries({ queryKey: workoutScheduleProposalQueryKeys.trainer(trainerId, studentId) });
  };
  const mutation = useMutation({
    mutationFn: (body: WithdrawWorkoutScheduleProposalRequest) => workoutScheduleProposalApi.withdraw(proposalId, body),
    onSuccess: async (result) => {
      if (!live()) return;
      setReviewed(undefined); setRetryBody(null); setError(null);
      client.setQueryData(workoutScheduleProposalQueryKeys.trainerDetail(trainerId, studentId, proposalId), result.proposal);
      await refresh();
      AccessibilityInfo.announceForAccessibility('Đã rút đề xuất lịch tập.');
    },
    onError: async (cause) => {
      if (!live()) return;
      const status = cause instanceof ApiError ? cause.status : undefined;
      setError(proposalErrorMessage(cause));
      if (status === 409 || status === 403 || status === 404) {
        setRetryBody(null); setReviewed(undefined);
        if (status === 403 || status === 404) setConcealed(true);
        await refresh();
      } else if (status !== 0 && (status !== undefined && status < 500)) setRetryBody(null);
    },
    onSettled: () => { submitting.current = false; },
  });
  const withdraw = () => {
    if (!live() || !proposal || proposal.supersededByProposalId || proposal.status !== 'PENDING' || !canWithdraw || !confirming || submitting.current || mutation.isPending || query.isFetching) return;
    const body = retryBody?.expectedProposalVersion===proposal.proposalVersion ? retryBody : { expectedProposalVersion: proposal.proposalVersion, commandKey: createCommandKey() };
    submitting.current = true;
    setRetryBody(body); setError(null);
    mutation.mutate(body);
  };

  if (activeCapability !== 'TRAINER') return <WorkoutState title="Chỉ dành cho huấn luyện viên" message="Hãy chuyển sang hồ sơ huấn luyện viên." />;
  if (relationshipQuery.isPending || sharingQuery.isPending) return <WorkoutState busy title="Đang kiểm tra quyền" message="Vui lòng chờ." />;
  if (!canView || relationshipQuery.isError || sharingQuery.isError) return <WorkoutState title="Không thể xem đề xuất" message="Quan hệ hoặc quyền xem kế hoạch không còn hiệu lực." />;

  const pending = proposal?.status==='PENDING' && !proposal.supersededByProposalId;
  const visible=proposal && !query.isError && !concealed;
  const model=calendarModel(display.ordered,proposal?.startDate,proposal?.endExclusive);
  const footer=visible && pending && canWithdraw ? <View style={ui.row}>
    <View style={{flex:2}}><ProposalButton testID="trainer-proposal-withdraw" label="Rút đề xuất" subtle
      disabled={mutation.isPending} onPress={()=>{setReviewed(proposal.proposalVersion);setError(null);}}/></View>
    <View style={{flex:3}}><ProposalButton icon="edit" label="Chỉnh sửa" disabled={mutation.isPending || !!retryBody}
      onPress={()=>router.replace(('/coaching/'+relationshipId+'/schedule-proposals/new?revise='+proposalId) as never)}/></View>
  </View> : null;
  return <ProposalFrame testID="trainer-schedule-proposal-detail" back={'/coaching/'+relationshipId+'/schedule-proposals'} footer={footer}
    person={visible ? relationship?.counterparty?.displayName?.trim() || 'Học viên' : undefined}
    title={visible ? proposal.sourcePlanName?.trim() || 'Chưa có tên kế hoạch' : 'Đề xuất lịch'}
    status={visible && <ProposalSummary proposal={proposal} coach={false} receipt={pending && sent===proposalId}
      status={proposal.supersededByProposalId?'Đề xuất đã được cập nhật':trainerProposalStatusLabels[proposal.status]}/>}
    zone={visible && proposal.timezone!==user?.timezone ? formatTimezoneDisplay(proposal.timezone) : undefined}
    model={visible ? model : undefined}>
    {query.isPending ? <WorkoutState busy title="Đang tải đề xuất" message="Vui lòng chờ." /> : null}
    {query.isError || concealed ? <WorkoutState testID="trainer-proposal-detail-error" title="Không thể xem đề xuất" message={proposalErrorMessage(query.error)} onRetry={denied || concealed ? undefined : () => query.refetch()} /> : null}
    {visible && <>
      {proposal.supersededByProposalId && proposal.supersededByProposalId !== proposal.proposalId &&
        (proposal.latestProposalStatus === 'WITHDRAWN' ?
          <View style={[ui.card,{backgroundColor:theme.surface,borderColor:theme.border}]}><Text style={{color:theme.textPrimary}}>Bản mới nhất đã được HLV rút.</Text></View> :
          <ProposalButton secondary label="Xem đề xuất mới" onPress={() => router.replace(('/coaching/' + relationshipId + '/schedule-proposals/' + proposal.supersededByProposalId) as never)} />)}
      {error && !confirming && <WorkoutState testID="trainer-proposal-withdraw-error" title="Chưa thể rút đề xuất" message={error}/>}
      <ProposalSessions key={proposalId} proposal={proposal} display={display} sharing={sharingQuery.data} model={model}/>
      <ProposalNotes proposal={proposal}/>
      {pending && !canWithdraw && <WorkoutState title="Chỉ được xem" message="Cần quyền Đóng góp hiện hành để rút đề xuất."/>}
      {confirming && pending && canWithdraw && <ConfirmationSheet title="Rút đề xuất?"
        message="Học viên sẽ không thể nhận lịch này nữa." error={error} errorID="trainer-proposal-withdraw-error"
        cancel={()=>{if(!submitting.current) setReviewed(undefined);}}
        action={{testID:'trainer-proposal-confirm-withdraw',label:retryBody && error?'Thử lại':'Rút đề xuất',danger:true,
          busy:mutation.isPending,disabled:mutation.isPending || query.isFetching,onPress:withdraw}}/>}
    </>}
  </ProposalFrame>;
}
