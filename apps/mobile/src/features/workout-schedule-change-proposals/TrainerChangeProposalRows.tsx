import { Text, Pressable, View } from '@/design-system/surfaces';
import { ProposalDate } from '../workout-schedule-proposals/ProposalDate';
import { AppIcon } from '@/design-system/components/AppIcon';
import { scheduleSummary } from '@/features/workout-schedule/scheduleSummary';
import React, { useEffect, useMemo } from 'react';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { WorkoutButton, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { ApiError } from '@/types/auth';
import type { WorkoutScheduleChangeProposalStatus } from '@/types/workoutScheduleChangeProposal';
import { changeProposalErrorMessage, changeProposalStatusLabels } from './changeProposalPresentation';
import { useTrainerWorkoutScheduleChangeProposals } from './workoutScheduleChangeProposalQueries';
import { useTrainerChangeProposalAuthority } from './useTrainerChangeProposalAuthority';

export function TrainerChangeProposalRows({ relationshipId, status, empty }: {
  empty?: boolean;
  relationshipId: string;
  status?: WorkoutScheduleChangeProposalStatus;
}) {
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const authority = useTrainerChangeProposalAuthority(relationshipId);
  const query = useTrainerWorkoutScheduleChangeProposals(authority.trainerId, authority.studentId, status, authority.canView);
  const denied = query.error instanceof ApiError && [403, 404].includes(query.error.status);
  const items = useMemo(() => Array.from(new Map(query.data?.pages.flatMap(page => page.items).map(row => [row.proposalId,row])).values()).filter(
    (item) => item.trainerId === authority.trainerId && item.studentId === authority.studentId &&
      (status ? item.status === status : item.status !== 'PENDING'),
  ), [authority.studentId, authority.trainerId, query.data, status]);

  useEffect(() => {
    if (denied) queueMicrotask(authority.deny);
  }, [authority.deny, denied]);

  if (authority.activeCapability !== 'TRAINER') return <WorkoutState title="Chỉ dành cho huấn luyện viên" message="Hãy chuyển sang hồ sơ huấn luyện viên." />;
  if (authority.relationshipQuery.isPending || authority.sharingQuery.isPending || authority.verifying)
    return <WorkoutState busy title="Đang kiểm tra quyền" message="Vui lòng chờ." />;
  if (!authority.canView || denied || authority.relationshipQuery.isError || authority.sharingQuery.isError)
    return <WorkoutState testID="change-proposals-denied" title="Không thể xem đề xuất" message="Quan hệ hoặc quyền xem kế hoạch không còn hiệu lực." onRetry={authority.retry} />;

  return <View style={{gap: 10}}>
    {empty && query.isSuccess && !items.length && !query.hasNextPage ?
      <WorkoutState testID="trainer-proposals-empty" title={status ? 'Chưa có đề xuất lịch mới' : 'Chưa có lịch sử đề xuất'} message="" /> : null}
    {query.isPending ? <WorkoutState busy title="Đang tải đề xuất" message="Vui lòng chờ." /> : null}
    {query.isError && !denied ? <WorkoutState testID="change-proposals-error" title="Không thể tải đề xuất" message={changeProposalErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {!query.isError ? items.map((proposal) => <Pressable key={proposal.proposalId} testID={`open-change-proposal-${proposal.proposalId}`} accessibilityRole="button" onPress={() => router.push(`/coaching/${relationshipId}/change-proposals/${proposal.proposalId}` as never)}
      style={({pressed}) => ({borderRadius: 16, padding: 16, backgroundColor: pressed ? theme.surfaceSubtle : theme.surface, flexDirection: 'row', alignItems: 'center', gap: 8})}>
      <ProposalDate start={proposal.oldPlannedStartAt} zone={proposal.oldTimezone} />
      <View style={{flex: 1, gap: 5}}>
      <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>{proposal.sourceSessionName?.trim() || 'Buổi tập theo lịch'}</Text>
      <Text style={[styles.label, { color: theme.textPrimary }]}>{proposal.status === 'ACCEPTED' ? (proposal.changeType === 'CANCEL' ? 'Đã hủy buổi' : 'Đã đổi lịch') :
        (proposal.changeType === 'CANCEL' ? 'Hủy buổi' : 'Đổi lịch') + ' · ' + (proposal.status === 'PENDING' ? 'Chờ phản hồi' : changeProposalStatusLabels[proposal.status])}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{scheduleSummary(proposal.oldPlannedStartAt, proposal.oldPlannedEndAt, proposal.oldTimezone)}</Text>
      </View><AppIcon name="chevron" color={theme.textSecondary} />
    </Pressable>) : null}
    {query.hasNextPage ? <WorkoutButton testID="change-proposals-load-more" label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm đề xuất'} secondary busy={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} /> : null}
  </View>;
}
