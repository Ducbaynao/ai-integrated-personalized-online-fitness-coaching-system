import { scheduleSummary } from '@/features/workout-schedule/scheduleSummary';
import React, { useEffect, useMemo } from 'react';
import { Text, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { WorkoutButton, WorkoutCard, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { ApiError } from '@/types/auth';
import type { WorkoutScheduleChangeProposalStatus } from '@/types/workoutScheduleChangeProposal';
import { changeProposalErrorMessage, changeProposalStatusLabels, changeTypeLabels } from './changeProposalPresentation';
import { useTrainerWorkoutScheduleChangeProposals } from './workoutScheduleChangeProposalQueries';
import { useTrainerChangeProposalAuthority } from './useTrainerChangeProposalAuthority';

export function TrainerChangeProposalRows({ relationshipId, status }: {
  relationshipId: string;
  status?: WorkoutScheduleChangeProposalStatus;
}) {
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const authority = useTrainerChangeProposalAuthority(relationshipId);
  const query = useTrainerWorkoutScheduleChangeProposals(authority.trainerId, authority.studentId, status, authority.canView);
  const denied = query.error instanceof ApiError && [403, 404].includes(query.error.status);
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items).filter(
    (item) => item.trainerId === authority.trainerId && item.studentId === authority.studentId &&
      (status ? item.status === status : ['REJECTED', 'WITHDRAWN'].includes(item.status)),
  ) ?? [], [authority.studentId, authority.trainerId, query.data, status]);

  useEffect(() => {
    if (denied) queueMicrotask(authority.deny);
  }, [authority.deny, denied]);

  if (authority.activeCapability !== 'TRAINER') return <WorkoutState title="Chỉ dành cho huấn luyện viên" message="Hãy chuyển sang hồ sơ huấn luyện viên." />;
  if (authority.relationshipQuery.isPending || authority.sharingQuery.isPending || authority.verifying)
    return <WorkoutState busy title="Đang kiểm tra quyền" message="Vui lòng chờ." />;
  if (!authority.canView || denied || authority.relationshipQuery.isError || authority.sharingQuery.isError)
    return <WorkoutState testID="change-proposals-denied" title="Không thể xem đề xuất" message="Quan hệ hoặc quyền xem kế hoạch không còn hiệu lực." onRetry={authority.retry} />;

  return <View style={{gap: 10}}>
    {status === 'ACCEPTED' && authority.canContribute ? <WorkoutButton testID="change-proposals-open-calendar" label="Chọn buổi để đổi hoặc hủy" secondary onPress={() => router.push(('/coaching/' + relationshipId + '/workout-schedule?mode=change') as never)} /> : null}
    {query.isPending ? <WorkoutState busy title="Đang tải đề xuất" message="Vui lòng chờ." /> : null}
    {query.isError && !denied ? <WorkoutState testID="change-proposals-error" title="Không thể tải đề xuất" message={changeProposalErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {!query.isError ? items.map((proposal) => <WorkoutCard key={proposal.proposalId} testID={`change-proposal-${proposal.proposalId}`}>
      <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>{proposal.sourceSessionName?.trim() || 'Buổi tập theo lịch'}</Text>
      <Text style={[styles.label, { color: theme.textPrimary }]}>{changeTypeLabels[proposal.changeType]} · {changeProposalStatusLabels[proposal.status]}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>Kế hoạch: {proposal.sourcePlanName?.trim() || 'Chưa có tên kế hoạch'}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>Lịch ban đầu · {scheduleSummary(proposal.oldPlannedStartAt, proposal.oldPlannedEndAt, proposal.oldTimezone)}</Text>
      <WorkoutButton testID={`open-change-proposal-${proposal.proposalId}`} label="Xem chi tiết đề xuất" onPress={() => router.push(`/coaching/${relationshipId}/change-proposals/${proposal.proposalId}` as never)} />
    </WorkoutCard>) : null}
    {query.hasNextPage ? <WorkoutButton testID="change-proposals-load-more" label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm đề xuất'} secondary busy={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} /> : null}
  </View>;
}
