import { Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import { screenBack } from '@/features/shared/screenBack';
import { formatInstantVietnam } from '@/localization/instantDisplay';
import { formatRecordedScheduleTime } from '@/features/workout-schedule/scheduleDisplay';
import React, { useMemo } from 'react';
import { AppIcon } from '@/design-system/components/AppIcon';
import { CoachHeading, coachFrame } from '@/features/coaching/CoachHeading';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { useAuth } from '@/features/auth/AuthContext';
import {
  ExecutionButton,
  ExecutionCard,
  ExecutionState,
  executionStyles as styles,
} from './components/WorkoutExecutionUi';
import {
  useWorkoutExecutionHistory, type TrainerHistoryScope,
} from './workoutExecutionQueries';
import {
  supervisionLabels,
  workoutExecutionErrorMessage,
  workoutExecutionStatusLabels,
} from './workoutExecutionMessages';

export function workoutDuration(start: string, end: string | null) {
  if (!start || !end) return null;
  const seconds = Math.floor((Date.parse(end) - Date.parse(start)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return seconds < 60 ? seconds + ' giây' : Math.floor(seconds / 60) + ' phút';
}

export function WorkoutHistoryScreen({ scope }: { scope?: TrainerHistoryScope } = {}) {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const studentId = scope?.student ?? user?.id ?? '';
  const allowed = scope
    ? activeCapability === 'TRAINER' && user?.id === scope.actor && !!user.capabilities?.canCoach && studentId !== user.id
    : activeCapability === 'STUDENT' && !!user?.capabilities?.hasStudentProfile;
  const query = useWorkoutExecutionHistory(studentId, allowed, scope);
  const items = useMemo(() => query.isError ? [] : Array.from(new Map(query.data?.pages.flatMap(page => page.items.map(item => [item.executionId, item] as const))).values()),
    [query.data, query.isError]);

  if (!allowed) {
    return (
      <ExecutionState
        title="Chỉ dành cho Học viên"
        message="Hãy chuyển sang hồ sơ Học viên để xem lịch sử tập luyện của bạn."
      />
    );
  }

  return (
    <ScrollView
      testID="workout-history-screen"
      style={[styles.screen, scope && coachFrame, { backgroundColor: theme.canvas }]}
      contentContainerStyle={styles.content}>
      {scope ? <CoachHeading title="Lịch sử tập luyện" name={scope.studentName} back={'/coaching/' + scope.relationship} /> : <>
      <Text accessibilityRole="header"  style={[styles.title, { color: theme.textPrimary }]}>
        Lịch sử tập luyện
      </Text>
      <ExecutionButton label="Quay lại kế hoạch" secondary onPress={() => screenBack(router, '/personalize')} />
      </>}
      {query.isPending ? (
        <ExecutionState
          busy
          title="Đang tải lịch sử"
          message="Vui lòng chờ trong giây lát."
        />
      ) : null}
      {query.isError ? (
        <ExecutionState
          testID="workout-history-error"
          title="Không thể tải lịch sử"
          message={workoutExecutionErrorMessage(query.error)}
          onRetry={() => query.refetch()}
        />
      ) : null}
      {!query.isPending && !query.isError && items.length === 0 ? (
        <ExecutionState
          testID="workout-history-empty"
          title="Chưa có buổi tập đã ghi"
          message={scope ? 'Chưa có buổi tập trong khoảng được chia sẻ.' : 'Các buổi tập đã bắt đầu sẽ xuất hiện tại đây.'}
        />
      ) : null}
      {items.map((item) => scope ? (
        <Pressable key={item.executionId} testID={`workout-history-${item.executionId}`} accessibilityRole="button"
          accessibilityLabel={`Xem chi tiết buổi tập ${formatInstantVietnam(item.performedStartedAt) ?? ''}`}
          onPress={() => router.push(`/coaching/${scope.relationship}/workout-history/${item.executionId}` as never)}
          style={({ pressed }) => ({ padding: 16, gap: 6, borderWidth: 1, borderRadius: 16,
            borderColor: theme.border, backgroundColor: pressed ? theme.surfaceSubtle : theme.surface })}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[styles.h2, { flex: 1, color: theme.textPrimary }]}>{item.snapshotMode === 'UNPLANNED' ? 'Buổi tập tự do' : 'Buổi tập theo lịch'}</Text>
            <AppIcon name="chevron" color={theme.primary} />
          </View>
          <Text style={[styles.body, { color: theme.textSecondary }]}>{[formatInstantVietnam(item.performedStartedAt),
            workoutDuration(item.performedStartedAt, item.performedEndedAt)].filter(Boolean).join(' · ')}</Text>
          {item.snapshotMode !== 'UNPLANNED' && item.plannedStartAt ? <Text style={{color: theme.textSecondary}}>Dự kiến {formatInstantVietnam(item.plannedStartAt)}</Text> : null}
          <Text style={[styles.label, { color: theme.primary }]}>{workoutExecutionStatusLabels[item.status]}</Text>
        </Pressable>
      ) : (
        <ExecutionCard key={item.executionId} testID={`workout-history-${item.executionId}`}>
          <Text style={[styles.h2, { color: theme.textPrimary }]}>
            {workoutExecutionStatusLabels[item.status]}
          </Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            Bắt đầu thực tế: {item.performedStartedAt ? (formatInstantVietnam(item.performedStartedAt) ?? 'Chưa rõ thời điểm') : 'Chưa có dữ liệu'}
          </Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            Thời gian dự kiến: {item.plannedStartAt ? (formatRecordedScheduleTime(item.plannedStartAt, null) ?? 'Chưa rõ thời điểm') : 'Chưa có dữ liệu'}
          </Text>
          {item.supervisionRequirement ? (
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              {supervisionLabels[item.supervisionRequirement]}
            </Text>
          ) : null}
          {item.snapshotMode === 'LEGACY_REFERENCE_ONLY' ? (
            <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>
              Bản ghi cũ có thể không có đầy đủ dữ liệu kế hoạch ban đầu.
            </Text>
          ) : null}
          <ExecutionButton
            label="Xem chi tiết buổi tập"
            secondary
            onPress={() => router.push(`/workouts/${item.executionId}` as never)}
          />
        </ExecutionCard>
      ))}
      {!query.isError && query.hasNextPage ? (
        <ExecutionButton
          label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm lịch sử'}
          busy={query.isFetchingNextPage}
          disabled={query.isFetchingNextPage}
          secondary
          onPress={() => query.fetchNextPage()}
        />
      ) : null}
    </ScrollView>
  );
}
