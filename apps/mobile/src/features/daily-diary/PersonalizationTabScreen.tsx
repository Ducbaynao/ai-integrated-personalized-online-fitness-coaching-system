import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { getAuthSessionBinding } from '@/services/apiClient';
import { queryReadScope, assertQueryReadScope } from '@/features/shared/queryReadScope';
import { coachingApi } from '@/services/coachingApi';
import { workoutScheduleApi } from '@/services/workoutScheduleApi';
import { CoachingRelationship } from '@/types/coaching';
import { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import { useAuth } from '@/features/auth/AuthContext';
import { AppButton } from '@/design-system/components/AppButton';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { colors } from '@/design-system/tokens/colors';
import { layout } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { buildMonthDayBuckets, getTodayInTimezone, resolveDiaryTimezone, getMonthQueryBounds } from './dailyDiaryCalendar';
import { useDiaryMonthSchedule } from './dailyDiaryQueries';
import { ReadOnlyScheduleCalendar } from './components/ReadOnlyScheduleCalendar';
import { GymStarSheet } from './components/GymStarSheet';
import { HomeScheduleTimeline } from './components/HomeScheduleTimeline';
import { emptyPlannerDay, PlannerDayDraft, plannerDraftKey } from './plannerDraft';
import { PlannerDayEditor } from './components/PlannerDayEditor';
import { PlannerProposals } from './components/PlannerProposals';
import { PlannerLibrary } from './components/PlannerLibrary';
import { useStudentTabShell } from './StudentTabShellContext';

/** Shared planner: all saved writes remain in authorized existing domain screens. */
export function PersonalizationTabScreen() {
  const router = useRouter();
  const shell = useStudentTabShell();
  const params = useLocalSearchParams<{ relationshipId?: string }>();
  const binding = getAuthSessionBinding();
  const [relationshipId, setRelationshipId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [library, setLibrary] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, PlannerDayDraft>>({});
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const { user, activeCapability } = useAuth();
  const self = activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);
  const trainer = activeCapability === 'TRAINER' && Boolean(user?.capabilities?.canCoach);
  const relationships = useQuery({ queryKey: ['planner-relationships', user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch], enabled: trainer, gcTime: 0, queryFn: async ({ signal }) => {
    const scope = queryReadScope(binding, signal);
    const rows: CoachingRelationship[] = [];
    for (let page = 0; ; page++) { assertQueryReadScope(scope); const result = await coachingApi.getRelationships(page, 20, scope); assertQueryReadScope(scope); rows.push(...result.items); if (result.items.length < 20) break; }
    return rows.filter(row => row.trainerId === user?.id && row.status === 'ACTIVE');
  } });
  const recipient = !relationships.isError ? relationships.data?.find(row => row.id === (relationshipId ?? params.relationshipId)) : undefined;
  const subject = self ? user?.id ?? '' : recipient?.studentId ?? '';
  const owner = JSON.stringify([user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch, subject]);
  const timezone = resolveDiaryTimezone(user?.timezone);
  const today = getTodayInTimezone(timezone);
  const [browse, setBrowse] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }));
  const query = useDiaryMonthSchedule(user?.id ?? '', browse.year, browse.month, timezone, self);
  const bounds = getMonthQueryBounds(browse.year, browse.month, timezone);
  const trainerSchedule = useQuery({ queryKey: ['planner-trainer-month', owner, browse.year, browse.month, timezone], gcTime: 0, enabled: trainer && !!recipient, queryFn: async ({ signal }) => {
    const scope = queryReadScope(binding, signal);
    const rows: PlannedWorkoutOccurrence[] = [];
    for (let page = 0; ; page++) { assertQueryReadScope(scope); const result = await workoutScheduleApi.listForTrainer(subject, bounds.fromIso, bounds.untilIso, page, 100, scope); assertQueryReadScope(scope); rows.push(...result.items); if (page + 1 >= result.totalPages || !result.items.length) break; } return rows;
  } });
  const schedule = self ? query : trainerSchedule;
  const buckets = useMemo(() => buildMonthDayBuckets(browse.year, browse.month, schedule.data ?? [], [], timezone), [browse, schedule.data, timezone]);
  const draftKey = plannerDraftKey(user?.id ?? '', activeCapability ?? '', binding.authEpoch, binding.capabilityEpoch, subject, selectedDay ?? today);
  const draft = drafts[draftKey] ?? emptyPlannerDay();
  const setDraft = (next: PlannerDayDraft) => setDrafts(previous => ({ ...previous, [draftKey]: next }));
  const manage = () => { setSelectedDay(null); setLibrary(false); setEditing(false); router.push((self ? '/workouts/schedule' : `/coaching/${recipient?.id}/program`) as never); };
  const snapshot = Object.fromEntries(Object.entries(drafts).flatMap(([key, value]) => { const parts = JSON.parse(key) as unknown[]; return JSON.stringify(parts.slice(0, 5)) === JSON.stringify([user?.id ?? '', activeCapability ?? '', binding.authEpoch, binding.capabilityEpoch, subject]) ? [[String(parts[5]), value]] : []; }));
  React.useEffect(() => {
    if (!shell || (!selectedDay && !library)) return;
    shell.acquireSwipeLock('personalize-preview');
    return () => shell.releaseSwipeLock('personalize-preview');
  }, [shell, selectedDay, library]);
  return <SafeAreaView edges={['top']} style={styles.screen}><ScrollView testID="personalization-tab" contentContainerStyle={styles.scroll}>
    <View style={styles.phone}>
      <Text accessibilityRole="header" style={styles.title}>Cá nhân hóa</Text>
      <Text style={styles.subtitle}>Lịch tập & bữa ăn của bạn</Text>
      {trainer ? <View style={styles.calendar}><Text style={styles.note}>Thiết kế lịch cho</Text>{relationships.isPending ? <Text style={styles.note}>Đang tải học viên…</Text> : relationships.isError ? <AppButton label="Thử lại học viên" variant="secondary" onPress={() => void relationships.refetch()} /> : !relationships.data?.length ? <Text style={styles.note}>Chưa có học viên trong quan hệ hiện hành.</Text> : relationships.data.map(row => <AppButton key={row.id} label={row.counterparty.displayName || 'Học viên'} variant={recipient?.id === row.id ? 'primary' : 'secondary'} onPress={() => { setRelationshipId(row.id); setSelectedDay(null); setEditing(false); setLibrary(false); }} />)}</View> : null}
      <AppButton label="Kho giáo án" icon="knowledge" variant="secondary" disabled={!subject} onPress={() => setLibrary(true)} />
      {self || recipient ? <>
        <View style={styles.calendar}><ReadOnlyScheduleCalendar year={browse.year} monthIndex={browse.month} today={today} selected={selectedDay ?? ''} buckets={buckets} loading={schedule.isPending} error={schedule.isError} onRetry={() => void schedule.refetch()} onMonth={delta => { const date = new Date(browse.year, browse.month + delta, 1); setBrowse({ year: date.getFullYear(), month: date.getMonth() }); }} onSelect={day => { setEditing(false); setSelectedDay(day); }} /></View>
        <Text style={styles.note}>Chạm ngày để xem lịch hoặc soạn kế hoạch. Dời cả ngày gồm bài tập và bữa ăn chưa được hỗ trợ.</Text>
        <NavigationAction icon="workout" title="Giáo án tập luyện" accessibilityLabel="Giáo án tập luyện" onPress={() => router.push((self ? '/workout-plans' : `/coaching/${recipient?.id}/program`) as never)} />
        <NavigationAction icon="calendar" title="Lịch tập và đề xuất" accessibilityLabel="Lịch tập và đề xuất" onPress={() => router.push((self ? '/workouts/schedule' : `/coaching/${recipient?.id}/workout-schedule`) as never)} />
      </> : <>
        <Text style={styles.note}>Chọn học viên trong quan hệ huấn luyện để xem và thiết kế giáo án theo quyền được chia sẻ.</Text>
        <AppButton label="Học viên và quan hệ huấn luyện" icon="coaching" onPress={() => router.push('/coaching' as never)} />
      </>}
      {self ? <PlannerProposals actor={user?.id ?? ''} enabled={!shell || shell.activeTab === 'personalize'} /> : null}
      <NavigationAction icon="knowledge" title="Danh mục bài tập" accessibilityLabel="Danh mục bài tập" onPress={() => router.push('/exercises' as never)} />
    </View>
  </ScrollView>{library && subject ? <PlannerLibrary key={owner} date={selectedDay ?? today} days={snapshot} onClose={() => setLibrary(false)} onWorkoutPlans={manage} /> : selectedDay && subject ? editing && selectedDay >= today ? <PlannerDayEditor key={draftKey} date={selectedDay} draft={draft} onChange={setDraft} onClose={() => setSelectedDay(null)} onLibrary={() => setLibrary(true)} onManage={manage} /> : <GymStarSheet title={`Lịch ngày ${selectedDay.split('-').reverse().join('/')}`} onClose={() => setSelectedDay(null)}><HomeScheduleTimeline actor={user?.id ?? ''} timezone={timezone} date={selectedDay} now={new Date()} occurrences={buckets[selectedDay]?.plannedOccurrences ?? []} loading={schedule.isPending} error={schedule.isError} enabled={!!subject} onRetry={() => void schedule.refetch()} />{selectedDay >= today ? <AppButton label="Soạn kế hoạch ngày" variant="secondary" onPress={() => setEditing(true)} /> : <Text style={styles.note}>Ngày đã qua · Chỉ xem</Text>}<AppButton label="Quản lý lịch tập đã lưu" variant="secondary" onPress={manage} /></GymStarSheet> : null}</SafeAreaView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral[50] }, scroll: { alignItems: 'center', paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE },
  phone: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, padding: 22, gap: 16, backgroundImage: `linear-gradient(180deg, ${colors.brand[500]} 0px, ${colors.dashboard.gradientMid} 100px, ${colors.neutral[50]} 220px)` },
  subtitle: { ...typography.bodySmall, color: colors.neutral[0], marginTop: -12 },
  title: { ...typography.h1, color: colors.neutral[0], marginBottom: 9 }, calendar: { marginHorizontal: -10, backgroundColor: colors.neutral[0], padding: 12, borderRadius: 20, borderWidth: 1, borderColor: colors.neutral[200] }, note: { ...typography.bodySmall, color: colors.neutral[900] },
});
