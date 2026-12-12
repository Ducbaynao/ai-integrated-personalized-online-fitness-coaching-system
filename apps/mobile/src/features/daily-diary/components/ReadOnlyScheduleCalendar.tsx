import React from 'react';
import { ActivityIndicator, type LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { colors } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import type { CalendarDayBucket } from '../dailyDiaryCalendar';

export type ScheduleDayDragAppearance = 'none' | 'origin' | 'drop-valid' | 'drop-blocked' | 'past-blocked';

export function ScheduleDayCell({
  dayNumber,
  testID,
  accessibilityLabel,
  planned,
  isSelected = false,
  personalCalendar = false,
  isPast = false,
  isToday = false,
  disabled = false,
  dragAppearance = 'none',
  gesture,
  cellRef,
  onCellLayout,
  onPress,
}: {
  dayNumber: number;
  testID: string;
  accessibilityLabel: string;
  planned: boolean;
  isSelected?: boolean;
  personalCalendar?: boolean;
  isPast?: boolean;
  isToday?: boolean;
  disabled?: boolean;
  dragAppearance?: ScheduleDayDragAppearance;
  gesture?: ReturnType<typeof Gesture.Pan>;
  cellRef?: React.Ref<React.ComponentRef<typeof View>>;
  onCellLayout?: (event: LayoutChangeEvent) => void;
  onPress: () => void;
}) {
  const dayBox = (
    <Pressable
      ref={cellRef}
      collapsable={false}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: isSelected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.pressableFill}
    >
      <View
        style={[
          styles.day,
          planned && styles.planned,
          personalCalendar && planned && styles.personalPlan,
          isPast && (planned ? styles.pastPlan : styles.past),
          isSelected && styles.selected,
          isToday && styles.today,
          dragAppearance === 'origin' && styles.dragOrigin,
          dragAppearance === 'drop-valid' && styles.dropValid,
          dragAppearance === 'drop-blocked' && styles.dropBlocked,
          dragAppearance === 'past-blocked' && styles.pastBlocked,
        ]}
      >
        <Text style={[styles.number, planned && styles.plannedText, isPast && (planned ? styles.pastPlanText : styles.pastText), isToday && styles.todayNumber, isSelected && styles.selectedNumber]}>{dayNumber}</Text>
        {dragAppearance === 'drop-blocked' ? (
          <View pointerEvents="none" testID={`${testID}-blocked-mark`} style={styles.dropBlockedOverlay}>
            <Text style={styles.dropBlockedText}>×</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );

  return (
    <View onLayout={onCellLayout} style={styles.slot}>
      {gesture ? <GestureDetector gesture={gesture}>{dayBox}</GestureDetector> : dayBox}
    </View>
  );
}

export function ReadOnlyScheduleCalendar({ year, monthIndex, distinguishPast = false, today, selected, buckets, meetingDays, loading, error, onRetry, onMonth, onSelect, showLegend = true, drag }: {
  distinguishPast?: boolean; year: number; monthIndex: number; today: string; selected: string;
  meetingDays?: ReadonlySet<string>;
  buckets: Record<string, CalendarDayBucket>; loading: boolean; error: boolean;
  onRetry: () => void; onMonth: (delta: number) => void; onSelect: (day: string) => void;
  showLegend?: boolean;
  drag?: {
    gesture: (day: number) => ReturnType<typeof Gesture.Pan> | undefined;
    appearance: (day: number) => ScheduleDayDragAppearance;
    cellRef: (day: number, node: React.ComponentRef<typeof View> | null) => void;
    onCellLayout: (day: number, event: LayoutChangeEvent) => void;
  };
}) {
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const count = new Date(year, monthIndex + 1, 0).getDate();
  return <View testID="read-only-schedule-calendar" style={styles.root}>
    <View style={styles.head}>
      <Pressable accessibilityRole="button" accessibilityLabel="Tháng trước" testID="schedule-prev-month" onPress={() => onMonth(-1)} style={styles.arrow}><Text style={styles.arrowText}>‹</Text></Pressable>
      <Text accessibilityRole="header" style={styles.title}>Tháng {monthIndex + 1}, {year}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Tháng sau" testID="schedule-next-month" onPress={() => onMonth(1)} style={styles.arrow}><Text style={styles.arrowText}>›</Text></Pressable>
    </View>
    <View style={styles.grid}>{['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(day => <Text key={day} style={styles.weekday}>{day}</Text>)}</View>
    {loading ? <ActivityIndicator accessibilityLabel="Đang tải lịch" color={colors.brand[600]} /> : error ? <View><Text accessibilityRole="alert" style={styles.note}>Không thể tải lịch tháng này.</Text><Pressable accessibilityRole="button" onPress={onRetry} style={styles.arrow}><Text style={styles.link}>Thử lại</Text></Pressable></View> :
      <View style={styles.grid}>
        {Array.from({ length: offset }, (_, i) => <View key={`empty-${i}`} style={styles.slot} />)}
        {Array.from({ length: count }, (_, i) => {
          const day = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
          const meeting = meetingDays?.has(day);
          const planned = Boolean(buckets[day]?.hasPlanned);
          return (
            <ScheduleDayCell
              key={day}
              dayNumber={i + 1}
              testID={`schedule-day-${day}`}
              accessibilityLabel={`Ngày ${i + 1} tháng ${monthIndex + 1} năm ${year}${planned ? ', có lịch dự kiến' : meeting ? '' : ', chưa có lịch'}${meeting ? ', có lịch hẹn' : ''}${day === today ? ', hôm nay' : ''}`}
              planned={planned || !!meeting}
              isSelected={day === selected}
              personalCalendar={distinguishPast}
              isPast={distinguishPast && day < today}
              isToday={day === today}
              gesture={drag?.gesture(i + 1)}
              dragAppearance={drag?.appearance(i + 1)}
              cellRef={node => drag?.cellRef(i + 1, node)}
              onCellLayout={event => drag?.onCellLayout(i + 1, event)}
              onPress={() => onSelect(day)}
            />
          );
        })}
      </View>}
    {showLegend ? <Text style={styles.note}>Ngày đỏ có lịch tập dự kiến · Viền tím là hôm nay</Text> : null}
  </View>;
}
export const scheduleCalendarStyles = StyleSheet.create({
  card: { backgroundColor: colors.neutral[0], padding: 12, borderRadius: 20, borderWidth: 1, borderColor: colors.neutral[200] },
  root: { gap: 12 }, head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { ...typography.label, flexShrink: 1, textAlign: 'center', color: colors.neutral[900] },
  arrow: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  arrowText: { fontSize: 26, color: colors.brand[600] }, link: { ...typography.label, color: colors.brand[600] },
  grid: { flexDirection: 'row', flexWrap: 'wrap' }, slot: { width: '14.285714%', height: 46, padding: 2 },
  pressableFill: { flex: 1 },
  weekday: { width: '14.285714%', textAlign: 'center', ...typography.caption, color: colors.neutral[500] },
  day: { flex: 1, backgroundColor: colors.neutral[0], borderWidth: 1, borderColor: colors.neutral[200], borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  number: { fontFamily: fontFamily.medium, fontWeight: '500', fontSize: 14, color: colors.neutral[900] },
  planned: { backgroundColor: colors.dashboard.plannedSoft, borderColor: '#FFD8DC' }, plannedText: { color: colors.dashboard.planned, fontFamily: fontFamily.bold, fontWeight: '700' },
  personalPlan: { borderColor: colors.personalCalendar.plannedBorder },
  past: { backgroundColor: colors.personalCalendar.past, borderColor: colors.personalCalendar.past },
  pastText: { color: colors.personalCalendar.pastText },
  pastPlan: { backgroundColor: colors.personalCalendar.pastPlan, borderColor: colors.personalCalendar.pastPlanBorder },
  pastPlanText: { color: colors.personalCalendar.pastPlanText, fontFamily: fontFamily.medium, fontWeight: '500' },
  todayNumber: { fontFamily: fontFamily.bold, fontWeight: '700', color: colors.brand[700] },
  selectedNumber: { textDecorationLine: 'underline' },
  today: { borderColor: colors.brand[600], borderWidth: 2 }, selected: { borderColor: colors.brand[300], borderWidth: 2 },
  dragOrigin: { opacity: 0.28, borderStyle: 'dashed' },
  pastBlocked: { opacity: 0.35, backgroundColor: colors.neutral[100], borderColor: colors.neutral[300] },
  dropValid: { backgroundColor: '#EFE7FD', borderWidth: 2, borderColor: '#9A7BCB' },
  dropBlocked: { backgroundColor: '#FFF0F4', borderWidth: 2, borderColor: '#D57291' },
  dropBlockedOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#FFF0F4E8',
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropBlockedText: { color: '#D57291', fontSize: 22, fontFamily: fontFamily.bold, fontWeight: '700', lineHeight: 24 },
  note: { ...typography.caption, color: colors.neutral[500], textAlign: 'center' },
});
const styles = scheduleCalendarStyles;
