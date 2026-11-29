import React, { useContext } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { colors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import {
  formatScheduleTime,
  plannedWorkoutStatusLabels,
} from '@/features/workout-schedule/scheduleDisplay';
import { workoutExecutionStatusLabels } from '@/features/workout-execution/workoutExecutionMessages';
import { formatIsoDateVietnamese, type CalendarDayBucket } from '../dailyDiaryCalendar';
import { useDayNutrition } from '../dailyDiaryQueries';

type Props = {
  visible: boolean;
  dateKey: string;
  studentId: string;
  timezone: string;
  userTimezone?: string | null;
  bucket: CalendarDayBucket | undefined;
  onClose: () => void;
  onOpenOccurrence: (occurrenceId: string) => void;
  onOpenExecution: (executionId: string) => void;
  onOpenWorkoutPlans: () => void;
  onOpenNutritionDay: (dateKey: string, timezone: string) => void;
  onOpenMeasurements: () => void;
};

const COMPLETENESS_LABELS: Record<string, string> = {
  NOT_LOGGED: 'Chưa ghi bữa ăn',
  PARTIAL: 'Đang ghi một phần',
  COMPLETE: 'Đã xác nhận đủ ngày',
};

export function DayDiaryModal({
  visible,
  dateKey,
  studentId,
  timezone,
  userTimezone,
  bucket,
  onClose,
  onOpenOccurrence,
  onOpenExecution,
  onOpenWorkoutPlans,
  onOpenNutritionDay,
  onOpenMeasurements,
}: Props) {
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const { title, weekday } = formatIsoDateVietnamese(dateKey);
  const nutritionQuery = useDayNutrition(studentId, dateKey, timezone, visible && Boolean(dateKey));

  const planned = bucket?.plannedOccurrences ?? [];
  const actuals = bucket?.actualExecutions ?? [];

  const renderNutritionContent = () => {
    if (nutritionQuery.isPending) {
      return (
        <View style={styles.inlineLoading}>
          <ActivityIndicator size="small" color={colors.brand[600]} />
          <Text style={styles.mutedText}>Đang tải nhật ký ăn uống...</Text>
        </View>
      );
    }
    if (nutritionQuery.isError) {
      return (
        <View style={styles.feedbackBox}>
          <Text style={styles.errorText}>Không thể tải nhật ký ăn uống cho ngày này.</Text>
          <AppButton label="Thử lại" icon="refresh" variant="secondary" onPress={() => nutritionQuery.refetch()} />
        </View>
      );
    }
    if (nutritionQuery.data?.status === 'TIMEZONE_CONFLICT') {
      return (
        <View style={styles.infoBox}>
          <Text style={styles.mutedText}>
            Ngày này đang lưu theo một múi giờ khác. Mở Nhật ký dinh dưỡng để xem và chỉnh sửa đúng ngữ cảnh.
          </Text>
        </View>
      );
    }

    const day = nutritionQuery.data?.day;
    if (!day) return null;

    const energy = day.nutrients.find((n) => n.code === 'B07_ENERGY_KCAL');
    const kcalLabel =
      energy?.total !== null && energy?.total !== undefined
        ? `${Math.round(energy.total).toLocaleString('vi-VN')} kcal`
        : energy?.knownSubtotal !== null && energy?.knownSubtotal !== undefined
          ? `Chưa xác định (đã biết: ${Math.round(energy.knownSubtotal).toLocaleString('vi-VN')} kcal)`
          : 'Chưa xác định';

    return (
      <View style={styles.nutritionBox}>
        <View style={styles.metaRow}>
          <View style={styles.tag}>
            <Text style={styles.tagText}>
              {COMPLETENESS_LABELS[day.completeness] ?? day.completeness}
            </Text>
          </View>
          <Text style={styles.kcalText}>{kcalLabel}</Text>
        </View>

        {day.items.length === 0 ? (
          <Text style={styles.mutedText}>
            {day.noIntakeConfirmed
              ? 'Đã xác nhận không nạp năng lượng trong ngày này.'
              : 'Chưa có món ăn nào được ghi trong ngày.'}
          </Text>
        ) : (
          <View style={styles.itemList}>
            {day.items.map((item) => (
              <View key={item.id} style={styles.itemRow}>
                <Text style={styles.itemName}>{item.name}</Text>
                {item.servings !== null && item.servingLabel ? (
                  <Text style={styles.itemMeta}>
                    {item.servings} × {item.servingLabel}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Đóng cửa sổ nhật ký"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          testID="day-diary-modal"
          style={[
            styles.sheet,
            {
              maxWidth: layout.mobileContentMaxWidth,
              paddingBottom: Math.max(spacing.lg, insets.bottom),
            },
          ]}
        >
          <View style={styles.sheetHead}>
            <View style={styles.headTextCol}>
              {weekday ? <Text style={styles.weekday}>{weekday}</Text> : null}
              <Text testID="day-diary-title" accessibilityRole="header" style={styles.sheetTitle}>
                {title}
              </Text>
            </View>
            <Pressable
              testID="day-diary-close"
              accessibilityRole="button"
              accessibilityLabel="Đóng cửa sổ"
              onPress={onClose}
              style={styles.closeBtn}
            >
              <AppIcon name="close" size={20} color="#746E82" />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.sheetBody}>
            {planned.length > 0 ? (
              <View style={styles.planBadge}>
                <Text style={styles.planBadgeText}>Có kế hoạch tập luyện</Text>
              </View>
            ) : null}

            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Tập luyện
              </Text>

              {planned.length > 0 ? (
                <View style={styles.listGap}>
                  {planned.map((occ) => (
                    <View key={occ.occurrenceId} style={styles.plannedCard}>
                      <Text style={styles.cardHeading}>
                        {occ.sessionSummary?.name || occ.planSummary?.planName || 'Buổi tập theo kế hoạch'}
                      </Text>
                      <Text style={styles.mutedText}>
                        {plannedWorkoutStatusLabels[occ.status]} · {formatScheduleTime(occ.plannedStartAt, occ.timezone, userTimezone)}
                      </Text>
                      {occ.sessionSummary?.supervisionRequirement === 'COACH_REQUIRED' ? (
                        <Text style={styles.coachNote}>
                          Buổi tập cần huấn luyện viên giám sát theo quy định hiện hành.
                        </Text>
                      ) : null}
                      <AppButton
                        testID={`day-diary-occurrence-${occ.occurrenceId}`}
                        label={occ.availableActions.includes('START') ? 'Mở buổi tập theo lịch' : 'Xem chi tiết buổi dự kiến'}
                        icon="calendar"
                        onPress={() => onOpenOccurrence(occ.occurrenceId)}
                      />
                    </View>
                  ))}
                </View>
              ) : (
                <View style={styles.infoBox}>
                  <Text style={styles.mutedText}>
                    Chưa có buổi tập dự kiến trong ngày này. Ghi buổi tập tự do không cần kế hoạch sẽ mở ở đợt tiếp theo.
                  </Text>
                  <AppButton
                    testID="day-diary-open-plans"
                    label="Mở kế hoạch tập luyện"
                    variant="secondary"
                    icon="workout"
                    onPress={onOpenWorkoutPlans}
                  />
                </View>
              )}

              {actuals.length > 0 ? (
                <View style={styles.listGap}>
                  <Text style={styles.subHeading}>Buổi tập thực tế đã ghi</Text>
                  {actuals.map((exec) => (
                    <View key={exec.executionId} style={styles.actualCard}>
                      <Text style={styles.cardHeading}>
                        {workoutExecutionStatusLabels[exec.status] ?? exec.status}
                      </Text>
                      <Text style={styles.mutedText}>
                        {exec.plannedWorkoutId ? 'Từ lịch dự kiến' : 'Buổi tập tự do'}
                      </Text>
                      <AppButton
                        testID={`day-diary-execution-${exec.executionId}`}
                        label="Xem kết quả buổi tập"
                        variant="secondary"
                        icon="history"
                        onPress={() => onOpenExecution(exec.executionId)}
                      />
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            <View style={styles.divider} />

            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Hôm nay ăn gì?
              </Text>
              {renderNutritionContent()}
              <AppButton
                testID="day-diary-open-nutrition"
                label="Ghi hoặc chỉnh sửa bữa ăn"
                icon="nutrition"
                onPress={() => onOpenNutritionDay(dateKey, timezone)}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Số đo cơ thể
              </Text>
              <AppButton
                testID="day-diary-open-measurements"
                label="Thêm hoặc xem số đo"
                variant="secondary"
                icon="measurement"
                onPress={onOpenMeasurements}
              />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(37, 32, 56, 0.5)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    padding: spacing.md,
  },
  sheet: {
    width: '100%',
    maxHeight: '88%',
    backgroundColor: colors.neutral[0],
    borderRadius: 26,
    overflow: 'hidden',
  },
  sheetHead: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEDF3',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  headTextCol: { flex: 1, gap: 2 },
  weekday: { ...typography.caption, color: '#777488' },
  sheetTitle: { ...typography.h2, color: '#25223A' },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#F5F4F8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: {
    padding: spacing.xl,
    gap: spacing.md,
  },
  planBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF0F1',
    borderRadius: 7,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  planBadgeText: { ...typography.caption, fontFamily: fontFamily.semiBold, color: '#CF4254' },
  section: { gap: spacing.md },
  sectionTitle: { ...typography.h3, color: '#25223A' },
  subHeading: { ...typography.label, color: '#59458C' },
  listGap: { gap: spacing.sm },
  plannedCard: {
    backgroundColor: colors.brand[50],
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  actualCard: {
    backgroundColor: '#FAF9FD',
    borderWidth: 1,
    borderColor: '#EEEDF3',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardHeading: { ...typography.label, color: '#25223A' },
  coachNote: { ...typography.caption, color: '#59458C' },
  infoBox: {
    backgroundColor: '#FAF9FD',
    borderWidth: 1,
    borderColor: '#EEEDF3',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  divider: { height: 1, backgroundColor: '#EEEDF3', marginVertical: spacing.xs },
  inlineLoading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  feedbackBox: { gap: spacing.sm, alignItems: 'flex-start' },
  nutritionBox: {
    backgroundColor: '#FAF9FD',
    borderWidth: 1,
    borderColor: '#EEEDF3',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  tag: { backgroundColor: '#EEEBF8', borderRadius: 6, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  tagText: { ...typography.caption, fontFamily: fontFamily.semiBold, color: '#59458C' },
  kcalText: { ...typography.label, color: '#25223A' },
  itemList: { gap: spacing.xs },
  itemRow: { paddingVertical: spacing.xs, borderTopWidth: 1, borderTopColor: '#EEEDF3' },
  itemName: { ...typography.bodySmall, fontFamily: fontFamily.medium, color: '#25223A' },
  itemMeta: { ...typography.caption, color: '#777488' },
  mutedText: { ...typography.bodySmall, color: '#777488' },
  errorText: { ...typography.bodySmall, color: colors.danger[600] },
});
