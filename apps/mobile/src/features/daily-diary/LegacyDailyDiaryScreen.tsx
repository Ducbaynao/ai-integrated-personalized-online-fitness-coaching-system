import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { getAuthSessionBinding } from '@/services/apiClient';
import type { NutritionDraftStore } from './components/DayNutritionLogger';
import { useStudentTabShell } from './StudentTabShellContext';
import { useAuth } from '@/features/auth/AuthContext';
import { CapabilitySwitcher } from '@/components/CapabilitySwitcher';
import { AppIcon } from '@/design-system/components/AppIcon';
import {
  STUDENT_BOTTOM_NAV_CLEARANCE,
  StudentBottomNav,
} from '@/design-system/components/StudentBottomNav';
import { colors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { DEFAULT_APP_TIMEZONE, formatTimezoneDisplay } from '@/features/shared/timezoneUtils';
import {
  buildMonthDayBuckets,
  getTodayInTimezone,
  resolveDiaryTimezone,
} from './dailyDiaryCalendar';
import {
  dailyDiaryQueryKeys,
  useDiaryExecutions,
  useDiaryMonthSchedule,
  useDiaryMonthNutrition,
  useSevenDayEnergy,
  useSevenDayWeight,
} from './dailyDiaryQueries';
import { WeightSummaryCard } from './components/WeightSummaryCard';
import { EnergySummaryCard } from './components/EnergySummaryCard';
import { MonthlyDiaryCalendar } from './components/MonthlyDiaryCalendar';
import { CoachRescheduleModal } from './coach/CoachRescheduleModal';
import { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import { DayDiaryModal } from './components/DayDiaryModal';

export function LegacyDailyDiaryScreen() {
  const router = useRouter();
  const client = useQueryClient();
  const { user } = useAuth();
  const studentId = user?.id ?? '';
  const binding = getAuthSessionBinding();
  const draftSession = studentId + ':' + binding.authEpoch + ':' + binding.capabilityEpoch;
  const drafts = useMemo(() => ({ session: draftSession, store: new Map() as NutritionDraftStore }), [draftSession]);

  const hasStudent = Boolean(user?.capabilities?.hasStudentProfile);
  // Existing Nutrition/F06 and Measurements writers retain their own flows. Refetch this
  // actor's diary on return so those successful writes appear without waiting for staleTime.
  useFocusEffect(useCallback(() => {
    if (hasStudent && studentId) {
      void client.invalidateQueries({
        queryKey: dailyDiaryQueryKeys.all,
        predicate: (query) => query.queryKey.includes(studentId),
      });
    }
  }, [client, hasStudent, studentId]));
  const isDualRole =
    Boolean(user?.capabilities?.hasStudentProfile) &&
    Boolean(user?.capabilities?.hasTrainerProfile);

  const diaryTimezone = resolveDiaryTimezone(user?.timezone);
  const todayKey = useMemo(() => getTodayInTimezone(diaryTimezone), [diaryTimezone]);
  const [initialYear, initialMonth] = useMemo(() => {
    const [y, m] = todayKey.split('-').map(Number);
    return [y || new Date().getFullYear(), (m ? m - 1 : new Date().getMonth())];
  }, [todayKey]);

  const tabShell = useStudentTabShell();
  const [year, setYear] = useState(initialYear);
  const [monthIndex, setMonthIndex] = useState(initialMonth);
  const [moving, setMoving] = useState(false);
  const [moveRequest, setMoveRequest] = useState<{ items: PlannedWorkoutOccurrence[]; destinationDay?: string } | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const interactionLocked = moving || Boolean(selectedDay) || Boolean(moveRequest);
  useEffect(() => {
    if (!tabShell) return;
    if (interactionLocked) tabShell.acquireSwipeLock('home-interaction');
    else tabShell.releaseSwipeLock('home-interaction');
    return () => tabShell.releaseSwipeLock('home-interaction');
  }, [tabShell, interactionLocked]);

  const weightQuery = useSevenDayWeight(studentId, todayKey, diaryTimezone, hasStudent);
  const energyQuery = useSevenDayEnergy(studentId, todayKey, diaryTimezone, hasStudent);
  const scheduleQuery = useDiaryMonthSchedule(studentId, year, monthIndex, diaryTimezone, hasStudent);
  const monthNutritionQuery = useDiaryMonthNutrition(studentId, year, monthIndex, diaryTimezone, hasStudent);
  const executionsQuery = useDiaryExecutions(studentId, hasStudent);

  const monthBuckets = useMemo(() => {
    const base = buildMonthDayBuckets(
      year,
      monthIndex,
      scheduleQuery.data ?? [],
      executionsQuery.data ?? [],
      diaryTimezone
    );
    for (const date of monthNutritionQuery.data ?? []) {
      if (base[date]) base[date].hasLoggedWorkout = true;
    }
    return base;
  }, [year, monthIndex, scheduleQuery.data, executionsQuery.data, monthNutritionQuery.data, diaryTimezone]);

  const handleChangeMonth = (delta: number) => {
    const d = new Date(year, monthIndex + delta, 1);
    setYear(d.getFullYear());
    setMonthIndex(d.getMonth());
  };

  const handleJumpToday = () => {
    const [y, m] = todayKey.split('-').map(Number);
    if (y && m) {
      setYear(y);
      setMonthIndex(m - 1);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <ScrollView
        testID="student-daily-diary-home"
        scrollEnabled={!moving}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE },
        ]}
      >
        <View style={[styles.content, { maxWidth: layout.mobileContentMaxWidth }]}>
          {isDualRole ? <CapabilitySwitcher /> : null}

          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.eyebrow}>NHỊP TẬP</Text>
              <Text testID="home-greeting" accessibilityRole="header" style={styles.title}>
                Chào {user?.displayName || 'bạn'}!
              </Text>
              <Text style={styles.subtitle}>Mỗi ngày, tốt hơn.</Text>
              {user?.timezone && user.timezone !== DEFAULT_APP_TIMEZONE ? (
                <Text style={styles.timezoneNote}>
                  Múi giờ tài khoản: {formatTimezoneDisplay(user.timezone)}
                </Text>
              ) : null}
            </View>

            <View style={styles.headerActions}>
              <Pressable
                testID="home-notifications-button"
                accessibilityRole="button"
                accessibilityLabel="Thông báo"
                onPress={() => router.push('/notifications' as never)}
                style={styles.headerIconBtn}
              >
                <AppIcon name="bell" size={22} color={colors.brand[700]} />
              </Pressable>
            </View>
          </View>

          <View style={styles.statsSection}>
            <View style={styles.sectionHead}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Nhịp độ của bạn
              </Text>
              <View style={styles.tag}>
                <Text style={styles.tagText}>7 ngày gần nhất</Text>
              </View>
            </View>

            <WeightSummaryCard
              summary={weightQuery.data}
              isLoading={weightQuery.isPending}
              isError={weightQuery.isError}
              onRetry={() => void weightQuery.refetch()}
              onPress={() => router.push('/measurements' as never)}
            />

            <EnergySummaryCard
              energy={energyQuery.data}
              todayKey={todayKey}
              isLoading={energyQuery.isPending}
              isError={energyQuery.isError}
              onRetry={() => void energyQuery.refetch()}
              onPress={() => router.push('/nutrition' as never)}
            />
          </View>

          <MonthlyDiaryCalendar
            key={draftSession}
            moveContext={draftSession + ':' + diaryTimezone}
            onMoveActive={setMoving}
            onMove={(items, destinationDay) => setMoveRequest({ items, destinationDay })}
            year={year}
            monthIndex={monthIndex}
            todayKey={todayKey}
            buckets={monthBuckets}
            isLoading={scheduleQuery.isPending || executionsQuery.isPending || monthNutritionQuery.isPending}
            isError={scheduleQuery.isError || executionsQuery.isError || monthNutritionQuery.isError}
            onRetry={() => {
              void scheduleQuery.refetch();
              void executionsQuery.refetch();
              void monthNutritionQuery.refetch();
            }}
            onChangeMonth={handleChangeMonth}
            onJumpToday={handleJumpToday}
            onSelectDay={(dateKey) => setSelectedDay(dateKey)}
          />

          <Text style={styles.footerHint}>
            Một ngày, một nơi cho tập luyện và ăn uống.
          </Text>
        </View>
      </ScrollView>

      {moveRequest ? <CoachRescheduleModal studentId={studentId} {...moveRequest} onClose={() => setMoveRequest(null)} onApplied={() => { setMoveRequest(null); void scheduleQuery.refetch(); }} /> : null}
      {selectedDay ? (
        <DayDiaryModal
          visible
          nutritionDraftStore={drafts.store}
          dateKey={selectedDay}
          todayKey={todayKey}
          studentId={studentId}
          timezone={diaryTimezone}
          userTimezone={user?.timezone}
          bucket={monthBuckets[selectedDay]}
          onClose={() => setSelectedDay(null)}
          onOpenOccurrence={(occurrenceId) => {
            setSelectedDay(null);
            router.push(`/workouts/schedule/${occurrenceId}` as never);
          }}
          onOpenExecution={(executionId) => {
            setSelectedDay(null);
            router.push(`/workouts/${executionId}` as never);
          }}
          onOpenWorkoutPlans={() => {
            setSelectedDay(null);
            router.push('/workout-plans' as never);
          }}
          onOpenNutritionDay={(day, tz) => {
            setSelectedDay(null);
            router.push({ pathname: '/nutrition', params: { day, timezone: tz } } as never);
          }}
          onOpenMeasurements={() => {
            setSelectedDay(null);
            router.push('/measurements' as never);
          }}
        />
      ) : null}

      {!tabShell?.hostedInTabs ? <StudentBottomNav activeTab="home" variant="light" /> : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#FAF9FD',
  },
  scrollContent: {
    padding: layout.mobileScreenPadding,
    alignItems: 'center',
  },
  content: {
    width: '100%',
    gap: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  headerText: { flex: 1, gap: 2 },
  eyebrow: {
    fontFamily: fontFamily.bold, fontWeight: '700',
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 1.5,
    color: '#7055DB',
  },
  title: {
    ...typography.h1,
    color: '#25223A',
  },
  subtitle: {
    ...typography.bodySmall,
    color: '#777488',
  },
  timezoneNote: {
    ...typography.caption,
    color: '#59458C',
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  headerIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: colors.brand[50],
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsSection: { gap: spacing.md },
  sectionHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: { ...typography.h3, color: '#25223A' },
  tag: {
    backgroundColor: '#EEEBF8',
    borderRadius: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  tagText: { ...typography.caption, color: '#6F638C' },
  footerHint: {
    ...typography.caption,
    color: '#777488',
    textAlign: 'center',
    marginTop: spacing.xs,
  },
});
