import { CoachHeading, coachFrame } from '../coaching/CoachHeading';
import { AppIcon } from '@/design-system/components/AppIcon';
import { sessionTime } from '../shared/sessionTime';
import React, { useMemo } from 'react';
import { ScrollView, Text, Pressable, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { WorkoutButton, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { useWorkoutScheduleProposals } from './workoutScheduleProposalQueries';
import { proposalErrorMessage, proposalStatusLabels } from './proposalPresentation';

export function StudentScheduleProposalsScreen() {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const allowed = activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);
  const query = useWorkoutScheduleProposals(user?.id ?? '', allowed);
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);

  if (!allowed) return <WorkoutState title="Chỉ dành cho Học viên" message="Hãy chuyển sang hồ sơ Học viên để xem đề xuất lịch tập." />;

  return <ScrollView testID="student-schedule-proposals-screen" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={[styles.content,coachFrame]}>
    <CoachHeading title="Đề xuất lịch tập" back="/personalize" />
    {query.isPending ? <WorkoutState busy title="Đang tải đề xuất" message="Vui lòng chờ trong giây lát." /> : null}
    {query.isError ? <WorkoutState testID="proposals-error" title="Không thể tải đề xuất" message={proposalErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {!query.isPending && !query.isError && items.length === 0 ? <WorkoutState testID="proposals-empty" title="Chưa có đề xuất lịch tập" message="Khi huấn luyện viên gửi đề xuất, bạn sẽ thấy tại đây." /> : null}
    {items.map(proposal => {
      const first = proposal.items[0];
      return <Pressable key={proposal.proposalId} testID={'open-proposal-'+proposal.proposalId} accessibilityRole="button"
        style={{padding:14,borderRadius:16,flexDirection:'row',alignItems:'center',gap:10,backgroundColor:theme.surface}}
        onPress={() => router.push(('/workout-schedule-proposals/'+proposal.proposalId) as never)}>
        <View style={{flex:1,gap:6}}>
          <Text style={[styles.h2,{color:theme.textPrimary}]}>{proposal.sourcePlanName || 'Giáo án'}</Text>
          <Text style={{color:theme.textSecondary}}>{proposal.trainerDisplayName || 'Huấn luyện viên'} · {proposal.items.length} buổi</Text>
          {first && <Text style={{color:theme.textSecondary}}>{sessionTime(first.localStart.slice(0,16)+first.startUtcOffset,
            first.localEnd.slice(0,16)+first.endUtcOffset)}</Text>}
          <Text style={{color:theme.primary}}>{proposal.supersededByProposalId ? 'Đã cập nhật' : proposalStatusLabels[proposal.status]}</Text>
        </View>
        <AppIcon name="chevron" color={theme.textSecondary} />
      </Pressable>;
    })}
    {query.hasNextPage ? <WorkoutButton testID="proposals-load-more" label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm đề xuất'} secondary busy={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} /> : null}
  </ScrollView>;
}
