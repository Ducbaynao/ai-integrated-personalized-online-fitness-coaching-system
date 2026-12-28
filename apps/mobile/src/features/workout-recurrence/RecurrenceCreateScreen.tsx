import { ScrollView, Text, View } from '@/design-system/surfaces';
import { invalidatePlanner } from '@/features/shared/useCoachingRefresh';
import moment from 'moment-timezone';
import { CoachHeading, coachFrame } from '@/features/coaching/CoachHeading';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { useCurrentWorkoutPlan, useWorkoutPlan, useWorkoutPlanVersion, workoutPlanQueryKeys } from '@/features/workout-plan/workoutPlanQueries';
import { WorkoutButton, WorkoutCard, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { calendarSession, moveSessionDate, suggestedSessionDate } from '@/features/workout-schedule/directBatchValidation';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { DateInputField } from '@/components/ui/DateInputField';
import { LocalDateTimeInputField } from '@/components/ui/LocalDateTimeInputField';
import { TimezoneContextPicker } from '@/components/ui/TimezoneContextPicker';
import { formatTimezoneDisplay, resolveNewRecordDefaultTimezone } from '@/features/shared/timezoneUtils';
import { createCommandKey } from '@/services/coachingApi';
import { workoutRecurrenceApi } from '@/services/workoutRecurrenceApi';
import { ApiError } from '@/types/auth';
import type { RecurrenceCreate } from '@/types/workoutRecurrence';
import type { WorkoutSession } from '@/types/workoutPlan';
import { buildRecurrenceRequest, recurrencePreview, type RecurrenceEntry } from './recurrenceForm';
import { recurrenceKeys } from './workoutRecurrenceQueries';
import { PlanAvailability } from '../workout-schedule-proposals/PlanAvailability';
import { ChatAvatar } from '@/features/chat/ConversationUi';

const displayDate = (value?: string | null) => value?.slice(0,10).split('-').reverse().join('/') ?? '';

export function StudentRecurrenceCreateScreen({ planId }: { planId: string }) {
  const { user, activeCapability } = useAuth();
  const allowed = activeCapability === 'STUDENT' && !!user?.capabilities?.hasStudentProfile;
  const planQuery = useWorkoutPlan(user?.id ?? '', planId, allowed);
  const plan = planQuery.data?.plan;
  const version = planQuery.data?.currentVersion;
  return <RecurrenceCreateForm key={`${user?.id}:${planId}:${version?.id}`} studentId={user?.id ?? ''}
    planId={planId} versionId={version?.id ?? ''} aggregateVersion={plan?.aggregateVersion ?? -1}
    sourceReady={allowed && plan?.status === 'ACTIVE' && plan.readContext === 'CURRENT'
      && !!version?.lockedAt && version.effectiveUntil === null}
    parentBusy={planQuery.isPending} parentError={planQuery.isError} refreshParent={() => planQuery.refetch()} />;
}

export function TrainerRecurrenceCreateScreen({ relationshipId, selectedDate }: { relationshipId: string; selectedDate?: string }) {
  const { user, activeCapability } = useAuth();
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const sharingQuery = useSharingSummary(relationshipId, true);
  const relationship = relationshipQuery.data?.relationship;
  const studentId = relationship?.studentId ?? '';
  const grant = sharingQuery.data?.items.find(item => item.dataScope === 'WORKOUT_PLAN');
  const allowed = !relationshipQuery.isError && !sharingQuery.isError && activeCapability === 'TRAINER' && relationship?.trainerId === user?.id
    && relationship?.status === 'ACTIVE' && grant?.state === 'ALLOWED'
    && ['CONTRIBUTE', 'MANAGE'].includes(grant.accessLevel ?? '');
  const planQuery = useCurrentWorkoutPlan(studentId, allowed, studentId);
  const missing = planQuery.error instanceof ApiError && planQuery.error.status === 404 &&
    planQuery.error.errorResponse?.errorCode === 'WORKOUT_PLAN_NOT_FOUND';
  const plan = planQuery.isError ? undefined : planQuery.data?.plan;
  if (allowed && !relationshipQuery.isError && !sharingQuery.isError && missing) {
    return <ScrollView contentContainerStyle={[styles.content, coachFrame]}>
      <CoachHeading title="Lịch tập lặp" name={relationship?.counterparty?.displayName} back={'/coaching/' + relationshipId} />
      <PlanAvailability student={studentId} relationshipId={relationshipId} manage={grant?.accessLevel === 'MANAGE'} />
    </ScrollView>;
  }
  if (!relationshipQuery.isPending && !sharingQuery.isPending && !relationshipQuery.isError && !sharingQuery.isError && !allowed) {
    return <ScrollView contentContainerStyle={[styles.content,coachFrame]}>
      <CoachHeading title="Lịch tập lặp" back={'/coaching/' + relationshipId} />
      <WorkoutState title="Chưa thể đề xuất lịch lặp" message={relationship?.status === 'ACTIVE'
        ? 'Cần quyền đóng góp kế hoạch.' : 'Quan hệ huấn luyện không còn hoạt động.'} />
    </ScrollView>;
  }
  return <RecurrenceCreateForm selectedDate={selectedDate} recipient={allowed ? relationship?.counterparty?.displayName || 'Học viên' : undefined}
    planName={allowed ? plan?.name : undefined} key={`${user?.id}:${studentId}:${plan?.currentVersionId}`} studentId={studentId}
    planId={plan?.id ?? ''} versionId={plan?.currentVersionId ?? ''} aggregateVersion={plan?.aggregateVersion ?? -1}
    relationshipId={relationshipId} sourceReady={allowed && plan?.status === 'ACTIVE'
      && !!plan.currentVersionLockedAt && plan.currentVersionEffectiveFrom !== null}
    parentBusy={relationshipQuery.isPending || (!!studentId && sharingQuery.isPending) || (allowed && planQuery.isPending)}
    parentError={relationshipQuery.isError || sharingQuery.isError || (allowed && planQuery.isError && !missing)}
    refreshParent={() => { relationshipQuery.refetch(); sharingQuery.refetch(); if (allowed) void planQuery.refetch(); }} />;
}

function RecurrenceCreateForm({ selectedDate, recipient, planName, studentId, planId, versionId, aggregateVersion, relationshipId,
  sourceReady, parentBusy, parentError, refreshParent }: {
  selectedDate?: string; recipient?: string; planName?: string; studentId: string; planId: string; versionId: string; aggregateVersion: number; relationshipId?: string;
  sourceReady: boolean; parentBusy: boolean; parentError: boolean; refreshParent: () => void;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const versionQuery = useWorkoutPlanVersion(studentId, planId, versionId, sourceReady);
  const version = versionQuery.data?.version;
  const sessions = versionQuery.data?.sessions ?? [];
  const published = sourceReady && version?.id === versionId && version.current
    && !!version.lockedAt && version.effectiveUntil === null;
  const initialAnchor = calendarSession(selectedDate)?.anchor ?? '';
  const [anchor, setAnchor] = useState(initialAnchor);
  const [manualWeek, setManualWeek] = useState(false);
  const inherited = (session: WorkoutSession) => !manualWeek && !entries.length ? calendarSession(selectedDate, session) : null;
  const choice = (session: WorkoutSession, label: string) => {
    const day = inherited(session)?.suggested;
    return day && day !== selectedDate ? label + ' vào ' + day.split('-').reverse().join('/') + ' (khác ngày đã chọn)' : label;
  };
  const [timezone, setTimezone] = useState(() => resolveNewRecordDefaultTimezone());
  const [tzExpanded, setTzExpanded] = useState(false);
  const [entries, setEntries] = useState<RecurrenceEntry[]>([]);
  const [review, setReview] = useState(false);
  const [pending, setPending] = useState<RecurrenceCreate | null>(null);
  const [error, setError] = useState('');
  const [concealed, setConcealed] = useState(false);
  const submitting = useRef(false);
  const preview = useMemo(() => recurrencePreview(anchor, timezone, entries), [anchor, timezone, entries]);
  const denied = versionQuery.error instanceof ApiError && [403, 404].includes(versionQuery.error.status);
  useEffect(() => {
    if (!denied || !studentId) return;
    client.removeQueries({ queryKey: workoutPlanQueryKeys.student(studentId) });
    client.removeQueries({ queryKey: relationshipId ? recurrenceKeys.trainer(user?.id ?? '', studentId) : recurrenceKeys.student(studentId) });
    queueMicrotask(() => setConcealed(true));
  }, [client, denied, relationshipId, studentId, user?.id]);
  const reset = () => { setReview(false); setPending(null); setError(''); };
  const select = (session: WorkoutSession) => {
    if (!['SELF_ALLOWED', 'COACH_PREFERRED'].includes(session.supervisionRequirement)) return;
    const week = inherited(session)?.anchor ?? anchor;
    setAnchor(week);
    setEntries((current) => current.some(entry => entry.session.id === session.id)
      ? current.filter(entry => entry.session.id !== session.id)
      : [...current, { session, firstLocalStart: suggestedSessionDate(week, session) ?? '', firstLocalEnd: '' }]);
    reset();
  };
  const update = (id: string, field: 'firstLocalStart' | 'firstLocalEnd', value: string) => {
    setEntries(current => current.map(entry => entry.session.id === id ? { ...entry, [field]: value } : entry));
    reset();
  };
  const mutation = useMutation({
    mutationFn: (body: RecurrenceCreate) => relationshipId
      ? workoutRecurrenceApi.propose(studentId, body) : workoutRecurrenceApi.confirm(body),
    onSuccess: async result => {
      setPending(null); setError(''); setReview(false);
      void invalidatePlanner(client);
      void client.invalidateQueries({ queryKey: ['planned-workouts'] });
      await client.invalidateQueries({ queryKey: relationshipId
        ? recurrenceKeys.trainer(user?.id ?? '', studentId) : recurrenceKeys.student(studentId) });
      router.replace((relationshipId
        ? `/coaching/${relationshipId}/planned-workout-series/${result.seriesId}`
        : `/planned-workout-series/${result.seriesId}`) as never);
    },
    onError: async reason => {
      const status = reason instanceof ApiError ? reason.status : undefined;
      if (status === 409) {
        setPending(null); setReview(false);
        setError('Nguồn kế hoạch hoặc lịch đã thay đổi. Hãy tải lại, xem trước và xác nhận mới.');
        refreshParent(); await versionQuery.refetch();
      } else if (status === 403 || status === 404) {
        setPending(null); setReview(false); setConcealed(true);
        client.removeQueries({ queryKey: workoutPlanQueryKeys.student(studentId) });
        client.removeQueries({ queryKey: relationshipId
          ? recurrenceKeys.trainer(user?.id ?? '', studentId) : recurrenceKeys.student(studentId) });
        setError('Không còn quyền xem hoặc sử dụng kế hoạch này.');
      } else {
        setError('Không thể gửi. Nếu kết quả mạng chưa rõ, thử lại cùng yêu cầu để tránh tạo lặp.');
        if (status !== 0 && status !== undefined && status < 500) setPending(null);
      }
    },
    onSettled: () => { submitting.current = false; },
  });
  const submit = () => {
    if (!published || preview.error || submitting.current || mutation.isPending || concealed) return;
    const body = pending ?? buildRecurrenceRequest(planId, versionId, aggregateVersion, anchor, timezone, entries, createCommandKey());
    setPending(body); submitting.current = true; setError(''); mutation.mutate(body);
  };

  const weeks = Math.max(1, ...sessions.map(item => item.weekNumber));
  const cycle = weeks === 1 ? 'Hàng tuần' : 'Mỗi ' + weeks + ' tuần';
  const identity = <View style={{flexDirection:'row', alignItems:'center',gap:12}}>
    <ChatAvatar name={recipient || 'Học viên'} canCoach={false} />
    <View style={{flex:1}}><Text style={[styles.label,{color:theme.textPrimary}]}>{recipient}</Text>
    <Text style={[styles.body,{color:theme.textSecondary}]}>{planName}</Text></View>
  </View>;
  return <ScrollView testID="recurrence-create-screen" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={[styles.content, coachFrame]}>
    <CoachHeading title={relationshipId ? 'Lịch tập lặp' : 'Tự động lên lịch tập'} back={relationshipId ? '/coaching/' + relationshipId : '/personalize'} />
    {recipient && !concealed && !parentError ? identity : null}
    {parentBusy || versionQuery.isPending && sourceReady ? <WorkoutState busy title="Đang tải kế hoạch" message="Vui lòng chờ." /> : null}
    {(parentError || versionQuery.isError) && !concealed ? <WorkoutState title="Không thể tải kế hoạch" message="Kiểm tra kết nối hoặc quyền xem." onRetry={() => { refreshParent(); if (sourceReady) void versionQuery.refetch(); }} /> : null}
    {parentBusy || parentError || (sourceReady && versionQuery.isPending) || (versionQuery.isError && !concealed) ? null : !published || concealed ? <WorkoutState title="Chưa thể tạo lịch lặp" message={concealed ? 'Quyền xem kế hoạch đã thay đổi.' : 'Hãy chọn một kế hoạch đang áp dụng và kiểm tra quyền lên lịch.'} /> : <>
      <WorkoutCard>
        {!sessions.some(item => ['SELF_ALLOWED','COACH_PREFERRED'].includes(item.supervisionRequirement)) ?
          <WorkoutState title="Chưa có buổi phù hợp" message="Lịch lặp cần ít nhất một buổi có thể tự tập." /> : null}
        <Text style={[styles.label,{color:theme.textPrimary}]}>{cycle}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>Lịch được tạo trước 30 ngày. Bạn có thể xem lại các buổi trùng giờ.</Text>
        <DateInputField
          testID="series-anchor"
          label="Tuần bắt đầu"
          placeholder="Chọn thứ Hai"
          value={anchor}
          mondayOnly
          onChange={value => {
            setEntries(current => current.map(entry => {
              const date = suggestedSessionDate(value, entry.session);
              if (!date) return entry;
              const moved = moveSessionDate(date, entry.firstLocalStart, entry.firstLocalEnd);
              if (moved.start === entry.firstLocalStart) return entry;
              return {
                ...entry,
                firstLocalStart: moved.start,
                firstLocalEnd: moved.end,
              };
            }));
            setManualWeek(true);
            setAnchor(value);
            reset();
          }}
          sessionKey={`${planId}:${versionId}:${relationshipId ?? ''}`}
          accessibilityLabel="Thứ Hai bắt đầu lịch lặp"
        />
        <TimezoneContextPicker
          testIDPrefix="series-timezone"
          label="Khung giờ áp dụng"
          value={timezone}
          expanded={tzExpanded}
          onToggleExpanded={() => setTzExpanded(v => !v)}
          onChange={nextZone => { setTimezone(nextZone); setTzExpanded(false); reset(); }}
        />
      </WorkoutCard>
      {sessions.map(session => <WorkoutCard key={session.id} testID={`series-session-${session.id}`}>
        <Text style={[styles.label, { color: theme.textPrimary }]}>{session.name} · {session.dayNumber === 7 ? 'Chủ nhật' : 'Thứ ' + (session.dayNumber + 1)} · Tuần {session.weekNumber}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>{session.focus ? session.focus + ' · ' : ''}{session.supervisionRequirement === 'SELF_ALLOWED' ? 'Tự tập' : session.supervisionRequirement === 'COACH_PREFERRED' ? 'Ưu tiên có HLV' : 'Cần HLV'}</Text>
        {session.supervisionRequirement === 'COACH_REQUIRED' ? <Text style={[styles.body, { color: theme.warningText }]}>Hãy hẹn riêng với HLV cho buổi này.</Text>
          : <WorkoutButton label={entries.some(entry => entry.session.id === session.id) ? 'Bỏ chọn buổi' : choice(session, 'Chọn buổi')}
              secondary onPress={() => select(session)} />}
        {entries.filter(entry => entry.session.id === session.id).map(entry => <View key={session.id}>
          <Text style={[styles.body, { color: theme.textSecondary }]}>{suggestedSessionDate(anchor, session) ? 'Ngày tập · ' + displayDate(suggestedSessionDate(anchor, session)) : 'Chọn tuần bắt đầu'}</Text>
          <LocalDateTimeInputField showPicker
            label="Bắt đầu"
            value={entry.firstLocalStart}
            onChange={value => update(session.id, 'firstLocalStart', value)}
            dateTestID={`series-start-${session.id}-date`}
            timeTestID={`series-start-${session.id}-time`}
            dateAccessibilityLabel={`Ngày bắt đầu ${session.name}`}
            timeAccessibilityLabel={`Giờ bắt đầu ${session.name}`}
            initialBrowseDate={suggestedSessionDate(anchor, session) || anchor || undefined}
            sessionKey={`${planId}:${versionId}:${relationshipId ?? ''}`}
          />
          {moment.utc(entry.firstLocalStart, 'YYYY-MM-DDTHH:mm', true).isValid() ? <View style={styles.row}>
            {[30,45,60].map(minutes => <WorkoutButton key={minutes} secondary label={minutes + ' phút'}
              onPress={() => update(session.id, 'firstLocalEnd', moment.utc(entry.firstLocalStart).add(minutes, 'minutes').format('YYYY-MM-DDTHH:mm'))} />)}
          </View> : null}
          <LocalDateTimeInputField showPicker
            label="Kết thúc (bắt buộc)"
            value={entry.firstLocalEnd}
            onChange={value => update(session.id, 'firstLocalEnd', value)}
            dateTestID={`series-end-${session.id}-date`}
            timeTestID={`series-end-${session.id}-time`}
            dateAccessibilityLabel={`Ngày kết thúc ${session.name}`}
            timeAccessibilityLabel={`Giờ kết thúc ${session.name}`}
            initialBrowseDate={suggestedSessionDate(anchor, session) || anchor || undefined}
            sessionKey={`${planId}:${versionId}:${relationshipId ?? ''}`}
          />
        </View>)}
      </WorkoutCard>)}
      {preview.error && anchor && entries.length > 0 && entries.every(entry => entry.firstLocalStart && entry.firstLocalEnd) ? <WorkoutState title="Kiểm tra lại thời gian" message={preview.error} /> : null}
      {!review ? <WorkoutButton testID="series-preview" label="Xem trước lịch lặp" disabled={!!preview.error} onPress={() => setReview(true)} /> : <WorkoutCard testID="series-preview-card">
        <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>Xác nhận lịch lặp</Text>
          {recipient ? identity : null}
          <Text style={[styles.body, { color: theme.textPrimary }]}>{cycle} từ {displayDate(anchor)} · {entries.length} buổi · {formatTimezoneDisplay(timezone)}</Text>
          {entries.map(entry => <Text key={entry.session.id} style={[styles.body, { color: theme.textSecondary }]}>{entry.session.name} · {displayDate(entry.firstLocalStart)} · {entry.firstLocalStart.slice(11,16)} – {entry.firstLocalEnd.slice(0,10) !== entry.firstLocalStart.slice(0,10) ? displayDate(entry.firstLocalEnd) + ' ' : ''}{entry.firstLocalEnd.slice(11,16)}</Text>)}
        {preview.warnings.map(warning => <Text key={warning} style={[styles.body, { color: theme.warningText }]}>{warning}</Text>)}
        <View style={styles.row}><WorkoutButton label="Sửa lại" secondary onPress={() => { setReview(false); setPending(null); }} />
          <WorkoutButton testID="series-submit" label={relationshipId ? 'Gửi đề xuất' : 'Xác nhận lịch lặp'} busy={mutation.isPending}
            disabled={mutation.isPending} onPress={submit} /></View>
      </WorkoutCard>}
    </>}
    {error ? <WorkoutState testID="series-error" title="Chưa thể hoàn tất" message={error} onRetry={pending ? submit : undefined} /> : null}
  </ScrollView>;
}
