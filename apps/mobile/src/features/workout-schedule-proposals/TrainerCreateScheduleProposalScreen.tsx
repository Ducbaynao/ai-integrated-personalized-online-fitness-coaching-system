import { invalidatePlanner } from '@/features/shared/useCoachingRefresh';
import { PlanAvailability } from './PlanAvailability';
import { formatTrainerScheduleTime } from '@/features/workout-schedule/scheduleDisplay';
import moment from 'moment-timezone';
import { CoachHeading, coachFrame } from '@/features/coaching/CoachHeading';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import { PlannerTimeSelector } from '@/features/daily-diary/components/PlannerTimePicker';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, Text, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { appointmentApi } from '@/services/appointmentApi';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { useCurrentWorkoutPlan, useWorkoutPlanVersion, workoutPlanQueryKeys } from '@/features/workout-plan/workoutPlanQueries';
import { WorkoutButton, WorkoutCard, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { DateInputField } from '@/components/ui/DateInputField';
import { LocalDateTimeInputField } from '@/components/ui/LocalDateTimeInputField';
import { TimezoneContextPicker } from '@/components/ui/TimezoneContextPicker';
import { formatTimezoneDisplay, resolveNewRecordDefaultTimezone } from '@/features/shared/timezoneUtils';
import { createCommandKey } from '@/services/coachingApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { ApiError } from '@/types/auth';
import { scheduleFieldLabel } from '@/localization/displayLabels';
import { scheduleItemErrorMessage } from '@/localization/scheduleItemErrors';
import type { WorkoutSession } from '@/types/workoutPlan';
import type { CreateWorkoutScheduleProposalRequest } from '@/types/workoutScheduleProposal';
import { proposalErrorMessage } from './proposalPresentation';
import { calendarSession, moveSessionDate, suggestedSessionDate } from '@/features/workout-schedule/directBatchValidation';
import { isInSessionWeek, isMonday, validProposalOffsets } from './proposalTime';
import { workoutScheduleProposalQueryKeys } from './workoutScheduleProposalQueries';

type Entry = { session: WorkoutSession; localStart: string; localEnd: string; startOffset: string; endOffset: string; appointmentId?: string };
type Pending = { body: CreateWorkoutScheduleProposalRequest; studentId: string };



function withOffsets(entry: Entry, timezone: string): Entry {
  const resolve = (local: string, choice: string) => {
    const options = validProposalOffsets(timezone, local);
    return options.length === 1 ? options[0].offset : options.some(o => o.offset === choice) ? choice : '';
  };
  return {...entry, startOffset: resolve(entry.localStart, entry.startOffset), endOffset: resolve(entry.localEnd, entry.endOffset)};
}

export function TrainerCreateScheduleProposalScreen({ relationshipId, selectedDate }: { relationshipId: string; selectedDate?: string }) {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const sharingQuery = useSharingSummary(relationshipId, true);
  const relationship = relationshipQuery.data?.relationship;
  const studentId = relationship?.studentId ?? '';
  const trainerId = user?.id ?? '';
  const grant = sharingQuery.data?.items.find((item) => item.dataScope === 'WORKOUT_PLAN');
  const allowed = !relationshipQuery.isError && !sharingQuery.isError && activeCapability === 'TRAINER' && relationship?.trainerId === trainerId && relationship.status === 'ACTIVE'
    && grant?.state === 'ALLOWED' && ['CONTRIBUTE', 'MANAGE'].includes(grant.accessLevel ?? '');
  const [concealed, setConcealed] = useState(false);
  const planQuery = useCurrentWorkoutPlan(studentId, allowed && !concealed, studentId);
  const missing = planQuery.error instanceof ApiError && planQuery.error.status === 404 &&
    planQuery.error.errorResponse?.errorCode === 'WORKOUT_PLAN_NOT_FOUND';
  const plan = planQuery.isError ? undefined : planQuery.data?.plan;
  const [clock, setClock] = useState<{id:string; start:boolean; local:string} | null>(null);
  const versionId = plan?.currentVersionId ?? '';
  const versionQuery = useWorkoutPlanVersion(studentId, plan?.id ?? '', versionId, allowed && !concealed && plan?.status === 'ACTIVE' && !!versionId);
  const version = versionQuery.data?.version;
  const sessions = versionQuery.data?.sessions ?? [];
  const sourceReady = plan?.status === 'ACTIVE' && plan.currentVersionLockedAt && version?.id === versionId
    && version.current && version.lockedAt && version.effectiveUntil === null;
  const [timezone, setTimezone] = useState(() => resolveNewRecordDefaultTimezone());
  const [tzExpanded, setTzExpanded] = useState(false);
  const initialAnchor = calendarSession(selectedDate)?.anchor ?? '';
  const [anchor, setAnchor] = useState(initialAnchor);
  const [manualWeek, setManualWeek] = useState(false);
  const inherited = (session: WorkoutSession) => !manualWeek && !entries.length ? calendarSession(selectedDate, session) : null;
  const choice = (session: WorkoutSession, label: string) => {
    const day = inherited(session)?.suggested;
    return day && day !== selectedDate ? label + ' vào ' + day.split('-').reverse().join('/') + ' (khác ngày đã chọn)' : label;
  };
  const [entries, setEntries] = useState<Entry[]>([]);
  const [preview, setPreview] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [includeEarlierAppointments, setIncludeEarlierAppointments] = useState(false);
  const [appointmentWindow] = useState(() => {
    const now = Date.now();
    return { from: new Date(now - 86_400_000).toISOString(), until: new Date(now + 91 * 86_400_000).toISOString() };
  });
  const appointmentFrom = includeEarlierAppointments ? new Date(0).toISOString() : appointmentWindow.from;
  const submitting = useRef(false);
  const appointmentQuery = useInfiniteQuery({
    queryKey: ['appointments', trainerId, studentId, 'proposal-candidates', appointmentFrom, appointmentWindow.until],
    enabled: allowed && !concealed && !!appointmentWindow && entries.some(entry => entry.session.supervisionRequirement === 'COACH_REQUIRED'),
    gcTime: 0, initialPageParam: 0,
    queryFn: ({ pageParam }) => appointmentApi.appointments(appointmentFrom, appointmentWindow.until, pageParam),
    getNextPageParam: page => (page.page + 1) * page.size < page.totalItems ? page.page + 1 : undefined,
  });
  const appointmentCandidates = useMemo(() => appointmentQuery.data?.pages.flatMap(page => page.items).filter(item =>
    item.status === 'CONFIRMED' && !item.plannedWorkoutId && item.studentId === studentId
      && item.trainerId === trainerId && item.coachingPeriodId === relationshipQuery.data?.currentPeriod?.id) ?? [],
  [appointmentQuery.data, relationshipQuery.data?.currentPeriod?.id, studentId, trainerId]);

  const forbidden = !relationshipQuery.isPending && !sharingQuery.isPending && !!studentId &&
    (!allowed || [planQuery.error, versionQuery.error, appointmentQuery.error].some(e => e instanceof ApiError && e.status === 403));
  const subject = JSON.stringify([trainerId, relationshipId, studentId]);
  const [lastSubject, setLastSubject] = useState(subject);
  const [lastVersion, setLastVersion] = useState(versionId);
  if (lastSubject !== subject || lastVersion !== versionId || (forbidden && !concealed)) {
    if (lastSubject !== subject || forbidden) setConcealed(forbidden);
    setLastSubject(subject);
    setLastVersion(versionId);
    setEntries([]);
    setClock(null);
    setPending(null);
    setPreview(false);
    setStale(false);
    setError('');
    setAnchor(initialAnchor);
    setManualWeek(false);
    setIncludeEarlierAppointments(false);
  }
  useEffect(() => {
    if (!concealed || !studentId) return;
    client.removeQueries({ queryKey: workoutPlanQueryKeys.student(studentId) });
    client.removeQueries({ queryKey: workoutScheduleProposalQueryKeys.trainer(trainerId, studentId) });
  }, [client, concealed, studentId, trainerId]);

  const resetReview = () => { setPreview(false); setPending(null); setError(''); setStale(false); };
  const updateEntry = (id: string, patch: Partial<Entry>) => {
    const timeChanged = ['localStart', 'localEnd', 'startOffset', 'endOffset'].some(key => key in patch);
    setEntries((current) => current.map((entry) => entry.session.id === id
      ? withOffsets({ ...entry, ...(timeChanged ? { appointmentId: undefined } : {}), ...patch }, timezone) : entry));
    resetReview();
  };
  const selectSession = (session: WorkoutSession) => {
    if (!['SELF_ALLOWED', 'COACH_PREFERRED', 'COACH_REQUIRED'].includes(session.supervisionRequirement)) return;
    const week = inherited(session)?.anchor ?? anchor;
    setAnchor(week);
    setEntries((current) => current.some((entry) => entry.session.id === session.id)
      ? current.filter((entry) => entry.session.id !== session.id)
      : [...current, { session, localStart: suggestedSessionDate(week, session) ?? '', localEnd: '', startOffset: '', endOffset: '' }]);
    resetReview();
  };

  const validation = useMemo(() => {
    if (!sourceReady || !timezone || !isMonday(anchor) || entries.length === 0) return 'Chọn thứ Hai bắt đầu và ít nhất một buổi tập.';
    const intervals: { from: number; until: number }[] = [];
    for (const entry of entries) {
      const { session } = entry;
      if (!['SELF_ALLOWED', 'COACH_PREFERRED', 'COACH_REQUIRED'].includes(session.supervisionRequirement)) return `Buổi ${session.name} thiếu metadata giám sát hợp lệ.`;
      if (session.supervisionRequirement === 'COACH_REQUIRED' && !entry.appointmentId) return `Chọn lịch hẹn đã xác nhận cho ${session.name}.`;
      if (!isInSessionWeek(anchor, session.weekNumber, entry.localStart)) return `Ngày bắt đầu của ${session.name} phải nằm trong tuần ${session.weekNumber} tính từ thứ Hai đã chọn.`;
      const starts = validProposalOffsets(timezone, entry.localStart);
      const ends = validProposalOffsets(timezone, entry.localEnd);
      if (!starts.length || !ends.length) return `Giờ của ${session.name} không hợp lệ. Hãy chọn lại ngày và giờ.`;
      const start = starts.find((choice) => choice.offset === entry.startOffset);
      const end = ends.find((choice) => choice.offset === entry.endOffset);
      if (!start || !end) return `Chọn lần xuất hiện của giờ bị lặp cho ${session.name}.`;
      if (end.instant <= start.instant) return `Giờ kết thúc của ${session.name} phải sau giờ bắt đầu.`;
      if (session.supervisionRequirement === 'COACH_REQUIRED' && !appointmentCandidates.some(candidate =>
        candidate.appointmentId === entry.appointmentId && new Date(candidate.startAt).getTime() <= start.instant
          && new Date(candidate.endAt).getTime() >= end.instant))
        return `Lịch hẹn đã chọn cho ${session.name} không còn phù hợp; hãy tải lại và chọn lại.`;
      if (intervals.some((other) => start.instant < other.until && other.from < end.instant)) return 'Các buổi trong cùng đề xuất không được chồng thời gian.';
      intervals.push({ from: start.instant, until: end.instant });
    }
    return null;
  }, [anchor, appointmentCandidates, entries, sourceReady, timezone]);

  const windowError = () => {
    const now = Date.now();
    for (const entry of entries) {
      const start = validProposalOffsets(timezone, entry.localStart).find((choice) => choice.offset === entry.startOffset);
      if (start && (start.instant <= now || start.instant > now + 90 * 86_400_000))
        return `Giờ bắt đầu của ${entry.session.name} phải ở tương lai và trong 90 ngày tới (máy chủ sẽ kiểm tra lại).`;
    }
    return null;
  };
  const review = () => { const problem = validation ?? windowError(); setError(problem ?? ''); setPreview(!problem); setPending(null); };
  const create = () => {
    if (submitting.current || mutation.isPending || !preview || validation || !plan || !version || !allowed || stale) return;
    const timeProblem = windowError();
    if (timeProblem) { setError(timeProblem); setPreview(false); setPending(null); return; }
    const command = pending ?? { studentId, body: {
      planId: plan.id, sourcePlanVersionId: version.id, expectedPlanAggregateVersion: plan.aggregateVersion,
      weekAnchorDate: anchor, timezone, commandKey: createCommandKey(),
      items: entries.map((entry) => ({ clientItemId: createCommandKey(), planSessionId: entry.session.id,
        weekNumber: entry.session.weekNumber, dayNumber: entry.session.dayNumber, sequenceNumber: entry.session.sequenceNumber,
        localStart: entry.localStart, localEnd: entry.localEnd, startUtcOffset: entry.startOffset, endUtcOffset: entry.endOffset,
        ...(entry.appointmentId ? { appointmentId: entry.appointmentId } : {}) })),
    } };
    setPending(command); submitting.current = true; setError(''); mutation.mutate(command);
  };
  const mutation = useMutation({
    mutationFn: (command: Pending) => workoutScheduleProposalApi.create(command.studentId, command.body),
    onSuccess: async (result) => {
      setPending(null); setPreview(false);
      void invalidatePlanner(client);
      await client.invalidateQueries({ queryKey: workoutScheduleProposalQueryKeys.trainer(trainerId, studentId) });
      AccessibilityInfo.announceForAccessibility('Đã tạo đề xuất. Học viên sẽ quyết định toàn bộ lịch.');
      router.replace(`/coaching/${relationshipId}/schedule-proposals/${result.proposal.proposalId}` as never);
    },
    onError: async (reason) => {
      const itemMessages = reason instanceof ApiError ? reason.errorResponse?.itemErrors?.map((item) => {
        const index = pending?.body.items.findIndex((entry) => entry.clientItemId === item.clientItemId) ?? -1;
        const name = index >= 0 ? entries[index]?.session.name : undefined;
        return `${name || 'Buổi trong đề xuất'}${item.field ? ` (${scheduleFieldLabel(item.field)})` : ''}: ${scheduleItemErrorMessage(item.code)}`;
      }) ?? [] : [];
      setError([proposalErrorMessage(reason), ...itemMessages].join('\n'));
      if (reason instanceof ApiError && reason.status === 409) {
        setPending(null); setPreview(false); setStale(true);
        await Promise.all([planQuery.refetch(), versionQuery.refetch()]);
      } else if (reason instanceof ApiError && [403, 404].includes(reason.status)) {
        setPending(null); setPreview(false); setConcealed(true);
        client.removeQueries({ queryKey: workoutPlanQueryKeys.student(studentId) });
        client.removeQueries({ queryKey: workoutScheduleProposalQueryKeys.trainer(trainerId, studentId) });
      } else if (!(reason instanceof ApiError) || (reason.status !== 0 && reason.status < 500)) setPending(null);
    },
    onSettled: () => { submitting.current = false; },
  });

  const heading = <CoachHeading title="Đề xuất lịch tập" back={'/coaching/' + relationshipId} />;
  const name = relationship?.counterparty?.displayName || 'Học viên';
  const identity = <View style={{flexDirection:'row',alignItems:'center',gap:10}}><ChatAvatar name={name} canCoach={false} />
    <Text style={[styles.h2,{color:theme.textPrimary,flex:1}]}>{name}</Text></View>;
  const frame = (content: React.ReactNode) => <ScrollView contentContainerStyle={[styles.content, coachFrame]}>{heading}{allowed ? identity : null}{content}</ScrollView>;
  const retry = () => { setConcealed(false); void relationshipQuery.refetch(); void sharingQuery.refetch(); };
  if (relationshipQuery.isPending || sharingQuery.isPending) return frame(<WorkoutState busy title="Đang kiểm tra quyền" message="" />);
  if (relationshipQuery.isError || sharingQuery.isError) return frame(<WorkoutState title="Không thể kiểm tra quan hệ" message={proposalErrorMessage(relationshipQuery.error ?? sharingQuery.error)} onRetry={retry} />);
  if (!allowed || concealed) return frame(<WorkoutState title="Không thể tạo đề xuất" message={relationship?.status !== 'ACTIVE' ? 'Quan hệ huấn luyện không còn hoạt động.' : 'Cần quyền đóng góp kế hoạch trong kỳ huấn luyện hiện tại.'} onRetry={retry} />);
  if (missing) return frame(<PlanAvailability student={studentId} relationshipId={relationshipId} manage={grant?.accessLevel === 'MANAGE'} />);
  if (planQuery.isError || versionQuery.isError) return frame(<WorkoutState title="Không thể tải kế hoạch" message={proposalErrorMessage(planQuery.error ?? versionQuery.error)} onRetry={() => { void planQuery.refetch(); if (versionId) void versionQuery.refetch(); }} />);
  if (planQuery.isPending || (plan?.status === 'ACTIVE' && versionId && versionQuery.isPending)) return frame(<WorkoutState busy title="Đang tải kế hoạch" message="" />);
  if (sourceReady && !sessions.some(item => ['SELF_ALLOWED','COACH_PREFERRED','COACH_REQUIRED'].includes(item.supervisionRequirement))) {
    return frame(<WorkoutState title="Chưa có buổi phù hợp" message="Hãy thêm buổi tập vào kế hoạch trước khi xếp lịch." />);
  }
  if (!sourceReady) return frame(<WorkoutState title={plan?.status === 'PAUSED' ? 'Kế hoạch đang tạm dừng' : plan?.status === 'DRAFT' || !plan?.currentVersionLockedAt ? 'Kế hoạch chưa phát hành' : 'Chưa có phiên bản phù hợp'} message="Cần một phiên bản đang áp dụng để xếp lịch." />);
  return <ScrollView testID="trainer-create-proposal" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={[styles.content, coachFrame]}>
    {heading}{identity}
    {clock ? <GymStarSheet title="Chọn giờ" onClose={() => setClock(null)}>
      <PlannerTimeSelector initialValue={clock.local.slice(11,16)} onCommit={() => {}} onDone={time => {
        const local = clock.local.slice(0,10) + 'T' + time;
        updateEntry(clock.id, clock.start ? {localStart:local,startOffset:''} : {localEnd:local,endOffset:''});
        setClock(null);
      }} />
    </GymStarSheet> : null}
    {sourceReady && plan ? <WorkoutCard>
      <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>{plan.name}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>Phiên bản {version?.versionNumber} · {sessions.length} buổi</Text>
    </WorkoutCard> : null}
    {sourceReady ? <>
      <WorkoutCard>
        <TimezoneContextPicker
          testIDPrefix="proposal-timezone"
          label="Khung giờ áp dụng"
          value={timezone}
          expanded={tzExpanded}
          onToggleExpanded={() => setTzExpanded((v) => !v)}
          onChange={(nextZone) => {
            setTimezone(nextZone);
            setEntries((current) => current.map((entry) => withOffsets({ ...entry, startOffset: '', endOffset: '', appointmentId: undefined }, nextZone)));
            setTzExpanded(false);
            resetReview();
          }}
        />
      </WorkoutCard>
      <WorkoutCard>
        <DateInputField
          testID="week-anchor"
          label="Tuần bắt đầu"

          placeholder="Chọn thứ Hai"
          value={anchor}
          mondayOnly
          onChange={(value) => {
            if (value === anchor) return;
            setEntries(current => current.map(entry => {
              const date = suggestedSessionDate(value, entry.session);
              if (!date) return entry;
              const moved = moveSessionDate(date, entry.localStart, entry.localEnd);
              if (moved.start === entry.localStart) return entry;
              return withOffsets({
                ...entry,
                localStart: moved.start,
                localEnd: moved.end,
                startOffset: '', endOffset: '', appointmentId: undefined,
              }, timezone);
            }));
            setManualWeek(true);
            setAnchor(value);
            resetReview();
          }}
          sessionKey={relationshipId}
          accessibilityLabel="Ngày thứ Hai bắt đầu"
        />
      </WorkoutCard>
      <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>Chọn buổi tập</Text>
      {sessions.map((session) => {
        const selected = entries.find((entry) => entry.session.id === session.id);
        const eligible = ['SELF_ALLOWED', 'COACH_PREFERRED', 'COACH_REQUIRED'].includes(session.supervisionRequirement);
        const selectedStart = selected && validProposalOffsets(timezone, selected.localStart).find(choice => choice.offset === selected.startOffset);
        const selectedEnd = selected && validProposalOffsets(timezone, selected.localEnd).find(choice => choice.offset === selected.endOffset);
        const matchingAppointments = appointmentCandidates.filter(candidate => selectedStart && selectedEnd
          && new Date(candidate.startAt).getTime() <= selectedStart.instant
          && new Date(candidate.endAt).getTime() >= selectedEnd.instant);
        return <WorkoutCard key={session.id} testID={`source-session-${session.id}`}>
          <Text style={[styles.label, { color: theme.textPrimary }]}>{session.name} · {session.dayNumber === 7 ? 'Chủ nhật' : 'Thứ ' + (session.dayNumber + 1)} · Tuần {session.weekNumber}</Text>
          {session.focus ? <Text style={[styles.body, { color: theme.textSecondary }]}>Trọng tâm: {session.focus}</Text> : null}
          {!eligible ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>Chưa xác định được hình thức tập.</Text> : null}
          <WorkoutButton testID={`select-session-${session.id}`} label={selected ? 'Bỏ buổi này' : choice(session, 'Chọn buổi này')} secondary={!selected} disabled={!eligible} onPress={() => selectSession(session)} />
          {selected ? <>
            <Text style={[styles.body, { color: theme.textSecondary }]}>Chọn ngày và giờ cho buổi tập.</Text>
            {(['Start', 'End'] as const).map((part) => {
              const local = part === 'Start' ? selected.localStart : selected.localEnd;
              const options = validProposalOffsets(timezone, local);
              const chosen = part === 'Start' ? selected.startOffset : selected.endOffset;
              return <View key={part}>
                <LocalDateTimeInputField
                  label={part === 'Start' ? 'Bắt đầu' : 'Kết thúc (bắt buộc)'}
                  value={local}
                  onChange={(value) => updateEntry(session.id, part === 'Start' ? { localStart: value, startOffset: '' } : { localEnd: value, endOffset: '' })}
                  dateTestID={`${part.toLowerCase()}-${session.id}-date`}
                  timeTestID={`${part.toLowerCase()}-${session.id}-time`}
                  dateAccessibilityLabel={`Ngày ${part === 'Start' ? 'bắt đầu' : 'kết thúc'} của ${session.name}`}
                  timeAccessibilityLabel={`Giờ ${part === 'Start' ? 'bắt đầu' : 'kết thúc'} địa phương của ${session.name} (HH:mm)`}
                  initialBrowseDate={suggestedSessionDate(anchor, session) || anchor || undefined}
                  sessionKey={relationshipId}
                />
                {local.slice(0,10).length === 10 ? <WorkoutButton secondary label={part === 'Start' ? 'Chọn giờ bắt đầu' : 'Chọn giờ kết thúc'} onPress={() => setClock({id:session.id,start:part==='Start',local})} /> : null}
                {part === 'Start' && selectedStart ? <View style={styles.row}>{[30,45,60].map(minutes => <WorkoutButton key={minutes} secondary label={minutes+' phút'} onPress={() => {
                  const end = moment(selectedStart.instant).tz(timezone).add(minutes,'minutes');
                  updateEntry(session.id,{localEnd:end.format('YYYY-MM-DDTHH:mm'),endOffset:end.format('Z')});
                }} />)}</View> : null}
                {local.length >= 16 && options.length === 0 ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>Giờ không tồn tại trong múi giờ này hoặc sai định dạng.</Text> : null}
                {options.length > 1 ? <Text style={[styles.body, { color: theme.textSecondary }]}>Giờ này xuất hiện hai lần. Hãy chọn thời điểm phù hợp.</Text> : null}
                <View style={styles.row}>{options.length > 1 && options.map((option) => <WorkoutButton key={option.offset} label={`UTC${option.offset}`} secondary={chosen !== option.offset}
                  onPress={() => updateEntry(session.id, part === 'Start' ? { startOffset: option.offset } : { endOffset: option.offset })} />)}</View>
              </View>;
            })}
            {session.supervisionRequirement === 'COACH_REQUIRED' ? <View>
              <Text style={[styles.label, { color: theme.textPrimary }]}>Lịch hẹn đã xác nhận cho buổi có huấn luyện viên</Text>
              <Text style={[styles.body, { color: theme.textSecondary }]}>Chọn lịch hẹn bao trọn buổi tập với học viên này.</Text>
              {appointmentQuery.isPending ? <WorkoutState busy title="Đang tải lịch hẹn" message="Vui lòng chờ." /> : null}
              {appointmentQuery.isError ? <WorkoutState title="Không thể tải lịch hẹn" message={proposalErrorMessage(appointmentQuery.error)} onRetry={() => appointmentQuery.refetch()} /> : null}
              {!appointmentQuery.isPending && !appointmentQuery.isError && !matchingAppointments.length
                ? <WorkoutState title="Chưa có lịch hẹn phù hợp" message="Hãy xác nhận lịch hẹn trước khi đề xuất buổi tập cần huấn luyện viên." /> : null}
              {!includeEarlierAppointments ? <WorkoutButton testID="proposal-search-earlier-appointments"
                label="Tìm cả lịch hẹn bắt đầu trước hôm qua" secondary
                onPress={() => setIncludeEarlierAppointments(true)} /> : null}
              {matchingAppointments.map(candidate => <WorkoutButton key={candidate.appointmentId} testID={`proposal-appointment-${candidate.appointmentId}`}
                label={`${formatTrainerScheduleTime(candidate.startAt, candidate.timezone)} – ${formatTrainerScheduleTime(candidate.endAt, candidate.timezone)}`}
                secondary={selected.appointmentId !== candidate.appointmentId}
                onPress={() => updateEntry(session.id, { appointmentId: candidate.appointmentId })} />)}
              {appointmentQuery.hasNextPage ? <WorkoutButton label="Tải thêm lịch hẹn" secondary
                busy={appointmentQuery.isFetchingNextPage} onPress={() => appointmentQuery.fetchNextPage()} /> : null}
            </View> : null}
          </> : null}
        </WorkoutCard>;
      })}
      <WorkoutButton testID="review-proposal" label="Xem trước đề xuất" disabled={Boolean(validation) || mutation.isPending} onPress={review} />
      {validation && anchor && entries.length > 0 && entries.every(item => item.localStart && item.localEnd) ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>{validation}</Text> : null}
      {preview && !validation ? <WorkoutCard testID="proposal-preview">{identity}
        <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>Xác nhận · {entries.length} buổi</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>Kế hoạch: {plan?.name} · Phiên bản {version?.versionNumber} · Khung giờ đề xuất: {formatTimezoneDisplay(timezone)} · Tuần bắt đầu: {anchor.split('-').reverse().join('/')}</Text>
        {entries.map((entry) => <Text key={entry.session.id} style={[styles.body, { color: theme.textPrimary }]}>{entry.session.name}: {moment.utc(entry.localStart).format('DD/MM/YYYY · HH:mm')} – {moment.utc(entry.localEnd).format(entry.localStart.slice(0,10) === entry.localEnd.slice(0,10) ? 'HH:mm' : 'DD/MM/YYYY HH:mm')} · {moment.parseZone(entry.localEnd+entry.endOffset).diff(moment.parseZone(entry.localStart+entry.startOffset),'minutes')} phút{entry.appointmentId ? ' · Có lịch hẹn đã xác nhận được chọn' : ''}</Text>)}
        <Text style={[styles.body, { color: theme.textSecondary }]}>Học viên cần xác nhận để thêm lịch.</Text>
        <WorkoutButton secondary label="Chỉnh sửa" disabled={mutation.isPending} onPress={resetReview} />
        <WorkoutButton testID="confirm-create-proposal" label="Gửi đề xuất cho học viên" busy={mutation.isPending} disabled={mutation.isPending || stale} onPress={create} />
      </WorkoutCard> : null}
      {stale ? <WorkoutState title="Dữ liệu đã thay đổi" message="Đã tải lại kế hoạch. Hãy kiểm tra thời gian, xem trước và xác nhận lại; lệnh cũ sẽ không được gửi lại." onRetry={() => { setStale(false); setError(''); }} /> : null}
      {error ? <WorkoutState testID="create-proposal-error" title="Chưa thể tạo đề xuất" message={error} onRetry={pending && !stale ? create : undefined} /> : null}
    </> : null}
  </ScrollView>;
}
