import { scheduleSummary } from '@/features/workout-schedule/scheduleSummary';
import moment from 'moment-timezone';
import { screenBack } from '@/features/shared/screenBack';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { layout } from '@/design-system/tokens/spacing';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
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

function TrainerOccurrenceCard({ item, relationshipId, canContribute }: { item: PlannedWorkoutOccurrence; relationshipId: string; canContribute: boolean }) {
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const router = useRouter();
  return <AppCard testID={`trainer-calendar-occurrence-${item.occurrenceId}`}>
    <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>{item.sessionSummary?.name?.trim() || 'Buổi tập theo lịch'}</Text>
    <Text style={[styles.label, { color: theme.textPrimary }]}>{plannedWorkoutStatusLabels[item.status]}</Text>
    <Text style={[styles.body, { color: theme.textSecondary }]}>{scheduleSummary(item.plannedStartAt, item.plannedEndAt, item.timezone)}</Text>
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
  const scope = `${trainerId}:${relationshipId}`;
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const sharingQuery = useSharingSummary(relationshipId);
  const refetchRelationship = relationshipQuery.refetch;
  const refetchSharing = sharingQuery.refetch;
  const relationship = relationshipQuery.data?.relationship;
  const studentId = relationship?.studentId ?? '';
  const grant = sharingQuery.data?.items.find((item) => item.dataScope === 'WORKOUT_PLAN');
  const canView = activeCapability === 'TRAINER' && relationship?.trainerId === trainerId && relationship.status === 'ACTIVE'
    && grant?.state === 'ALLOWED' && ['VIEW', 'CONTRIBUTE', 'MANAGE'].includes(grant.accessLevel ?? '');
  const canContribute = canView && ['CONTRIBUTE', 'MANAGE'].includes(grant?.accessLevel ?? '');
  const [verifiedScope, setVerifiedScope] = useState('');
  const [deniedScope, setDeniedScope] = useState('');
  const [anchor] = useState(() => Date.now());
  const [now, setNow] = useState(anchor);
  useEffect(() => {
    if (!pickChange) return;
    const tick = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(tick);
  }, [pickChange]);
  const [offset, setOffset] = useState(0);
  const zone = user?.timezone || 'Asia/Ho_Chi_Minh';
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
  const query = useTrainerWorkoutSchedule(trainerId, studentId, range.from, range.until, verified);
  const denied = query.error instanceof ApiError && [403, 404].includes(query.error.status);
  const loaded = Array.from(new Map((query.data?.pages.flatMap(page => page.items).filter(item => item.studentId === studentId) ?? [])
    .map(item => [item.occurrenceId, item])).values());
  const items = pickChange ? loaded.filter(item => item.status === 'SCHEDULED' && Date.parse(item.plannedStartAt) > now) : loaded;
  const total = query.data?.pages[0]?.totalItems ?? 0;

  const clearCalendar = useCallback((subjectId: string) => {
    if (trainerId && subjectId) {
      client.removeQueries({ queryKey: workoutScheduleQueryKeys.trainer(trainerId, subjectId) });
      client.removeQueries({ queryKey: rescheduleQueryKeys.scope(trainerId, 'TRAINER', subjectId) });
    }
  }, [client, trainerId]);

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
    void verifyAuthority(() => active);
    return () => { active = false; clearCalendar(studentId); };
  }, [clearCalendar, studentId, verifyAuthority]));

  useEffect(() => {
    if (!studentId || (canView && !denied)) return;
    clearCalendar(studentId);
  }, [canView, clearCalendar, denied, studentId]);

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
      <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary, flex: 1 }]}>{pickChange ? 'Chọn buổi để đổi hoặc hủy' : 'Lịch tập đã xác nhận'}</Text>
    </View>;
  const state = (body: React.ReactNode) => embedded ? <View>{body}</View> : <ScrollView contentContainerStyle={styles.content}>{header}{body}</ScrollView>;
  if (activeCapability !== 'TRAINER') return state(<AppCard state="info" icon="shield" title="Chỉ dành cho huấn luyện viên" message="Bạn chưa có quyền thực hiện thao tác này." />);
  if (relationshipQuery.isPending || sharingQuery.isPending || (!verified && deniedScope !== scope && canView))
    return state(<AppCard state="loading" title="Đang kiểm tra quyền xem lịch" message="Vui lòng chờ." />);
  if (!verified || denied || relationshipQuery.isError || sharingQuery.isError)
    return state(<AppCard state="error" testID="trainer-calendar-denied" title="Không thể xem lịch tập" message="Quan hệ hoặc quyền xem kế hoạch không còn hiệu lực. Không hiển thị dữ liệu lịch đã lưu trước đó."
      onRetry={() => { setDeniedScope(''); void verifyAuthority(() => true); }} />);

  const refreshing = query.isFetching && !query.data;

  const month = moment(range.from).tz(zone);
  const scheduled = new Set(query.isError || refreshing ? [] : items.map(item => moment(item.plannedStartAt).tz(zone).format('YYYY-MM-DD')));
  const Container = embedded ? View : ScrollView;
  return <Container testID="trainer-workout-schedule-screen"  style={[embedded ? {gap: 12} : styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={embedded ? undefined : [styles.content, { width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }]}>
    {!embedded && header}
    {!embedded && <Text style={[styles.body, {color: theme.textSecondary}]}>{relationship?.counterparty.displayName}</Text>}
    <AppCard>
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
    {!pickChange ? <NavigationAction testID="open-trainer-change-proposals" onPress={() => router.push(`/coaching/${relationshipId}/schedule-proposals` as never)} title="Đề xuất lịch tập" accessibilityLabel="Đề xuất lịch tập" icon="calendar" /> : null}
    {query.isPending || refreshing ? <AppCard state="loading" title="Đang tải lịch tập" message="Vui lòng chờ." /> : null}
    {query.isError ? <AppCard state="error" testID="trainer-calendar-error" title="Không thể tải lịch tập" message="Không thể kết nối hoặc máy chủ đang gặp sự cố. Hãy thử lại." onRetry={denied ? undefined : () => query.refetch()} /> : null}
    {!query.isPending && !query.isError && !refreshing && items.length === 0 && !query.hasNextPage ? <AppCard state="empty" testID="trainer-calendar-empty" title={pickChange ? "Tháng này chưa có buổi để đổi hoặc hủy" : "Chưa có buổi tập trong khoảng này"} /> : null}
    {pickChange && canContribute && query.isSuccess && !refreshing && !query.hasNextPage &&
      !items.some(item => item.status === 'SCHEDULED' && Date.parse(item.plannedStartAt) > now) ? <>
      {items.length ? <AppCard state="empty" title="Không còn buổi sắp tới để thay đổi trong tháng này" /> : null}
      <AppButton variant="secondary" label="Xem tháng sau" onPress={() => setOffset(value => value + 1)} />
      <AppButton label="Đề xuất lịch tập" onPress={() => router.push(('/coaching/' + relationshipId + '/schedule-proposals/new') as never)} />
    </> : null}
    {!query.isError && !refreshing && !query.isPending ? <>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{pickChange ? items.length + ' buổi có thể thay đổi' + (query.hasNextPage ? ' đã tải' : '') : total ? total + ' buổi trong tháng' : ''}</Text>
      {day && !items.some(item => moment(item.plannedStartAt).tz(zone).format('YYYY-MM-DD') === day) ?
        <Text style={[styles.body,{color:theme.textSecondary}]}>{query.hasNextPage ? 'Tải thêm để tìm buổi trong ngày.' : 'Chưa có buổi trong khoảng đã chọn.'}</Text> : null}
      {items.filter(item => !day || moment(item.plannedStartAt).tz(zone).format('YYYY-MM-DD') === day).map((item) => <TrainerOccurrenceCard key={item.occurrenceId} item={item} relationshipId={relationshipId}
        canContribute={canContribute && (!pickChange || Date.parse(item.plannedStartAt) > now)} />)}
      {query.hasNextPage ? <AppButton testID="trainer-calendar-load-more" label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm buổi tập'} variant="secondary" loading={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} /> : null}
    </> : null}

  </Container>;
}
