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
import { useWorkoutPlans, useCurrentWorkoutPlan, useWorkoutPlanVersion, workoutPlanQueryKeys } from '@/features/workout-plan/workoutPlanQueries';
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
import { isInSessionWeek, isMonday, validProposalOffsets } from './proposalTime';
import { workoutScheduleProposalQueryKeys } from './workoutScheduleProposalQueries';

type Entry = { session: WorkoutSession; localStart: string; localEnd: string; startOffset: string; endOffset: string; appointmentId?: string };
type Pending = { body: CreateWorkoutScheduleProposalRequest; studentId: string };

function PlanAvailability({ student, relationshipId, manage }: {student:string; relationshipId:string; manage:boolean}) {
  const plans = useWorkoutPlans(student, true, student);
  const router = useRouter();
  const rows = plans.data?.pages.flatMap(page => page.items).filter(row => row.studentId === student) ?? [];
  const draft = rows.find(row => row.status === 'DRAFT');
  const paused = rows.find(row => row.status === 'PAUSED');
  if (plans.isPending) return <WorkoutState busy title="Đang kiểm tra kế hoạch" message="" />;
  if (plans.isError) return <WorkoutState title="Không thể tải kế hoạch" message={plans.error instanceof ApiError && [403,404].includes(plans.error.status) ? 'Hãy kiểm tra lại quan hệ và quyền xem kế hoạch.' : 'Kiểm tra kết nối và thử lại.'} onRetry={() => void plans.refetch()} />;
  const empty = !rows.length && !plans.hasNextPage;
  return <WorkoutCard>
    <WorkoutState title={empty ? 'Chưa có kế hoạch tập luyện' : draft ? 'Kế hoạch chưa phát hành' : paused ? 'Kế hoạch đang tạm dừng' : 'Chưa có kế hoạch còn hiệu lực'}
      message={empty ? 'Tạo kế hoạch trước khi xếp lịch cho học viên.' : 'Cần một phiên bản đang áp dụng để xếp lịch.'} />
    {empty && manage ? <WorkoutButton label="＋ Tạo kế hoạch" onPress={() => router.push(('/coaching/' + relationshipId + '/workout-plans/new') as never)} />
      : <WorkoutButton label="Xem chương trình tập" onPress={() => router.replace(('/coaching/' + relationshipId + '/program') as never)} />}
  </WorkoutCard>;
}

function withOffsets(entry: Entry, timezone: string): Entry {
  const resolve = (local: string, choice: string) => {
    const options = validProposalOffsets(timezone, local);
    return options.length === 1 ? options[0].offset : options.some(o => o.offset === choice) ? choice : '';
  };
  return {...entry, startOffset: resolve(entry.localStart, entry.startOffset), endOffset: resolve(entry.localEnd, entry.endOffset)};
}

export function TrainerCreateScheduleProposalScreen({ relationshipId }: { relationshipId: string }) {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const sharingQuery = useSharingSummary(relationshipId);
  const relationship = relationshipQuery.data?.relationship;
  const studentId = relationship?.studentId ?? '';
  const trainerId = user?.id ?? '';
  const grant = sharingQuery.data?.items.find((item) => item.dataScope === 'WORKOUT_PLAN');
  const allowed = activeCapability === 'TRAINER' && relationship?.trainerId === trainerId && relationship.status === 'ACTIVE'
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
  const [anchor, setAnchor] = useState('');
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
    setAnchor('');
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
    setEntries((current) => current.some((entry) => entry.session.id === session.id)
      ? current.filter((entry) => entry.session.id !== session.id)
      : [...current, { session, localStart: '', localEnd: '', startOffset: '', endOffset: '' }]);
    resetReview();
  };

  const validation = useMemo(() => {
    if (!sourceReady || !timezone || !isMonday(anchor) || entries.length === 0) return 'Chọn kế hoạch đang hiệu lực, thứ Hai đầu tuần và ít nhất một buổi.';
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
      <Text style={[styles.body, { color: theme.textSecondary }]}>Phiên bản {version?.versionNumber} · {sessions.length} buổi · Học viên: {relationship?.counterparty.displayName}</Text>
    </WorkoutCard> : null}
    {sourceReady ? <>
      <WorkoutCard>
        <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>Khung giờ của đề xuất</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>Học viên sẽ xem rõ khung giờ này trước khi quyết định toàn bộ đề xuất.</Text>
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
        <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>Tuần bắt đầu</Text>
        <DateInputField
          testID="week-anchor"
          label="Ngày thứ Hai bắt đầu"
          helperText="Tuần của mỗi buổi được tính từ ngày Thứ Hai này."
          placeholder="Chọn Thứ Hai bắt đầu"
          value={anchor}
          mondayOnly
          onChange={(value) => { setAnchor(value); resetReview(); }}
          sessionKey={relationshipId}
          accessibilityLabel="Ngày thứ Hai bắt đầu"
        />
      </WorkoutCard>
      <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>Chọn buổi từ phiên bản đã xuất bản</Text>
      {sessions.map((session) => {
        const selected = entries.find((entry) => entry.session.id === session.id);
        const eligible = ['SELF_ALLOWED', 'COACH_PREFERRED', 'COACH_REQUIRED'].includes(session.supervisionRequirement);
        const selectedStart = selected && validProposalOffsets(timezone, selected.localStart).find(choice => choice.offset === selected.startOffset);
        const selectedEnd = selected && validProposalOffsets(timezone, selected.localEnd).find(choice => choice.offset === selected.endOffset);
        const matchingAppointments = appointmentCandidates.filter(candidate => selectedStart && selectedEnd
          && new Date(candidate.startAt).getTime() <= selectedStart.instant
          && new Date(candidate.endAt).getTime() >= selectedEnd.instant);
        return <WorkoutCard key={session.id} testID={`source-session-${session.id}`}>
          <Text style={[styles.label, { color: theme.textPrimary }]}>{session.name} · Tuần {session.weekNumber}, ngày {session.dayNumber}, thứ tự {session.sequenceNumber}</Text>
          {session.focus ? <Text style={[styles.body, { color: theme.textSecondary }]}>Trọng tâm: {session.focus}</Text> : null}
          {!eligible ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>Thiếu metadata giám sát hợp lệ; không thể chọn.</Text> : null}
          <WorkoutButton testID={`select-session-${session.id}`} label={selected ? 'Bỏ buổi này' : 'Chọn buổi này'} secondary={!selected} disabled={!eligible} onPress={() => selectSession(session)} />
          {selected ? <>
            <Text style={[styles.body, { color: theme.textSecondary }]}>Chọn ngày và giờ cho buổi tập.</Text>
            {(['Start', 'End'] as const).map((part) => {
              const local = part === 'Start' ? selected.localStart : selected.localEnd;
              const options = validProposalOffsets(timezone, local);
              const chosen = part === 'Start' ? selected.startOffset : selected.endOffset;
              return <View key={part}>
                <LocalDateTimeInputField
                  label={part === 'Start' ? 'Bắt đầu' : 'Kết thúc'}
                  value={local}
                  onChange={(value) => updateEntry(session.id, part === 'Start' ? { localStart: value, startOffset: '' } : { localEnd: value, endOffset: '' })}
                  dateTestID={`${part.toLowerCase()}-${session.id}-date`}
                  timeTestID={`${part.toLowerCase()}-${session.id}-time`}
                  dateAccessibilityLabel={`Ngày ${part === 'Start' ? 'bắt đầu' : 'kết thúc'} của ${session.name}`}
                  timeAccessibilityLabel={`Giờ ${part === 'Start' ? 'bắt đầu' : 'kết thúc'} địa phương của ${session.name} (HH:mm)`}
                  initialBrowseDate={anchor || undefined}
                  sessionKey={relationshipId}
                />
                {local.slice(0,10).length === 10 ? <WorkoutButton secondary label={part === 'Start' ? 'Chọn giờ bắt đầu' : 'Chọn giờ kết thúc'} onPress={() => setClock({id:session.id,start:part==='Start',local})} /> : null}
                {part === 'Start' && selectedStart ? <View style={styles.row}>{[30,45,60].map(minutes => <WorkoutButton key={minutes} secondary label={minutes+' phút'} onPress={() => {
                  const end = moment(selectedStart.instant).tz(timezone).add(minutes,'minutes');
                  updateEntry(session.id,{localEnd:end.format('YYYY-MM-DDTHH:mm'),endOffset:end.format('Z')});
                }} />)}</View> : null}
                {local && options.length === 0 ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>Giờ không tồn tại trong múi giờ này hoặc sai định dạng.</Text> : null}
                {options.length > 1 ? <Text style={[styles.body, { color: theme.textSecondary }]}>Giờ này xuất hiện hai lần. Hãy chọn thời điểm phù hợp.</Text> : null}
                <View style={styles.row}>{options.length > 1 && options.map((option) => <WorkoutButton key={option.offset} label={`UTC${option.offset}`} secondary={chosen !== option.offset}
                  onPress={() => updateEntry(session.id, part === 'Start' ? { startOffset: option.offset } : { endOffset: option.offset })} />)}</View>
              </View>;
            })}
            {session.supervisionRequirement === 'COACH_REQUIRED' ? <View>
              <Text style={[styles.label, { color: theme.textPrimary }]}>Lịch hẹn đã xác nhận cho buổi có huấn luyện viên</Text>
              <Text style={[styles.body, { color: theme.textSecondary }]}>Chọn lịch hẹn cùng Học viên, Huấn luyện viên và Coaching Period, bao trọn buổi tập. Máy chủ sẽ kiểm lại ID, phiên bản và khoảng thời gian khi Học viên chấp nhận.</Text>
              {appointmentQuery.isPending ? <WorkoutState busy title="Đang tải lịch hẹn" message="Vui lòng chờ." /> : null}
              {appointmentQuery.isError ? <WorkoutState title="Không thể tải lịch hẹn" message={proposalErrorMessage(appointmentQuery.error)} onRetry={() => appointmentQuery.refetch()} /> : null}
              {!appointmentQuery.isPending && !appointmentQuery.isError && !matchingAppointments.length
                ? <WorkoutState title="Chưa có lịch hẹn phù hợp" message="Hãy xác nhận lịch hẹn trước khi đề xuất buổi tập cần huấn luyện viên." /> : null}
              {!includeEarlierAppointments ? <WorkoutButton testID="proposal-search-earlier-appointments"
                label="Tìm cả lịch hẹn bắt đầu trước hôm qua" secondary
                onPress={() => setIncludeEarlierAppointments(true)} /> : null}
              {matchingAppointments.map(candidate => <WorkoutButton key={candidate.appointmentId} testID={`proposal-appointment-${candidate.appointmentId}`}
                label={`${candidate.localStart ?? candidate.startAt} – ${candidate.localEnd ?? candidate.endAt} · ${formatTimezoneDisplay(candidate.timezone)}`}
                secondary={selected.appointmentId !== candidate.appointmentId}
                onPress={() => updateEntry(session.id, { appointmentId: candidate.appointmentId })} />)}
              {appointmentQuery.hasNextPage ? <WorkoutButton label="Tải thêm lịch hẹn" secondary
                busy={appointmentQuery.isFetchingNextPage} onPress={() => appointmentQuery.fetchNextPage()} /> : null}
            </View> : null}
          </> : null}
        </WorkoutCard>;
      })}
      <WorkoutButton testID="review-proposal" label="Xem trước toàn bộ đề xuất" disabled={Boolean(validation) || mutation.isPending} onPress={review} />
      {validation ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>{validation}</Text> : null}
      {preview && !validation ? <WorkoutCard testID="proposal-preview">{identity}
        <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>Xác nhận tạo đề xuất</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>Kế hoạch: {plan?.name} · Phiên bản {version?.versionNumber} · Khung giờ đề xuất: {formatTimezoneDisplay(timezone)} · Tuần bắt đầu: {anchor.split('-').reverse().join('/')}</Text>
        {entries.map((entry) => <Text key={entry.session.id} style={[styles.body, { color: theme.textPrimary }]}>{entry.session.name}: {moment.utc(entry.localStart).format('DD/MM/YYYY · HH:mm')} – {moment.utc(entry.localEnd).format(entry.localStart.slice(0,10) === entry.localEnd.slice(0,10) ? 'HH:mm' : 'DD/MM/YYYY HH:mm')} · {moment.parseZone(entry.localEnd+entry.endOffset).diff(moment.parseZone(entry.localStart+entry.startOffset),'minutes')} phút{entry.appointmentId ? ' · Có lịch hẹn đã xác nhận được chọn' : ''}</Text>)}
        <Text style={[styles.body, { color: theme.textSecondary }]}>Học viên sẽ xem múi giờ, thời gian từng buổi rồi chấp nhận hoặc từ chối toàn bộ. Không buổi nào được tạo khi chỉ gửi đề xuất.</Text>
        <WorkoutButton testID="confirm-create-proposal" label="Gửi đề xuất cho học viên" busy={mutation.isPending} disabled={mutation.isPending || stale} onPress={create} />
      </WorkoutCard> : null}
      {stale ? <WorkoutState title="Dữ liệu đã thay đổi" message="Đã tải lại kế hoạch. Hãy kiểm tra thời gian, xem trước và xác nhận lại; lệnh cũ sẽ không được gửi lại." onRetry={() => { setStale(false); setError(''); }} /> : null}
      {error ? <WorkoutState testID="create-proposal-error" title="Chưa thể tạo đề xuất" message={error} onRetry={pending && !stale ? create : undefined} /> : null}
    </> : null}
  </ScrollView>;
}
