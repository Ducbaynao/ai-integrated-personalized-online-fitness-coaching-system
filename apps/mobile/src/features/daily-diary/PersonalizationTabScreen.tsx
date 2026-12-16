import moment from 'moment-timezone';
import { useSharingSummary } from '@/features/coaching/coachingQueries';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import { usePlannerClock } from './usePlannerClock';
import React, { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { getAuthSessionBinding } from '@/services/apiClient';
import { queryReadScope, assertQueryReadScope } from '@/features/shared/queryReadScope';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import { workoutScheduleApi } from '@/services/workoutScheduleApi';
import { monthlyPlannerApi, type PlannerDays, type PlannerCalendarChange } from '@/services/monthlyPlannerApi';
import { ApiError } from '@/types/auth';
import { CoachingRelationship } from '@/types/coaching';
import { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import { useAuth } from '@/features/auth/AuthContext';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { colors } from '@/design-system/tokens/colors';
import { iconSize, layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { typography } from '@/design-system/tokens/typography';
import { buildMonthDayBuckets, getTodayInTimezone, resolveDiaryTimezone, getMonthQueryBounds } from './dailyDiaryCalendar';
import { useDiaryMonthSchedule } from './dailyDiaryQueries';
import { ReadOnlyScheduleCalendar } from './components/ReadOnlyScheduleCalendar';
import { GymStarSheet } from './components/GymStarSheet';
import { HomeScheduleTimeline } from './components/HomeScheduleTimeline';
import { emptyPlannerDay, emptyTemplatePlannerDay, normalizeTemplateDay, PlannerDayDraft, plannerDraftKey } from './plannerDraft';
import { PlannerDayEditor } from './components/PlannerDayEditor';
import { PlannerProposals } from './components/PlannerProposals';
import { usePlannerSession } from './PlannerSession';
import { useStudentTabShell } from './StudentTabShellContext';
import { useMonthlyPlannerMonth, useStudentWorkoutMonth } from './monthlyPlannerQueries';
import { extractPlannerDraftSnapshot, plannerReplacesWorkouts, plannerCalendarBuckets, plannerDaysError, plannerTemplateDaysError, hasPlannerContent } from './monthlyPlanner';
import { monthlyPlannerErrorMessage } from './monthlyPlannerErrors';
import { PersonalPlannerCalendar } from './components/PersonalPlannerCalendar';
import { SavePlannerTemplateButton } from './components/SavePlannerTemplateButton';
import { PlannerDaySummary } from './components/PlannerDaySummary';
import { useDiaryScope } from './useDiaryScope';

/** Shared planner: all saved writes remain in authorized existing domain screens. */
export function PersonalizationTabScreen() {
  const router = useRouter();
  const client = useQueryClient();
  const shell = useStudentTabShell();
  const params = useLocalSearchParams<{ relationshipId?: string }>();
  const binding = getAuthSessionBinding();
  const session = usePlannerSession();
  const [localRelationshipId, setLocalRelationshipId] = useState<string | null>(null);
  const [localEditing, setLocalEditing] = useState(false);
  const [localDrafts, setLocalDrafts] = useState<Record<string, PlannerDayDraft>>({});
  const [viewingSession, setViewingSession] = useState(false);
  const [localSelectedDay, setLocalSelectedDay] = useState<string | null>(null);
  const { user, activeCapability, setActiveCapability } = useAuth();
  const [picking, pick] = useState(false);
  const [term, search] = useState('');
  const normalize = (text:string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').trim();
  const trainer = Boolean(user?.capabilities?.canCoach);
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
  const linked = trainer && !saving && !pendingSave && typeof params.relationshipId === 'string'
    ? params.relationshipId : undefined;
  const target = trainer ? linked ?? relationshipId : null;
  React.useEffect(() => {
    if (!linked) return;
    setSelectedDay(null);
    setEditing(false);
    setRelationshipId(linked);
    router.setParams({ relationshipId: undefined });
  }, [linked, router, setSelectedDay, setEditing, setRelationshipId]);

  const relationships = useQuery({
    queryKey: ['planner-relationships', user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch],
    enabled: trainer && (picking || !!target), gcTime: 0,
    queryFn: async ({ signal }) => {
      const scope = queryReadScope(binding, signal);
      const rows: CoachingRelationship[] = [];
      for (let page = 0; ; page++) {
        assertQueryReadScope(scope);
        const result = await coachingApi.getRelationships(page, 20, scope);
        assertQueryReadScope(scope);
        const active = result.items.filter(row => row.trainerId === user?.id && row.status === 'ACTIVE');
        for (let i = 0; i < active.length; i += 4) {
          const batch = active.slice(i, i + 4);
          const grants = await Promise.all(batch.map(row => coachingApi.getSharingSummary(row.id, scope)));
          assertQueryReadScope(scope);
          rows.push(...batch.filter((row, index) => {
            const summary = grants[index];
            return summary.relationshipId === row.id && summary.relationshipStatus === 'ACTIVE' &&
              summary.items.some(item => item.dataScope === 'WORKOUT_PLAN' && item.state === 'ALLOWED');
          }));
        }
        if (result.items.length < 20) return rows;
      }
    },
  });
  const self = !target && activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);
  const recipient = trainer && !relationships.isError && target ? relationships.data?.find(row => row.id === target) : undefined;
  const person = recipient?.counterparty.displayName || (self ? 'Lịch của tôi' : 'Chọn người sử dụng lịch');
  const choose = (id:string) => {
    if (saveLock.current || saveIntent.current) return;
    setSelectedDay(null); setEditing(false); setRelationshipId(id); setSaveError(null);
    setDragging(false); setFlying(false); pick(false); search('');
  };
  const subject = self ? user?.id ?? '' : recipient?.studentId ?? '';
  React.useEffect(() => {
    if (!session) return;
    if (session.subject !== subject) session.setSubject(subject);
  }, [session, subject, target]);
  const owner = JSON.stringify([user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch, subject, target]);
  const live = useDiaryScope(owner);
  const [dragging, setDragging] = useState(false);
  const [flying, setFlying] = useState(false);
  const calendarRef = useRef<React.ComponentRef<typeof View>>(null);
  const libraryRef = useRef<React.ComponentRef<typeof View>>(null);
  const containerRef = useRef<React.ComponentRef<typeof View>>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const saveLock = useRef(false);
  const saveIntent = useRef<Parameters<typeof monthlyPlannerApi.saveCalendars>[0] | null>(null);
  React.useEffect(() => {
    if (target && relationships.isSuccess && !recipient && !saving && !pendingSave) {
      setSelectedDay(null); setEditing(false); setRelationshipId('');
    }
  }, [saving, pendingSave, target, relationships.isSuccess, recipient, setSelectedDay, setEditing, setRelationshipId]);
  const timezone = resolveDiaryTimezone(user?.timezone);
  const now = usePlannerClock();
  const today = getTodayInTimezone(timezone, now);
  const [localBrowse, setLocalBrowse] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 }));
  const browse = session ? session.browse : localBrowse;
  const setBrowse = session ? session.setBrowse : setLocalBrowse;
  const monthKey = `${browse.year}-${String(browse.month + 1).padStart(2, '0')}`;
  const personalMonth = useMonthlyPlannerMonth(user?.id ?? '', monthKey, self);
  const studentMonth = useStudentWorkoutMonth(owner, subject, monthKey, timezone, !!recipient);
  const monthly = self ? personalMonth : studentMonth;
  const lostAccess = studentMonth.error instanceof ApiError && [403, 404].includes(studentMonth.error.status);
  React.useEffect(() => {
    if (!recipient || !lostAccess || saving || pendingSave) return;
    setSelectedDay(null);
    setEditing(false);
    setRelationshipId('');
    void client.invalidateQueries({queryKey: ['planner-relationships', user?.id]});
  }, [recipient, lostAccess, saving, pendingSave, setSelectedDay, setEditing, setRelationshipId, client, user?.id]);
  useFocusEffect(React.useCallback(() => {
    setViewingSession(false);
    if (!self && subject) void client.invalidateQueries({ queryKey: ['planner-student-workouts'] });
    if (self && user?.id) {
      void client.invalidateQueries({ queryKey: ['planner-proposals',user?.id] });
      void client.invalidateQueries({ queryKey: ['monthly-planner-month'] });
      void client.invalidateQueries({ queryKey: ['monthly-planner-active-selection'] });
    }
  }, [self, subject, user?.id, client, setViewingSession]));
  const query = useDiaryMonthSchedule(user?.id ?? '', browse.year, browse.month, timezone, self);
  const bounds = getMonthQueryBounds(browse.year, browse.month, timezone);
  const trainerSchedule = useQuery({ queryKey: ['planner-trainer-month', owner, browse.year, browse.month, timezone], gcTime: 0, enabled: trainer && !!recipient, queryFn: async ({ signal }) => {
    const scope = queryReadScope(binding, signal);
    const rows: PlannedWorkoutOccurrence[] = [];
    for (let page = 0; ; page++) { assertQueryReadScope(scope); const result = await workoutScheduleApi.listForTrainer(subject, bounds.fromIso, bounds.untilIso, page, 100, scope); assertQueryReadScope(scope); rows.push(...result.items); if (page + 1 >= result.totalPages || !result.items.length) break; } return rows;
  } });
  const schedule = self ? query : trainerSchedule;
  const buckets = useMemo(() => {
    const legacy = buildMonthDayBuckets(browse.year, browse.month, schedule.data ?? [], [], timezone, true);
    if (!monthly.data?.version || monthly.isError) return legacy;
    const planned = plannerCalendarBuckets(monthly.data.days, browse.year, browse.month);
    return Object.fromEntries(Object.entries(legacy).map(([date, bucket]) => {
      const day = Number(date.slice(-2));
      const replacedByAppliedRange =
        plannerReplacesWorkouts(monthly.data!, day);
      const replaced = replacedByAppliedRange || Object.hasOwn(monthly.data!.days, String(day));
      if (!replaced) return [date, bucket];
      return [date, replacedByAppliedRange && !bucket.plannedOccurrences.length ? planned[date] ?? { ...bucket, hasPlanned: false, plannedOccurrences: [] }
        : { ...bucket, hasPlanned: bucket.hasPlanned || Boolean(planned[date]) }];
    }));
  }, [browse, schedule.data, timezone, monthly.data, monthly.isError]);
  const draftKey = plannerDraftKey(user?.id ?? '', activeCapability ?? '', binding.authEpoch, binding.capabilityEpoch, subject, selectedDay ?? today);
  const draft = drafts[draftKey] ?? (!monthly.isError ? monthly.data?.days[String(Number((selectedDay ?? today).slice(-2)))] : undefined) ?? emptyPlannerDay();
  const setDraft = (next: PlannerDayDraft) => { if (!saveLock.current && !saveIntent.current) setDrafts(previous => ({ ...previous, [draftKey]: next })); };
  const manage = () => { setSelectedDay(null); setEditing(false); router.push((self ? '/workouts/schedule' : `/coaching/${recipient?.id}/schedule-proposals`) as never); };
  const openLibrary = () => { setEditing(false); setSelectedDay(null); router.push('/planner-library' as never); };
  const snapshot = extractPlannerDraftSnapshot(drafts, user?.id ?? '', activeCapability ?? '', binding.authEpoch, binding.capabilityEpoch, subject);
  const monthDays: PlannerDays = { ...monthly.data?.days };
  for (const [date, value] of Object.entries(snapshot)) if (date.startsWith(`${monthKey}-`)) monthDays[String(Number(date.slice(-2)))] = value;
  const persistCalendars = async (calendars: PlannerCalendarChange[]) => {
    if (saveLock.current || !self || !live()) return;
    if (!saveIntent.current) {
      for (const change of calendars) {
        const error = plannerDaysError(change.days);
        if (error) { setSaveError(error); return; }
      }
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
      setDrafts(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => {
        const parts = JSON.parse(key) as unknown[];
        return JSON.stringify(parts.slice(0, 5)) !== owner || !saved.calendars.some(month => String(parts[5]).startsWith(`${month.month}-`));
      })));
      await client.invalidateQueries({ queryKey: ['monthly-planner-month'] });
      await client.invalidateQueries({ queryKey: ['daily-diary'] });
      if (live()) { setSelectedDay(null); setEditing(false); }
    } catch (error) {
      if (!live()) return;
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) { saveIntent.current = null; setPendingSave(false); }
      if (error instanceof ApiError && error.status === 409) void client.invalidateQueries({queryKey:['monthly-planner-month']});
      setSaveError(error instanceof ApiError ? monthlyPlannerErrorMessage(error) : 'Chưa xác định đã lưu. Bấm Thử lại lưu lịch để kiểm tra cùng thao tác.');
    } finally { saveLock.current = false; if (live()) setSaving(false); }
  };
  const saveDay = async (clear = false) => {
    if (saveLock.current || !self || !selectedDay || !live()) return;
    if (saveIntent.current) { await persistCalendars([]); return; }
    if (monthly.isPending || monthly.isError || !monthly.data) { setSaveError('Chưa tải được lịch đã lưu. Hãy đóng ngày và tải lại lịch.'); return; }
    const days: PlannerDays = { ...monthDays, [Number(selectedDay.slice(-2))]: clear ? emptyTemplatePlannerDay() : normalizeTemplateDay(draft) };
    const error = plannerTemplateDaysError({ [Number(selectedDay.slice(-2))]: days[Number(selectedDay.slice(-2))] });
    if (error) { setSaveError(error); return; }
    await persistCalendars([{ month: monthKey, expectedVersion: monthly.data.version, days }]);
  };
  const changeMonth = React.useCallback((delta: number) => setBrowse(previous => {
    const date = new Date(previous.year, previous.month + delta, 1);
    return { year: date.getFullYear(), month: date.getMonth() };
  }), [setBrowse]);
  const visibleBuckets = { ...buckets };
  if (self) for (const [date, value] of Object.entries(snapshot)) if (date.startsWith(`${monthKey}-`) && visibleBuckets[date]) {
    visibleBuckets[date] = { ...visibleBuckets[date], hasPlanned: hasPlannerContent(value) || visibleBuckets[date].plannedOccurrences.length > 0 };
  }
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
  const confirmed = self && legacyOccurrences.length ? <View style={{gap: 8}}>
    <Text>Buổi tập đã xác nhận</Text>
    {legacyOccurrences.map(item => {
      const start = moment(item.plannedStartAt).tz(timezone);
      const end = item.plannedEndAt ? moment(item.plannedEndAt).tz(timezone) : null;
      const hours = end ? start.format('HH:mm') + ' – ' + end.format(start.isSame(end, 'day') ? 'HH:mm' : 'DD/MM HH:mm') + ' · ' + end.diff(start, 'minutes') + ' phút' : start.format('HH:mm');
      return <AppButton key={item.occurrenceId} variant="secondary" icon="calendar"
        label={(item.sessionSummary?.name || item.planSummary?.planName || 'Buổi tập') + ' · ' + hours}
        onPress={() => { setViewingSession(true); router.push(('/workouts/schedule/' + item.occurrenceId) as never); }} />;
    })}
  </View> : undefined;
  const includeOccurrences = !hasSavedDay ||
    legacyOccurrences.some(row => row.status !== 'CANCELLED' && row.status !== 'RESCHEDULED');
  const selectedPreview = <>
    {!includeOccurrences ? <PlannerDaySummary day={draft} /> : null}
    {includeOccurrences ? <HomeScheduleTimeline plannedDay={hasSavedDay ? draft : undefined} actor={user?.id ?? ''} timezone={timezone} date={selectedDay ?? today} now={now} occurrences={legacyOccurrences} loading={schedule.isPending} error={schedule.isError} enabled={!!subject} onRetry={() => void schedule.refetch()} /> : null}
  </>;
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
  const calendarProps = { distinguishPast: true, showLegend: false, year: browse.year, monthIndex: browse.month, today, selected: selectedDay ?? '', buckets: visibleBuckets,
    loading: schedule.isPending || monthly.isPending, error: schedule.isError || monthly.isError,
    onRetry: () => { void schedule.refetch(); if (subject) void monthly.refetch(); }, onMonth: changeMonth,
    onSelect: (day: string) => {
      if (saving || saveIntent.current) return;
      setSaveError(null);
      if (self && day >= today) {
        const key = plannerDraftKey(user?.id ?? '', activeCapability ?? '', binding.authEpoch, binding.capabilityEpoch, subject, day);
        setDrafts(previous => ({ ...previous, [key]: normalizeTemplateDay(previous[key] ?? monthly.data?.days[Number(day.slice(-2))], createCommandKey) }));
        setEditing(true);
      } else setEditing(false);
      setSelectedDay(day);
    } };
  return <SafeAreaView edges={['top']} style={styles.screen}>
    <ScrollView testID="personalization-tab"  scrollEnabled={!dragging && !flying} contentContainerStyle={styles.scroll}>
    <View ref={containerRef} collapsable={false} style={styles.phone}>
      <View pointerEvents={dragging ? 'none' : 'auto'} style={[styles.header, dragging && styles.dragDimmed]}>
        <Text accessibilityRole="header" style={styles.title}>Cá nhân hóa</Text>
        <Pressable ref={libraryRef} collapsable={false} testID="personalization-library" accessibilityRole="button" accessibilityLabel="Kho giáo án"
          accessibilityState={{ disabled: !subject || flying }} disabled={!subject || flying}
          onPress={openLibrary}
          style={({ pressed }) => [styles.libraryButton, { opacity: !subject ? 0.5 : pressed ? 0.75 : 1 }]}>
          <AppIcon name="knowledge" size={iconSize.medium} color={colors.brand[600]} />
        </Pressable>
      </View>
      {trainer && picking ? <GymStarSheet title="Chọn người sử dụng lịch" onClose={() => pick(false)}>
        <TextInput accessibilityLabel="Tìm kiếm học viên" value={term} onChangeText={search} placeholder="Tìm kiếm học viên" style={[styles.person,{borderWidth:1,borderColor:colors.neutral[200]}]} />
        {relationships.isPending ? <Text style={styles.note}>Đang tải học viên…</Text> : relationships.isError ?
          <AppButton label="Thử lại học viên" variant="secondary" onPress={() => void relationships.refetch()} /> :
          relationships.data?.filter(row => normalize(row.counterparty.displayName || '').includes(normalize(term))).map(row =>
            <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={row.counterparty.displayName || 'Học viên'} accessibilityState={{selected:recipient?.id===row.id}} style={styles.person} onPress={() => choose(row.id)}>
              <ChatAvatar name={row.counterparty.displayName || 'Học viên'} size={36} canCoach={false} />
              <Text style={styles.personName}>{row.counterparty.displayName || 'Học viên'}</Text>{recipient?.id === row.id ? <Text style={styles.tick}>✓</Text> : null}
            </Pressable>)}
        {!relationships.isPending && !relationships.isError && !relationships.data?.some(row => normalize(row.counterparty.displayName || '').includes(normalize(term))) ? <Text style={styles.note}>Không tìm thấy học viên</Text> : null}
      </GymStarSheet> : null}
      <View pointerEvents={dragging ? 'none' : 'auto'} style={dragging ? styles.dragDimmed : undefined}>
        <NavigationAction icon="knowledge" title="Thư viện bài tập" accessibilityLabel="Danh mục bài tập" onPress={() => router.push('/exercises' as never)} />
      </View>
      {self ? <View pointerEvents={dragging ? 'none' : 'auto'} style={dragging ? styles.dragDimmed : undefined}>
        <PlannerProposals actor={user?.id ?? ''} enabled={!shell || shell.activeTab === 'personalize'} />
      </View> : null}
      {trainer && <View style={{gap:6,backgroundColor:colors.brand[50],borderRadius:16,padding:8}}>
        {user?.capabilities?.hasStudentProfile && <Pressable accessibilityRole="button" accessibilityState={{selected:self}}
          disabled={dragging || flying || saving || pendingSave} style={styles.person} onPress={() => {
            choose('');
            if (activeCapability !== 'STUDENT') void setActiveCapability('STUDENT');
          }}>
          <ChatAvatar name={user.displayName || 'Tôi'} size={36} canCoach />
          <Text style={styles.personName}>Lịch của tôi</Text>{self && <Text style={styles.tick}>✓</Text>}
        </Pressable>}
        <Pressable testID="planner-subject" accessibilityRole="button" disabled={dragging || flying || saving || pendingSave}
          style={styles.person} onPress={() => {search('');pick(true);void relationships.refetch();}}>
          {recipient && <ChatAvatar name={person} size={38} canCoach={false} />}
          <Text style={[styles.personName,{flex:1}]}>{recipient ? 'Lịch của '+person : user?.capabilities?.hasStudentProfile ? 'Lịch học viên' : 'Chọn học viên'}</Text>
          <Text style={styles.tick}>{recipient ? 'Đổi' : '⌄'}</Text>
        </Pressable>
      </View>}
      {self || recipient ? <>
        <View ref={calendarRef} collapsable={false} pointerEvents={flying ? 'none' : 'auto'} style={[styles.calendar, dragging && styles.dragForeground, flying && { opacity: 0 }]}>{self ? <PersonalPlannerCalendar key={owner} calendar={calendarProps}
          month={monthly.data ? { ...monthly.data, days: monthDays } : undefined}
          disabled={saving || pendingSave || monthly.isPending || monthly.isError || schedule.isPending || schedule.isError}
          onCommit={changes => void persistCalendars(changes)} onDraggingChange={setDragging} /> : <ReadOnlyScheduleCalendar {...calendarProps} />}</View>
        {self ? <SavePlannerTemplateButton key={`${owner}:${monthKey}`} days={monthDays} month={monthKey} calendar={calendarProps}
          dimmed={dragging}
          disabled={dragging || flying || saving || pendingSave || monthly.isPending || monthly.isError}
          calendarRef={calendarRef} libraryRef={libraryRef} containerRef={containerRef} onFlightChange={setFlying} /> : null}
        {saveError && !selectedDay ? <Text accessibilityRole="alert" style={[styles.note, dragging && styles.dragDimmed]}>{saveError}</Text> : null}
        {pendingSave && !saving && !selectedDay ? <AppButton label="Thử lại lưu lịch" disabled={dragging} style={dragging ? styles.dragDimmed : undefined} onPress={() => void persistCalendars([])} /> : null}
      </> : <>
        <Text style={styles.note}>Chọn học viên hoặc hoàn thiện hồ sơ để dùng lịch cá nhân.</Text>

      </>}

    </View>
  </ScrollView>{session?.appliedAt ? <Text accessibilityRole="alert" pointerEvents="none" style={styles.applied}>Đã áp dụng giáo án</Text> : null}{!viewingSession && selectedDay && subject ? editing ? <PlannerDayEditor timeline confirmed={confirmed} key={draftKey} date={selectedDay} draft={draft} onChange={setDraft} onClose={() => { if (!saveIntent.current) setSelectedDay(null); }} onLibrary={openLibrary} onManage={manage} onSave={self ? () => void saveDay() : undefined} onDelete={self ? () => void saveDay(true) : undefined} saving={saving} saveError={saveError} /> : <GymStarSheet title={`Lịch ngày ${selectedDay.split('-').reverse().join('/')}`} onClose={() => setSelectedDay(null)}>{recipient && <View style={{flexDirection:'row', alignItems:'center', gap:10}}><ChatAvatar name={person} size={36} canCoach={false} /><Text numberOfLines={2} style={[styles.personName,{flex:1}]}>{person}</Text></View>}{selectedPreview}{recipient ? <StudentDayActions selectedDate={selectedDay} key={recipient.id} relationshipId={recipient.id} studentId={recipient.studentId} onClose={() => setSelectedDay(null)} /> : null}</GymStarSheet> : null}</SafeAreaView>;
}
const styles = StyleSheet.create({
  person: { minHeight: 50, backgroundColor: colors.neutral[0], borderRadius:16, paddingHorizontal:12, paddingVertical:8, flexDirection:'row', alignItems:'center',gap:10 },
  personName: { ...typography.body, color:colors.neutral[900],flex:1,fontWeight:'600' },
  tick: {color:colors.brand[600],fontSize:21},
  applied: { position: 'absolute', bottom: 48, alignSelf: 'center', padding: 12, borderRadius: 16, backgroundColor: '#5323A8', color: 'white' },
  screen: { flex: 1, backgroundColor: colors.neutral[50] }, scroll: { alignItems: 'center', paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE },
  phone: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, padding: 22, gap: 16, backgroundImage: `linear-gradient(180deg, ${colors.brand[500]} 0px, ${colors.dashboard.gradientMid} 100px, ${colors.neutral[50]} 220px)` },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: spacing.sm },
  dragDimmed: { opacity: 0.15 },
  dragForeground: { zIndex: 20, elevation: 20 },
  title: { ...typography.h1, color: colors.neutral[0], flex: 1 },
  libraryButton: { width: layout.minimumTouchTarget, height: layout.minimumTouchTarget, borderRadius: radius.md, backgroundColor: colors.neutral[0], alignItems: 'center', justifyContent: 'center' },
  calendar: { marginHorizontal: -10, backgroundColor: colors.neutral[0], padding: 12, borderRadius: 20, borderWidth: 1, borderColor: colors.neutral[200] }, note: { ...typography.bodySmall, color: colors.neutral[900] },
});

function StudentDayActions({ relationshipId, selectedDate, onClose }: {
  selectedDate: string;
  relationshipId: string; studentId: string; onClose: () => void;
}) {
  const router = useRouter();
  const sharing = useSharingSummary(relationshipId, true);
  const grant = sharing.data?.items.find(item => item.dataScope === 'WORKOUT_PLAN');
  const readable = !sharing.isError && grant?.state === 'ALLOWED';
  const propose = readable && ['CONTRIBUTE', 'MANAGE'].includes(grant.accessLevel ?? '');
  const go = (path: string) => {
    onClose();
    router.push((`/coaching/${relationshipId}/` + path) as never);
  };
  if (!readable) return sharing.isError ? <AppButton label="Kiểm tra lại quyền" onPress={() => void sharing.refetch()} /> : null;
  return <>
    {propose ? <AppButton label="Đề xuất lịch tập" onPress={() => go('schedule-proposals/new?date=' + encodeURIComponent(selectedDate))} /> : null}
    <AppButton label="Xem đề xuất" variant="secondary" onPress={() => go('schedule-proposals')} />
  </>;
}
