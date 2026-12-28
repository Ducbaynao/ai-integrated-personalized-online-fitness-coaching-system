import { needsFocusRefresh } from './needsFocusRefresh';
import { ChangeCue } from '@/design-system/ChangeCue';
import { SafeAreaView, Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import {workoutGroups} from './plannerSessions';
import {DayOwner, PlannerButton, s as ui, useOwnerPhoto} from './components/PlannerUi';
import {plannerColors as c} from './components/plannerColors';
import { PlannerOwners } from './components/PlannerOwners';
import { usePlannerRoster } from './plannerRoster';
import { advanceDate, addExercises, dayHeading, shortDay, weekOf } from './plannerDates';
import { plannerBuckets, plannerHistory, plannerSchedule, readCalendarMonth, verifyPlannerDays, PlannerCheckError, changedMessage, unavailableMessage, type PlannerCheck } from './plannerAvailability';
import { PlannerMove } from './components/PlannerMove';
import moment from 'moment-timezone';
import { checkinOptions, completedDays } from './workoutCheckins';
import { usePlannerClock } from './usePlannerClock';
import React, { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWindowDimensions, StyleSheet } from 'react-native';

import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { getAuthSessionBinding } from '@/services/apiClient';
import { queryReadScope } from '@/features/shared/queryReadScope';
import { createCommandKey } from '@/services/coachingApi';
import { monthlyPlannerApi, type PlannerDays, type PlannerCalendarChange } from '@/services/monthlyPlannerApi';
import { ApiError } from '@/types/auth';
import { useAuth } from '@/features/auth/AuthContext';
import { AppButton } from '@/design-system/components/AppButton';
import { PlannerHeader } from './components/PlannerHeader';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { colors } from '@/design-system/tokens/colors';
import { layout } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { buildMonthDayBuckets, getTodayInTimezone, resolveDiaryTimezone, getMonthQueryBounds } from './dailyDiaryCalendar';
import { ReadOnlyScheduleCalendar } from './components/ReadOnlyScheduleCalendar';
import { GymStarSheet } from './components/GymStarSheet';
import { DayDraftWarning } from './components/DayDraftWarning';
import { HomeScheduleTimeline } from './components/HomeScheduleTimeline';
import { emptyTemplatePlannerDay, normalizeTemplateDay, plannerEditSignature, PlannerDayDraft, plannerDraftKey } from './plannerDraft';
import { PlannerDayEditor } from './components/PlannerDayEditor';
import { PlannerProposals, PendingProposalsButton, type PendingByDay } from './components/PlannerProposals';
import { TrainerProposalButton } from './components/TrainerProposalButton';
import { usePlannerSession } from './PlannerSession';
import { useTabCommands, usePlannerVisible } from './StudentTabShellContext';
import { useMonthlyPlannerMonth, useStudentWorkoutMonth } from './monthlyPlannerQueries';
import { extractPlannerDraftSnapshot, plannerDaysError, plannerTemplateDaysError, hasPlannerContent } from './monthlyPlanner';
import { monthlyPlannerErrorMessage } from './monthlyPlannerErrors';
import { PersonalPlannerCalendar } from './components/PersonalPlannerCalendar';
import { SavePlannerTemplateButton } from './components/SavePlannerTemplateButton';
import { PlannerDaySummary } from './components/PlannerDaySummary';
import { useDiaryScope } from './useDiaryScope';

function countSessions(days:PlannerDays,buckets:ReturnType<typeof buildMonthDayBuckets>){
  const sessions=new Set<string>();
  for(const [date,day] of Object.entries(days)){
    for(const exercise of day.exercises){
      if(!exercise.sessionId) return undefined;
      sessions.add(date+'-'+exercise.sessionId);
    }
  }
  return sessions.size + new Set(Object.values(buckets).flatMap(b=>b.plannedOccurrences.map(o=>o.occurrenceId))).size;
}

function useProposalMarkers(owner:string){
  const [markers,setMarkers] = useState<{owner:string;days:PendingByDay;ready:boolean}>();
  const pending:PendingByDay=markers?.owner===owner ? markers.days : {};
  const onPending=React.useCallback((days:PendingByDay,ready:boolean)=>setMarkers({owner,days,ready}),[owner]);
  return {pending,onPending,proposalsReady:markers?.owner===owner && markers.ready};
}

export function PersonalizationTabScreen() {
  const {user,activeCapability,sessionCapability}=useAuth();
  const binding=getAuthSessionBinding();
  // In-flight operations and retry tokens belong only to this authenticated scope.
  return <PlannerScreen key={JSON.stringify([user?.id,activeCapability,sessionCapability,binding.authEpoch,binding.capabilityEpoch])}/>;
}

const PlannerScreen = React.memo(PlannerScreenContent);
function PlannerScreenContent() {
  const router = useRouter();
  const client = useQueryClient();
  const shell = useTabCommands();
  const tabVisible = usePlannerVisible();
  const tabActive = tabVisible;
  const params = useLocalSearchParams<{ focusDate?:string; relationshipId?: string; periodId?:string;studentId?:string;fromMessages?:string }>();
  const binding = getAuthSessionBinding();
  const session = usePlannerSession();
  const [localRelationshipId, setLocalRelationshipId] = useState<string | null>(null);
  const [localEditing, setLocalEditing] = useState(false);
  const [localDrafts, setLocalDrafts] = useState<Record<string, PlannerDayDraft>>({});
  const [viewingSession, setViewingSession] = useState(false);
  const [localSelectedDay, setLocalSelectedDay] = useState<string | null>(null);
  const { user, activeCapability, sessionCapability } = useAuth();
  const [picking, pick] = useState(false);
  const [week,setWeek] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [flying, setFlying] = useState(false);
  const [discard,setDiscard] = useState(false);
  const [moving,setMoving] = useState(false);
  const [updated,setUpdated] = useState<Record<string,string>>({});
  const saveDates = useRef<string[]>([]);
  const [savedDays, setSavedDays] = useState<Record<string, number>>({});
  React.useEffect(() => {
    if (!Object.keys(savedDays).length) return;
    const timer = setTimeout(() => setSavedDays({}), 460);
    return () => clearTimeout(timer);
  }, [savedDays]);
  const noticeRef=useRef('');
  const [filter,setFilter]=useState<{owner:string;date:string}>();
  const {width}=useWindowDimensions();
  const photo=useOwnerPhoto(user?.avatarMediaId);
  const actor = user?.id ?? '';
  const hasSelf = Boolean(user?.capabilities?.hasStudentProfile);
  const trainer = Boolean(user?.capabilities?.canCoach && (sessionCapability ?? activeCapability) === 'TRAINER');
  const relationshipId = session ? session.relationshipId : localRelationshipId;
  const setRelationshipId = session ? session.setRelationshipId : setLocalRelationshipId;
  const editing = session ? session.editing : localEditing;
  const setEditing = session ? session.setEditing : setLocalEditing;
  const drafts = session ? session.drafts : localDrafts;
  const setDrafts = session ? session.setDrafts : setLocalDrafts;
  const selectedDay = session ? session.selectedDay : localSelectedDay;
  const setSelectedDay = session ? session.setSelectedDay : setLocalSelectedDay;
  const [saving, setSaving] = useState(false);
  const [pendingSave, setPendingSave] = useState(false);
  const blocked = dragging || saving || pendingSave;
  const linked = trainer && !blocked && typeof params.relationshipId === 'string'
    ? params.relationshipId : undefined;
  const [approved,approve]=useState('');
  const [origin,setOrigin]=useState<{id:string;student?:string;period?:string}>();
  const fromChat=params.fromMessages==='1';
  const ask=linked && linked!==relationshipId && fromChat && approved!==linked && Object.keys(drafts).length>0;
  const destination=ask?undefined:linked;
  const target = trainer ? destination ?? relationshipId ?? '' : '';
  const clearLink=React.useCallback(()=>router.setParams({relationshipId:undefined,periodId:undefined,studentId:undefined,fromMessages:undefined}),[router]);
  React.useEffect(() => {
    if (!destination) return;
    setSelectedDay(null);
    setEditing(false);
    setRelationshipId(destination);

    clearLink();
  }, [destination,fromChat,params.studentId,params.periodId,clearLink,setSelectedDay,setEditing,setRelationshipId]);
  if(!linked && approved)approve('');
  if(destination && fromChat && (origin?.id!==destination || origin.student!==params.studentId || origin.period!==params.periodId))
    setOrigin({id:destination,student:params.studentId,period:params.periodId});
  if(destination && !fromChat && origin)setOrigin(undefined);

  const roster = usePlannerRoster(actor,trainer,target);
  const {current,directory} = roster;
  const self = !target && activeCapability === 'STUDENT' && hasSelf;
  const bound=destination && fromChat ? {id:destination,student:params.studentId,period:params.periodId}:origin;
  const matches=!bound || bound.id!==target || (bound.student===current.data?.studentId && bound.period===current.data?.periodId);
  const recipient = trainer && matches && !current.isError && target && current.data?.id===target ? current.data : undefined;
  const person = recipient?.counterparty.displayName || (self ? user?.displayName || 'Tôi' : 'Học viên');
  const choose = (id:string) => {
    if (blocked || saveLock.current || saveIntent.current) return;
    setOrigin(undefined);setSelectedDay(null); setEditing(false); setRelationshipId(id); setSaveError(null);
    setDiscard(false);setMoving(false);setFilter(undefined);pick(false);
  };
  const subject = self ? user?.id ?? '' : recipient?.studentId ?? '';
  React.useEffect(() => {
    if (!session) return;
    if (session.subject !== subject) session.setSubject(subject);
  }, [session, subject, target]);
  const owner = JSON.stringify([user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch, subject, target,recipient?.periodId,recipient?.grantVersion]);
  const live = useDiaryScope(owner, self || !!recipient);
  const calendarRef = useRef<React.ComponentRef<typeof View>>(null);
  const libraryRef = useRef<React.ComponentRef<typeof View>>(null);
  const containerRef = useRef<React.ComponentRef<typeof View>>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveLock = useRef(false);
  const saveIntent = useRef<Parameters<typeof monthlyPlannerApi.saveCalendars>[0] | null>(null);
  React.useEffect(() => {
    if (target && current.isSuccess && !recipient && !saving && !pendingSave) {
      setSelectedDay(null); setEditing(false); setRelationshipId('');
      void client.invalidateQueries({queryKey:['planner-relationships',actor],refetchType:'active'});
    }
  }, [actor,client,saving, pendingSave, target, current.isSuccess, recipient, setSelectedDay, setEditing, setRelationshipId]);
  const timezone = resolveDiaryTimezone(user?.timezone);
  const now = usePlannerClock();
  const today = getTodayInTimezone(timezone, now);
  const [localBrowse, setLocalBrowse] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }));
  const browse = session ? session.browse : localBrowse;
  const setBrowse = session ? session.setBrowse : setLocalBrowse;
  const monthKey = `${browse.year}-${String(browse.month + 1).padStart(2, '0')}`;
  const [localFocus,setLocalFocus]=useState(today);
  const focus=session?.focusDay ?? localFocus;
  const [proposalDay,setProposalDay]=useState<{owner:string;date:string}>();
  if(proposalDay && proposalDay.owner!==owner) setProposalDay(undefined);
  const setFocusDay=session?.setFocusDay ?? setLocalFocus;
  const focusDate=React.useCallback((date:string)=>{
    setFocusDay(date);
    setBrowse({year:Number(date.slice(0,4)),month:Number(date.slice(5,7))-1});
  },[setFocusDay,setBrowse]);
  const consumedDay=useRef<string | undefined>(undefined);
  const requestedDay=params.focusDate;
  React.useEffect(()=>{
    if(requestedDay===undefined){consumedDay.current=undefined;return;}
    if(blocked || consumedDay.current===requestedDay) return;
    let active=true;
    queueMicrotask(()=>{
      if(!active) return;
      if (target && hasSelf && !params.relationshipId) {
        setRelationshipId(''); setSelectedDay(null); setEditing(false);
        return;
      }
      consumedDay.current=requestedDay;
      router.setParams({focusDate:undefined});
      if(!self || !actor || target || params.relationshipId || !live() || typeof requestedDay!=='string' ||
          !moment.utc(requestedDay,'YYYY-MM-DD',true).isValid()) return;
      setSelectedDay(requestedDay);
      setEditing(requestedDay>=today);
      focusDate(requestedDay);
      setWeek(true);
    });
    return ()=>{active=false;};
  },[requestedDay,blocked,router,hasSelf,setRelationshipId,today,self,actor,target,params.relationshipId,live,setSelectedDay,setEditing,focusDate]);
  const adjacentMonth=week ? weekOf(focus).find(date=>!date.startsWith(monthKey))?.slice(0,7) : undefined;
  const adjacent=useQuery({
    queryKey:['planner-week',owner,adjacentMonth,timezone],gcTime:0,enabled:tabActive && !!subject && !!adjacentMonth,
    queryFn:({signal})=>readCalendarMonth(adjacentMonth!,timezone,actor,self?undefined:subject,signal),
  });
  const bounds = getMonthQueryBounds(browse.year, browse.month, timezone);
  const executions=useQuery({
    queryKey:['daily-diary','planner-history',actor,owner,monthKey,timezone],
    enabled:self && !!actor,staleTime:15000,retry:false,
    queryFn:({signal})=>plannerHistory(actor,timezone,bounds.fromDate,bounds.toDate,signal),
  });
  const personalMonth = useMonthlyPlannerMonth(user?.id ?? '', monthKey, self);
  const studentMonth = useStudentWorkoutMonth(owner, subject, monthKey, timezone, tabActive && !!recipient);
  const monthly = self ? personalMonth : studentMonth;

  useFocusEffect(React.useCallback(() => {
    if (!tabActive) return;
    setViewingSession(false);
    if(trainer) void client.invalidateQueries({queryKey:['planner-relationships',actor]});
    void client.invalidateQueries({queryKey:['planner-proposals',actor]});
    void client.invalidateQueries({queryKey:['planner-trainer-month']});
    if (!self && subject) void client.invalidateQueries({ queryKey: ['planner-student-workouts'] });
    if (self && user?.id) {
      void client.invalidateQueries({queryKey:['daily-diary','planner-history',actor], predicate: needsFocusRefresh });
      void client.invalidateQueries({queryKey:['daily-diary','planner-schedule',actor], predicate: needsFocusRefresh });
      void client.invalidateQueries({ queryKey: ['monthly-planner-month'], predicate: needsFocusRefresh });
      void client.invalidateQueries({ queryKey: ['monthly-planner-active-selection'], predicate: needsFocusRefresh });
    }
  }, [tabActive,trainer,actor,client,self,user?.id,subject,setViewingSession]));
  const schedule=useQuery({
    queryKey:self?['daily-diary','planner-schedule',actor,owner,monthKey,timezone]:['planner-trainer-month',owner,monthKey,timezone],
    enabled:tabActive && !!actor && (self || !!recipient),gcTime:0,retry:false,staleTime:self?15000:0,
    queryFn:({signal})=>plannerSchedule(bounds.fromIso,bounds.untilIso,actor,self?undefined:subject,queryReadScope(binding,signal)),
  });
  const lostAccess = !!recipient && [studentMonth.error,schedule.error,adjacent.error].some(
    error=>error instanceof ApiError && [403,404].includes(error.status));
  React.useEffect(() => {
    if (!recipient || !lostAccess || saving || pendingSave) return;
    setSelectedDay(null);
    setEditing(false);
    setRelationshipId('');
    void client.invalidateQueries({queryKey: ['planner-relationships', user?.id]});
  }, [recipient, lostAccess, saving, pendingSave, setSelectedDay, setEditing, setRelationshipId, client, user?.id]);
  const buckets=plannerBuckets(browse.year,browse.month,timezone,schedule.data??[],
    self?executions.data??[]:[],monthly.isError?undefined:monthly.data?.days);
  const keyFor = (day:string)=>plannerDraftKey(actor,activeCapability??'',binding.authEpoch,binding.capabilityEpoch,subject,day);
  const draftKey = keyFor(selectedDay ?? focus);
  const savedDay = monthly.data?.days[Number((selectedDay ?? focus).slice(-2))];
  const original=useMemo(()=>normalizeTemplateDay(savedDay,createCommandKey),[savedDay]);
  const draft = useMemo(()=>self ? drafts[draftKey] ?? original : {...original,meals:[],nutritionDay:undefined},[self,drafts,draftKey,original]);
  const [localBases,setLocalBases]=useState<Record<string,string>>({});
  const base=session?.draftBases ?? localBases;
  const setBase=session?.setDraftBases ?? setLocalBases;
  const dirty=self && !!drafts[draftKey];
  const stale=dirty && base[draftKey]!==plannerEditSignature(savedDay);
  const manage = () => { setSelectedDay(null); setEditing(false); router.push((self ? '/workouts/schedule' : `/coaching/${recipient?.id}/schedule-proposals`) as never); };
  const openLibrary = () => { setEditing(false); setSelectedDay(null); router.push('/planner-library' as never); };
  const snapshot = extractPlannerDraftSnapshot(drafts, user?.id ?? '', activeCapability ?? '', binding.authEpoch, binding.capabilityEpoch, subject);
  const monthDays: PlannerDays = { ...monthly.data?.days };
  const changedKeys=useRef<string[]>([]);
  const draftDates=new Set(Object.keys(snapshot));
  const currentPlan=monthly.data && {month:monthly.data.month,version:monthly.data.version};
  const nearbyPlan=adjacent.data && {month:adjacent.data.data.month,version:adjacent.data.data.version};
  const latest=useRef({draftDates,today,timezone,currentPlan,nearbyPlan});
  React.useLayoutEffect(()=>{latest.current={draftDates,today,timezone,currentPlan,nearbyPlan};});
  const refresh=()=>{
    void client.invalidateQueries({queryKey:['monthly-planner-month',actor]});
    void client.invalidateQueries({queryKey:['planner-week',owner]});
    void client.invalidateQueries({queryKey:['daily-diary']});
  };
  const persistCalendars = async (calendars: PlannerCalendarChange[],notice='',check?:PlannerCheck) => {
    if (saveLock.current || !self || !live()) return;
    if (!saveIntent.current) {
      for (const change of calendars) {
        const error = plannerDaysError(change.days);
        if (error) { setSaveError(error); return; }
      }
      if(!calendars.length) return;
      if(check){
        saveLock.current=true;setSaving(true);setSaveError(null);
        const editingDay=!check.target && selectedDay===check.source.date;
        try {
          await verifyPlannerDays(check,actor,timezone,editingDay?new Set():draftDates);
          if(!live())return;
          const current=latest.current;
          const versionChanged=[check.source,check.target].some(day=>{
            const plan=day && [current.currentPlan,current.nearbyPlan].find(m=>m && day.date.startsWith(m.month));
            return plan && day.version!==plan.version;
          });
          if(versionChanged || current.today!==today || current.timezone!==timezone || getTodayInTimezone(timezone)!==today ||
            (!editingDay && current.draftDates.has(check.source.date)) ||
            (check.target && (current.draftDates.has(check.target.date) || check.target.date<today)) ||
            (!check.target && check.source.date<today))throw new PlannerCheckError(changedMessage);
        }catch(error){
          if(live()){
            setSaveError(error instanceof PlannerCheckError?error.message:unavailableMessage);
            refresh();
          }
          return;
        }finally{
          saveLock.current=false;
          if(live())setSaving(false);
        }
      }
      changedKeys.current=selectedDay && !moving ? [keyFor(selectedDay)] : [];
      saveDates.current = check ? [
        ...(check.source.date >= today ? [check.source.date] : []),
        ...(check.target ? [check.target.date] : []),
      ] : selectedDay ? [selectedDay] : [];
      noticeRef.current=notice;
      saveIntent.current = { calendars, commandKey: createCommandKey() };
      setPendingSave(true);
    }
    const operation = saveIntent.current;
    saveLock.current = true; setSaving(true); setSaveError(null);
    try {
      const saved = await monthlyPlannerApi.saveCalendars(operation);
      if (!live()) return;
      saveIntent.current = null;
      setPendingSave(false);
      for (const month of saved.calendars) client.setQueryData(['monthly-planner-month', user?.id ?? '', binding.authEpoch, binding.capabilityEpoch, month.month], month);
      const keys=changedKeys.current;
      setDrafts(previous => Object.fromEntries(Object.entries(previous).filter(([key])=>!keys.includes(key))));
      setBase(prev=>Object.fromEntries(Object.entries(prev).filter(([key])=>!keys.includes(key))));
      setSavedDays(Object.fromEntries(saveDates.current.map(date => [date, Date.now()])));
      const savedNotice=noticeRef.current;
      setUpdated(old=>({...old,...Object.fromEntries(saved.calendars.map(c=>[owner+c.month,savedNotice]))}));
      void client.invalidateQueries({queryKey:['planner-week']});
      void client.invalidateQueries({queryKey:['monthly-planner-active-selection']});
      await client.invalidateQueries({ queryKey: ['monthly-planner-month'] });
      await client.invalidateQueries({ queryKey: ['daily-diary'] });
      if (live()) { setSelectedDay(null); setEditing(false); }
    } catch (error) {
      if (!live()) return;
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status!==408) { saveIntent.current = null; setPendingSave(false); }
      if (error instanceof ApiError && error.status === 409) refresh();
      setSaveError(error instanceof ApiError && !saveIntent.current ? monthlyPlannerErrorMessage(error) :
        'Chưa xác định đã lưu. Thử lại cùng thao tác để kiểm tra.');
    } finally { saveLock.current = false; if (live()) setSaving(false); }
  };
  const saveDay = async (clear = false) => {
    if (saveLock.current || !self || !selectedDay || !live()) return;
    if (saveIntent.current) { await persistCalendars([]); return; }
    if(stale || (!clear && (!dirty || !hasPlannerContent(draft)))) return;
    if (monthly.isPending || monthly.isError || !monthly.data) { setSaveError('Chưa tải được lịch đã lưu. Hãy đóng ngày và tải lại lịch.'); return; }
    const days: PlannerDays = { ...monthDays, [Number(selectedDay.slice(-2))]: clear ? emptyTemplatePlannerDay() : normalizeTemplateDay(draft) };
    const error = plannerTemplateDaysError({ [Number(selectedDay.slice(-2))]: days[Number(selectedDay.slice(-2))] });
    if (error) { setSaveError(error); return; }
    await persistCalendars([{ month: monthKey, expectedVersion: monthly.data.version, days }],
      (clear?'Đã xóa lịch ':'Đã lưu ngày ')+shortDay(selectedDay),{source:{date:selectedDay,version:monthly.data.version}});
  };
  const changeMonth=React.useCallback((delta:number)=>{
    if(!saveIntent.current && !saveLock.current) focusDate(advanceDate(focus,delta,week));
  },[focus,week,focusDate]);
  const visibleBuckets = {...(adjacentMonth && !adjacent.isError ? adjacent.data?.buckets : {}),...buckets};
  const selectedDayStr = selectedDay ? String(Number(selectedDay.slice(-2))) : '';
  const selectedDayReplaced = Boolean(
    !monthly.isError && monthly.data && selectedDay &&
      (Boolean(monthly.data.replacedDays?.includes(selectedDayStr)) ||
        (monthly.data.replacesMonth && Number(selectedDayStr) <= 30)),
  );
  const hasSavedDay = Boolean(
    !monthly.isError && monthly.data && selectedDay &&
      (selectedDayReplaced || Object.hasOwn(monthly.data.days, selectedDayStr)),
  );
  const legacyOccurrences = selectedDay ? buckets[selectedDay]?.plannedOccurrences ?? [] : [];
  const daySchedule = {
    actor:user?.id ?? '', timezone, date:selectedDay ?? today, now, occurrences:legacyOccurrences,
    loading:schedule.isPending, error:schedule.isError, enabled:!!subject,
    onRetry:() => void schedule.refetch(),
    onOpenOccurrence:(id:string) => {
      setViewingSession(true);
      router.push(('/workouts/schedule/' + id) as never);
    },
  };
  const selectedPreview = recipient ? <>
    {legacyOccurrences.map(item => <View key={item.occurrenceId} style={{padding:12,backgroundColor:c.soft,borderRadius:12}}>
      <Text style={ui.main}>{item.sessionSummary?.name || item.planSummary?.planName || 'Buổi tập'}</Text>
      <Text style={ui.secondary}>{moment(item.plannedStartAt).tz(timezone).format('HH:mm')}
        {item.plannedEndAt ? ' – ' + moment(item.plannedEndAt).tz(timezone).format('HH:mm') : ''}</Text>
    </View>)}
    {draft.exercises.length ? <PlannerDaySummary compact day={draft}/> :
      !legacyOccurrences.length && <Text style={[ui.secondary,{textAlign:'center',paddingVertical:12}]}>Chưa có bài tập trong ngày.</Text>}
  </> : <HomeScheduleTimeline {...daySchedule} plannedDay={hasSavedDay ? draft : undefined} />;
  React.useEffect(() => {
    if (!shell || !selectedDay) return;
    shell.acquireSwipeLock('personalize-preview');
    return () => shell.releaseSwipeLock('personalize-preview');
  }, [shell, selectedDay]);
  React.useEffect(() => {
    if (!shell || !dragging) return;
    shell.acquireSwipeLock('personalize-drag');
    return () => shell.releaseSwipeLock('personalize-drag');
  }, [shell, dragging]);
  const {pending,onPending,proposalsReady}=useProposalMarkers(owner+monthKey);
  const ready=!monthly.isPending && !schedule.isPending && (!self || !executions.isPending);
  const failed=monthly.isError || schedule.isError;
  // A failed history page should not hide other days. Each write still needs a
  // successful fresh read covering exactly the dates involved.
  const historyFailed=self && executions.isError;
  const calendarChecks = useQuery({
    ...checkinOptions(actor, week ? weekOf(focus)[0] : monthKey+'-01', week ? 7 : moment.utc(monthKey+'-01').daysInMonth()),
    enabled: self && tabActive,
  });
  const doneDates = self && !calendarChecks.isError ? completedDays(calendarChecks.data??[]) : undefined;
  const calendarProps = {
    planner:true,week,
    pendingDays:new Set(Object.keys(pending)), distinguishPast:true,showLegend:false,
    year:browse.year,monthIndex:browse.month,today,selected:focus,buckets:visibleBuckets,
    loading:!ready, error:failed,
    onRetry:()=>{void schedule.refetch();void monthly.refetch();if(self)void executions.refetch();if(adjacentMonth)void adjacent.refetch();},
    onMonth:changeMonth,
    onSelect:(day:string)=>{
      if(blocked || saveIntent.current || saveLock.current) return;
      if(target) {
        setProposalDay({owner,date:day});
        void current.refetch();
      }
      setSaveError(null); focusDate(day);setEditing(self && day>=today);setSelectedDay(day);
    },
  };
  const setDraft = React.useCallback((next: PlannerDayDraft) => {
    if (!saveLock.current && !saveIntent.current && self && live()) {
      const initial=base[draftKey]??plannerEditSignature(savedDay);
      if(plannerEditSignature(next)===initial){
        setBase(prev=>{const copy={...prev};delete copy[draftKey];return copy;});
        setDrafts(prev=>{const copy={...prev};delete copy[draftKey];return copy;});
        return;
      }
      setBase(prev=>({...prev,[draftKey]:initial}));
      setDrafts(previous => ({ ...previous, [draftKey]: next }));
    }
  },[base,draftKey,self,live,savedDay,setDrafts,setBase]);
  const pendingExercise=session?.pendingExercise;
  React.useEffect(()=>{
    if(!pendingExercise || !ready || blocked) return;
    let cancelled=false;
    queueMicrotask(()=>{
    if(cancelled || !live()) return;
    session?.setPendingExercise?.(undefined);
    if(!self || actor!==pendingExercise.actor || pendingExercise.date!==focus || focus<today || !live()) return;
    if(failed){
      setSaveError('Không thể thêm bài vào ngày này. Hãy kiểm tra lịch.');return;
    }
    setDraft(addExercises(draft,[pendingExercise]));
    setSelectedDay(focus);setEditing(true);
    });
    return ()=>{cancelled=true;};
  },[pendingExercise,ready,blocked,session,self,actor,focus,today,live,failed,draft,setDraft,setSelectedDay,setEditing]);
  const canAdd=self && ready && !failed && focus>=today;
  const canAddExercise=recipient?.writable && proposalsReady && !current.isFetching && ready && !failed && !pending[focus];
  const action=recipient && !ask && !picking && <TrainerProposalButton key={owner} recipient={recipient}
    date={proposalDay?.owner===owner && proposalDay.date===focus && focus>=today ? focus : undefined}
    blocked={blocked || !tabActive} verify={()=>current.refetch({cancelRefetch:false})} onOpen={()=>setSelectedDay(null)}/>;
  const dayFilter=filter?.owner===owner ? filter.date : undefined;
  const pendingForDay=selectedDay ? pending[selectedDay] : undefined;
  const inbox=selectedDay && pendingForDay?.length ? (
    self ? <PlannerButton soft icon="inbox" disabled={blocked} label="Xem đề xuất đang chờ"
      onPress={()=>setFilter({owner,date:selectedDay})}/> :
      <PendingProposalsButton count={pendingForDay.length} disabled={blocked} onPress={()=>{
        if(pendingForDay.length===1){
          setViewingSession(true);
          router.push(pendingForDay[0] as never);
        } else setFilter({owner,date:selectedDay});
      }}/>
  ) : undefined;
  const account={id:actor,name:user?.displayName||'Tôi',coach:!!user?.capabilities?.canCoach,photo};
  const detailOwner=recipient?{id:subject,name:person,coach:recipient.counterparty.canCoach}:account;
  const sessions=new Set(legacyOccurrences.map(item=>item.occurrenceId)).size;
  const executed=!!selectedDay && !!buckets[selectedDay]?.actualExecutions.length;
  const counts=[
    dirty ? 'Chưa lưu' : (workoutGroups(draft).length+(self?draft.meals.length:0)+sessions)+' hoạt động',
    executed && 'Đã thực tập',
    selectedDay && selectedDay<today && 'Đã qua',
  ].filter(Boolean).join(' · ');
  const start=buckets[focus]?.plannedOccurrences[0]?.plannedStartAt;
  const time=recipient && ready && !failed && !lostAccess && !current.isFetching ?
    (start?moment(start).tz(timezone).format('HH:mm'):monthly.data?.days[Number(focus.slice(-2))]?.exercises.find(e=>e.time)?.time) : undefined;
  const canMove=self && !!savedDay && hasPlannerContent(savedDay) && !dirty && !!selectedDay;
  const close=()=>{setDiscard(false);setMoving(false);setSelectedDay(null);setEditing(false);setSaveError(null);};
  const count=ready && !failed && !schedule.isFetching && !monthly.isFetching ? countSessions(monthDays,buckets) : undefined;
  const invalid=plannerTemplateDaysError({[selectedDayStr]:draft});
  const all=trainer && !target;
  const visible=!!subject && !lostAccess;
  return <SafeAreaView edges={['top']} style={styles.screen}>
    {ask && <GymStarSheet bottom title="Chuyển sang lịch học viên?" onClose={clearLink}>
      <Text style={styles.note}>Bản nháp lịch của bạn sẽ được giữ lại.</Text>
      <AppButton label="Quay lại" variant="secondary" onPress={()=>{clearLink();router.replace('/messages' as never);}}/>
      <AppButton label="Xác nhận" onPress={()=>approve(linked!)}/>
    </GymStarSheet>}
    <ScrollView testID="personalization-tab" scrollEnabled={!dragging} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
      <View style={[styles.phone,width<=360 && {paddingHorizontal:9}]}>
        <View pointerEvents="none" style={styles.gradient}/>
        <PlannerHeader arriving={flying} trainer={trainer} blocked={blocked} libraryRef={libraryRef} openLibrary={openLibrary}
          openExercises={()=>router.push({pathname:'/exercises',params:canAdd || canAddExercise ?
            {plannerDate:focus,plannerActor:actor,plannerTarget:target||''}: {}} as never)}/>
        {origin && <AppButton label="Về Tin nhắn" variant="secondary" style={{backgroundColor:"white"}} onPress={()=>router.replace('/messages' as never)}/>}
        <View ref={containerRef} collapsable={false} style={[styles.calendar,dragging && {zIndex:20,elevation:20}]}>
          <PlannerOwners {...roster} key={actor} account={account} time={time} hasSelf={hasSelf} trainer={trainer} target={target}
            selected={recipient} count={count} countMonth={week ? browse.month+1 : undefined} disabled={blocked} picking={picking} pick={pick} choose={choose}/>
          {!ask && !picking && (visible ? <>
            <View style={[ui.row,{justifyContent:'space-between',marginHorizontal:8}]}>
              {['Tháng','Tuần','Hôm nay'].map((label,i)=><Pressable key={label} accessibilityRole="button"
                disabled={blocked} accessibilityState={{selected:i===Number(week)}} testID={i===1?'planner-fold':undefined}
                style={{flex:1,minHeight:44,alignItems:'center',justifyContent:'center',borderRadius:12,backgroundColor:i===Number(week)?'#EEE9FF':'transparent'}}
                onPress={()=>i===2?focusDate(today):setWeek(i===1)}>
                <Text style={{fontWeight:'700',color:i===Number(week)?'#613BD6':'#544E70'}}>{label}</Text>
              </Pressable>)}
            </View>
            <View ref={calendarRef} collapsable={false} pointerEvents={saving || pendingSave?'none':'auto'}>
              <ChangeCue kind="fade" value={owner + monthKey + String(week)}>
              {self ? <PersonalPlannerCalendar hintOwner={owner} key={owner} calendar={{...calendarProps,savedDays,completedDays:doneDates}} month={monthly.data}
                disabled={saving || pendingSave || !ready || failed} draftDates={draftDates} adjacentMonth={adjacent.isError?undefined:adjacent.data?.data}
                onInvalid={()=>{setSaveError(changedMessage);refresh();}} onCommit={persistCalendars} onDraggingChange={setDragging}/> :
                <ReadOnlyScheduleCalendar {...calendarProps}/>}
              </ChangeCue>
            </View>
            {!!doneDates?.size && <Text style={styles.note}>✓ Ngày đã tập</Text>}
            {historyFailed && <AppButton label="Chưa đủ lịch sử tập. Thử tải lại" onPress={()=>void executions.refetch()}/>}
            {!!adjacentMonth && adjacent.isError && <AppButton label="Thử tải lại tháng liền kề" onPress={()=>void adjacent.refetch()}/>}
            {self && <SavePlannerTemplateButton key={owner+monthKey} days={monthDays} month={monthKey} calendar={calendarProps}
              updated={!!updated[owner+monthKey]} feedback={updated[owner+monthKey]} onSaved={()=>setUpdated(prev=>({...prev,[owner+monthKey]:''}))}
              dimmed={dragging} disabled={blocked || monthly.isPending || monthly.isError}
              calendarRef={calendarRef} libraryRef={libraryRef} containerRef={containerRef} onFlightChange={setFlying}/>}
          </> : target && current.isError ? <AppButton label="Kiểm tra lại quyền" onPress={()=>void current.refetch()}/> :
            <Text style={styles.note}>{target && current.isPending?'Đang kiểm tra quyền…':'Chọn học viên để xem lịch.'}</Text>)}
        </View>
        {(visible || all) && <PlannerProposals key={owner} actor={actor} trainer={trainer} timezone={timezone} month={monthKey}
          selected={recipient} trainerAction={action} people={trainer?directory.people:[]} dayFilter={dayFilter}
          closeDayFilter={navigating=>{setFilter(undefined);if(navigating)setViewingSession(true);}} onPending={all?undefined:onPending}
          disabled={blocked} enabled={tabActive}
          loading={trainer && directory.roster.isFetching}
          more={trainer && directory.roster.hasNextPage?()=>void directory.roster.fetchNextPage():undefined}
          retry={trainer && directory.roster.isError?()=>void directory.roster.refetch():undefined}/>}
        {saveError && !selectedDay && <Text accessibilityRole="alert" style={styles.note}>{saveError}</Text>}
        {pendingSave && !saving && !selectedDay && <AppButton label="Thử lại lưu lịch" onPress={()=>void persistCalendars([])}/>}
      </View>
    </ScrollView>
    {!!session?.appliedAt && <Text accessibilityRole="alert" pointerEvents="none" style={styles.applied}>Đã áp dụng giáo án</Text>}
    {!ask && !viewingSession && !dayFilter && selectedDay && visible && (discard ?
      <DayDraftWarning date={selectedDay} resume={()=>setDiscard(false)} keep={close} discard={()=>{
          setBase(prev=>{const copy={...prev};delete copy[draftKey];return copy;});
          setDrafts(prev=>{const copy={...prev};delete copy[draftKey];return copy;});close();
      }}/> : moving && self && monthly.data ?
      <PlannerMove key={JSON.stringify([owner,selectedDay,today,timezone])} source={monthly.data} date={selectedDay} today={today} zone={timezone} actor={actor} refresh={refresh} blocked={draftDates}
        adjacent={adjacentMonth && !adjacent.isError?adjacent.data?.data:undefined}
        close={()=>setMoving(false)} commit={(changes,notice)=>{setMoving(false);setSelectedDay(null);void persistCalendars(changes,notice);}}/> :
      !pendingSave && (!ready || failed) ? <GymStarSheet title={dayHeading(selectedDay,today)} onClose={close}>
        {failed?<AppButton label="Tải lại lịch" onPress={calendarProps.onRetry}/>:<Text>Đang tải lịch…</Text>}
      </GymStarSheet> :
      editing && self && (pendingSave || selectedDay>=today) ?
      <PlannerDayEditor timeline suggestions={Object.values(monthDays).flatMap(day=>day.meals.flatMap(meal=>meal.items??[]))} schedule={daySchedule} key={draftKey} deleteDayLabel={'ngày '+selectedDay.split('-').reverse().join('/')} date={selectedDay} dayTitleLabel={dayHeading(selectedDay,today)}
        actions={{person:detailOwner,pending:inbox,summary:counts,dirty,canSave:pendingSave || (dirty && !stale && !invalid),
          frozen:saving || pendingSave,saved:!!savedDay && hasPlannerContent(savedDay),move:canMove?()=>setMoving(true):undefined}}
        draft={draft} onChange={setDraft} onClose={()=>{if(!saveIntent.current && !saving){if(dirty)setDiscard(true);else close();}}}
        onLibrary={openLibrary} onManage={manage} onSave={()=>void saveDay(!hasPlannerContent(draft))} onDelete={()=>void saveDay(true)} saving={saving}
        saveError={stale && !pendingSave?'Lịch đã thay đổi. Bỏ nháp để xem lịch mới.':saveError}/> :
      <GymStarSheet title={dayHeading(selectedDay,today)} onClose={close} bottom onOpenProposal={()=>setViewingSession(true)}
        footer={action && <View style={{paddingHorizontal:16,paddingBottom:12}}>{action}</View>}>
        {self?<Text style={ui.secondary}>Lịch của tôi · {counts}</Text>:<DayOwner person={detailOwner} summary={counts} personal={false}/>}
        {inbox}{selectedPreview}
        {canMove && selectedDay<today && <AppButton label="Sao chép lịch" onPress={()=>setMoving(true)}/>}
      </GymStarSheet>)}
  </SafeAreaView>;
}
const styles=StyleSheet.create({
  screen:{flex:1,backgroundColor:'#633DD0'},
  scroll:{alignItems:'center',flexGrow:1,paddingBottom:STUDENT_BOTTOM_NAV_CLEARANCE,backgroundColor:c.canvas},
  phone:{width:'100%',maxWidth:layout.prototypeContentMaxWidth,padding:12,gap:9},
  gradient:{position:'absolute',left:0,right:0,top:0,height:275,
    backgroundImage:'linear-gradient(175deg, #633DD0 0%, #886AE3 37%, #F6F5FB 100%)'},
  calendar:{paddingHorizontal:10,borderRadius:22,borderWidth:1,borderColor:c.line,backgroundColor:'white',
    boxShadow:'0 5px 15px #3020510D'},
  note:{...typography.bodySmall,color:colors.neutral[700]},
  applied:{position:'absolute',bottom:48,alignSelf:'center',padding:12,borderRadius:16,backgroundColor:colors.brand[700],color:'white'},
});
