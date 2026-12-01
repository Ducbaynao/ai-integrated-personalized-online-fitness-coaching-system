import { formatInstantVietnam } from '@/localization/instantDisplay';
import React, { useMemo, useState } from 'react';
import { AiWorkoutProposalModal } from './components/AiWorkoutProposalModal';
import { ScrollView, Text } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { WorkoutButton, WorkoutCard, WorkoutState, workoutStyles as styles } from './components/WorkoutUi';
import { useCurrentWorkoutPlan, useWorkoutPlans, useWorkoutPlanVersion } from './workoutPlanQueries';
import { isCurrentPlanMissing, workoutOwnerLabels, workoutPlanErrorMessage, workoutStatusLabels } from './workoutPlanMessages';
import { useWorkoutPlanContext } from './useWorkoutPlanContext';
import { WorkoutPlanContextNotice } from './components/WorkoutPlanContextNotice';

export function StudentWorkoutPlansScreen() {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const studentId = user?.id ?? '';
  const context = useWorkoutPlanContext(studentId, activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile));
  const [isAiProposalVisible, setIsAiProposalVisible] = useState(false);
  const currentQuery = useCurrentWorkoutPlan(studentId);
  const listQuery = useWorkoutPlans(studentId);
  const current = currentQuery.data;
  const currentVersionQuery = useWorkoutPlanVersion(studentId, current?.plan.id ?? '', current?.currentVersion?.id ?? '');
  const plans = useMemo(() => listQuery.data?.pages.flatMap((page) => page.items) ?? [], [listQuery.data]);
  const otherPlans = plans.filter((plan) => plan.id !== current?.plan.id);

  if (activeCapability !== 'STUDENT' || !user?.capabilities?.hasStudentProfile) return <WorkoutState title="Chỉ dành cho Học viên" message="Hãy chuyển sang hồ sơ Học viên để xem kế hoạch tập luyện." />;

  return <ScrollView testID="student-workout-plans-screen" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={styles.content}>
    <Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary }]}>Kế hoạch tập luyện</Text>
    <WorkoutCard testID="workout-execution-entry">
      <Text style={[styles.h2, { color: theme.textPrimary }]}>Buổi tập của tôi</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>Xem lịch dự kiến, tiếp tục buổi đang tập hoặc xem lại kết quả trước đây.</Text>
      <WorkoutButton testID="open-workout-schedule-button" label="Xem lịch tập dự kiến" onPress={() => router.push('/workouts/schedule' as never)} />
      <WorkoutButton testID="open-schedule-proposals-button" label="Xem đề xuất lịch từ huấn luyện viên" secondary onPress={() => router.push('/workout-schedule-proposals' as never)} />
      <WorkoutButton testID="open-change-proposals-button" label="Xem đề xuất đổi hoặc hủy lịch" secondary onPress={() => router.push('/workout-change-proposals' as never)} />
      <WorkoutButton testID="open-current-workout-button" label="Mở buổi tập đang diễn ra" onPress={() => router.push('/workouts/current' as never)} />
      <WorkoutButton testID="open-workout-history-button" label="Xem lịch sử tập luyện" secondary onPress={() => router.push('/workouts/history' as never)} />
    </WorkoutCard>
    <WorkoutCard testID="current-plan-section">
      <Text style={[styles.h2, { color: theme.textPrimary }]}>Kế hoạch đang áp dụng</Text>
      {currentQuery.isPending ? <WorkoutState busy title="Đang tải kế hoạch hiện tại" message="Vui lòng chờ trong giây lát." /> : null}
      {currentQuery.isError && !isCurrentPlanMissing(currentQuery.error) ? <WorkoutState testID="current-plan-error" title="Không thể tải kế hoạch hiện tại" message={workoutPlanErrorMessage(currentQuery.error)} onRetry={() => currentQuery.refetch()} /> : null}
      {currentQuery.isError && isCurrentPlanMissing(currentQuery.error) ? <WorkoutState testID="current-plan-empty" title="Chưa có kế hoạch đang áp dụng" message="Bạn có thể mở một bản nháp, tiếp tục kế hoạch đã bàn giao hoặc tạo kế hoạch mới." /> : null}
      {current ? <>
        <Text style={[styles.h2, { color: theme.textPrimary }]}>{current.plan.name}</Text>
        <Text style={[styles.label, { color: theme.textPrimary }]}>{workoutStatusLabels[current.plan.status]} · {workoutOwnerLabels[current.plan.decisionOwnerType]}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>Phiên bản {current.currentVersion?.versionNumber ?? '—'}{current.currentVersion?.effectiveFrom ? ` · hiệu lực ${(formatInstantVietnam(current.currentVersion.effectiveFrom) ?? 'Chưa rõ thời điểm')}` : ''}</Text>
        {currentVersionQuery.isPending ? <Text style={[styles.body, { color: theme.textSecondary }]}>Đang tải tóm tắt buổi tập…</Text> : null}
        {currentVersionQuery.isError ? <WorkoutState testID="current-plan-content-error" title="Không thể tải tóm tắt buổi tập" message={workoutPlanErrorMessage(currentVersionQuery.error)} onRetry={() => currentVersionQuery.refetch()} /> : null}
        {currentVersionQuery.data ? <Text style={[styles.body, { color: theme.textSecondary }]}>{currentVersionQuery.data.sessions.length} buổi trong phiên bản hiện tại</Text> : null}
        <WorkoutButton label="Xem kế hoạch hiện tại" onPress={() => router.push(`/workout-plans/${current.plan.id}` as never)} />
      </> : null}
    </WorkoutCard>

    <WorkoutButton testID="ai-workout-proposal-button" label="Đề xuất giáo án 1 tuần (AI)" secondary onPress={() => setIsAiProposalVisible(true)} hint="AI hỗ trợ thiết kế giáo án phù hợp mục tiêu" />
    <WorkoutPlanContextNotice key={context.scope} context={context} />
    <WorkoutButton testID="create-workout-plan-button" label="Tạo kế hoạch mới" disabled={!context.ready} onPress={() => { if (context.ready) router.push('/workout-plans/new' as never); }} hint="Cần chế độ Tự tập đang có hiệu lực" />

    <WorkoutCard testID="workout-plan-list">
      <Text style={[styles.h2, { color: theme.textPrimary }]}>Kế hoạch khác và lịch sử</Text>
      {listQuery.isPending ? <WorkoutState busy title="Đang tải danh sách" message="Vui lòng chờ trong giây lát." /> : null}
      {listQuery.isError ? <WorkoutState testID="plan-list-error" title="Không thể tải danh sách" message={workoutPlanErrorMessage(listQuery.error)} onRetry={() => listQuery.refetch()} /> : null}
      {!listQuery.isPending && !listQuery.isError && otherPlans.length === 0 ? <Text style={[styles.body, { color: theme.textSecondary }]}>Chưa có kế hoạch khác.</Text> : null}
      {otherPlans.map((plan) => <WorkoutCard key={plan.id} testID={`workout-plan-${plan.id}`}>
        <Text style={[styles.h2, { color: theme.textPrimary }]}>{plan.name}</Text>
        <Text style={[styles.label, { color: theme.textPrimary }]}>{workoutStatusLabels[plan.status]}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>{workoutOwnerLabels[plan.decisionOwnerType]} · {plan.readContext === 'HISTORICAL' ? 'Bản ghi lịch sử' : 'Kế hoạch hiện tại'}</Text>
        <WorkoutButton label={`Xem ${plan.name}`} secondary onPress={() => router.push(`/workout-plans/${plan.id}` as never)} />
      </WorkoutCard>)}
      {listQuery.hasNextPage ? <WorkoutButton label={listQuery.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm kế hoạch'} busy={listQuery.isFetchingNextPage} disabled={listQuery.isFetchingNextPage} secondary onPress={() => listQuery.fetchNextPage()} /> : null}
    </WorkoutCard>
      <AiWorkoutProposalModal
      visible={isAiProposalVisible}
      studentId={studentId}
      isTrainer={false}
      onClose={() => setIsAiProposalVisible(false)}
      onPlanApplied={(planId) => {
        setIsAiProposalVisible(false);
        currentQuery.refetch();
        listQuery.refetch();
        router.push(`/workout-plans/${planId}` as never);
      }}
    />
  </ScrollView>;
}
