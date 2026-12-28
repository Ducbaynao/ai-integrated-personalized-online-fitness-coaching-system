import { needsFocusRefresh } from './needsFocusRefresh';
import { ChangeCue } from '@/design-system/ChangeCue';
import { SafeAreaView, Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import {CoachDashboard, GettingStarted, Greeting, Highlight, DayList, useHomePerspective} from './components/DashboardHighlights';
import {checkinOptions, completedDays, useWorkoutCheckins, weeklySummary, type Session} from './workoutCheckins';
import { HomeArrival, useLoginTransition } from '@/features/auth/LoginTransition';
import { GymStarLogo } from '@/design-system/components/GymStarLogo';
import { usePlannerClock } from './usePlannerClock';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

import { useFocusEffect, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import moment from 'moment-timezone';
import { useAuth } from '@/features/auth/AuthContext';
import { AppIcon } from '@/design-system/components/AppIcon';
import { StudentBottomNav, STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { colors } from '@/design-system/tokens/colors';
import { layout } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { buildMonthDayBuckets, getTodayInTimezone, resolveDiaryTimezone } from './dailyDiaryCalendar';
import { dailyDiaryQueryKeys, useDiaryMonthSchedule, useSevenDayWeight } from './dailyDiaryQueries';
import { useTabCommands, useHomeVisible } from './StudentTabShellContext';
import { DEFAULT_APP_TIMEZONE, formatTimezoneDisplay } from '@/features/shared/timezoneUtils';
import { GymStarSheet } from './components/GymStarSheet';
import { ReadOnlyScheduleCalendar } from './components/ReadOnlyScheduleCalendar';
import { NotificationBell } from '@/features/chat/NotificationBell';
import { HomeMetricCards } from './components/HomeMetricCards';
import { HomeScheduleTimeline } from './components/HomeScheduleTimeline';
import { useMonthlyPlannerMonth } from './monthlyPlannerQueries';
import { plannerCalendarBuckets, plannerDayOrEmpty, plannerReplacesWorkouts } from './monthlyPlanner';

import {weekOf} from './plannerDates';
import {homeWeeklyProgress,type WeekRow} from './homeWeeklyProgress';
import {WeeklySheet} from './components/HomeWeeklyProgress';
import {useDiaryScope} from './useDiaryScope';
import {getAuthSessionBinding} from '@/services/apiClient';
import {ApiError} from '@/types/auth';
import {createCommandKey} from '@/services/coachingApi';
import {workoutExecutionApi} from '@/services/workoutExecutionApi';
import {isCurrentExecutionMissing,workoutExecutionErrorMessage} from '../workout-execution/workoutExecutionMessages';
import {workoutExecutionQueryKeys,useCurrentWorkoutExecution} from '../workout-execution/workoutExecutionQueries';
import {workoutScheduleQueryKeys} from '../workout-schedule/workoutScheduleQueries';

export function homeDateLabel(day: string, today: string) {
  const label = day === today ? 'Hôm nay' : day === moment.utc(today).subtract(1, 'day').format('YYYY-MM-DD') ? 'Hôm qua' : null;
  return label ? `${label} · ${moment.utc(day).format('DD/MM')}` : moment.utc(day).format('DD/MM/YYYY');
}

export function StudentDailyDiaryHome() {
  const {user,activeCapability}=useAuth();
  const binding=getAuthSessionBinding();
  return <Home key={JSON.stringify([user?.id,activeCapability,user?.timezone,user?.capabilities?.canCoach,user?.capabilities?.hasTrainerProfile,user?.capabilities?.hasStudentProfile,binding.authEpoch,binding.capabilityEpoch])}/>;
}
const Home = React.memo(HomeContent);
function HomeContent() {
  const { user, activeCapability, sessionCapability, refreshUser } = useAuth();
  const actor=user?.id??'';
  const router = useRouter();
  useFocusEffect(useCallback(() => {
    if (user?.capabilities?.hasTrainerProfile && refreshUser) void refreshUser().catch(() => undefined);
  }, [refreshUser, user?.capabilities?.hasTrainerProfile]));
  const client = useQueryClient();
  const transition = useLoginTransition();
  const shell = useTabCommands();
  const tabVisible = useHomeVisible();
  // Sharing the shell never grants Student authority to a Trainer.
  const trainer=(sessionCapability??activeCapability)==='TRAINER' && !!user?.capabilities?.hasTrainerProfile;
  const dual=trainer && !!user?.capabilities?.hasStudentProfile && !!user.capabilities.canCoach;
  const {coaching,toggle}=useHomePerspective(actor,dual);
  const canReadOwnDiary = !coaching && activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);
  const timezone = resolveDiaryTimezone(user?.timezone);
  const now = usePlannerClock();
  const today = getTodayInTimezone(timezone, now);
  const [day, setDay] = useState(today);
  const [followToday, setFollowToday] = useState(true);
  const selectedDay = followToday ? today : day;
  const [sheet, setSheet] = useState<'calendar'|'week'|{detail:string}|null>(null);
  const [browse, setBrowse] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }));
  const dateOpener = useRef<React.ComponentRef<typeof View>>(null);

  useFocusEffect(useCallback(() => {
    if (canReadOwnDiary) {
      void client.invalidateQueries({queryKey:workoutExecutionQueryKeys.current(user?.id??'')});
      for (const kind of ['month-schedule', 'weight-7d']) {
        void client.invalidateQueries({queryKey: [...dailyDiaryQueryKeys.all, kind, user?.id], predicate: needsFocusRefresh });
      }
      void client.invalidateQueries({ queryKey: ['monthly-planner-month',user?.id], predicate: needsFocusRefresh });
      void client.invalidateQueries({ queryKey: ['monthly-planner-active-selection',user?.id], predicate: needsFocusRefresh });
    }
  }, [canReadOwnDiary, client, user?.id]));
  useEffect(() => {
    if (!shell || !sheet) return;
    shell.acquireSwipeLock('home-v310-sheet');
    return () => shell.releaseSwipeLock('home-v310-sheet');
  }, [shell, sheet]);
  const openCalendar = () => {
    setBrowse({ year: Number(selectedDay.slice(0, 4)), month: Number(selectedDay.slice(5, 7)) - 1 });
    setSheet('calendar');
  };
  const close = () => {
    setSheet(null);
    const ref = sheet==='calendar' ? dateOpener : weeklyOpener;
    // RN Web host refs expose focus; native accessibility is managed by Modal.
    (ref.current as unknown as { focus?: () => void } | null)?.focus?.();
  };
  const chooseDay = (key: string) => { setDay(key); setFollowToday(key === today); };
  const year = Number(selectedDay.slice(0, 4)), month = Number(selectedDay.slice(5, 7)) - 1;
  const monthly = useMonthlyPlannerMonth(user?.id ?? '', selectedDay.slice(0, 7), canReadOwnDiary);
  const calendarStart = moment.utc([browse.year,browse.month,1]);
  const calendarResults = useQuery({
    ...checkinOptions(actor,calendarStart.format('YYYY-MM-DD'),calendarStart.daysInMonth()),
    enabled:canReadOwnDiary && sheet==='calendar',
  });
  const calendarMonth = useMonthlyPlannerMonth(user?.id ?? '', `${browse.year}-${String(browse.month + 1).padStart(2, '0')}`, canReadOwnDiary && sheet === 'calendar');
  const schedule = useDiaryMonthSchedule(user?.id ?? '', year, month, timezone, canReadOwnDiary);
  const calendar = useDiaryMonthSchedule(user?.id ?? '', browse.year, browse.month, timezone, canReadOwnDiary && sheet === 'calendar');
  const week=weekOf(selectedDay);
  const adjacent=week.find(date=>date.slice(0,7)!==selectedDay.slice(0,7))?.slice(0,7);
  const other=adjacent??selectedDay.slice(0,7);
  const second=useDiaryMonthSchedule(actor,Number(other.slice(0,4)),Number(other.slice(5))-1,timezone,canReadOwnDiary && !!adjacent);
  const secondPlanner=useMonthlyPlannerMonth(actor,other,canReadOwnDiary && !!adjacent);
  const weight=useSevenDayWeight(actor,week[6],timezone,canReadOwnDiary,today);
  const current=useCurrentWorkoutExecution(actor,canReadOwnDiary);
  const currentFailed=current.isError && !isCurrentExecutionMissing(current.error);
  const active=!current.isError && current.data?.execution.studentId===actor && current.data.execution.status==='IN_PROGRESS'
    ? current.data.execution : undefined;
  const personal=week.some(date=>{
    const month=date.slice(0,7)===adjacent ? secondPlanner : monthly;
    return !month.isError && !!month.data?.days[Number(date.slice(-2))]?.exercises.length;
  });
  const checkins=useWorkoutCheckins(actor,selectedDay,canReadOwnDiary && tabVisible);
  const sessions=checkins.query.isError ? undefined : checkins.query.data;
  const daySessions=sessions?.find(s=>s.day===selectedDay)?.sessions??[];
  const weekSessions=sessions?.filter(s=>week.includes(s.day));
  const originalProgress=homeWeeklyProgress(selectedDay,timezone,now,actor,canReadOwnDiary ? [
    ...(!schedule.isError && schedule.data || []),...(adjacent && !second.isError && second.data || []),
  ] : [],active,personal);
  const progress=sessions ? weeklySummary(originalProgress,sessions) : originalProgress;
  const sources=adjacent?[schedule,second,monthly,secondPlanner]:[schedule,monthly];
  const workout={data:progress,isPending:checkins.query.isPending || sources.some(q=>q.isPending),isError:checkins.query.isError || sources.some(q=>q.isError),
    refetch:()=>[...sources,checkins.query].forEach(q=>{if(q.isError)void q.refetch();})};
  const [busy,setBusy]=useState(false);
  const [failure,setFailure]=useState('');
  const pending=useRef(false);
  const keys=useRef(new Map<string,string>());
  const live=useDiaryScope(JSON.stringify([actor,activeCapability,timezone]),canReadOwnDiary);
  const begin=async (row:WeekRow)=>{
    const o=row.item;
    if (!live() || pending.current || o.studentId!==actor || currentFailed) return;
    if (active?.plannedWorkoutId===o.occurrenceId) {
      close();router.push('/workouts/current' as never);return;
    }
    if (active || row.date!==today || o.status!=='SCHEDULED' || current.isPending || current.isFetching || !o.availableActions?.includes('START')) return;
    const identity=o.occurrenceId+':'+o.occurrenceVersion;
    const key=keys.current.get(identity)??createCommandKey();
    keys.current.set(identity,key);
    pending.current=true;setBusy(true);setFailure('');
    try {
      const result=await workoutExecutionApi.start(o.occurrenceId,o.occurrenceVersion,key);
      if (!live() || result.execution.studentId!==actor || result.execution.plannedWorkoutId!==o.occurrenceId) return;
      keys.current.delete(identity);
      client.setQueryData(workoutExecutionQueryKeys.current(actor),result);
      client.setQueryData(workoutExecutionQueryKeys.detail(actor,result.execution.executionId),result);
      void client.invalidateQueries({queryKey:workoutExecutionQueryKeys.history(actor)});
      close();router.push('/workouts/current' as never);
    } catch (error) {
      if (!live()) return;
      if (error instanceof ApiError && [403,404,409].includes(error.status)) {
        keys.current.delete(identity);
        void current.refetch();
      }
      setFailure(workoutExecutionErrorMessage(error));
    } finally {
      pending.current=false;
      if(live()){
        setBusy(false);
        void client.invalidateQueries({queryKey:workoutScheduleQueryKeys.student(actor)});
        void schedule.refetch();
      }
    }
  };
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
      return [date, replacedByApplied && !bucket.plannedOccurrences.length ? planned[date] ?? { ...bucket, hasPlanned: false, plannedOccurrences: [] }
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
  const weeklyOpener=useRef<React.ComponentRef<typeof View>>(null);
  const rows=progress.rows.filter(row=>row.date===selectedDay);
  const [sessionDetail,setSessionDetail]=useState<Session>();
  const openSession=(row:Session)=>{
    chooseDay(row.day);
    setSheet(null);
    if(row.occurrenceId && row.source==='EXECUTION') setSheet({detail:row.occurrenceId});
    else setSessionDetail(row);
  };
  const first=canReadOwnDiary && !checkins.query.isPending && !workout.isError && !workout.isPending && selectedDay===today
    && !progress.total && !personal && !hasMonthPlan && !sessions?.length && !Object.keys(monthly.data?.days??{}).length;
  const detail=sheet && typeof sheet==='object' ? sheet.detail : undefined;
  const timeline = <HomeScheduleTimeline key={selectedDay} actor={actor} timezone={timezone} date={selectedDay} now={now}
    collapsePast={!!sessions} onOpenOccurrence={id=>{
      const item=daySessions.find(r=>r.occurrenceId===id);
      if(item) openSession(item); else setSheet({detail:id});
    }}
    restDay={isReplacedSelectedDay && !monthly.data?.days[monthDayStr] && !daySessions.length}
    plannedDay={hasMonthPlan ? plannerDayOrEmpty(monthly.data!.days, monthDay) : undefined}
    occurrences={rows.map(r=>r.item)} rows={rows}
    loading={canReadOwnDiary && (schedule.isPending || monthly.isPending)} error={schedule.isError || monthly.isError}
    enabled={canReadOwnDiary} onRetry={workout.refetch} detail={detail} close={close}
    action={row=>active?.plannedWorkoutId===row.item.occurrenceId ? 'Tiếp tục tập' :
      !active && !currentFailed && !current.isPending && !current.isFetching && row.date===today &&
      row.item.availableActions?.includes('START') && row.item.status==='SCHEDULED' ? 'Bắt đầu tập' : undefined}
    begin={begin} busy={busy} failure={failure}
    retryCurrent={currentFailed ? () => void current.refetch() : undefined}/>;
  return <SafeAreaView edges={['top']} style={styles.screen}>
    <ScrollView testID="student-daily-diary-home" style={styles.scrollCanvas} contentContainerStyle={styles.scroll}>
      <View style={styles.phone}>
        <View pointerEvents="none" style={styles.gradient}>
          <View style={styles.arc} />
        </View>
        <View style={styles.header}>
          <GymStarLogo markRef={transition?.target} hideMark={!!transition?.progress} testID="home-greeting" tone="white" size={25} />
          <NotificationBell />
        </View>
        <HomeArrival order={0}>
        <Greeting name={user?.displayName} day={coaching?today:selectedDay} first={first} coach={coaching}/>
        {dual && <View style={styles.perspectives} accessibilityRole="tablist">
          {([false,true] as const).map(coach => {
            const selected = coaching === coach;
            return <Pressable key={String(coach)} accessibilityRole="tab" accessibilityState={{selected}}
              onPress={()=>{if(!selected){close();setSessionDetail(undefined);toggle();}}}
              testID={coach?'home-coaching':'home-personal'} style={[styles.toggle,selected && styles.selectedToggle]}>
              <Text style={[styles.toggleText,selected && styles.selectedToggleText]}>{coach?'Huấn luyện':'Cá nhân'}</Text>
            </Pressable>;
          })}
        </View>}
        </HomeArrival>
        <HomeArrival order={1}>
        {coaching && tabVisible && <CoachDashboard key={actor} actor={actor} today={today} canCoach={!!user?.capabilities?.canCoach}/>}
        {first && <GettingStarted actor={actor} trainer={!!user?.capabilities?.canCoach} hasWeight={weight.data?.latestValue!=null} retryWeight={weight.isError ? () => { void weight.refetch(); } : undefined}/>}
        {canReadOwnDiary && !!sessions?.length &&
          <Highlight rows={sessions} day={selectedDay} today={today} checkins={checkins}/>}
        {canReadOwnDiary && checkins.query.isError && <Pressable accessibilityRole="button" style={styles.retry} onPress={()=>void checkins.query.refetch()}>
          <Text style={styles.date}>Chưa tải được xác nhận ngày tập · Thử lại</Text>
        </Pressable>}
        </HomeArrival>
        <HomeArrival order={2}>
        {canReadOwnDiary && (!first || (!weight.isError && weight.data?.latestValue!=null)) && <HomeMetricCards day={selectedDay} weight={weight} workout={workout} chooseDay={chooseDay}
          open={()=>setSheet('week')} opener={weeklyOpener}
          lock={active=>active?shell?.acquireSwipeLock('home-week'):shell?.releaseSwipeLock('home-week')}/>}
        </HomeArrival>
        <HomeArrival order={3}>
        {canReadOwnDiary && <>
        <View style={styles.section}>
          <View style={styles.dateNav}>
            <Pressable testID="home-prev-day" accessibilityRole="button" accessibilityLabel="Ngày trước" onPress={() => chooseDay(moment.utc(selectedDay).subtract(1, 'day').format('YYYY-MM-DD'))} style={styles.arrow}><Text style={styles.arrowText}>‹</Text></Pressable>
            <Pressable ref={dateOpener} testID="home-date-picker" accessibilityRole="button" accessibilityLabel={`Chọn ngày, ${homeDateLabel(selectedDay, today)}`} onPress={openCalendar} style={styles.dateButton}><Text style={styles.date}>{homeDateLabel(selectedDay, today)}</Text><AppIcon name="calendar" size={16} color={colors.neutral[700]} /></Pressable>
            <Pressable testID="home-next-day" accessibilityRole="button" accessibilityLabel="Ngày sau" onPress={() => chooseDay(moment.utc(selectedDay).add(1, 'day').format('YYYY-MM-DD'))} style={styles.arrow}><Text style={styles.arrowText}>›</Text></Pressable>
          </View>
          {user?.timezone && user.timezone !== DEFAULT_APP_TIMEZONE ? <Text testID="home-account-timezone" style={styles.timezone}>Múi giờ tài khoản · {formatTimezoneDisplay(user.timezone)}</Text> : null}
          {!first && <ChangeCue kind="day" value={selectedDay}>{timeline}</ChangeCue>}
        </View></>}
        </HomeArrival>
      </View>
    </ScrollView>
    {sessionDetail && canReadOwnDiary && <GymStarSheet title="Chi tiết buổi tập" bottom onClose={()=>setSessionDetail(undefined)}>
      <Text style={styles.date}>{sessionDetail.time} · {sessionDetail.name}</Text>
      {sessionDetail.occurrenceId ? <Pressable accessibilityRole="button" style={styles.retry} onPress={()=>{setSessionDetail(undefined);setSheet({detail:sessionDetail.occurrenceId!});}}>
        <Text style={styles.date}>Xem bài tập ›</Text></Pressable> :
        (monthly.data?.days[Number(sessionDetail.day.slice(-2))]?.exercises??[]).filter(ex=>ex.time===sessionDetail.time).map((ex,i)=>
          <Text key={ex.itemId||i} style={styles.date}>{[ex.name,ex.sets && ex.sets+' hiệp',ex.count && ex.count+(ex.kind==='seconds'?' giây':' lần')].filter(Boolean).join(' · ')}</Text>)}
    </GymStarSheet>}
    {sheet==='week' && weekSessions && <GymStarSheet title="Tiến độ tuần" bottom onClose={close}>
      <Text style={styles.date}>{progress.total?progress.completed+' / '+progress.total+' ngày đã tập':progress.empty}</Text>
      <DayList rows={weekSessions} select={openSession}/>
    </GymStarSheet>}
    {sheet==='week' && !weekSessions && !workout.isError && !workout.isPending && <WeeklySheet progress={progress} close={close}
      open={row=>{chooseDay(row.date);setSheet({detail:row.item.occurrenceId});}}/>}
    {sheet==='calendar' ? <GymStarSheet title="Chọn ngày" onClose={close}>
        <ReadOnlyScheduleCalendar completedDays={calendarResults.isError?undefined:completedDays(calendarResults.data??[])} showLegend={false} year={browse.year} monthIndex={browse.month} today={today} selected={selectedDay} buckets={calendarBuckets} loading={canReadOwnDiary && (calendar.isPending || calendarMonth.isPending)} error={canReadOwnDiary && (calendar.isError || calendarMonth.isError)} onRetry={() => { if (canReadOwnDiary) { if (calendar.isError) void calendar.refetch(); if (calendarMonth.isError) void calendarMonth.refetch(); } }} onMonth={delta => { const next = new Date(browse.year, browse.month + delta, 1); setBrowse({ year: next.getFullYear(), month: next.getMonth() }); }} onSelect={key => { chooseDay(key); close(); }} />
        {calendarResults.isError?<Pressable style={styles.retry} onPress={()=>void calendarResults.refetch()}><Text style={styles.date}>Chưa tải được kết quả · Thử lại</Text></Pressable>:
          <Text style={styles.timezone}>✓ Ngày đã tập</Text>}
    </GymStarSheet> : null}
    {!shell?.hostedInTabs ? <StudentBottomNav activeTab="home" /> : null}
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.brand[500] }, scrollCanvas: { backgroundColor: colors.neutral[50] }, scroll: { alignItems: 'center', paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE },
  phone: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, paddingHorizontal: 18, paddingTop: 12, minHeight: 500 },
  arc: { position: 'absolute', right: -112, top: -153, width: 378, height: 378, borderRadius: 189, borderWidth: 26, borderColor: colors.dashboard.arc },
  gradient: { overflow: 'hidden', position: 'absolute', top: 0, left: 0, right: 0, height:220,backgroundColor:colors.brand[500],backgroundImage:'linear-gradient(120deg,#5233BE,#7353E5 65%,#8871ED)',borderBottomLeftRadius:26,borderBottomRightRadius:26 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  perspectives:{flexDirection:'row',backgroundColor:'#EEEAFB',padding:4,borderRadius:18,marginBottom:12},
  toggle:{minHeight:44,flex:1,alignItems:'center',justifyContent:'center',borderRadius:14},
  selectedToggle:{backgroundColor:'white'},
  selectedToggleText:{color:'#5432BE',fontWeight:'700'},
  toggleText:{fontSize:14,fontWeight:'600',color:'#615780'},
  results:{padding:15,backgroundColor:'white',borderRadius:18,marginTop:12},
  resultsTitle:{fontWeight:'700',fontSize:16,color:'#201C40'},
  retry:{minHeight:48,padding:12,alignItems:'center',backgroundColor:'white',borderRadius:16,marginBottom:10},
  section: { marginTop: 14 }, dateNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12 },
  timezone: { ...typography.caption, color: colors.neutral[500], textAlign: 'center', marginBottom: 8 },
  arrow: { minWidth: 44, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.neutral[0], borderWidth: 1, borderColor: colors.neutral[200] },
  arrowText: { color: colors.neutral[700], fontSize: 24 }, dateButton: { flexDirection: 'row', flex: 1, justifyContent: 'center', alignItems: 'center', gap: 6, minHeight: 44 }, date: { ...typography.caption, color: colors.neutral[700], flexShrink: 1, textAlign: 'center' },
});
