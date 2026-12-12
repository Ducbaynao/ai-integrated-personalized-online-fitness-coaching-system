import { layout } from '@/design-system/tokens/spacing';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { CoachHeading } from '@/features/coaching/CoachHeading';
import React, { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import moment from 'moment-timezone';
import { useAuth } from '@/features/auth/AuthContext';
import { ApiError } from '@/types/auth';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { DateInputField } from '@/components/ui/DateInputField';
import { TimezoneContextPicker } from '@/components/ui/TimezoneContextPicker';
import { getTodayDateOnly } from '@/features/shared/dateInputUtils';
import {
  DEFAULT_APP_TIMEZONE,

  isSupportedTimezone,
  resolveNewRecordDefaultTimezone,
  resolveStrategyGoalTimezone,
  type StrategyGoalTimezoneLike,
} from '@/features/shared/timezoneUtils';
import { workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { nutritionApi } from './nutritionApi';
import { nutrientLabel, nutrientText } from './NutritionScreen';

export function TrainerNutritionScreen({ studentId, studentName, relationshipId }: { studentId: string; studentName?: string; relationshipId?: string }) {
  const { activeCapability, user } = useAuth();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const actor = user?.id ?? '';
  const scopeKey = `${actor}:${studentId}`;
  const [trackedScope, setTrackedScope] = useState(scopeKey);
  const [selectedDay, setDay] = useState('');
  const [manualTimezone, setManualTimezone] = useState<string | null>(null);
  const [tzExpanded, setTzExpanded] = useState(false);
  const [confirmedScope, setConfirmedScope] = useState<{ actor: string; studentId: string; day: string; timezone: string } | null>(null);
  if (trackedScope !== scopeKey) {
    setTrackedScope(scopeKey);
    setDay('');
    setManualTimezone(null);
    setTzExpanded(false);
    setConfirmedScope(null);
  }
  const strategyEnabled = Boolean(activeCapability === 'TRAINER' && actor && studentId && typeof nutritionApi.trainerStrategy === 'function');
  const strategyQuery = useQuery({
    queryKey: ['nutrition-trainer-strategy-context', actor, studentId],
    queryFn: () => nutritionApi.trainerStrategy(studentId),
    enabled: strategyEnabled,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const strategyGoal = strategyQuery.data && typeof strategyQuery.data === 'object' && 'goal' in strategyQuery.data
    ? (strategyQuery.data as { goal?: StrategyGoalTimezoneLike | null }).goal
    : null;
  const studentStrategyTimezone = resolveStrategyGoalTimezone(strategyGoal, selectedDay || getTodayDateOnly(DEFAULT_APP_TIMEZONE));
  const strategyResolved = !strategyEnabled || !strategyQuery.isPending || Boolean(manualTimezone);
  // Trainer NEVER uses their own account timezone to query a Student's nutrition day.
  const timezone = manualTimezone ?? studentStrategyTimezone ?? resolveNewRecordDefaultTimezone();
  const day = selectedDay || (relationshipId ? getTodayDateOnly(timezone) : '');
  const validDayInput = activeCapability === 'TRAINER' && Boolean(actor && studentId && moment(day, 'YYYY-MM-DD', true).isValid() && isSupportedTimezone(timezone));
  const valid = Boolean(
    validDayInput &&
    strategyResolved &&
    ((relationshipId && !manualTimezone) || (confirmedScope?.actor === actor &&
    confirmedScope?.studentId === studentId &&
    confirmedScope?.day === day &&
    confirmedScope?.timezone === timezone)),
  );
  const shift = (delta: number) => {
    setDay(moment(day || getTodayDateOnly(timezone)).add(delta, 'day').format('YYYY-MM-DD'));
    setConfirmedScope(null);
  };
  const key = ['nutrition-trainer', actor, studentId, day, timezone];
  const query = useQuery({
    queryKey: key,
    queryFn: () => nutritionApi.trainerDay(studentId, day, timezone),
    enabled: valid,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  const concealed = query.error instanceof ApiError && [403, 404].includes(query.error.status);
  const timezoneConflict = query.error instanceof ApiError && query.error.status === 409;
  const dayDataMatchesScope = Boolean(
    query.data &&
    (!query.data.studentId || query.data.studentId === studentId) &&
    query.data.date === day &&
    (!query.data.timezone || query.data.timezone === timezone),
  );
  useEffect(() => {
    if (concealed) client.removeQueries({ queryKey: ['nutrition-trainer', actor, studentId] });
  }, [actor, client, concealed, studentId]);
  if (activeCapability !== 'TRAINER') return <AppCard state="info" icon="shield" title="Chỉ dành cho huấn luyện viên" message="Chuyển sang vai trò huấn luyện viên." />;
  return <ScrollView testID="nutrition-trainer-screen" style={[styles.screen, { backgroundColor: theme.canvas }]}
    contentContainerStyle={[styles.content, { width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }]}>
    <CoachHeading title="Nhật ký dinh dưỡng" name={studentName} back={relationshipId ? '/coaching/' + relationshipId : '/coaching'} />
    <AppCard>
      <View style={{flexDirection: 'row', alignItems: 'center'}}>
      <AppButton label="‹" accessibilityLabel="Ngày trước" variant="ghost" onPress={() => shift(-1)} />
      <View style={{flex: 1}}>
      <DateInputField
        testID="trainer-nutrition-day-input"

        placeholder="Chọn ngày"
        value={day}
        onChange={(value) => { setDay(value); setConfirmedScope(null); }}
        initialBrowseDate={getTodayDateOnly(timezone)}
        sessionKey={scopeKey}
        accessibilityLabel="Ngày xem"
      />
      </View>
      <AppButton label="›" accessibilityLabel="Ngày sau" variant="ghost" onPress={() => shift(1)} />
      </View>
      {tzExpanded || timezoneConflict || manualTimezone ? <TimezoneContextPicker
        testIDPrefix="trainer-nutrition-timezone"
        label="Khung giờ áp dụng"
        value={timezone}
        expanded={tzExpanded || timezoneConflict}
        onToggleExpanded={() => setTzExpanded((v) => !v)}
        extraTimezones={[studentStrategyTimezone, dayDataMatchesScope ? query.data?.timezone : null]}
        onChange={(nextZone) => {
          setManualTimezone(nextZone);
          setTzExpanded(false);
          setConfirmedScope(null);
        }}
      /> : <AppButton variant="ghost" label="Đổi múi giờ" onPress={() => setTzExpanded(true)} />}
      {(!valid || timezoneConflict) && (!relationshipId || !!manualTimezone || timezoneConflict) ? <AppButton icon="calendar" label="Xem ngày"  disabled={!validDayInput || !strategyResolved} onPress={() => setConfirmedScope({ actor, studentId, day, timezone })} /> : null}
    </AppCard>
    {valid && query.isFetching ? <AppCard title="Đang tải" state="loading" /> : null}
    {concealed ? <AppCard state="info" icon="shield" title="Không thể xem nhật ký" message="Quyền xem hiện không còn hoặc dữ liệu không khả dụng." /> : null}
    {valid && timezoneConflict ? (
      <AppCard state="empty"
        title="Ngày nhật ký dùng khung giờ khác"
        message="Ngày này của học viên được ghi nhận theo một khung giờ khác. Hãy tìm và chọn đúng thành phố/khu vực từ danh sách thân thiện ở trên rồi nhấn Xem ngày."
      />
    ) : null}
    {valid && query.isError && !concealed && !timezoneConflict ? <AppCard state="error" title="Không thể tải nhật ký" message="Kiểm tra kết nối và khung giờ." onRetry={() => query.refetch()} /> : null}
    {valid && dayDataMatchesScope && query.data && !query.isFetching && !query.isError ? <>
      {query.data.items.length || query.data.completeness !== 'NOT_LOGGED' ? <AppCard>
        <Text style={[styles.body, { color: theme.textPrimary }]}>{query.data.completeness === 'NOT_LOGGED' ? 'Chưa ghi' : query.data.completeness === 'COMPLETE' ? 'Đã xác nhận' : 'Đang ghi'}</Text>
        {query.data.nutrients.map((value) => <Text key={value.code} style={[styles.body, { color: theme.textPrimary }]}>{nutrientLabel(value.code)}: {nutrientText(value.total, value.knownSubtotal)}</Text>)}
      </AppCard> : <AppCard state="empty" title="Học viên chưa ghi bữa ăn trong ngày này." />}
      {query.data.items.map((item) => <AppCard key={item.id}><Text style={[styles.h2, { color: theme.textPrimary }]}>{item.name}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>{item.kind === 'DESCRIPTION_ONLY' ? 'Chưa định lượng' : `${item.servings ?? '?'} ${item.servingLabel ?? 'khẩu phần'}`}</Text>
      </AppCard>)}
    </> : null}
  </ScrollView>;
}
