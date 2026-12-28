import { ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import { useProposalAcceptance } from '@/features/workout-schedule-proposals/useProposalAcceptance';
import { GymStarSheet } from '../daily-diary/components/GymStarSheet';
import { ProposalSummary } from '../workout-schedule-proposals/ProposalSummary';
import { CoachHeading, coachFrame } from '../coaching/CoachHeading';
import { localRange, scheduleSummary } from '@/features/workout-schedule/scheduleSummary';
import { invalidatePlanner } from '@/features/shared/useCoachingRefresh';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { createCommandKey } from '@/services/coachingApi';
import { workoutScheduleChangeProposalApi } from '@/services/workoutScheduleChangeProposalApi';
import { WorkoutButton, WorkoutCard, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { formatTimezoneDisplay } from '@/features/shared/timezoneUtils';
import { workoutScheduleQueryKeys } from '@/features/workout-schedule/workoutScheduleQueries';
import { ApiError } from '@/types/auth';
import type { PlannedWorkoutChangeResult } from '@/types/workoutSchedule';
import type { DecideWorkoutScheduleChangeProposalRequest, WorkoutScheduleChangeProposalDecision } from '@/types/workoutScheduleChangeProposal';
import { changeProposalErrorMessage, changeTypeLabels, studentChangeProposalStatusLabels } from './changeProposalPresentation';
import { useStudentWorkoutScheduleChangeProposalDetail, workoutScheduleChangeProposalQueryKeys } from './workoutScheduleChangeProposalQueries';

type Command = { studentId: string; proposalId: string; body: DecideWorkoutScheduleChangeProposalRequest };

export function StudentChangeProposalDetailScreen({ proposalId }: { proposalId: string }) {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const studentId = user?.id ?? '';
  const allowed = activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);
  const [permissionLost, setPermissionLost] = useState(false);
  const query = useStudentWorkoutScheduleChangeProposalDetail(studentId, proposalId, allowed && !permissionLost);
  const proposal = query.data?.studentId === studentId ? query.data : null;
  const blocked = useProposalAcceptance(allowed ? studentId : '', proposal);
  const denied = query.error instanceof ApiError && [403, 404].includes(query.error.status);
  const [confirmation, setConfirmation] = useState<WorkoutScheduleChangeProposalDecision | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [retryCommand, setRetryCommand] = useState<Command | null>(null);
  const [needsReview, setNeedsReview] = useState(false);
  const [reasonRequired, setReasonRequired] = useState(false);
  const [error, setError] = useState('');
  const [appliedChange, setAppliedChange] = useState<PlannedWorkoutChangeResult | null>(null);
  const submitting = useRef(false);

  useEffect(() => {
    if (!allowed || denied) queueMicrotask(() => {
      client.removeQueries({ queryKey: workoutScheduleChangeProposalQueryKeys.student(studentId) });
      if (denied) setPermissionLost(true);
    });
  }, [allowed, client, denied, studentId]);

  useEffect(() => () => {
    client.removeQueries({ queryKey: workoutScheduleChangeProposalQueryKeys.student(studentId) });
  }, [client, studentId]);

  const refresh = async () => {
    await Promise.all([
      invalidatePlanner(client),
      client.invalidateQueries({ queryKey: workoutScheduleChangeProposalQueryKeys.student(studentId) }),
      client.invalidateQueries({ queryKey: workoutScheduleQueryKeys.student(studentId) }),
    ]);
  };
  const mutation = useMutation({
    mutationFn: (command: Command) => workoutScheduleChangeProposalApi.decide(command.proposalId, command.body),
    onSuccess: async (result, command) => {
      setRetryCommand(null); setConfirmation(null); setError(''); setNeedsReview(false);
      setAppliedChange(result.appliedChange);
      client.setQueryData(workoutScheduleChangeProposalQueryKeys.studentDetail(command.studentId, command.proposalId), result.proposal);
      await refresh();
      AccessibilityInfo.announceForAccessibility(command.body.decision === 'ACCEPT'
        ? 'Đã chấp nhận đề xuất. Lịch tập đã được cập nhật.' : 'Đã từ chối đề xuất; lịch tập không thay đổi.');
    },
    onError: async (cause) => {
      const status = cause instanceof ApiError ? cause.status : undefined;
      setError(changeProposalErrorMessage(cause));
      if (status === 403 || status === 404) {
        setRetryCommand(null); setConfirmation(null); setPermissionLost(true);
        client.removeQueries({ queryKey: workoutScheduleChangeProposalQueryKeys.student(studentId) });
        client.removeQueries({ queryKey: workoutScheduleQueryKeys.student(studentId) });
      } else if (status === 409) {
        setRetryCommand(null); setConfirmation(null); setNeedsReview(true);
        await Promise.all([refresh(), query.refetch({cancelRefetch:false})]);
      } else if (status !== 0 && (status === undefined || status < 500)) setRetryCommand(null);
    },
    onSettled: () => { submitting.current = false; },
  });

  const openConfirmation = (decision: WorkoutScheduleChangeProposalDecision) => {
    if (decision === 'ACCEPT' && blocked) return;
    if (!proposal || proposal.status !== 'PENDING' || !allowed || permissionLost || needsReview
      || submitting.current || mutation.isPending || query.isFetching || query.isError) return;
    setReasonRequired(!!proposal && Date.parse(proposal.oldPlannedStartAt) <= Date.now());
    setConfirmation(decision); setRetryCommand(null); setError('');
  };
  const send = () => {
    if (!proposal || proposal.status !== 'PENDING' || !confirmation || (confirmation === 'ACCEPT' && !!blocked) || !allowed || permissionLost || needsReview
      || submitting.current || mutation.isPending || query.isFetching || query.isError) return;
    const reason = confirmation === 'ACCEPT' && proposal.changeType === 'CANCEL' ? decisionReason.trim() : '';
    if (confirmation === 'ACCEPT' && proposal.changeType === 'CANCEL'
      && new Date(proposal.oldPlannedStartAt).getTime() <= Date.now() && !reason) {
      setReasonRequired(true);
      setError('Buổi tập đã qua giờ bắt đầu. Hãy nhập lý do của bạn trước khi chấp nhận hủy.');
      return;
    }
    const body: DecideWorkoutScheduleChangeProposalRequest = retryCommand?.studentId === studentId
      && retryCommand.proposalId === proposalId && retryCommand.body.decision === confirmation
      && retryCommand.body.decisionReason === (reason || null)
      ? retryCommand.body : {
        expectedProposalVersion: proposal.proposalVersion, decision: confirmation,
        decisionReason: reason || null, commandKey: createCommandKey(),
      };
    submitting.current = true; setRetryCommand({ studentId, proposalId, body }); setError('');
    mutation.mutate({ studentId, proposalId, body });
  };

  if (!allowed) return <WorkoutState title="Chỉ dành cho Học viên" message="Hãy chuyển sang hồ sơ Học viên để xem đề xuất." />;
  if (permissionLost || denied) return <WorkoutState testID="student-change-detail-denied" title="Không thể xem đề xuất" message="Đề xuất không tồn tại hoặc bạn không còn quyền xem. Dữ liệu đã lưu được ẩn." />;

  return <ScrollView testID="student-change-proposal-detail" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={[styles.content, coachFrame]}>
    <CoachHeading title="Chi tiết đề xuất" back="/personalize" />
    {query.isPending ? <WorkoutState busy title="Đang tải đề xuất" message="Vui lòng chờ." /> : null}
    {query.isError && !denied ? <WorkoutState testID="student-change-detail-error" title="Không thể tải đề xuất" message={changeProposalErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {proposal && !query.isError ? <>
      <ProposalSummary proposal={proposal} coach={true} name={proposal.trainerDisplayName} status={changeTypeLabels[proposal.changeType] + ' · ' + studentChangeProposalStatusLabels[proposal.status]} />
      {proposal.status === 'PENDING' && !needsReview ? <WorkoutCard>
        {blocked ? <Text accessibilityRole="alert" style={{color:theme.textSecondary}}>{blocked}</Text> : null}
        <View style={styles.row}>
          {proposal.changeType !== 'RESCHEDULE' || proposal.destination ? <WorkoutButton testID="student-change-accept" label={proposal.changeType === 'CANCEL' ? 'Đồng ý hủy' : 'Đồng ý đổi lịch'} disabled={!!blocked || mutation.isPending || query.isFetching} onPress={() => openConfirmation('ACCEPT')} /> : null}
          <WorkoutButton testID="student-change-reject" label="Từ chối" secondary disabled={mutation.isPending || query.isFetching} onPress={() => openConfirmation('REJECT')} />
        </View>
      </WorkoutCard> : null}
      {confirmation && proposal.status === 'PENDING' && !needsReview ? <GymStarSheet title={confirmation === 'REJECT' ? 'Từ chối đề xuất?' : proposal.changeType === 'CANCEL' ? 'Đồng ý hủy buổi tập?' : 'Đồng ý đổi lịch?'}
        onClose={() => {if (!mutation.isPending) {setConfirmation(null); setRetryCommand(null); setError('');}}}>
        <View testID="student-change-confirmation" style={{gap: 12}}>
        <Text style={[styles.body, {color:theme.textPrimary}]}>{proposal.sourcePlanName || 'Buổi tập'}</Text>
        <Text style={[styles.body, {color:theme.textPrimary}]}>{scheduleSummary(proposal.oldPlannedStartAt, proposal.oldPlannedEndAt, proposal.oldTimezone).replace(' phút','\u00a0phút')}</Text>
        {confirmation === 'ACCEPT' && proposal.changeType === 'RESCHEDULE' && proposal.destination ? (
          <Text style={[styles.body, {color:theme.primary}]}>→ {proposal.destination.timezone === proposal.oldTimezone
            && proposal.oldLocalStart?.slice(0,10) === proposal.destination.localStart.slice(0,10)
            ? localRange(proposal.destination.localStart, proposal.destination.localEnd).replace(/^.*? · /,'')
            : localRange(proposal.destination.localStart, proposal.destination.localEnd)}
            {proposal.destination.timezone !== proposal.oldTimezone ? ' · ' + formatTimezoneDisplay(proposal.destination.timezone) : ''}
            {proposal.destination.startUtcOffset !== proposal.destination.endUtcOffset ? ' · UTC' + proposal.destination.startUtcOffset + ' → UTC' + proposal.destination.endUtcOffset : ''}
          </Text>
        ) : null}
        {confirmation === 'ACCEPT' && proposal.changeType === 'CANCEL' ? <>
          {proposal.appointmentId ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>Lịch hẹn liên kết vẫn được xác nhận.</Text> : null}
          {reasonRequired && <TextInput testID="student-change-decision-reason"  accessibilityLabel="Lý do của học viên khi chấp nhận hủy" placeholder="Nhập lý do nếu buổi đã qua giờ bắt đầu" multiline maxLength={1000}
            value={decisionReason} onChangeText={(value) => { setDecisionReason(value); setRetryCommand(null); setError(''); }} style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]} />}
        </> : null}
        {confirmation === 'REJECT' && <Text>Lịch hiện tại sẽ được giữ nguyên.</Text>}
        {!!error && <Text accessibilityRole="alert">{error}</Text>}
        {confirmation === 'ACCEPT' && blocked ? <Text accessibilityRole="alert" style={{color:theme.textSecondary}}>{blocked}</Text> : null}
        <View style={styles.row}>
          <WorkoutButton label="Quay lại" secondary disabled={mutation.isPending} onPress={() => { setConfirmation(null); setRetryCommand(null); setError(''); }} />
            <WorkoutButton testID="student-change-confirm-decision" label={error && retryCommand ? 'Thử lại' : confirmation === 'ACCEPT' ? (proposal.changeType === 'CANCEL' ? 'Xác nhận hủy' : 'Đồng ý đổi lịch') : 'Từ chối'} danger={confirmation === 'ACCEPT' && proposal.changeType === 'CANCEL'} busy={mutation.isPending} disabled={(confirmation === 'ACCEPT' && !!blocked) || mutation.isPending} onPress={send} />
        </View>
              </View>
      </GymStarSheet> : null}
      {appliedChange?.replacementOccurrenceId ? <WorkoutButton testID="student-change-open-replacement" label="Xem buổi tập thay thế" onPress={() => router.push(`/workouts/schedule/${appliedChange.replacementOccurrenceId}` as never)} /> : null}
      {proposal.status === 'ACCEPTED' && !appliedChange?.replacementOccurrenceId ? <WorkoutButton label="Xem lịch tập" onPress={() => router.push('/workouts/schedule' as never)} /> : null}
    </> : null}
    {needsReview && !query.isError ? <WorkoutState testID="student-change-review" title="Xem lại đề xuất" message={error} onRetry={async () => {
      if (query.isFetching) return;
      const latest = await query.refetch();
      if (latest.isSuccess) { setNeedsReview(false); setError(''); }
    }} /> : null}
    {error && !confirmation && !needsReview && !query.isError && !permissionLost ? <WorkoutState testID="student-change-decision-error" title="Chưa thể xử lý đề xuất" message={error} onRetry={retryCommand && confirmation && !needsReview ? send : undefined} /> : null}
  </ScrollView>;
}
