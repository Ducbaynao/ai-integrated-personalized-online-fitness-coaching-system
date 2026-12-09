import React, { useCallback, useState } from 'react';
import { AppState, ScrollView, Text } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { request, getAuthSessionBinding } from '@/services/apiClient';
import { queryReadScope } from '@/features/shared/queryReadScope';
import { CoachingOutcome } from '@/types/coaching';
import { WorkoutExecutionDetail, WorkoutExecutionPage } from '@/types/workoutExecution';
import { formatInstantVietnam } from '@/localization/instantDisplay';
import { ExecutionButton, ExecutionCard, ExecutionState, executionStyles as styles } from './components/WorkoutExecutionUi';
import { workoutExecutionErrorMessage, workoutExecutionStatusLabels } from './workoutExecutionMessages';

/** Coach-only read surface. No persisted health-data cache; every focus/action rechecks authority. */
export function TrainerWorkoutHistoryScreen({ relationshipId }: { relationshipId: string }) {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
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
  if (activeCapability !== 'TRAINER') return <ExecutionState title="Chỉ dành cho HLV" message="Chuyển sang hồ sơ HLV để xem dữ liệu được học viên chia sẻ." />;
  const visible = state.scope === scopeKey ? state : null;
  return <ScrollView testID="trainer-workout-history" style={styles.screen} contentContainerStyle={styles.content}>
    <Text accessibilityRole="header" style={styles.title}>Lịch sử tập của học viên</Text>
    <ExecutionButton label="Quay lại học viên" secondary onPress={() => router.back()} />
    <ExecutionButton label="Cập nhật lịch sử" secondary onPress={() => setAttempt(value => value + 1)} />
    {visible?.error ? <ExecutionState title="Không thể xem lịch sử" message={workoutExecutionErrorMessage(visible.error)} onRetry={() => setAttempt(value => value + 1)} />
      : !visible?.history ? <ExecutionState busy title="Đang kiểm tra quyền và tải lịch sử" message="Vui lòng chờ trong giây lát." />
      : <>
        <Text>{visible.history.totalItems} buổi trong phạm vi được chia sẻ</Text>
        {visible.history.items.length === 0 && <ExecutionState title="Không có buổi tập được chia sẻ" message="Học viên cần cấp quyền xem lịch sử và cửa sổ thời gian phù hợp." />}
        {selected && <ExecutionButton label="Trở về danh sách buổi tập" secondary onPress={() => setSelected(null)} />}
        {visible.history.items.filter(item => !selected || item.executionId === selected).map(item => <ExecutionCard key={item.executionId}>
          <Text style={styles.h2}>{workoutExecutionStatusLabels[item.status]}</Text>
          <Text>{formatInstantVietnam(item.performedStartedAt) ?? 'Chưa rõ thời điểm'}</Text>
          <ExecutionButton label="Xem chi tiết buổi tập" secondary onPress={() => setSelected(item.executionId)} />
        </ExecutionCard>)}
        <ExecutionButton label="Trang trước" secondary disabled={page === 0} onPress={() => { setSelected(null); setPage(value => value - 1); }} />
        <ExecutionButton label="Trang tiếp" secondary disabled={page + 1 >= visible.history.totalPages} onPress={() => { setSelected(null); setPage(value => value + 1); }} />
        {visible.detail && <ExecutionCard testID="trainer-workout-detail">
          <Text accessibilityRole="header" style={styles.h2}>Chi tiết buổi tập</Text>
          <Text>RPE: {visible.detail.execution.overallRpe ?? 'Chưa ghi'}</Text>
          {visible.detail.exercises.map(exercise => <React.Fragment key={exercise.exerciseExecutionId}>
            <Text style={styles.h2}>{exercise.actualVariationPresentation?.exerciseName ?? exercise.prescribedVariationPresentation?.exerciseName ?? 'Bài tập cũ chưa xác định'}</Text>
            {exercise.sets.map(set => <Text key={set.clientSetId}>Set {set.setNumber}: {set.repetitions ?? '—'} reps · {set.loadValue ?? '—'} {set.loadUnit?.symbol ?? ''} · RPE {set.rpe ?? '—'}</Text>)}
          </React.Fragment>)}
        </ExecutionCard>}
      </>}
  </ScrollView>;
}
