import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { AppButton } from '@/design-system/components/AppButton';
import type { CalendarDayBucket } from '../dailyDiaryCalendar';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

type Props = {
  year: number;
  monthIndex: number;
  todayKey: string;
  buckets: Record<string, CalendarDayBucket>;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  onChangeMonth: (delta: number) => void;
  onJumpToday: () => void;
  onSelectDay: (dateKey: string) => void;
};

export function MonthlyDiaryCalendar({
  year,
  monthIndex,
  todayKey,
  buckets,
  isLoading,
  isError,
  onRetry,
  onChangeMonth,
  onJumpToday,
  onSelectDay,
}: Props) {
  const firstDayOffset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const isCurrentMonth = todayKey.startsWith(`${year}-${String(monthIndex + 1).padStart(2, '0')}-`);

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDayOffset; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  return (
    <View testID="home-monthly-calendar" style={styles.card}>
      <View style={styles.head}>
        <View style={styles.titleCol}>
          <Text testID="calendar-month-title" accessibilityRole="header" style={styles.monthTitle}>
            Tháng {monthIndex + 1}, {year}
          </Text>
          <Text style={styles.sub}>Chọn ngày để ghi nhật ký</Text>
        </View>

        <View style={styles.navGroup}>
          {!isCurrentMonth ? (
            <Pressable
              testID="calendar-jump-today"
              accessibilityRole="button"
              accessibilityLabel="Quay về tháng hiện tại"
              onPress={onJumpToday}
              style={styles.todayChip}
            >
              <Text style={styles.todayChipText}>Hôm nay</Text>
            </Pressable>
          ) : null}
          <Pressable
            testID="calendar-prev-month"
            accessibilityRole="button"
            accessibilityLabel="Tháng trước"
            onPress={() => onChangeMonth(-1)}
            style={styles.navButton}
          >
            <Text style={styles.navIcon}>‹</Text>
          </Pressable>
          <Pressable
            testID="calendar-next-month"
            accessibilityRole="button"
            accessibilityLabel="Tháng sau"
            onPress={() => onChangeMonth(1)}
            style={styles.navButton}
          >
            <Text style={styles.navIcon}>›</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.weekdaysRow}>
        {WEEKDAYS.map((day) => (
          <Text key={day} style={styles.weekdayText}>
            {day}
          </Text>
        ))}
      </View>

      {isLoading ? (
        <View style={styles.stateBox}>
          <ActivityIndicator color={colors.brand[600]} size="small" />
          <Text style={styles.sub}>Đang tải lịch tháng...</Text>
        </View>
      ) : isError ? (
        <View style={styles.stateBox}>
          <Text style={styles.errorText}>Không thể tải lịch tập tháng này.</Text>
          <AppButton label="Thử lại" icon="refresh" variant="secondary" onPress={onRetry} />
        </View>
      ) : (
        <View style={styles.grid}>
          {weeks.map((week, wIdx) => (
            <View key={wIdx} style={styles.weekRow}>
              {week.map((dayNum, dIdx) => {
                if (dayNum === null) {
                  return <View key={`empty-${wIdx}-${dIdx}`} style={styles.dayCellPlaceholder} />;
                }
                const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                const bucket = buckets[key];
                const isPlanned = Boolean(bucket?.hasPlanned);
                const isLogged = Boolean(bucket?.hasLoggedWorkout);
                const isToday = key === todayKey;

                return (
                  <Pressable
                    key={key}
                    testID={`calendar-day-${key}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Ngày ${dayNum} tháng ${monthIndex + 1}${isPlanned ? ', có kế hoạch tập' : ''}${isLogged ? ', đã ghi nhật ký' : ''}`}
                    onPress={() => onSelectDay(key)}
                    style={({ pressed }) => [
                      styles.dayCell,
                      isPlanned ? styles.dayPlanned : styles.dayNormal,
                      isToday ? styles.dayToday : null,
                      pressed ? { opacity: 0.8 } : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayNumber,
                        isPlanned ? styles.dayNumberPlanned : null,
                      ]}
                    >
                      {dayNum}
                    </Text>
                    {isLogged ? <View testID={`calendar-logged-dot-${key}`} style={styles.loggedDot} /> : null}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      )}

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={styles.swatch} />
          <Text style={styles.legendText}>Đã lên kế hoạch tập</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={styles.legendDot} />
          <Text style={styles.legendText}>Đã ghi nhật ký</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.neutral[0],
    borderWidth: 1,
    borderColor: '#EEEDF3',
    borderRadius: 20,
    padding: spacing.lg,
    gap: spacing.md,
    shadowColor: '#292239',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 14,
    elevation: 2,
  },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  titleCol: { flex: 1, gap: 2 },
  monthTitle: { ...typography.h3, color: '#25223A' },
  sub: { ...typography.caption, color: '#777488' },
  navGroup: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  todayChip: {
    minHeight: 36,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.brand[50],
    justifyContent: 'center',
    alignItems: 'center',
  },
  todayChipText: { ...typography.caption, fontFamily: fontFamily.semiBold, color: colors.brand[700] },
  navButton: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#EEEDF3',
    backgroundColor: colors.neutral[0],
    alignItems: 'center',
    justifyContent: 'center',
  },
  navIcon: { fontFamily: fontFamily.semiBold, fontSize: 20, lineHeight: 24, color: '#25223A' },
  weekdaysRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.xs },
  weekdayText: {
    ...typography.caption,
    color: '#777488',
    flex: 1,
    textAlign: 'center',
  },
  grid: { gap: 6 },
  weekRow: { flexDirection: 'row', gap: 6 },
  dayCellPlaceholder: { flex: 1, aspectRatio: 1 },
  dayCell: {
    flex: 1,
    aspectRatio: 1,
    minHeight: 40,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dayNormal: {
    backgroundColor: colors.neutral[0],
    borderColor: '#EEEDF3',
  },
  dayPlanned: {
    backgroundColor: '#FFF0F1',
    borderColor: '#FFD8DC',
  },
  dayToday: {
    borderColor: '#7055DB',
    borderWidth: 2,
  },
  dayNumber: {
    fontFamily: fontFamily.medium,
    fontSize: 14,
    lineHeight: 18,
    color: '#494557',
  },
  dayNumberPlanned: {
    fontFamily: fontFamily.bold,
    color: '#CE3345',
  },
  loggedDot: {
    position: 'absolute',
    bottom: 4,
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#7055DB',
  },
  stateBox: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  errorText: { ...typography.bodySmall, color: colors.danger[600] },
  legend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#EEEDF3',
    paddingTop: spacing.md,
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: {
    width: 11,
    height: 11,
    borderRadius: 3,
    backgroundColor: '#FFE3E6',
    borderWidth: 1,
    borderColor: '#F5B8C0',
  },
  legendDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#7055DB' },
  legendText: { ...typography.caption, color: '#777488' },
});
