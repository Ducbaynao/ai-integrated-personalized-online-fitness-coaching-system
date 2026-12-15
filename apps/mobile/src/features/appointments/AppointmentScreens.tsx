import { CoachHeading, coachFrame } from '@/features/coaching/CoachHeading';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import { useParticipants } from './accountAgenda';
import moment from 'moment-timezone';
import { TrainerCalendar } from './TrainerCalendar';
import { ActionRow } from '@/features/coaching/components/ActionRow';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationships } from '@/features/coaching/coachingQueries';
import { CoachingButton, CoachingCard, CoachingState, coachingUiStyles as styles } from '@/features/coaching/components/CoachingUi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { spacing } from '@/design-system/tokens/spacing';
import { createCommandKey } from '@/services/coachingApi';
import { appointmentApi, AppointmentInterval } from '@/services/appointmentApi';
import { validProposalOffsets } from '@/features/workout-schedule-proposals/proposalTime';
import { DateInputField } from '@/components/ui/DateInputField';
import { LocalDateTimeInputField } from '@/components/ui/LocalDateTimeInputField';
import { formatVietnameseDateDisplay, isoTimestampToDateOnly, localDateRangeBoundaryIso, replaceDateInIsoTimestamp } from '@/features/shared/dateInputUtils';
import { TimezoneContextPicker } from '@/components/ui/TimezoneContextPicker';
import { formatTimezoneDisplay, resolveExistingRecordTimezone, resolveNewRecordDefaultTimezone } from '@/features/shared/timezoneUtils';
import { ApiError } from '@/types/auth';

function AppointmentPerson({ item }: { item: { studentId: string; trainerId: string | null } }) {
  const { user } = useAuth();
  const relationships = useRelationships();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const coach = user?.id === item.studentId;
  const other = coach ? item.trainerId : item.studentId;
  const person = relationships.data?.pages.flatMap(page => page.items).find(row =>
    row.studentId === item.studentId && row.trainerId === item.trainerId && row.counterparty.userId === other)?.counterparty;
  const name = person?.displayName || (coach ? 'Huấn luyện viên' : 'Học viên');
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
    <ChatAvatar name={name} size={36} canCoach={coach} />
    <Text style={[styles.label, { flex: 1, color: theme.textPrimary }]}>{name}</Text>
  </View>;
}

const root = (actor: string, role: string) => ['appointments', actor, role];
const isConcealed = (error: unknown) => error instanceof ApiError && [403, 404].includes(error.status);
const isConflict = (error: unknown) => error instanceof ApiError && error.status === 409;
const message = (error: unknown) => isConcealed(error) ? 'Bạn không còn quyền xem dữ liệu này.'
  : error instanceof ApiError && error.errorResponse?.errorCode === 'APPOINTMENT_START_PASSED' ? 'Giờ hẹn đã qua. Hãy chọn giờ khác.'
  : isConflict(error) ? 'Dữ liệu đã thay đổi. Hãy xem lại trước khi quyết định.'
    : 'Không thể kết nối. Vui lòng thử lại.';
const label = (status: string) => ({ PENDING: 'Chờ quyết định', ACCEPTED: 'Đã chấp nhận', REJECTED: 'Đã từ chối',
  CONFIRMED: 'Đã xác nhận', CANCELLED: 'Đã hủy', COMPLETED: 'Đã hoàn tất', ABSENT: 'Vắng mặt', RESCHEDULED: 'Đã đổi lịch' })[status] ?? 'Chưa xác định';
const localText = (interval: { localStart: string | null; localEnd: string | null; timezone: string;
  startUtcOffset: string | null; endUtcOffset: string | null } | null) => interval
  && interval.localStart && interval.localEnd && interval.startUtcOffset && interval.endUtcOffset
  ? `${moment.utc(interval.localStart).format('DD/MM/YYYY · HH:mm')} – ${moment.utc(interval.localEnd).format(interval.localStart.slice(0, 10) === interval.localEnd.slice(0, 10) ? 'HH:mm' : 'DD/MM/YYYY HH:mm')} · ${formatTimezoneDisplay(interval.timezone)}`
  : 'Lịch cũ thiếu dữ liệu thời gian; không thể xác nhận yêu cầu mới.';

function useGuidanceNow() {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const initial = setTimeout(update, 0);
    const interval = setInterval(update, 60_000);
    return () => { clearTimeout(initial); clearInterval(interval); };
  }, []);
  return now;
}

export function AppointmentHomeScreen({ studentId }: { studentId?: string }) {
  const { user } = useAuth();
  return user?.capabilities?.canCoach && studentId !== user.id
    ? <TrainerCalendar actor={user.id} timezone={user.timezone || 'Asia/Ho_Chi_Minh'} studentId={studentId} />
    : <PersonalAppointments studentId={studentId} />;
}

function PersonalAppointments({ studentId }: { studentId?: string }) {
  const { user, activeCapability } = useAuth();
  const actor = user?.id ?? '';
  const role = activeCapability ?? '';
  const router = useRouter();
  const cache = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  type RangeBoundState = { iso: string; inclusiveDate: string | null };
  const [fromBound, setFromBound] = useState<RangeBoundState>({ iso: '', inclusiveDate: null });
  const [untilBound, setUntilBound] = useState<RangeBoundState>({ iso: '', inclusiveDate: null });
  const [fromError, setFromError] = useState<string | undefined>(undefined);
  const [untilError, setUntilError] = useState<string | undefined>(undefined);
  const from = fromBound.iso;
  const until = untilBound.iso;
  useEffect(() => {
    const initial = setTimeout(() => {
      const now = Date.now();
      setFromBound((prev) =>
        prev.iso ? prev : { iso: new Date(now - 30 * 86_400_000).toISOString(), inclusiveDate: null }
      );
      setUntilBound((prev) =>
        prev.iso ? prev : { iso: new Date(now + 60 * 86_400_000).toISOString(), inclusiveDate: null }
      );
    }, 0);
    return () => clearTimeout(initial);
  }, []);

  const applyDateFilterChange = (
    boundary: 'start' | 'end',
    nextDate: string,
    current: RangeBoundState,
    setBound: React.Dispatch<React.SetStateAction<RangeBoundState>>,
    setError: React.Dispatch<React.SetStateAction<string | undefined>>
  ) => {
    const tz = user?.timezone;
    if (!current.iso || current.inclusiveDate !== null) {
      if (current.inclusiveDate === nextDate && current.iso) {
        setError(undefined);
        return;
      }
      const nextIso = localDateRangeBoundaryIso(nextDate, boundary, tz);
      if (nextIso) {
        setBound({ iso: nextIso, inclusiveDate: boundary === 'end' ? nextDate : null });
        setError(undefined);
      }
      return;
    }

    const nextIso = replaceDateInIsoTimestamp(current.iso, nextDate, tz);
    if (!nextIso) {
      setError(
        `Không thể chuyển sang ngày ${formatVietnameseDateDisplay(nextDate)} vì giờ lọc hiện tại không tồn tại trong ngày chuyển đổi giờ mùa hè (DST). Bộ lọc trước đó vẫn được giữ nguyên; vui lòng chọn ngày khác.`
      );
      return;
    }

    setError(undefined);
    if (nextIso !== current.iso) {
      setBound({ iso: nextIso, inclusiveDate: null });
    }
  };
  const requests = useInfiniteQuery({ queryKey: [...root(actor, role), 'requests'], enabled: !!actor,
    gcTime: 0, initialPageParam: 0, queryFn: ({ pageParam }) => appointmentApi.requests(pageParam),
    getNextPageParam: page => (page.page + 1) * page.size < page.totalItems ? page.page + 1 : undefined });
  const appointments = useInfiniteQuery({ queryKey: [...root(actor, role), 'calendar', from, until], enabled: !!actor && !!from && !!until,
    gcTime: 0, initialPageParam: 0, queryFn: ({ pageParam }) => appointmentApi.appointments(from, until, pageParam),
    getNextPageParam: page => (page.page + 1) * page.size < page.totalItems ? page.page + 1 : undefined });
  const denied = isConcealed(requests.error) || isConcealed(appointments.error);
  useEffect(() => { if (denied) cache.removeQueries({ queryKey: ['appointments', actor] }); }, [actor, cache, denied, role]);
  const [section, setSection] = useState<'requests' | 'calendar'>('requests');
  const people = useParticipants(actor, !studentId);
  const self = !people.isError && people.data?.some(row => row.status === 'ACTIVE' && row.studentId === actor);
  const recipientId = studentId || (self ? actor : undefined);
  const requestRows = (requests.data?.pages.flatMap(page => page.items) ?? []).filter(item => !studentId || item.studentId === studentId);
  const appointmentRows = (appointments.data?.pages.flatMap(page => page.items) ?? []).filter(item => !studentId || item.studentId === studentId);
  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="appointment-home" style={styles.screen} contentContainerStyle={[styles.content, coachFrame]}>
    <CoachHeading title="Lịch hẹn huấn luyện" back="/messages" />
    {recipientId ? <CoachingButton label="Đề xuất lịch hẹn" onPress={() => router.push(`/appointments/new?studentId=${recipientId}` as never)} /> : null}
    <View style={{flexDirection: 'row', gap: 8}}>
      <View style={{flex: 1}}><CoachingButton label="Yêu cầu" secondary={section !== 'requests'} onPress={() => setSection('requests')} /></View>
      <View style={{flex: 1}}><CoachingButton label="Lịch hẹn" secondary={section !== 'calendar'} onPress={() => setSection('calendar')} /></View>
    </View>
    {section === 'requests' ? <>

    {requests.isPending ? <CoachingState busy title="Đang tải yêu cầu" message="Vui lòng chờ." /> : null}
    {requests.isError ? <CoachingState title="Không thể tải yêu cầu" message={message(requests.error)} onRetry={() => requests.refetch()} /> : null}
    {!requests.isPending && !requests.isError && !requestRows.length ? <CoachingState title="Chưa có yêu cầu" message="Lịch hẹn được tạo khi bên còn lại chấp nhận." /> : null}
    {!denied && requestRows.map(item => <CoachingCard key={item.requestId}>
      <AppointmentPerson item={item} />
      <Text style={[styles.h2, { color: theme.textPrimary }]}>{item.kind === 'CREATE' ? 'Hẹn mới' : 'Đề xuất đổi lịch'} · {label(item.status)}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{localText(item.interval)}</Text>
      <ActionRow icon="calendar" label="Xem yêu cầu" divider onPress={() => router.push(`/appointments/requests/${item.requestId}` as never)} />
    </CoachingCard>)}
    {requests.hasNextPage && !denied ? <CoachingButton label="Tải thêm yêu cầu" secondary busy={requests.isFetchingNextPage} onPress={() => requests.fetchNextPage()} /> : null}
    </> : <>
    <DateInputField
      testID="appointments-from-date"
      label="Từ ngày"
      accessibilityLabel="Từ ngày"
      value={fromBound.inclusiveDate ?? isoTimestampToDateOnly(from, user?.timezone)}
      onChange={(nextDate) => applyDateFilterChange('start', nextDate, fromBound, setFromBound, setFromError)}
      error={fromError}
      sessionKey={`${actor}:${role}:home-from`}
    />
    <DateInputField
      testID="appointments-to-date"
      label="Đến ngày"
      accessibilityLabel="Đến ngày"
      value={untilBound.inclusiveDate ?? isoTimestampToDateOnly(until, user?.timezone)}
      onChange={(nextDate) => applyDateFilterChange('end', nextDate, untilBound, setUntilBound, setUntilError)}
      error={untilError}
      sessionKey={`${actor}:${role}:home-until`}
    />
    {appointments.isPending ? <CoachingState busy title="Đang tải lịch hẹn" message="Vui lòng chờ." /> : null}
    {appointments.isError ? <CoachingState title="Không thể tải lịch hẹn" message={message(appointments.error)} onRetry={() => appointments.refetch()} /> : null}
    {!appointments.isPending && !appointments.isError && !appointmentRows.length ? <CoachingState title="Không có lịch trong khoảng đã chọn" message="Bạn có thể đổi khoảng thời gian để xem lại." /> : null}
    {!denied && appointmentRows.map(item => <CoachingCard key={item.appointmentId}>
      <AppointmentPerson item={item} />
      <Text style={[styles.h2, { color: theme.textPrimary }]}>{label(item.status)}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{localText(item)}</Text>
      <ActionRow icon="calendar" label="Xem lịch hẹn" divider onPress={() => router.push(`/appointments/${item.appointmentId}` as never)} />
    </CoachingCard>)}
    {appointments.hasNextPage && !denied ? <CoachingButton label="Tải thêm lịch hẹn" secondary busy={appointments.isFetchingNextPage} onPress={() => appointments.fetchNextPage()} /> : null}
    </>}
  </ScrollView></SafeAreaView>;
}

export function AppointmentCreateScreen(props: { studentId: string; appointmentId?: string }) {
  const { user, activeCapability } = useAuth();
  return <AppointmentForm key={[user?.id, activeCapability, props.studentId, props.appointmentId].join(':')} {...props} />;
}

function AppointmentForm({ studentId, appointmentId }: { studentId: string; appointmentId?: string }) {
  const { user, activeCapability } = useAuth();
  const actor = user?.id ?? '';
  const role = activeCapability ?? '';
  const router = useRouter();
  const cache = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const guidanceNow = useGuidanceNow();
  const source = useQuery({ queryKey: [...root(actor, role), 'detail', appointmentId], enabled: !!actor && !!appointmentId,
    gcTime: 0, queryFn: () => appointmentApi.detail(appointmentId!) });
  const [manualTimezone, setManualTimezone] = useState<string | null>(null);
  const [tzExpanded, setTzExpanded] = useState(false);
  const timezone = manualTimezone ?? (appointmentId
    ? resolveExistingRecordTimezone(source.data?.timezone)
    : resolveNewRecordDefaultTimezone());
  const [localStart, setLocalStart] = useState('');
  const [localEnd, setLocalEnd] = useState('');
  const [startUtcOffset, setStartUtcOffset] = useState('');
  const [endUtcOffset, setEndUtcOffset] = useState('');
  const [preview, setPreview] = useState(false);
  const [pending, setPending] = useState<(AppointmentInterval & { commandKey: string; expectedAppointmentVersion?: number }) | null>(null);
  const [stale, setStale] = useState(false);
  const starts = useMemo(() => validProposalOffsets(timezone, localStart), [timezone, localStart]);
  const ends = useMemo(() => validProposalOffsets(timezone, localEnd), [timezone, localEnd]);
  const start = starts.length === 1 ? starts[0] : starts.find(item => item.offset === startUtcOffset);
  const end = ends.length === 1 ? ends[0] : ends.find(item => item.offset === endUtcOffset);
  const coaching = !!user?.capabilities?.canCoach && studentId !== actor && !appointmentId;
  const proposingToCoach = !!actor && actor === studentId && !appointmentId;
  const participants = useParticipants(actor, coaching || proposingToCoach);
  const recipient = (coaching || proposingToCoach) && !participants.isError ? participants.data?.find(row =>
    row.status === 'ACTIVE' && row.studentId === studentId && (coaching
      ? row.trainerId === actor && row.counterparty.userId === studentId
      : row.counterparty.userId === row.trainerId)) : undefined;
  const valid = (!appointmentId || (!!source.data && !source.isError)) && (!coaching || !!recipient) && !!start && !!end && end.instant > start.instant && guidanceNow > 0 && start.instant > guidanceNow;
  const reset = () => { setPreview(false); setPending(null); setStale(false); };
  const submitting = useRef(false);
  const create = useMutation({ onSettled: () => { submitting.current = false; }, mutationFn: (body: AppointmentInterval & { commandKey: string; expectedAppointmentVersion?: number }) =>
    appointmentId ? appointmentApi.reschedule(appointmentId, { ...body, expectedAppointmentVersion: body.expectedAppointmentVersion! })
      : appointmentApi.create(studentId, body),
    onSuccess: async result => { setPending(null); await cache.invalidateQueries({ queryKey: ['appointments', actor] }); router.replace(`/appointments/requests/${result.request.requestId}` as never); },
    onError: async error => {
      if (isConflict(error)) { setPending(null); setPreview(false); setStale(true); await cache.invalidateQueries({ queryKey: ['appointments', actor] }); }
      else if (isConcealed(error)) { setPending(null); setPreview(false); cache.removeQueries({ queryKey: ['appointments', actor] }); }
    },
  });
  const submit = () => { if (submitting.current || !preview || !valid || create.isPending || stale || start.instant <= Date.now()) return;
    if (appointmentId && !source.data) return;
    const body = pending ?? { localStart, localEnd, timezone, startUtcOffset: start.offset, endUtcOffset: end.offset,
      expectedAppointmentVersion: source.data?.version, commandKey: createCommandKey() };
    submitting.current = true;
    setPending(body); create.mutate(body);
  };
  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="appointment-create" style={styles.screen} contentContainerStyle={[styles.content, coachFrame]} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
    <CoachHeading title={appointmentId ? 'Đề xuất đổi lịch hẹn' : 'Đặt lịch hẹn'} back="/appointments" />
    {recipient ? <View style={{flexDirection: 'row', gap: 12, alignItems: 'center'}}>
      <ChatAvatar name={recipient.counterparty.displayName} />
      <Text style={[styles.h2, {flex: 1, color: theme.textPrimary}]}>{recipient.counterparty.displayName}</Text>
    </View> : coaching ? <CoachingState busy={participants.isPending} title={participants.isPending ? 'Đang tải học viên' : 'Chưa xác nhận được học viên'} message="" onRetry={() => participants.refetch()} /> : null}
    {appointmentId && source.isPending ? <CoachingState busy title="Đang tải lịch hẹn hiện tại" message="Vui lòng chờ." /> : null}
    {appointmentId && source.isError ? <CoachingState title="Không thể tải lịch hiện tại" message={message(source.error)} onRetry={() => source.refetch()} /> : null}
    {source.data && !source.isError ? <CoachingCard><Text style={[styles.body, { color: theme.textPrimary }]}>Lịch hiện tại: {localText(source.data)}</Text></CoachingCard> : null}

    <TimezoneContextPicker
      testIDPrefix="appointment-timezone"
      label="Khung giờ áp dụng"
      value={timezone}
      expanded={tzExpanded}
      onToggleExpanded={() => setTzExpanded(v => !v)}
      extraTimezones={[source.data?.timezone, user?.timezone]}
      onChange={nextZone => {
        setManualTimezone(nextZone);
        setStartUtcOffset('');
        setEndUtcOffset('');
        reset();
        setTzExpanded(false);
      }}
    />
    <LocalDateTimeInputField showPicker
      label="Bắt đầu"
      value={localStart}
      onChange={value => { setLocalStart(value); setStartUtcOffset(''); reset(); }}
      dateTestID="appointment-start-date"
      timeTestID="appointment-start-time"
      dateAccessibilityLabel="Ngày bắt đầu"
      timeAccessibilityLabel="Giờ bắt đầu (HH:mm)"
      sessionKey={`${actor}:${role}:${appointmentId ?? studentId}`}
    />
    {starts.length > 1 && starts.map(choice => <CoachingButton key={choice.offset} label={`Bắt đầu UTC ${choice.offset}`} secondary={choice.offset !== startUtcOffset} onPress={() => { setStartUtcOffset(choice.offset); reset(); }} />)}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {[30, 45, 60, 90].map(minutes => <Pressable key={minutes} accessibilityRole="button" disabled={!start}
        style={{ padding: 12, borderRadius: 16, backgroundColor: theme.surface, opacity: start ? 1 : 0.5 }}
        onPress={() => {
          if (!start) return;
          const finish = moment(start.instant).tz(timezone).add(minutes, 'minutes');
          setLocalEnd(finish.format('YYYY-MM-DDTHH:mm'));
          setEndUtcOffset(finish.format('Z'));
          reset();
        }}><Text style={{ color: theme.primary }}>{minutes} phút</Text></Pressable>)}
    </View>
    <LocalDateTimeInputField showPicker
      label="Kết thúc"
      value={localEnd}
      onChange={value => { setLocalEnd(value); setEndUtcOffset(''); reset(); }}
      dateTestID="appointment-end-date"
      timeTestID="appointment-end-time"
      dateAccessibilityLabel="Ngày kết thúc"
      timeAccessibilityLabel="Giờ kết thúc (HH:mm)"
      sessionKey={`${actor}:${role}:${appointmentId ?? studentId}`}
    />
    {ends.length > 1 && ends.map(choice => <CoachingButton key={choice.offset} label={`Kết thúc UTC ${choice.offset}`} secondary={choice.offset !== endUtcOffset} onPress={() => { setEndUtcOffset(choice.offset); reset(); }} />)}
    {localStart && localEnd && !valid && (!coaching || recipient) ? <CoachingState title="Chưa thể gửi" message="Chọn giờ bắt đầu trong tương lai và giờ kết thúc muộn hơn." /> : null}
    {!preview ? <CoachingButton label="Xem trước yêu cầu" disabled={!valid} onPress={() => setPreview(true)} /> : <CoachingCard>
      <Text style={[styles.h2, { color: theme.textPrimary }]}>Xác nhận trước khi gửi</Text>
      {recipient ? <Text style={[styles.label, {color: theme.primary}]}>{recipient.counterparty.displayName}</Text> : null}
      <Text style={[styles.body, { color: theme.textSecondary }]}>{localText({ localStart, localEnd, timezone, startUtcOffset: start?.offset ?? null, endUtcOffset: end?.offset ?? null })}</Text>
      <CoachingButton label={pending && create.isError ? 'Thử gửi lại' : 'Gửi yêu cầu'} busy={create.isPending} disabled={!valid || create.isPending || stale || (!!appointmentId && !source.data)} onPress={submit} />
      <CoachingButton label="Sửa yêu cầu" secondary onPress={reset} />
    </CoachingCard>}
    {create.isError ? <CoachingState title="Chưa gửi được" message={message(create.error)} /> : null}
  </ScrollView></SafeAreaView>;
}

export function AppointmentRequestScreen({ requestId }: { requestId: string }) {
  const { user, activeCapability } = useAuth();
  const actor = user?.id ?? '';
  const role = activeCapability ?? '';
  const cache = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const [decision, setConfirm] = useState<'ACCEPT' | 'REJECT' | null>(null);
  const [reviewed, setReviewed] = useState('');
  const pending = useRef<{ decision: 'ACCEPT' | 'REJECT'; expectedRequestVersion: number; expectedAppointmentVersion?: number; commandKey: string } | null>(null);
  const query = useQuery({ queryKey: [...root(actor, role), 'request', requestId], enabled: !!actor,
    gcTime: 0,
    queryFn: () => appointmentApi.requestDetail(requestId) });
  const appointment = useQuery({ queryKey: [...root(actor, role), 'detail', query.data?.appointmentId],
    gcTime: 0, enabled: !!actor && query.data?.kind === 'RESCHEDULE' && !!query.data.appointmentId,
    queryFn: () => appointmentApi.detail(query.data!.appointmentId!) });
  const denied = isConcealed(query.error) || isConcealed(appointment.error);
  useEffect(() => { if (denied) cache.removeQueries({ queryKey: ['appointments', actor] }); }, [actor, cache, denied, role]);
  const decide = useMutation({ mutationFn: async (body: NonNullable<typeof pending.current>) =>
    query.data?.kind === 'RESCHEDULE'
      ? appointmentApi.decideReschedule(requestId, { ...body, expectedAppointmentVersion: body.expectedAppointmentVersion! })
      : appointmentApi.decide(requestId, body),
    onSuccess: async result => {
      pending.current = null;
      setConfirm(null);
      const key = [...root(actor, role), 'request', requestId];
      if (result.request.requestId === requestId && result.request.status !== 'PENDING' &&
          [result.request.studentId, result.request.trainerId].includes(actor)) {
        cache.setQueriesData<import('@/services/appointmentApi').AppointmentRequest>(
          { queryKey: key, exact: true }, old => old?.status === 'PENDING' ? result.request : old);
        cache.setQueriesData<import('@/services/appointmentApi').AppointmentRequest[]>(
          { queryKey: ['appointments', actor], predicate: q => q.queryKey.at(-1) === 'pending' },
          rows => rows?.filter(row => row.requestId !== requestId));
      }
      await cache.invalidateQueries({ queryKey: ['appointments', actor] });
    },
    onError: async error => {
      if (isConflict(error)) { pending.current = null; setConfirm(null); await cache.invalidateQueries({ queryKey: ['appointments', actor] }); }
      else if (isConcealed(error)) { pending.current = null; setConfirm(null); cache.removeQueries({ queryKey: ['appointments', actor] }); }
    },
  });
  const item = query.data;
  const revision = JSON.stringify([requestId, item?.version, appointment.data?.version]);
  const confirm = reviewed === revision ? decision : null;
  const review = (value: 'ACCEPT' | 'REJECT') => {
    pending.current = null;
    setReviewed(revision);
    setConfirm(value);
  };
  const submit = () => { if (!confirm || item?.status !== 'PENDING' || query.isFetching || query.isError || decide.isPending || (item.kind === 'RESCHEDULE' && !appointment.data)) return;
    const body = pending.current ?? { decision: confirm, expectedRequestVersion: item.version,
      expectedAppointmentVersion: item.kind === 'RESCHEDULE' ? appointment.data!.version : undefined, commandKey: createCommandKey() };
    pending.current = body; decide.mutate(body);
  };
  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="appointment-request" style={styles.screen} contentContainerStyle={[styles.content, coachFrame]}>
    <CoachHeading title="Yêu cầu lịch hẹn" back="/messages" />
    {query.isPending ? <CoachingState busy title="Đang tải yêu cầu" message="Vui lòng chờ." /> : null}
    {query.isError ? <CoachingState title="Không thể xem yêu cầu" message={message(query.error)} onRetry={() => query.refetch()} /> : null}
    {item && !denied ? <CoachingCard>
      <AppointmentPerson item={item} />
      <Text style={[styles.h2, { color: theme.textPrimary }]}>{item.kind === 'CREATE' ? 'Hẹn mới' : 'Đổi lịch hẹn'} · {label(item.status)}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>Đề xuất: {localText(item.interval)}</Text>
      {item.kind === 'RESCHEDULE' ? <Text style={[styles.body, { color: theme.textSecondary }]}>Hiện tại: {appointment.isPending ? 'Đang tải…' : appointment.data ? localText(appointment.data) : 'Chưa thể tải lịch hiện tại'}</Text> : null}
    </CoachingCard> : null}
    {item?.status === 'PENDING' && !query.isError && item.requestedBy !== actor && !denied ? <View>
      {!confirm ? <><CoachingButton label="Chấp nhận" onPress={() => review('ACCEPT')} /><CoachingButton label="Từ chối" secondary onPress={() => review('REJECT')} /></> : <CoachingCard>
        <Text style={[styles.body, { color: theme.textPrimary }]}>{confirm === 'ACCEPT' ? 'Đồng ý lịch hẹn này?' : 'Từ chối lịch hẹn này?'}</Text>
        <CoachingButton label="Xác nhận quyết định" busy={decide.isPending} disabled={query.isFetching || appointment.isFetching || decide.isPending || (item.kind === 'RESCHEDULE' && !appointment.data)} onPress={submit} />
        <CoachingButton label="Xem lại" secondary onPress={() => { pending.current = null; setConfirm(null); }} />
      </CoachingCard>}
    </View> : null}
    {decide.isError ? <CoachingState title="Chưa quyết định được" message={message(decide.error)} /> : null}
  </ScrollView></SafeAreaView>;
}

export function AppointmentDetailScreen({ appointmentId }: { appointmentId: string }) {
  const { user, activeCapability } = useAuth();
  const actor = user?.id ?? '';
  const role = activeCapability ?? '';
  const router = useRouter();
  const cache = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const guidanceNow = useGuidanceNow();
  const [reason, setReason] = useState('');
  const [cancelRevision, setConfirmCancel] = useState<string | null>(null);
  const pending = useRef<{ expectedAppointmentVersion: number; reason: string; commandKey: string } | null>(null);
  const query = useQuery({ queryKey: [...root(actor, role), 'detail', appointmentId], enabled: !!actor,
    gcTime: 0, queryFn: () => appointmentApi.detail(appointmentId) });
  const [expanded, setExpanded] = useState(false);
  const history = useInfiniteQuery({
    queryKey: [...root(actor, role), 'events', appointmentId], initialPageParam: 0,
    enabled: expanded && !!query.data && !query.isError, gcTime: 0, retry: false,
    queryFn: ({ pageParam }) => appointmentApi.history(appointmentId, pageParam),
    getNextPageParam: page => (page.page + 1) * page.size < page.totalItems ? page.page + 1 : undefined,
  });
  const denied = isConcealed(query.error) || isConcealed(history.error);
  useEffect(() => { if (denied) cache.removeQueries({ queryKey: ['appointments', actor] }); }, [actor, cache, denied, role]);
  const cancel = useMutation({ mutationFn: (body: NonNullable<typeof pending.current>) => appointmentApi.cancel(appointmentId, body),
    onSuccess: async () => { pending.current = null; setConfirmCancel(null); await cache.invalidateQueries({ queryKey: ['appointments', actor] }); },
    onError: async error => {
      if (isConflict(error)) { pending.current = null; setConfirmCancel(null); await cache.invalidateQueries({ queryKey: ['appointments', actor] }); }
      else if (isConcealed(error)) { pending.current = null; setConfirmCancel(null); cache.removeQueries({ queryKey: ['appointments', actor] }); }
    },
  });
  const item = query.data;
  const relationshipsQuery = useRelationships();
  const activeRelationship = item?.trainerId === actor && item?.studentId
    ? (relationshipsQuery.data?.pages.flatMap((page) => page.items) ?? []).find(
        (rel) => rel.studentId === item.studentId && rel.status === 'ACTIVE'
      )
    : undefined;

  const revision = JSON.stringify([appointmentId, item?.version]);
  const confirmCancel = cancelRevision === revision;
  const submitCancel = () => { if (!confirmCancel || item?.status !== 'CONFIRMED' || query.isError || query.isFetching || !reason.trim() || cancel.isPending) return;
    const body = pending.current ?? { expectedAppointmentVersion: item.version, reason: reason.trim(), commandKey: createCommandKey() };
    pending.current = body; cancel.mutate(body);
  };
  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="appointment-detail" style={styles.screen} contentContainerStyle={[styles.content, coachFrame]}>
    <CoachHeading title="Chi tiết lịch hẹn" back="/messages" />
    {query.isPending ? <CoachingState busy title="Đang tải lịch hẹn" message="Vui lòng chờ." /> : null}
    {query.isError ? <CoachingState title="Không thể xem lịch hẹn" message={message(query.error)} onRetry={() => query.refetch()} /> : null}
    {item && !denied ? <CoachingCard>
      <AppointmentPerson item={item} />
      <Text style={[styles.h2, { color: theme.textPrimary }]}>{label(item.status)}</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{localText(item)}</Text>
      <ActionRow icon="history" divider label={expanded ? 'Ẩn lịch sử' : 'Lịch sử lịch hẹn'} onPress={() => setExpanded(!expanded)} />
      {expanded && (history.isError ? <CoachingButton label="Thử lại" onPress={() => void history.refetch()} />
        : history.isPending ? <Text>Đang tải…</Text> : history.data.pages.flatMap(page => page.items).map(event => {
          const names: Record<string,string> = { APPOINTMENT_CONFIRMED: 'Xác nhận', APPOINTMENT_CANCELLED: 'Hủy lịch',
            RESCHEDULE_REQUESTED: 'Đề xuất đổi giờ', APPOINTMENT_RESCHEDULED: 'Đổi giờ', RESCHEDULE_REJECTED: 'Từ chối đổi giờ' };
          return <Text key={event.eventId} style={{ color: theme.textSecondary }}>
            {moment(event.occurredAt).tz(item.timezone).format('HH:mm · DD/MM/YYYY')} · {names[event.eventType] ?? 'Cập nhật lịch'}
          </Text>;
        }))}
      {expanded && history.hasNextPage ? <CoachingButton label="Xem thêm" busy={history.isFetchingNextPage} onPress={() => void history.fetchNextPage()} /> : null}
      {item.plannedWorkoutId ? <Text style={[styles.body, { color: theme.textSecondary }]}>Có liên kết buổi tập</Text> : null}
      {item.plannedWorkoutId ? (
        <View style={{ gap: spacing.xs, marginVertical: spacing.sm }}>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            Đổi lịch hẹn không tự dời buổi tập. Hãy xem lại lịch tập và đề xuất giờ mới nếu cần.
          </Text>
          {item.trainerId === actor ? (
            <CoachingButton
              testID="open-linked-workout-button"
              label={activeRelationship ? 'Mở lịch tập học viên liên kết' : 'Mở khu vực huấn luyện viên'}
              secondary
              onPress={() => {
                if (activeRelationship) {
                  router.push(`/coaching/${activeRelationship.id}/workout-schedule` as never);
                } else {
                  router.push('/coaching' as never);
                }
              }}
            />
          ) : (
            <CoachingButton
              testID="open-linked-workout-button"
              label="Xem buổi tập liên kết"
              secondary
              onPress={() => router.push(`/workouts/schedule/${item.plannedWorkoutId}` as never)}
            />
          )}
        </View>
      ) : null}
      {item.status === 'CONFIRMED' && !query.isError && guidanceNow > 0 && Date.parse(item.startAt) > guidanceNow ? <>
        <ActionRow icon="edit" divider label="Đề xuất đổi lịch hẹn" onPress={() => router.push(`/appointments/${appointmentId}/reschedule` as never)} />
        {!confirmCancel ? <CoachingButton label="Hủy lịch hẹn" danger onPress={() => { pending.current = null; setConfirmCancel(revision); }} /> : <View style={{ gap: 12 }}>
          <Text style={[styles.body, { color: theme.textPrimary }]}>Lịch tập liên kết vẫn được giữ. Nếu buổi tập cần HLV, hãy đổi lịch tập trước.</Text>
          <TextInput accessibilityLabel="Lý do hủy lịch hẹn" value={reason} onChangeText={value => { setReason(value); pending.current = null; }} multiline maxLength={1000} style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]} />
          <CoachingButton label={cancel.isError ? 'Thử gửi lại' : 'Xác nhận hủy'} danger busy={cancel.isPending} disabled={query.isFetching || cancel.isPending || !reason.trim()} onPress={submitCancel} />
          <CoachingButton label="Giữ lịch hẹn" secondary onPress={() => { pending.current = null; setConfirmCancel(null); }} />
        </View>}
      </> : null}
    </CoachingCard> : null}
    {cancel.isError ? <CoachingState title="Chưa hủy được" message={message(cancel.error)} /> : null}
  </ScrollView></SafeAreaView>;
}
