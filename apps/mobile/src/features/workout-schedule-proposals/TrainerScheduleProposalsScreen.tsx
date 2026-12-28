import { ScrollView, Text, View, Pressable } from '@/design-system/surfaces';
import { TrainerProposalHistory } from './TrainerProposalHistory';
import { ProposalDate } from '../workout-schedule-proposals/ProposalDate';
import { AppIcon } from '@/design-system/components/AppIcon';
import { TrainerWorkoutScheduleScreen } from '../workout-schedule/TrainerWorkoutScheduleScreen';
import { TrainerChangeProposalRows } from '../workout-schedule-change-proposals/TrainerChangeProposalRows';
import { CoachHeading, coachFrame } from '@/features/coaching/CoachHeading';
import React, { useEffect, useMemo, useState } from 'react';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import { proposalSessionDisplay } from './proposalSessionDisplay';
import { formatTimezoneDisplay } from '../shared/timezoneUtils';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { WorkoutButton, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { ApiError } from '@/types/auth';
import type { WorkoutScheduleProposalStatus } from '@/types/workoutScheduleProposal';
import { proposalErrorMessage, trainerProposalStatusLabels } from './proposalPresentation';
import { useTrainerWorkoutScheduleProposals, workoutScheduleProposalQueryKeys } from './workoutScheduleProposalQueries';

const filters: { label: string; status?: WorkoutScheduleProposalStatus }[] = [
  { label: 'Chờ phản hồi', status: 'PENDING' },
  { label: 'Đã xác nhận', status: 'ACCEPTED' },
  { label: 'Lịch sử' },
];

export function TrainerScheduleProposalsScreen({ relationshipId, date }: { relationshipId: string; date?: string }) {
  const { activeCapability, user } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const [status, setStatus] = useState<WorkoutScheduleProposalStatus | undefined>('PENDING');
  const [permissionLost, setPermissionLost] = useState(false);
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const sharingQuery = useSharingSummary(relationshipId);
  const relationship = relationshipQuery.data?.relationship;
  const studentId = relationship?.studentId ?? '';
  const trainerId = user?.id ?? '';
  const permission = sharingQuery.data?.items.find((item) => item.dataScope === 'WORKOUT_PLAN');
  const canView = activeCapability === 'TRAINER' && relationship?.trainerId === trainerId && relationship.status === 'ACTIVE'
    && permission?.state === 'ALLOWED' && ['VIEW', 'CONTRIBUTE', 'MANAGE'].includes(permission.accessLevel ?? '');
  const canCreate = canView && ['CONTRIBUTE', 'MANAGE'].includes(permission?.accessLevel ?? '');
  const query = useTrainerWorkoutScheduleProposals(trainerId, studentId, status, status === 'PENDING' && canView && !permissionLost);
  const items = useMemo(() => Array.from(new Map(query.data?.pages.flatMap(page => page.items).map(row => [row.proposalId,row])).values()).filter(row =>
    row.studentId === studentId && row.trainerId === trainerId &&
    row.status === status),
    [query.data, status, studentId, trainerId]);
  const denied = query.error instanceof ApiError && [403, 404].includes(query.error.status);

  useEffect(() => {
    let active = true;
    if (denied) queueMicrotask(() => { if (active) setPermissionLost(true); });
    if (studentId && (!canView || denied)) client.removeQueries({ queryKey: workoutScheduleProposalQueryKeys.trainer(trainerId, studentId) });
    return () => { active = false; };
  }, [canView, client, denied, studentId, trainerId]);

  if (activeCapability !== 'TRAINER') return <WorkoutState title="Chỉ dành cho huấn luyện viên" message="Hãy chuyển sang hồ sơ huấn luyện viên." />;
  if (relationshipQuery.isPending || sharingQuery.isPending) return <WorkoutState busy title="Đang kiểm tra quyền" message="Vui lòng chờ." />;
  if (relationshipQuery.isError || sharingQuery.isError || !canView || permissionLost || denied) return <WorkoutState title="Không thể xem đề xuất" message="Quan hệ hoặc quyền xem kế hoạch không còn hiệu lực." onRetry={() => { relationshipQuery.refetch(); sharingQuery.refetch(); }} />;

  return <ScrollView testID="trainer-schedule-proposals" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={[styles.content, coachFrame]}>
    <CoachHeading title="Đề xuất lịch tập" back={'/coaching/' + relationshipId}
      action={canCreate ? <Pressable testID="open-create-proposal" accessibilityLabel="Tạo đề xuất lịch tập" accessibilityRole="button"
        onPress={() => router.push(('/coaching/' + relationshipId + '/schedule-proposals/new' + (date ? '?date=' + encodeURIComponent(date) : '')) as never)}
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{fontSize: 26, color: theme.primary}}>＋</Text></Pressable> : null} />
    <View style={{flexDirection: 'row', gap: 10, alignItems: 'center'}}>
      <ChatAvatar name={relationship.counterparty.displayName || 'Học viên'} canCoach={false} />
      <Text style={[styles.label, {flex: 1, color: theme.textPrimary}]}>{relationship.counterparty.displayName || 'Học viên'}</Text>
    </View>
    <View style={{flexDirection: 'row', gap: 4}}>
      {filters.map(filter => <Pressable key={filter.label} accessibilityLabel={filter.label} accessibilityRole="tab" accessibilityState={{selected: status === filter.status}}
        style={{ flex: 1, minHeight: 44, justifyContent: 'center', borderBottomWidth: 2, borderColor: status === filter.status ? theme.primary : 'transparent' }}
        onPress={() => setStatus(filter.status)}>
        <Text style={{textAlign: 'center', color: status === filter.status ? theme.primary : theme.textSecondary}}>{filter.label}</Text>
      </Pressable>)}
    </View>
    {status === 'ACCEPTED' ? <TrainerWorkoutScheduleScreen relationshipId={relationshipId} embedded pickChange /> :
      !status ? <TrainerProposalHistory trainer={trainerId} student={studentId} relationshipId={relationshipId}
        zone={user?.timezone || 'Asia/Ho_Chi_Minh'} /> : <>
    <TrainerChangeProposalRows relationshipId={relationshipId} status={status}
      empty={query.isSuccess && !query.hasNextPage && !items.length} />
    {query.isPending ? <WorkoutState busy title="Đang tải đề xuất" message="Vui lòng chờ." /> : null}
    {query.isError ? <WorkoutState testID="trainer-proposals-error" title="Không thể tải đề xuất" message={proposalErrorMessage(query.error)} onRetry={denied ? undefined : () => query.refetch()} /> : null}

    {!query.isError ? items.map((proposal) => {
      const display = proposalSessionDisplay(proposal.items);
      return <Pressable key={proposal.proposalId} testID={`trainer-proposal-${proposal.proposalId}`} accessibilityRole="button" onPress={() => router.push(`/coaching/${relationshipId}/schedule-proposals/${proposal.proposalId}` as never)}
      style={({pressed}) => ({borderRadius: 16, padding: 16, backgroundColor: pressed ? theme.surfaceSubtle : theme.surface, flexDirection: 'row', alignItems: 'center', gap: 8})}>
      <ProposalDate start={display.first?.localDate} />
      <View style={{flex: 1, gap: 5}}>
      <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>{proposal.sourcePlanName?.trim() || 'Chưa có tên kế hoạch'}</Text>
      <Text style={[styles.label, { color: theme.textPrimary }]}>{proposal.supersededByProposalId ? 'Đã cập nhật' : proposal.status === 'PENDING' ? 'Chờ phản hồi' : proposal.libraryProgram && proposal.status==='ACCEPTED' ? (proposal.applied ? 'Đã áp dụng' : 'Đã nhận giáo án') : trainerProposalStatusLabels[proposal.status]}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{proposal.items.length} buổi</Text>
      <Text style={{color:theme.textSecondary}}>{display.range}</Text>
          {proposal.timezone && user?.timezone !== proposal.timezone && <Text style={{color:theme.textSecondary}}>{formatTimezoneDisplay(proposal.timezone)}</Text>}
      </View><AppIcon name="chevron" color={theme.textSecondary} />
    </Pressable>; }) : null}
    {query.hasNextPage ? <WorkoutButton label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm'} secondary busy={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} /> : null}
    </>}
  </ScrollView>;
}
