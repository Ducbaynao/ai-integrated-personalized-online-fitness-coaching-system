import { ActionRow } from '@/features/coaching/components/ActionRow';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { AppIcon } from '@/design-system/components/AppIcon';
import { formatInstantVietnam } from '@/localization/instantDisplay';
import { CoachHeading, coachFrame } from '@/features/coaching/CoachHeading';
import React, { useEffect, useMemo, useState } from 'react';
import { AiWorkoutProposalModal } from './components/AiWorkoutProposalModal';
import { ScrollView, Text, View, Pressable } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { CoachingButton, CoachingCard, CoachingState, coachingUiStyles as styles } from '@/features/coaching/components/CoachingUi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { removeStudentWorkoutPlanCache } from './workoutPlanCache';
import { useWorkoutPlans } from './workoutPlanQueries';
import { isWorkoutAuthorityLoss, workoutPlanErrorMessage, workoutStatusLabels } from './workoutPlanMessages';

export function TrainerProgramScreen({ relationshipId }: { relationshipId: string }) {
  const { activeCapability, user } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const sharingQuery = useSharingSummary(relationshipId);
  const relationship = relationshipQuery.data?.relationship ?? null;
  const studentId = relationship?.studentId ?? '';
  const [isAiProposalVisible, setIsAiProposalVisible] = useState(false);
  const [showAccess, setShowAccess] = useState(false);
  const planPermission = sharingQuery.data?.items.find((item) => item.dataScope === 'WORKOUT_PLAN');
  const historyPermission = sharingQuery.data?.items.find((item) => item.dataScope === 'WORKOUT_PLAN_HISTORY');
  const canView = planPermission?.state === 'ALLOWED' && ['VIEW', 'CONTRIBUTE', 'MANAGE'].includes(planPermission.accessLevel ?? '');
  const canManage = planPermission?.state === 'ALLOWED' && planPermission.accessLevel === 'MANAGE';
  const canViewHistory = historyPermission?.state === 'ALLOWED' && ['VIEW', 'CONTRIBUTE', 'MANAGE'].includes(historyPermission.accessLevel ?? '');
  const relationshipCurrent = relationship?.status === 'ACTIVE';
  const plansQuery = useWorkoutPlans(studentId, Boolean(activeCapability === 'TRAINER' && relationship?.trainerId === user?.id && relationshipCurrent && canView), studentId);
  const plans = useMemo(() => Array.from(new Map(plansQuery.data?.pages.flatMap(page => page.items.filter(plan => plan.studentId === studentId).map(plan => [plan.id, plan] as const))).values()), [plansQuery.data, studentId]);

  useEffect(() => {
    if (studentId && plansQuery.isError && isWorkoutAuthorityLoss(plansQuery.error)) {
      removeStudentWorkoutPlanCache(client, studentId);
      router.replace('/coaching' as never);
    }
  }, [client, plansQuery.error, plansQuery.isError, router, studentId]);

  useEffect(() => {
    if (studentId && relationship && relationship.status !== 'ACTIVE') {
      removeStudentWorkoutPlanCache(client, studentId);
    }
  }, [client, relationship, studentId]);

  if (activeCapability !== 'TRAINER') return <CoachingState title="Chỉ dành cho huấn luyện viên" message="Bạn chưa có quyền quản lý chương trình này." />;
  if (relationshipQuery.isPending || sharingQuery.isPending) return <CoachingState busy title="Đang tải chương trình" message="Vui lòng chờ trong giây lát." />;
  if (relationshipQuery.isError || !relationship || relationship.trainerId !== user?.id) return <CoachingState title="Không thể mở chương trình" message="Quan hệ không tồn tại hoặc bạn không còn quyền truy cập." onRetry={() => relationshipQuery.refetch()} />;
  if (sharingQuery.isError) return <CoachingState title="Chưa thể kiểm tra quyền" message={workoutPlanErrorMessage(sharingQuery.error)} onRetry={() => sharingQuery.refetch()} />;
  if (!['ACTIVE', 'PAUSED'].includes(relationship.status)) return <CoachingState title="Quan hệ không còn hiện tại" message="Kỳ huấn luyện đã kết thúc." />;

  return <ScrollView testID="trainer-program-screen" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={[styles.content, coachFrame]}>
    <CoachHeading title="Chương trình tập luyện" back={'/coaching/' + relationshipId}
      action={<Pressable accessibilityLabel="Quyền chương trình" accessibilityRole="button" onPress={() => setShowAccess(true)}
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <AppIcon name="info" color={theme.primary} />
      </Pressable>} />
    {showAccess ? <GymStarSheet title="Quyền chương trình" onClose={() => setShowAccess(false)}>
      <View testID="program-authority-card" style={{ gap: 12 }}>
        <Text style={[styles.body, { color: theme.textPrimary }]}>Kế hoạch · {!relationshipCurrent ? 'Tạm dừng' : canManage ? 'Quản lý' : canView ? 'Chỉ xem' : 'Chưa chia sẻ'}</Text>
        <Text style={[styles.body, { color: theme.textPrimary }]}>Lịch sử · {!relationshipCurrent ? 'Tạm dừng' : canViewHistory ? 'Được xem' : 'Chưa chia sẻ'}</Text>
      </View>
    </GymStarSheet> : null}
    <CoachingCard>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <ChatAvatar name={relationship.counterparty.displayName} canCoach={false} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.h2, { color: theme.textPrimary }]}>{relationship.counterparty.displayName}</Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>Học viên</Text>
        </View>
      </View>
    </CoachingCard>
    {!relationshipCurrent ? <CoachingState testID="program-paused" title="Tạm dừng huấn luyện" message="Kế hoạch sẽ hiển thị khi tiếp tục huấn luyện." />
      : !canView ? <CoachingState testID="program-denied" title="Chưa có quyền xem kế hoạch" message="Học viên chưa chia sẻ kế hoạch tập luyện." />
      : <>
        <Text style={[styles.h2, { color: theme.textPrimary }]}>Lịch tập</Text>
        <CoachingCard>
          <ActionRow icon="calendar" testID="open-trainer-workout-schedule" label="Lịch đã xác nhận" onPress={() => router.push(`/coaching/${relationshipId}/workout-schedule` as never)} />
          <ActionRow divider icon="calendarAdd" testID="open-trainer-schedule-proposals" label="Đề xuất lịch tập" onPress={() => router.push(`/coaching/${relationshipId}/schedule-proposals` as never)} />
          <ActionRow divider icon="edit" testID="open-trainer-change-proposals" label="Đổi hoặc hủy lịch" onPress={() => router.push(`/coaching/${relationshipId}/change-proposals` as never)} />
        </CoachingCard>
        <Text style={[styles.h2, { color: theme.textPrimary }]}>Kế hoạch tập luyện</Text>
        {plansQuery.isPending ? <CoachingState busy title="Đang tải kế hoạch" message="" />
          : plansQuery.isError ? <CoachingState testID="program-error" title="Không thể tải kế hoạch" message={workoutPlanErrorMessage(plansQuery.error)} onRetry={() => plansQuery.refetch()} />
          : <CoachingCard>
            {!plans.length ? <View testID="program-empty" style={{ alignItems: 'center', paddingVertical: 12, gap: 8 }}>
              <AppIcon name="workout" color={theme.primary} size={32} />
              <Text style={[styles.label, { color: theme.textSecondary }]}>Chưa có kế hoạch</Text>
            </View> : plans.map((plan, index) => <ActionRow key={plan.id} testID={`program-plan-${plan.id}`}
              icon="workout" divider={index > 0} label={plan.name} accessibilityLabel="Xem kế hoạch"
              detail={[workoutStatusLabels[plan.status], formatInstantVietnam(plan.updatedAt)].filter(Boolean).join(' · ')}
              onPress={() => router.push(`/students/${studentId}/workout-plans/${plan.id}?relationshipId=${relationshipId}` as never)} />)}
            {plansQuery.hasNextPage ? <CoachingButton label="Tải thêm kế hoạch" busy={plansQuery.isFetchingNextPage} disabled={plansQuery.isFetchingNextPage} secondary onPress={() => plansQuery.fetchNextPage()} /> : null}
            {canManage ? <>
              <CoachingButton testID="create-plan-button" label="＋ Tạo kế hoạch mới" onPress={() => router.push(`/coaching/${relationshipId}/workout-plans/new` as never)} />
              <Pressable testID="trainer-ai-proposal-button" accessibilityRole="button" onPress={() => setIsAiProposalVisible(true)}
                style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
                <Text style={[styles.label, { color: theme.primary }]}>Gợi ý 1 tuần bằng AI</Text>
              </Pressable>
            </> : null}
          </CoachingCard>}
      </>}
      <AiWorkoutProposalModal
      visible={isAiProposalVisible && canManage && relationshipCurrent}
      studentId={studentId}
      isTrainer={true}
      onClose={() => setIsAiProposalVisible(false)}
      onPlanApplied={(planId) => {
        setIsAiProposalVisible(false);
        plansQuery.refetch();
        router.push(`/students/${studentId}/workout-plans/${planId}?relationshipId=${relationshipId}` as never);
      }}
    />
  </ScrollView>;
}
