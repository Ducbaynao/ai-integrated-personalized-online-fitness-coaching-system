import React, { useCallback, useState } from 'react';
import { AppState, Pressable, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { request, getAuthSessionBinding } from '@/services/apiClient';
import { queryReadScope } from '@/features/shared/queryReadScope';
import { CoachingOutcome } from '@/types/coaching';
import { WorkoutExecutionDetail, WorkoutExecutionPage } from '@/types/workoutExecution';
import { formatInstantVietnam } from '@/localization/instantDisplay';
import { AppCard } from '@/design-system/components/AppCard';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { spacing } from '@/design-system/tokens/spacing';
import { colors } from '@/design-system/tokens/colors';
import { CoachIconButton } from '@/features/coaching/components/CoachRouteHeader';
import { coachPresentation as styles } from '@/features/coaching/components/CoachPresentation';
import { formatWorkoutSetResult } from './workoutSetPresentation';
import { workoutExecutionErrorMessage, workoutExecutionStatusLabels, workoutSetStatusLabels } from './workoutExecutionMessages';

/** Coach-only read surface. No persisted health-data cache; every focus/action rechecks authority. */
export function TrainerWorkoutHistoryScreen({ relationshipId }: { relationshipId: string }) {
  const { user, activeCapability } = useAuth();
  const actorId = user?.id;
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const session = getAuthSessionBinding();
  const authEpoch = session.authEpoch, capabilityEpoch = session.capabilityEpoch;
  const scopeKey = `${authEpoch}:${capabilityEpoch}:${actorId}:${activeCapability}:${relationshipId}:${page}:${selected}:${attempt}`;
  const [state, setState] = useState<{ scope: string; history?: WorkoutExecutionPage; detail?: WorkoutExecutionDetail; error?: unknown }>({ scope: '' });
  useFocusEffect(useCallback(() => {
    let active = true;
    const abort = new AbortController();
    const binding = { authEpoch, capabilityEpoch };
    const scoped = queryReadScope(binding, abort.signal);
    const live = () => active && scoped.shouldContinue();
    const options = { method: 'GET', cache: 'no-store' as const, signal: abort.signal,
      expectedAuthEpoch: binding.authEpoch, expectedCapabilityEpoch: binding.capabilityEpoch, shouldContinue: live };
    setState({ scope: scopeKey });
    if (activeCapability === 'TRAINER' && actorId) {
      void (async () => {
        const outcome = await request<CoachingOutcome>(`/coaching/relationships/${relationshipId}`, options);
        const relation = outcome.relationship;
        if (!live()) return;
        if (!relation || relation.trainerId !== actorId || relation.status !== 'ACTIVE') throw new Error('Quan hệ huấn luyện không còn hiệu lực.');
        const history = await request<WorkoutExecutionPage>(`/workout-executions?studentId=${encodeURIComponent(relation.studentId)}&page=${page}&size=30`, options);
        const detail = selected ? await request<WorkoutExecutionDetail>(`/workout-executions/${selected}`, options) : undefined;
        if (detail && (detail.execution.studentId !== relation.studentId || detail.execution.executionId !== selected)) throw new Error('Buổi tập không thuộc học viên này.');
        if (live()) setState({ scope: scopeKey, history, detail });
      })().catch(error => { if (live()) setState({ scope: scopeKey, error }); });
    }
    const listener = AppState.addEventListener('change', value => {
      if (value !== 'active') { active = false; abort.abort(); setState({ scope: '' }); }
      else setAttempt(value => value + 1);
    });
    return () => { active = false; abort.abort(); listener.remove(); setState({ scope: '' }); };
  }, [activeCapability, actorId, authEpoch, capabilityEpoch, relationshipId, page, selected, scopeKey]));
  if (activeCapability !== 'TRAINER') return <AppCard state="info" title="Chỉ dành cho HLV" message="Chuyển sang hồ sơ HLV để xem dữ liệu được học viên chia sẻ." />;
  const visible = state.scope === scopeKey ? state : null;
  const refresh = () => setAttempt(value => value + 1);
  return <ScrollView testID="trainer-workout-history" style={styles.screen} contentContainerStyle={styles.content}>
    <View style={styles.sectionHead}>
      {selected ? <CoachIconButton label="Trở về danh sách buổi tập" icon="back" onPress={() => setSelected(null)} /> : null}
      <Text accessibilityRole="header" style={[styles.title, { flex: 1 }]}>{visible?.history ? `${visible.history.totalItems} buổi` : 'Lịch sử tập'}</Text>
      <CoachIconButton label="Cập nhật lịch sử" icon="refresh" onPress={refresh} />
    </View>
    {visible?.error ? <AppCard state="error" title="Không thể xem lịch sử" message={workoutExecutionErrorMessage(visible.error)} onRetry={refresh} />
      : !visible?.history ? <AppCard state="loading" title="Đang kiểm tra quyền" />
      : <>
        {visible.history.items.length === 0 ? <AppCard state="empty" title="Chưa có buổi tập được chia sẻ" message="Kiểm tra quyền xem và khoảng thời gian được chia sẻ." /> : null}
        {!selected ? visible.history.items.map(item => <Pressable key={item.executionId} accessibilityRole="button" accessibilityLabel="Xem chi tiết buổi tập"
          testID={`trainer-history-${item.executionId}`} onPress={() => setSelected(item.executionId)}
          style={({ pressed }) => [styles.listRow, pressed && { backgroundColor: colors.brand[50] }]}>
          <AppIcon name="calendar" size={20} color={colors.brand[500]} />
          <View style={styles.listCopy}><Text style={styles.sectionTitle}>{formatInstantVietnam(item.performedStartedAt) ?? 'Chưa rõ thời điểm'}</Text>
            <Text style={styles.caption}>{workoutExecutionStatusLabels[item.status]}</Text></View>
          <AppIcon name="chevron" size={20} color={colors.neutral[500]} />
        </Pressable>) : null}
        {!selected && visible.history.totalPages > 1 ? <View style={styles.sectionHead}>
          <AppButton label="Trang trước" icon="back" variant="ghost" disabled={page === 0} onPress={() => setPage(value => value - 1)} />
          <AppButton label="Trang tiếp" icon="arrow" variant="ghost" disabled={page + 1 >= visible.history.totalPages} onPress={() => setPage(value => value + 1)} />
        </View> : null}
        {visible.detail ? <View testID="trainer-workout-detail" style={{ gap: spacing.lg }}>
          <AppCard title={workoutExecutionStatusLabels[visible.detail.execution.status]} icon="check">
            <Text style={styles.body}>{formatInstantVietnam(visible.detail.execution.performedStartedAt) ?? 'Chưa rõ thời điểm'}</Text>
            <Text style={styles.caption}>RPE buổi tập · {visible.detail.execution.overallRpe ?? 'Chưa ghi'}</Text>
            {visible.detail.execution.sessionNote ? <Text style={styles.body}>{visible.detail.execution.sessionNote}</Text> : null}
          </AppCard>
          {visible.detail.exercises.map(exercise => <AppCard key={exercise.exerciseExecutionId}
            title={exercise.actualVariationPresentation?.exerciseName ?? exercise.prescribedVariationPresentation?.exerciseName ?? 'Bài tập cũ chưa xác định'}>
            {exercise.sets.map(set => <View key={set.clientSetId} style={styles.setRow}>
              <Text style={styles.caption}>Hiệp {set.setNumber}</Text>
              <View style={{ flex: 1 }}><Text style={[styles.body, { textAlign: 'right' }]}>{formatWorkoutSetResult(set)}</Text>
                {set.completionStatus !== 'COMPLETED' ? <Text style={[styles.caption, { textAlign: 'right' }]}>{workoutSetStatusLabels[set.completionStatus] ?? 'Chưa rõ trạng thái'}</Text> : null}
                {set.note ? <Text style={styles.caption}>{set.note}</Text> : null}
              </View>
              <Text style={styles.caption}>RPE {set.rpe ?? '—'}</Text>
            </View>)}
          </AppCard>)}
        </View> : null}
      </>}
  </ScrollView>;
}
