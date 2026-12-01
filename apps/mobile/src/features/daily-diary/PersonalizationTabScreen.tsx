import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { AppButton } from '@/design-system/components/AppButton';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { colors } from '@/design-system/tokens/colors';
import { layout } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { buildMonthDayBuckets, getTodayInTimezone, resolveDiaryTimezone } from './dailyDiaryCalendar';
import { useDiaryMonthSchedule } from './dailyDiaryQueries';
import { ReadOnlyScheduleCalendar } from './components/ReadOnlyScheduleCalendar';
import { GymStarSheet } from './components/GymStarSheet';
import { HomeScheduleTimeline } from './components/HomeScheduleTimeline';
import { useStudentTabShell } from './StudentTabShellContext';

/** V310-01 establishes this destination. Combined day editor/templates are V310-02. */
export function PersonalizationTabScreen() {
  const router = useRouter();
  const shell = useStudentTabShell();
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const { user, activeCapability } = useAuth();
  const self = activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);
  const timezone = resolveDiaryTimezone(user?.timezone);
  const today = getTodayInTimezone(timezone);
  const [browse, setBrowse] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }));
  const query = useDiaryMonthSchedule(user?.id ?? '', browse.year, browse.month, timezone, self);
  const buckets = useMemo(() => buildMonthDayBuckets(browse.year, browse.month, query.data ?? [], [], timezone), [browse, query.data, timezone]);
  React.useEffect(() => {
    if (!shell || !selectedDay) return;
    shell.acquireSwipeLock('personalize-preview');
    return () => shell.releaseSwipeLock('personalize-preview');
  }, [shell, selectedDay]);
  return <SafeAreaView edges={['top']} style={styles.screen}><ScrollView testID="personalization-tab" contentContainerStyle={styles.scroll}>
    <View style={styles.phone}>
      <Text accessibilityRole="header" style={styles.title}>Cá nhân hóa</Text>
      {self ? <>
        <View style={styles.calendar}><ReadOnlyScheduleCalendar year={browse.year} monthIndex={browse.month} today={today} selected="" buckets={buckets} loading={query.isPending} error={query.isError} onRetry={() => void query.refetch()} onMonth={delta => { const date = new Date(browse.year, browse.month + delta, 1); setBrowse({ year: date.getFullYear(), month: date.getMonth() }); }} onSelect={setSelectedDay} /></View>
        <Text style={styles.note}>Xem lịch tập dự kiến. Quản lý giáo án và lịch theo quyền huấn luyện hiện hành.</Text>
        <NavigationAction icon="workout" title="Giáo án tập luyện" accessibilityLabel="Giáo án tập luyện" onPress={() => router.push('/workout-plans' as never)} />
        <NavigationAction icon="calendar" title="Lịch tập và đề xuất" accessibilityLabel="Lịch tập và đề xuất" onPress={() => router.push('/workouts/schedule' as never)} />
      </> : <>
        <Text style={styles.note}>Chọn học viên trong quan hệ huấn luyện để xem và thiết kế giáo án theo quyền được chia sẻ.</Text>
        <AppButton label="Học viên và quan hệ huấn luyện" icon="coaching" onPress={() => router.push('/coaching' as never)} />
      </>}
      <NavigationAction icon="knowledge" title="Danh mục bài tập" accessibilityLabel="Danh mục bài tập" onPress={() => router.push('/exercises' as never)} />
    </View>
  </ScrollView>{selectedDay ? <GymStarSheet title={`Lịch ngày ${selectedDay.split('-').reverse().join('/')}`} onClose={() => setSelectedDay(null)}><HomeScheduleTimeline actor={user?.id ?? ''} timezone={timezone} date={selectedDay} now={new Date()} occurrences={buckets[selectedDay]?.plannedOccurrences ?? []} loading={query.isPending} error={query.isError} enabled={self} onRetry={() => void query.refetch()} /></GymStarSheet> : null}</SafeAreaView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral[50] }, scroll: { alignItems: 'center', paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE },
  phone: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, padding: 22, gap: 16, backgroundImage: `linear-gradient(180deg, ${colors.brand[500]} 0px, ${colors.dashboard.gradientMid} 100px, ${colors.neutral[50]} 220px)` },
  title: { ...typography.h1, color: colors.neutral[0], marginBottom: 9 }, calendar: { marginHorizontal: -10, backgroundColor: colors.neutral[0], padding: 12, borderRadius: 20, borderWidth: 1, borderColor: colors.neutral[200] }, note: { ...typography.bodySmall, color: colors.neutral[900] },
});
