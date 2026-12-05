import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import type { CalendarDayBucket } from '../dailyDiaryCalendar';

export function ReadOnlyScheduleCalendar({ year, monthIndex, today, selected, buckets, loading, error, onRetry, onMonth, onSelect }: {
  year: number; monthIndex: number; today: string; selected: string;
  buckets: Record<string, CalendarDayBucket>; loading: boolean; error: boolean;
  onRetry: () => void; onMonth: (delta: number) => void; onSelect: (day: string) => void;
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
          const planned = Boolean(buckets[day]?.hasPlanned);
          return <Pressable key={day} testID={`schedule-day-${day}`} accessibilityRole="button"
            accessibilityLabel={`Ngày ${i + 1} tháng ${monthIndex + 1} năm ${year}${planned ? ', có lịch dự kiến' : ', chưa có lịch'}${day === today ? ', hôm nay' : ''}`}
            accessibilityState={{ selected: day === selected }} onPress={() => onSelect(day)} style={styles.slot}>
            <View style={[styles.day, planned && styles.planned, day === selected && styles.selected, day === today && styles.today]}><Text style={[styles.number, planned && styles.plannedText]}>{i + 1}</Text></View>
          </Pressable>;
        })}
      </View>}
    <Text style={styles.note}>Ngày đỏ có lịch tập dự kiến · Viền tím là hôm nay</Text>
  </View>;
}
const styles = StyleSheet.create({
  root: { gap: 12 }, head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { ...typography.label, flexShrink: 1, textAlign: 'center', color: colors.neutral[900] },
  arrow: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  arrowText: { fontSize: 26, color: colors.brand[600] }, link: { ...typography.label, color: colors.brand[600] },
  grid: { flexDirection: 'row', flexWrap: 'wrap' }, slot: { width: '14.285714%', height: 46, padding: 2 },
  weekday: { width: '14.285714%', textAlign: 'center', ...typography.caption, color: colors.neutral[500] },
  day: { flex: 1, borderWidth: 1, borderColor: colors.neutral[200], borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  number: { fontFamily: fontFamily.medium, fontWeight: '500', fontSize: 14, color: colors.neutral[900] },
  planned: { backgroundColor: colors.dashboard.plannedSoft, borderColor: '#FFD8DC' }, plannedText: { color: colors.dashboard.planned, fontFamily: fontFamily.bold, fontWeight: '700' },
  today: { borderColor: colors.brand[600], borderWidth: 2 }, selected: { borderColor: colors.brand[300], borderWidth: 2 },
  note: { ...typography.caption, color: colors.neutral[500], textAlign: 'center' },
});
