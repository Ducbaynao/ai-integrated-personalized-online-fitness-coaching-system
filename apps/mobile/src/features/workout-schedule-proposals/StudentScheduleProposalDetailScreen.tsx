import { useProposalAcceptance } from '@/features/workout-schedule-proposals/useProposalAcceptance';
import { GymStarSheet } from '../daily-diary/components/GymStarSheet';
import { formatTimezoneDisplay } from '../shared/timezoneUtils';
import { ProposalSummary, ProposalSessions } from '../workout-schedule-proposals/ProposalSummary';
import { CoachHeading, coachFrame } from '@/features/coaching/CoachHeading';
import { invalidatePlanner } from '@/features/shared/useCoachingRefresh';
import { sessionTime } from '../shared/sessionTime';
import React, { useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, Text, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { createCommandKey } from '@/services/coachingApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { workoutScheduleQueryKeys } from '@/features/workout-schedule/workoutScheduleQueries';
import { WorkoutButton, WorkoutCard, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { ApiError } from '@/types/auth';
import type { DecideWorkoutScheduleProposalRequest, WorkoutScheduleDecision } from '@/types/workoutScheduleProposal';
import { proposalErrorMessage, proposalStatusLabels } from './proposalPresentation';
import { useWorkoutScheduleProposalDetail, workoutScheduleProposalQueryKeys } from './workoutScheduleProposalQueries';

type Command = { proposalId: string; body: DecideWorkoutScheduleProposalRequest };

export function StudentScheduleProposalDetailScreen({ proposalId }: { proposalId: string }) {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const studentId = user?.id ?? '';
  const allowed = activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);
  const query = useWorkoutScheduleProposalDetail(studentId, proposalId, allowed);
  const proposal = query.data;
  const blocked = useProposalAcceptance(allowed ? studentId : '', proposal);
  const [decisionToReview, setConfirmation] = useState<WorkoutScheduleDecision | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [retryCommand, setRetryCommand] = useState<Command | null>(null);
  const [refreshingConflict, setRefreshingConflict] = useState(false);
  const [permissionLost, setPermissionLost] = useState(false);
  const submitting = useRef(false);
  const [reviewed, setReviewed] = useState('');
  const revision = JSON.stringify([proposalId, proposal?.proposalVersion, proposal?.status]);
  const confirmation = revision === reviewed ? decisionToReview : null;

  const refresh = async () => {
    await Promise.all([
      invalidatePlanner(client),
      client.invalidateQueries({ queryKey: workoutScheduleProposalQueryKeys.student(studentId) }),
      client.invalidateQueries({ queryKey: workoutScheduleQueryKeys.student(studentId) }),
    ]);
  };

  const mutation = useMutation({
    mutationFn: (command: Command) => workoutScheduleProposalApi.decide(command.proposalId, command.body),
    onSuccess: async (result, command) => {
      setRetryCommand(null);
      setConfirmation(null);
      setDecisionError(null);
      client.setQueryData(workoutScheduleProposalQueryKeys.detail(studentId, command.proposalId), result.proposal);
      await refresh();
      AccessibilityInfo.announceForAccessibility(command.body.decision === 'ACCEPT'
        ? 'Đã chấp nhận toàn bộ đề xuất và tạo lịch tập.' : 'Đã từ chối đề xuất lịch tập.');
    },
    onError: async (error) => {
      const status = error instanceof ApiError ? error.status : undefined;
      setDecisionError(proposalErrorMessage(error));
      if (status === 409 || status === 403 || status === 404) {
        setRetryCommand(null);
        setConfirmation(null);
        if (status === 403 || status === 404) setPermissionLost(true);
        setRefreshingConflict(true);
        try { await refresh(); }
        finally { setRefreshingConflict(false); }
      } else if (status !== 0 && (status === undefined || status < 500)) {
        setRetryCommand(null);
      }
    },
    onSettled: () => { submitting.current = false; },
  });

  const openConfirmation = (decision: WorkoutScheduleDecision) => {
    if (decision === 'ACCEPT' && blocked) return;
    if (proposal?.status !== 'PENDING' || submitting.current || query.isFetching || refreshingConflict || permissionLost) return;
    setReviewed(revision);
    setConfirmation(decision);
    setRetryCommand(null);
    setDecisionError(null);
  };
  const sendDecision = () => {
    if (!proposal || proposal.status !== 'PENDING' || !confirmation || (confirmation === 'ACCEPT' && !!blocked) || submitting.current || mutation.isPending
      || query.isFetching || query.isError || refreshingConflict || permissionLost) return;
    const command = retryCommand?.proposalId === proposalId && retryCommand.body.decision === confirmation
      ? retryCommand
      : { proposalId, body: { expectedProposalVersion: proposal.proposalVersion, decision: confirmation, commandKey: createCommandKey() } };
    submitting.current = true;
    setRetryCommand(command);
    setDecisionError(null);
    mutation.mutate(command);
  };

  if (!allowed) return <WorkoutState title="Chỉ dành cho Học viên" message="Hãy chuyển sang hồ sơ Học viên để xem đề xuất." />;

  return <ScrollView testID="student-schedule-proposal-detail" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={[styles.content, coachFrame]}>
    <CoachHeading title="Chi tiết đề xuất" back="/personalize" />
    {query.isPending ? <WorkoutState busy title="Đang tải đề xuất" message="Vui lòng chờ trong giây lát." /> : null}
    {query.isError ? <WorkoutState testID="proposal-detail-error" title="Không thể xem đề xuất" message={proposalErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {permissionLost ? <WorkoutState testID="proposal-permission-lost" title="Không còn quyền xem đề xuất" message="Đề xuất không còn khả dụng. Hãy quay lại danh sách để tải dữ liệu mới." /> : null}
    {proposal && !query.isError && !permissionLost ? <>
      <ProposalSummary proposal={proposal} coach={true} name={proposal.trainerDisplayName?.trim() || 'Chưa có tên huấn luyện viên'} status={proposal.supersededByProposalId ? 'Đề xuất đã được cập nhật' : proposalStatusLabels[proposal.status]} />
      {proposal.supersededByProposalId && proposal.supersededByProposalId !== proposal.proposalId &&
        (proposal.latestProposalStatus === 'WITHDRAWN' ?
          <Text style={{color:theme.textSecondary}}>Bản mới nhất đã được HLV rút.</Text> :
          <WorkoutButton secondary label="Xem đề xuất mới" onPress={() => router.replace(('/workout-schedule-proposals/' + proposal.supersededByProposalId) as never)} />)}
      {proposal.timezone !== user?.timezone && <Text style={{color:theme.textSecondary}}>
        {formatTimezoneDisplay(proposal.timezone)}
      </Text>}
      <ProposalSessions proposal={proposal} />
      {proposal.status === 'PENDING' ? <WorkoutCard>
        {blocked ? <Text accessibilityRole="alert" style={{color:theme.textSecondary}}>{blocked}</Text> : null}
        <View style={styles.row}>
          <WorkoutButton testID="proposal-accept" label="Chấp nhận đề xuất" disabled={!!blocked || mutation.isPending || query.isFetching || refreshingConflict} onPress={() => openConfirmation('ACCEPT')} />
          <WorkoutButton testID="proposal-reject" label="Từ chối đề xuất" secondary disabled={mutation.isPending || query.isFetching || refreshingConflict} onPress={() => openConfirmation('REJECT')} />
        </View>
      </WorkoutCard> : null}
      {confirmation && proposal.status === 'PENDING' ? <GymStarSheet title={confirmation === 'REJECT' ? 'Từ chối đề xuất?' : 'Đồng ý lịch tập?'}
        onClose={() => {if (!mutation.isPending) {setConfirmation(null); setRetryCommand(null); setDecisionError('');}}}>
        <View testID="proposal-confirmation" style={{gap: 12}}>
        <Text style={[styles.label, {color:theme.textPrimary}]}>{proposal.sourcePlanName || 'Giáo án'} · {proposal.items.length} buổi</Text>
        {confirmation === 'REJECT' ? <Text>Không thêm buổi tập nào vào lịch.</Text> :
          <Text>Nếu trùng lịch, không buổi nào được tạo.</Text>}
        {proposal.items.length > 1 && <WorkoutButton secondary label={expanded ? 'Thu gọn' : 'Xem danh sách buổi tập'}
          onPress={() => setExpanded(value => !value)} />}
        {(expanded || proposal.items.length === 1) && proposal.items.map(item =>
          <Text key={item.clientItemId}>{sessionTime(item.localStart.slice(0,16) + item.startUtcOffset, item.localEnd.slice(0,16) + item.endUtcOffset)}</Text>)}
        {decisionError && <Text accessibilityRole="alert">{decisionError}</Text>}
        {confirmation === 'ACCEPT' && blocked ? <Text accessibilityRole="alert" style={{color:theme.textSecondary}}>{blocked}</Text> : null}
        <View style={styles.row}>
          <WorkoutButton label="Quay lại" secondary disabled={mutation.isPending} onPress={() => { setConfirmation(null); setRetryCommand(null); setDecisionError(null); }} />
            <WorkoutButton testID="proposal-confirm-decision" label={confirmation === 'ACCEPT' ? 'Đồng ý' : 'Từ chối'}
            danger={confirmation === 'REJECT'} busy={mutation.isPending} disabled={(confirmation === 'ACCEPT' && !!blocked) || mutation.isPending || query.isFetching} onPress={sendDecision} />
        </View>
              </View>
      </GymStarSheet> : null}
      {proposal.status === 'ACCEPTED' ? <WorkoutButton testID="proposal-open-calendar" label="Về Cá nhân hóa" onPress={() => router.push('/personalize' as never)} /> : null}
    </> : null}
    {decisionError ? <WorkoutState testID="proposal-decision-error" title="Chưa thể xử lý đề xuất" message={decisionError}
      onRetry={retryCommand && confirmation ? sendDecision : undefined} /> : null}
  </ScrollView>;
}
