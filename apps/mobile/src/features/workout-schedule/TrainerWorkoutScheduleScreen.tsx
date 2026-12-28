import { Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import { getAuthSessionBinding } from '@/services/apiClient';
import { useStudentWorkoutMonth } from '../daily-diary/monthlyPlannerQueries';
import { isActivePlannedStatus } from '../daily-diary/dailyDiaryCalendar';
import { formatTemplateExerciseMeta, readOnlyTimeline } from '../daily-diary/plannerDraft';
import { scheduleSummary } from '@/features/workout-schedule/scheduleSummary';
import moment from 'moment-timezone';
import { screenBack } from '@/features/shared/screenBack';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { ApiError } from '@/types/auth';
import { rescheduleQueryKeys } from '@/features/ai-workout-reschedule/rescheduleQueries';
import type { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import { plannedWorkoutStatusLabels } from './scheduleDisplay';
import { useTrainerWorkoutSchedule, workoutScheduleQueryKeys } from './workoutScheduleQueries';

export function trainerMonth(anchor: number, offset: number, zone: string) {
  const start = moment(anchor).tz(zone).startOf('month').add(offset, 'months');
  return { from: start.toISOString(), until: start.clone().add(1, 'month').toISOString() };
}

function TrainerOccurrenceCard({ item, relationshipId, canContribute, zone }: { zone: string; item: PlannedWorkoutOccurrence; relationshipId: string; canContribute: boolean }) {
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const router = useRouter();
  return <AppCard testID={`trainer-calendar-occurrence-${item.occurrenceId}`}>
    <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>{item.sessionSummary?.name?.trim() || 'Buổi tập theo lịch'}</Text>
    <Text style={[styles.label, { color: theme.textPrimary }]}>Huấn luyện · {item.status === 'SCHEDULED' ? 'Đã xác nhận' : plannedWorkoutStatusLabels[item.status]}</Text>
    <Text style={[styles.body, { color: theme.textSecondary }]}>{scheduleSummary(item.plannedStartAt, item.plannedEndAt, item.timezone ? zone : null)}</Text>
    {item.planSummary?.planName && item.planSummary.planName.trim() !== item.sessionSummary?.name?.trim() &&
      <Text style={[styles.body, { color: theme.textSecondary }]}>{item.planSummary.planName}</Text>}
    {item.sessionSummary?.focus ? <Text style={[styles.body, { color: theme.textSecondary }]}>Trọng tâm: {item.sessionSummary.focus}</Text> : null}
    {item.status === 'SCHEDULED' ? <View style={styles.row}>

      {canContribute ? <AppButton testID={`trainer-propose-change-${item.occurrenceId}`}
        label="Đề xuất đổi hoặc hủy buổi này" variant="secondary"
        onPress={() => router.push(`/coaching/${relationshipId}/change-proposals/new?occurrenceId=${encodeURIComponent(item.occurrenceId)}` as never)} /> : null}
    </View> : null}
  </AppCard>;
}

export function TrainerWorkoutScheduleScreen({ relationshipId, pickChange = false, embedded = false }: { embedded?: boolean; relationshipId: string; pickChange?: boolean }) {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const trainerId = user?.id ?? '';
  const binding = getAuthSessionBinding();
  const relationshipQuery = useRelationshipDetail(relationshipId, true);
  const sharingQuery = useSharingSummary(relationshipId, true);
  const refetchRelationship = relationshipQuery.refetch;
  const refetchSharing = sharingQuery.refetch;
  const relationship = relationshipQuery.data?.relationship;
  const studentId = relationship?.studentId ?? '';
  const grant = sharingQuery.data?.items.find((item) => item.dataScope === 'WORKOUT_PLAN');
  const period = relationshipQuery.data?.currentPeriod;
  const scope = [trainerId, activeCapability, binding.authEpoch, binding.capabilityEpoch,
    relationshipId, studentId, period?.id, grant?.permissionId, grant?.version].join(':');
  const canView = relationship?.id === relationshipId && period?.mode === 'HUMAN_COACH' &&
    !!studentId && !!period.id && period.relationshipId === relationshipId && period.trainerId === trainerId && !period.endedAt &&
    sharingQuery.data?.relationshipId === relationshipId && sharingQuery.data.relationshipStatus === 'ACTIVE' &&
    !relationshipQuery.isError && !sharingQuery.isError && activeCapability === 'TRAINER' && relationship?.trainerId === trainerId && relationship.status === 'ACTIVE'
    && grant?.state === 'ALLOWED' && ['VIEW', 'CONTRIBUTE', 'MANAGE'].includes(grant.accessLevel ?? '');
  const canContribute = canView && ['CONTRIBUTE', 'MANAGE'].includes(grant?.accessLevel ?? '');
  const [verifiedScope, setVerifiedScope] = useState('');
  const focused = React.useRef(false);
  const [deniedScope, setDeniedScope] = useState('');
  const [anchor] = useState(() => Date.now());
  const [now, setNow] = useState(anchor);
  useEffect(() => {
    if (!pickChange) return;
    const tick = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(tick);
  }, [pickChange]);
  const [offset, setOffset] = useState(0);
  const zone = user?.timezone && moment.tz.zone(user.timezone) ? user.timezone : 'Asia/Ho_Chi_Minh';
  const range = useMemo(() => trainerMonth(anchor, offset, zone), [anchor, offset, zone]);
  const [selected, select] = useState<{scope:string; date:string} | null>(null);
  const calendarKey = JSON.stringify([scope, range.from, zone]);
  const day = selected?.scope === calendarKey ? selected.date : '';
  const dates = useMemo(() => {
    const start = moment(range.from).tz(zone).startOf('day');
    const days: string[] = [];
    while (start.valueOf() < Date.parse(range.until)) {
      days.push(start.format('YYYY-MM-DD'));
      start.add(1,'day');
    }
    return days;
  }, [range,zone]);
  const verified = verifiedScope === scope && canView && deniedScope !== scope;
  const query = useTrainerWorkoutSchedule(trainerId, studentId, range.from, range.until, verified, scope + '|' + zone);
  const month = moment(range.from).tz(zone);
  const personal = useStudentWorkoutMonth(scope, studentId, month.format('YYYY-MM'), zone, verified && !pickChange);
  const denied = [query.error, !pickChange && personal.error].some(error => error instanceof ApiError && [401, 403, 404].includes(error.status));
  const loaded = Array.from(new Map((query.data?.pages.flatMap(page => page.items).filter(item => item.studentId === studentId) ?? [])
    .map(item => [item.occurrenceId, item])).values());
  const items = pickChange ? loaded.filter(item => item.status === 'SCHEDULED' && Date.parse(item.plannedStartAt) > now) : loaded;
  const total = query.data?.pages[0]?.totalItems ?? 0;

  const clearCalendar = useCallback((subjectId: string) => {
    if (trainerId && subjectId) {
      client.removeQueries({ queryKey: ['planner-student-workouts', scope, subjectId] });
      client.removeQueries({ queryKey: workoutScheduleQueryKeys.trainer(trainerId, subjectId) });
      client.removeQueries({ queryKey: rescheduleQueryKeys.scope(trainerId, 'TRAINER', subjectId) });
    }
  }, [client, trainerId, scope]);

  const verifyAuthority = useCallback(async (isActive: () => boolean) => {
    setVerifiedScope('');
    if (activeCapability === 'TRAINER' && trainerId) {
      try {
        const [relation, sharing] = await Promise.all([refetchRelationship(), refetchSharing()]);
        if (!isActive()) return;
        const fresh = relation.data?.relationship;
        const permission = sharing.data?.items.find((entry) => entry.dataScope === 'WORKOUT_PLAN');
        const allowed = !relation.isError && !sharing.isError && fresh?.trainerId === trainerId
          && fresh.status === 'ACTIVE' && permission?.state === 'ALLOWED'
          && ['VIEW', 'CONTRIBUTE', 'MANAGE'].includes(permission.accessLevel ?? '');
        if (allowed) { setDeniedScope(''); setVerifiedScope(scope); }
        else { clearCalendar(studentId); if (fresh?.studentId !== studentId) clearCalendar(fresh?.studentId ?? ''); setDeniedScope(scope); }
      } catch { if (isActive()) { clearCalendar(studentId); setDeniedScope(scope); } }
    } else { clearCalendar(studentId); setDeniedScope(scope); }
  }, [activeCapability, clearCalendar, refetchRelationship, refetchSharing, scope, studentId, trainerId]);

  // Recheck the current Coaching/Sharing boundary on every navigation focus. Cached grants do not authorize a read.
  useFocusEffect(useCallback(() => {
    let active = true;
    focused.current = true;
    void verifyAuthority(() => active);
    return () => { active = false; focused.current = false; setVerifiedScope(''); clearCalendar(studentId); };
  }, [clearCalendar, studentId, verifyAuthority]));

  useEffect(() => {
    if (!studentId || (canView && deniedScope !== scope)) return;
    clearCalendar(studentId);
  }, [canView, clearCalendar, deniedScope, scope, studentId]);

  useEffect(() => {
    if (!denied || deniedScope === scope) return;
    let active = true;
    // Query removal is external cache cleanup; latch authority loss before another query can be enabled.
    void Promise.resolve().then(() => { if (active) setDeniedScope(scope); });
    return () => { active = false; };
  }, [denied, deniedScope, scope]);

  const header = <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" style={{ width: 44, height: 44, justifyContent: 'center' }}
        onPress={() => screenBack(router, ('/coaching/' + relationshipId) as never)}>
        <AppIcon name="back" color={theme.primary} />
      </Pressable>
      <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary, flex: 1 }]}>{pickChange ? 'Chọn buổi để đổi hoặc hủy' : 'Lịch tập học viên'}</Text>
    </View>;
  const state = (body: React.ReactNode) => embedded ? <View>{body}</View> : <ScrollView contentContainerStyle={styles.content}>{header}{body}</ScrollView>;
  if (activeCapability !== 'TRAINER') return state(<AppCard state="info" icon="shield" title="Chỉ dành cho huấn luyện viên" message="Bạn chưa có quyền thực hiện thao tác này." />);
  if (relationshipQuery.isPending || sharingQuery.isPending || (!verified && deniedScope !== scope && canView))
    return state(<AppCard state="loading" title="Đang kiểm tra quyền xem lịch" message="Vui lòng chờ." />);
  if (!verified || denied || relationshipQuery.isError || sharingQuery.isError)
    return state(<AppCard state="error" testID="trainer-calendar-denied" title="Không thể xem lịch tập" message="Quan hệ hoặc quyền xem kế hoạch không còn hiệu lực. Không hiển thị dữ liệu lịch đã lưu trước đó."
      onRetry={() => { setDeniedScope(''); void verifyAuthority(() => focused.current); }} />);

  const failed = query.isError || (!pickChange && personal.isError);
  const refreshing = query.isPending || (query.isFetching && !query.data) || (!pickChange && personal.isPending);
  const localDate = (item: PlannedWorkoutOccurrence) => moment(item.plannedStartAt).tz(zone).format('YYYY-MM-DD');
  const personalDays = pickChange || failed || refreshing ? [] : dates.flatMap(date => {
    const plan = personal.data?.days[Number(date.slice(-2))];
    if (!plan?.exercises.length) return [];
    const exercises = readOnlyTimeline({title: '', workoutTime: plan.workoutTime, exercises: plan.exercises, meals: []})
      .filter(entry => entry.kind === 'exercise');
    return [{date, exercises}];
  });
  const scheduled = new Set(failed || refreshing ? [] : items.filter(item => isActivePlannedStatus(item.status)).map(localDate));
  personalDays.forEach(entry => scheduled.add(entry.date));
  const rows = [
    ...personalDays.map(entry => ({date: entry.date, time: entry.exercises[0]?.time || '', entry})),
    ...items.map(item => ({date: localDate(item), time: moment(item.plannedStartAt).tz(zone).format('HH:mm'), item})),
  ].filter(row => !day || row.date === day).sort((a,b) => a.date.localeCompare(b.date) || Number(!a.time) - Number(!b.time) || a.time.localeCompare(b.time));
  const proposalDate = day ? '?date=' + day : '';
  const Container = embedded ? View : ScrollView;
  return <Container testID="trainer-workout-schedule-screen"  style={[embedded ? {gap: 12} : styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={embedded ? undefined : [styles.content, { width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }]}>
    {!embedded && header}
    {!embedded && <Text style={[styles.body, {color: theme.textSecondary}]}>{relationship?.counterparty.displayName}</Text>}
    <AppCard style={{paddingHorizontal: spacing.sm}}>
      <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
        <Pressable testID="trainer-calendar-previous" accessibilityRole="button" accessibilityLabel="Tháng trước"
          style={{padding:12,minHeight:44,minWidth:44}} onPress={() => setOffset(value => value - 1)}>
          <AppIcon name="back" color={theme.primary} />
        </Pressable>
        <Text style={[styles.h2,{color:theme.textPrimary}]}>Tháng {month.format('M/YYYY')}</Text>
        <Pressable testID="trainer-calendar-next" accessibilityRole="button" accessibilityLabel="Tháng sau"
          style={{padding:12,minHeight:44,minWidth:44}} onPress={() => setOffset(value => value + 1)}>
          <AppIcon name="arrow" color={theme.primary} />
        </Pressable>
      </View>
      <View style={{flexDirection:'row',flexWrap:'wrap'}}>
        {['T2','T3','T4','T5','T6','T7','CN'].map(label =>
          <Text key={label} style={{width:'14.28%',textAlign:'center',color:theme.textSecondary}}>{label}</Text>)}
        {Array.from({length:month.isoWeekday()-1},(_,i) => <View key={i} style={{width:'14.28%'}} />)}
        {dates.map(date => {
          const active = day === date;
          const local = moment.utc(date);
          return <Pressable key={date} accessibilityRole="button" accessibilityState={{selected:active}}
            accessibilityLabel={local.format('DD/MM/YYYY') + (scheduled.has(date) ? ', có lịch' : '')}
            onPress={() => select({scope:calendarKey,date:active ? '' : date})}
            style={{width:'14.28%',height:44,justifyContent:'center',alignItems:'center',borderRadius:14,backgroundColor:active ? theme.primary : theme.surface}}>
            <Text style={{color:active ? '#fff' : theme.textPrimary}}>{local.date()}</Text>
            {scheduled.has(date) ? <View style={{position:'absolute',bottom:4,width:5,height:5,borderRadius:3,backgroundColor:active ? '#fff' : theme.primary}} /> : null}
          </Pressable>;
        })}
      </View>
      {day ? <AppButton label="Tất cả các ngày" variant="ghost" onPress={() => select(null)} /> : null}
    </AppCard>
    {!pickChange ? <NavigationAction testID="open-trainer-change-proposals" onPress={() => router.push((`/coaching/${relationshipId}/schedule-proposals` + proposalDate) as never)} title="Đề xuất lịch tập" accessibilityLabel="Đề xuất lịch tập" icon="calendar" /> : null}
    {refreshing && !failed ? <AppCard state="loading" title="Đang tải lịch tập" message="Vui lòng chờ." /> : null}
    {failed ? <AppCard state="error" testID="trainer-calendar-error" title="Không thể tải lịch tập" message="Không thể kết nối hoặc máy chủ đang gặp sự cố. Hãy thử lại." onRetry={() => { void query.refetch(); if (!pickChange) void personal.refetch(); }} /> : null}
    {!failed && !refreshing && !day && !personalDays.length && items.length === 0 && !query.hasNextPage ? <AppCard state="empty" testID="trainer-calendar-empty" title={pickChange ? "Tháng này chưa có buổi để đổi hoặc hủy" : "Chưa có buổi tập trong khoảng này"} /> : null}
    {pickChange && canContribute && query.isSuccess && !refreshing && !query.hasNextPage &&
      !items.some(item => item.status === 'SCHEDULED' && Date.parse(item.plannedStartAt) > now) ? <>
      {items.length ? <AppCard state="empty" title="Không còn buổi sắp tới để thay đổi trong tháng này" /> : null}
      <AppButton variant="secondary" label="Xem tháng sau" onPress={() => setOffset(value => value + 1)} />
      <AppButton label="Đề xuất lịch tập" onPress={() => router.push(('/coaching/' + relationshipId + '/schedule-proposals/new' + proposalDate) as never)} />
    </> : null}
    {!failed && !refreshing ? <>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{pickChange ? items.length + ' buổi có thể thay đổi' + (query.hasNextPage ? ' đã tải' : '') :
        total + ' bản ghi huấn luyện · ' + personalDays.length + ' ngày tập cá nhân'}</Text>
      {query.hasNextPage && !pickChange && <Text style={[styles.body,{color:theme.textSecondary}]}>Dấu lịch chỉ gồm các buổi đã tải.</Text>}
      {day && !rows.length && <Text style={[styles.body,{color:theme.textSecondary}]}>
        {query.hasNextPage ? 'Tải thêm để tìm buổi trong ngày.' : 'Chưa có buổi trong khoảng đã chọn.'}
      </Text>}
      {rows.map(row => 'entry' in row ? (
        <AppCard key={row.date} testID={'trainer-personal-' + row.date}>
          <Text accessibilityRole="header" style={[styles.h2,{color:theme.textPrimary}]}>Tập cá nhân · {moment.utc(row.date).format('DD/MM/YYYY')}</Text>
          {row.entry.exercises.map(({itemId, exercise, time}) => (
            <View key={itemId}>
              <Text style={[styles.label,{color:theme.textPrimary}]}>{time || 'Chưa chọn giờ'} · {exercise.name}</Text>
              <Text style={[styles.body,{color:theme.textSecondary}]}>{formatTemplateExerciseMeta(exercise)}</Text>
            </View>
          ))}
        </AppCard>
      ) : <TrainerOccurrenceCard key={row.item.occurrenceId} item={row.item} zone={zone} relationshipId={relationshipId}
        canContribute={canContribute && (!pickChange || Date.parse(row.item.plannedStartAt) > now)} />)}
      {query.hasNextPage ? <AppButton testID="trainer-calendar-load-more" label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm buổi tập'} variant="secondary" loading={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} /> : null}
    </> : null}

  </Container>;
}
