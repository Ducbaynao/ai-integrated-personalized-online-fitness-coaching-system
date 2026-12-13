import { useProfileReminder } from '@/features/student/useProfileReminder';
import { useAccountAgenda } from '@/features/appointments/accountAgenda';
import { usePlannerClock } from './usePlannerClock';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import moment from 'moment-timezone';
import { useAuth } from '@/features/auth/AuthContext';
import { AppIcon } from '@/design-system/components/AppIcon';
import { StudentBottomNav, STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { colors } from '@/design-system/tokens/colors';
import { layout } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { buildMonthDayBuckets, getTodayInTimezone, resolveDiaryTimezone } from './dailyDiaryCalendar';
import { dailyDiaryQueryKeys, useDiaryMonthSchedule, useSevenDayEnergy, useSevenDayWeight } from './dailyDiaryQueries';
import { useStudentTabShell } from './StudentTabShellContext';
import { DEFAULT_APP_TIMEZONE, formatTimezoneDisplay } from '@/features/shared/timezoneUtils';
import { GymStarSheet } from './components/GymStarSheet';
import { ReadOnlyScheduleCalendar } from './components/ReadOnlyScheduleCalendar';
import { HomeMetricCards, HomeMetricDetail } from './components/HomeMetricCards';
import { HomeScheduleTimeline } from './components/HomeScheduleTimeline';
import { useMonthlyPlannerMonth } from './monthlyPlannerQueries';
import { plannerCalendarBuckets, plannerDayOrEmpty, plannerReplacesWorkouts } from './monthlyPlanner';

export function homeDateLabel(day: string, today: string) {
  const label = day === today ? 'Hôm nay' : day === moment(today).subtract(1, 'day').format('YYYY-MM-DD') ? 'Hôm qua' : null;
  return label ? `${label} · ${moment(day).format('DD/MM')}` : moment(day).format('DD/MM/YYYY');
}

export function StudentDailyDiaryHome() {
  const { user, activeCapability, refreshUser } = useAuth();
  const router = useRouter();
  const {later, defer} = useProfileReminder(user?.id);
  useFocusEffect(useCallback(() => {
    if (user?.capabilities?.hasTrainerProfile && refreshUser) void refreshUser().catch(() => undefined);
  }, [refreshUser, user?.capabilities?.hasTrainerProfile]));
  const client = useQueryClient();
  const shell = useStudentTabShell();
  // Sharing the shell never grants Student authority to a Trainer.
  const canReadOwnDiary = activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);
  const timezone = resolveDiaryTimezone(user?.timezone);
  const now = usePlannerClock();
  const today = getTodayInTimezone(timezone, now);
  const [day, setDay] = useState(today);
  const [followToday, setFollowToday] = useState(true);
  const selectedDay = followToday ? today : day;
  const [sheet, setSheet] = useState<'calendar' | 'weight' | 'energy' | null>(null);
  const [browse, setBrowse] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }));
  const weightOpener = useRef<React.ComponentRef<typeof View>>(null);
  const dateOpener = useRef<React.ComponentRef<typeof View>>(null);
  const origin = useRef<'calendar' | 'weight' | 'energy' | null>(null);
  const metricOpener = useRef<React.ComponentRef<typeof View>>(null);

  useFocusEffect(useCallback(() => {
    if (canReadOwnDiary) {
      void client.invalidateQueries({ queryKey: dailyDiaryQueryKeys.all, predicate: q => q.queryKey.includes(user?.id ?? '') });
      void client.invalidateQueries({ queryKey: ['monthly-planner-month'] });
      void client.invalidateQueries({ queryKey: ['monthly-planner-active-selection'] });
    }
  }, [canReadOwnDiary, client, user?.id]));
  useEffect(() => {
    if (!shell || !sheet) return;
    shell.acquireSwipeLock('home-v310-sheet');
    return () => shell.releaseSwipeLock('home-v310-sheet');
  }, [shell, sheet]);
  const open = (kind: 'calendar' | 'weight' | 'energy') => {
    if (!canReadOwnDiary && kind !== 'calendar' && user?.capabilities?.hasTrainerProfile) {
      router.push('/(onboarding)/student');
      return;
    }
    origin.current = kind;
    if (kind === 'calendar') setBrowse({ year: Number(selectedDay.slice(0, 4)), month: Number(selectedDay.slice(5, 7)) - 1 });
    setSheet(kind);
  };
  const close = () => {
    setSheet(null);
    const ref = origin.current === 'calendar' ? dateOpener : origin.current === 'weight' ? weightOpener : metricOpener;
    // RN Web host refs expose focus; native accessibility is managed by Modal.
    (ref.current as unknown as { focus?: () => void } | null)?.focus?.();
  };
  const chooseDay = (key: string) => { setDay(key); setFollowToday(key === today); };
  const year = Number(selectedDay.slice(0, 4)), month = Number(selectedDay.slice(5, 7)) - 1;
  const monthly = useMonthlyPlannerMonth(user?.id ?? '', selectedDay.slice(0, 7), canReadOwnDiary);
  const calendarMonth = useMonthlyPlannerMonth(user?.id ?? '', `${browse.year}-${String(browse.month + 1).padStart(2, '0')}`, canReadOwnDiary && sheet === 'calendar');
  const schedule = useDiaryMonthSchedule(user?.id ?? '', year, month, timezone, canReadOwnDiary);
  const calendar = useDiaryMonthSchedule(user?.id ?? '', browse.year, browse.month, timezone, canReadOwnDiary && sheet === 'calendar');
  const weight = useSevenDayWeight(user?.id ?? '', selectedDay, timezone, canReadOwnDiary);
  const energy = useSevenDayEnergy(user?.id ?? '', selectedDay, timezone, canReadOwnDiary);
  const buckets = useMemo(() => buildMonthDayBuckets(year, month, schedule.data ?? [], [], timezone, true), [year, month, schedule.data, timezone]);
  const calendarBuckets = useMemo(() => {
    const legacy = buildMonthDayBuckets(browse.year, browse.month, calendar.data ?? [], [], timezone, true);
    if (!calendarMonth.data || calendarMonth.isError) return legacy;
    const planned = plannerCalendarBuckets(calendarMonth.data.days, browse.year, browse.month);
    return Object.fromEntries(Object.entries(legacy).map(([date, bucket]) => {
      const day = Number(date.slice(-2));
      const replacedByApplied =
        plannerReplacesWorkouts(calendarMonth.data!, day);
      const replaced = replacedByApplied || Object.hasOwn(calendarMonth.data!.days, String(day));
      if (!replaced) return [date, bucket];
      return [date, replacedByApplied ? planned[date] ?? { ...bucket, hasPlanned: false, plannedOccurrences: [] }
        : { ...bucket, hasPlanned: bucket.hasPlanned || Boolean(planned[date]) }];
    }));
  }, [browse, calendar.data, timezone, calendarMonth.data, calendarMonth.isError]);
  const monthDay = Number(selectedDay.slice(-2));
  const monthDayStr = String(monthDay);
  const isReplacedSelectedDay = Boolean(
    canReadOwnDiary && !monthly.isError && monthly.data &&
      (Boolean(monthly.data.replacedDays?.includes(monthDayStr)) ||
        (monthly.data.replacesMonth && monthDay <= 30)),
  );
  const hasMonthPlan = canReadOwnDiary && !monthly.isError && monthly.data &&
    (isReplacedSelectedDay || Object.hasOwn(monthly.data.days, monthDayStr));
  const calendarDate = `${browse.year}-${String(browse.month + 1).padStart(2, '0')}-01`;
  const agenda = useAccountAgenda(user?.id ?? '', timezone, sheet === 'calendar' ? calendarDate : selectedDay, false, true);
  const coach = agenda.relations?.find(row => row.studentId === user?.id && row.status === 'ACTIVE');
  const invitations = agenda.requests?.filter(row => row.studentId === user?.id && row.requestedBy !== user?.id).length ?? 0;
  const meetingDays = new Set(agenda.confirmed.map(row => moment(row.startAt).tz(timezone).format('YYYY-MM-DD')));
  const meetings = agenda.confirmed.filter(row => moment(row.startAt).tz(timezone).format('YYYY-MM-DD') === selectedDay)
    .map(row => ({ ...row, name: agenda.names.get(row.studentId === user?.id ? row.trainerId ?? '' : row.studentId) || (row.studentId === user?.id ? 'Huấn luyện viên' : 'Học viên') }));
  const timeline = <HomeScheduleTimeline meetings={meetings} onMeeting={id => router.push(('/appointments/' + id) as never)} key={selectedDay} actor={user?.id ?? ''} timezone={timezone} date={selectedDay} now={now}
    plannedDay={hasMonthPlan ? plannerDayOrEmpty(monthly.data!.days, monthDay) : undefined}
    occurrences={hasMonthPlan && plannerReplacesWorkouts(monthly.data!, monthDay) ? [] : buckets[selectedDay]?.plannedOccurrences ?? []}
    loading={canReadOwnDiary && (schedule.isPending || monthly.isPending)} error={schedule.isError || (canReadOwnDiary && monthly.isError)} enabled={canReadOwnDiary} onRetry={() => { void schedule.refetch(); void monthly.refetch(); }} />;
  // Disabled queries are not loading forever on Trainer-only accounts.
  const unavailable = { data: undefined, isPending: false, isError: false, refetch: () => {} };

  return <SafeAreaView edges={['top']} style={styles.screen}>
    <ScrollView testID="student-daily-diary-home" style={styles.scrollCanvas} contentContainerStyle={styles.scroll}>
      <View style={styles.phone}>
        <View pointerEvents="none" style={styles.gradient} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text testID="home-greeting" accessibilityRole="header" style={styles.brand}>GymStar</Text>
        {user?.capabilities?.canCoach ? <Pressable accessibilityRole="button" accessibilityLabel="Học viên của tôi"
          onPress={() => router.push('/coaching' as never)} style={styles.arrow}><AppIcon name="coaching" size={24} color={colors.brand[600]} /></Pressable> : null}
        </View>
        {!canReadOwnDiary && user?.capabilities?.hasTrainerProfile && !later ? <View style={{ padding: 16, gap: 8, backgroundColor: colors.neutral[50], borderRadius: 20 }}>
          <Pressable accessibilityRole="button" style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}} onPress={() => router.push('/(onboarding)/student')}><Text style={styles.date}>Hoàn thiện hồ sơ cá nhân</Text><AppIcon name="chevron" color={colors.brand[600]} /></Pressable>
          <Pressable accessibilityRole="button" onPress={defer}><Text style={styles.timezone}>Để sau</Text></Pressable>
        </View> : null}
        {canReadOwnDiary || !user?.capabilities?.hasTrainerProfile ? <HomeMetricCards weightRef={weightOpener} energyRef={metricOpener} weight={canReadOwnDiary ? weight : unavailable} energy={canReadOwnDiary ? energy : unavailable} onOpen={open} /> : null}
        <View style={styles.section}>
          <View style={styles.dateNav}>
            <Pressable testID="home-prev-day" accessibilityRole="button" accessibilityLabel="Ngày trước" onPress={() => chooseDay(moment(selectedDay).subtract(1, 'day').format('YYYY-MM-DD'))} style={styles.arrow}><Text style={styles.arrowText}>‹</Text></Pressable>
            <Pressable ref={dateOpener} testID="home-date-picker" accessibilityRole="button" accessibilityLabel={`Chọn ngày, ${homeDateLabel(selectedDay, today)}`} onPress={() => open('calendar')} style={styles.dateButton}><Text style={styles.date}>{homeDateLabel(selectedDay, today)}</Text><AppIcon name="calendar" size={16} color={colors.neutral[700]} /></Pressable>
            <Pressable testID="home-next-day" accessibilityRole="button" accessibilityLabel="Ngày sau" onPress={() => chooseDay(moment(selectedDay).add(1, 'day').format('YYYY-MM-DD'))} style={styles.arrow}><Text style={styles.arrowText}>›</Text></Pressable>
          </View>
          {user?.timezone && user.timezone !== DEFAULT_APP_TIMEZONE ? <Text testID="home-account-timezone" style={styles.timezone}>Múi giờ tài khoản · {formatTimezoneDisplay(user.timezone)}</Text> : null}
          {coach || invitations > 0 ? <Pressable accessibilityRole="button" onPress={() => router.push('/appointments' as never)}
            style={{flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44}}>
            <AppIcon name="calendar" color={colors.brand[600]} />
            <Text style={[styles.date, {flex: 1}]}>Lịch hẹn{invitations ? ' · ' + invitations + ' chờ bạn' : ''}</Text>
            <AppIcon name="chevron" color={colors.brand[600]} />
          </Pressable> : null}
          {agenda.error ? <Pressable accessibilityRole="button" onPress={agenda.retry}><Text style={styles.date}>Thử tải lại lịch hẹn</Text></Pressable> : null}
          {timeline}
        </View>
      </View>
    </ScrollView>
    {sheet ? <GymStarSheet title={sheet === 'calendar' ? 'Chọn ngày' : sheet === 'weight' ? 'Cân nặng' : 'Năng lượng đã ghi'} onClose={close}>
      {sheet === 'calendar' ? <>
        {agenda.error ? <Pressable accessibilityRole="button" onPress={agenda.retry}><Text style={styles.date}>Thử tải lại lịch hẹn</Text></Pressable> : null}
        <ReadOnlyScheduleCalendar showLegend={false} meetingDays={meetingDays} year={browse.year} monthIndex={browse.month} today={today} selected={selectedDay} buckets={calendarBuckets} loading={canReadOwnDiary && (calendar.isPending || calendarMonth.isPending)} error={canReadOwnDiary && (calendar.isError || calendarMonth.isError)} onRetry={() => { if (canReadOwnDiary) { void calendar.refetch(); void calendarMonth.refetch(); } }} onMonth={delta => { const next = new Date(browse.year, browse.month + delta, 1); setBrowse({ year: next.getFullYear(), month: next.getMonth() }); }} onSelect={key => { chooseDay(key); close(); }} />
      </>
        : <HomeMetricDetail kind={sheet} weight={canReadOwnDiary ? weight : unavailable} energy={canReadOwnDiary ? energy : unavailable} />}
    </GymStarSheet> : null}
    {!shell?.hostedInTabs ? <StudentBottomNav activeTab="home" /> : null}
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.brand[500] }, scrollCanvas: { backgroundColor: colors.neutral[50] }, scroll: { alignItems: 'center', paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE },
  phone: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, paddingHorizontal: layout.prototypeScreenPadding, paddingTop: 25, minHeight: 500 },
  gradient: { position: 'absolute', top: 0, left: 0, right: 0, height: 260, backgroundColor: colors.neutral[50], backgroundImage: `linear-gradient(180deg, ${colors.brand[500]} 0%, ${colors.dashboard.gradientMid} 32%, ${colors.dashboard.gradientEnd} 68%, ${colors.neutral[50]} 100%)` },
  brand: { fontFamily: fontFamily.bold, fontWeight: '700', color: colors.neutral[0], fontSize: 24, lineHeight: 30, marginBottom: 25 },
  section: { marginTop: 22 }, dateNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 },
  timezone: { ...typography.caption, color: colors.neutral[500], textAlign: 'center', marginBottom: 8 },
  arrow: { minWidth: 44, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.neutral[0], borderWidth: 1, borderColor: colors.neutral[200] },
  arrowText: { color: colors.neutral[700], fontSize: 24 }, dateButton: { flexDirection: 'row', flex: 1, justifyContent: 'center', alignItems: 'center', gap: 6, minHeight: 44 }, date: { ...typography.caption, color: colors.neutral[700], flexShrink: 1, textAlign: 'center' },
});
