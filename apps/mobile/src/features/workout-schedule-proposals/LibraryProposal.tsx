import { ScheduleTime, DurationChips } from './ScheduleTime';
import { useWorkoutPlanVersion } from '../workout-plan/workoutPlanQueries';
import { ChatAvatar } from '../chat/ConversationUi';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useRef, useState } from 'react';
import { TextInput, Pressable, ScrollView, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DateInputField } from '@/components/ui/DateInputField';
import { useRouter } from 'expo-router';
import moment from 'moment-timezone';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { CoachHeading, coachFrame } from '@/features/coaching/CoachHeading';
import { WorkoutButton, WorkoutCard, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { monthlyPlannerApi, type PlannerTemplate } from '@/services/monthlyPlannerApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { createCommandKey } from '@/services/coachingApi';
import { ApiError } from '@/types/auth';
import { invalidatePlanner } from '../shared/useCoachingRefresh';
import { resolveNewRecordDefaultTimezone } from '../shared/timezoneUtils';
import { sessionTime } from '../shared/sessionTime';
import { workoutScheduleProposalQueryKeys } from './workoutScheduleProposalQueries';
import { templateRows, templateSlots, type Row } from './templateSlots';
import { proposalErrorMessage } from './proposalPresentation';

type Command = Parameters<typeof workoutScheduleProposalApi.fromTemplate>[1];

export function LibraryProposal({relationshipId, date, revisionId}: {revisionId?: string; relationshipId: string; date?: string}) {
  const { user, activeCapability } = useAuth();
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const relationship = useRelationshipDetail(relationshipId);
  const sharing = useSharingSummary(relationshipId);
  const person = relationship.data?.relationship;
  const student = person?.studentId;
  const allowed = !!user && activeCapability === 'TRAINER' && person?.trainerId === user.id &&
    person.status === 'ACTIVE' && !relationship.isError && !sharing.isError &&
    sharing.data?.items.some(g => g.dataScope === 'WORKOUT_PLAN' && g.state === 'ALLOWED' &&
      ['MANAGE', 'CONTRIBUTE'].includes(g.accessLevel ?? ''));
  const library = useQuery({
    queryKey: ['proposal-library', user?.id, activeCapability, relationshipId],
    queryFn: () => monthlyPlannerApi.templates(undefined, {includeDated: true}),
    enabled: !revisionId && !!allowed, gcTime: 0,
  });
  const revision = useQuery({
    queryKey: ['edit-proposal', user?.id, student, relationshipId, revisionId],
    queryFn: () => workoutScheduleProposalApi.detail(revisionId!),
    enabled: !!allowed && !!revisionId, gcTime: 0,
  });
  const original = revision.data;
  const editable = allowed && original?.status === 'PENDING' && original.studentId === student &&
    original.trainerId === user?.id && original.proposalId === revisionId;
  const snapshot = useWorkoutPlanVersion(student ?? '', original?.planId ?? '', original?.sourcePlanVersionId ?? '', !!editable);
  const [loaded, setLoaded] = useState<number>();
  const [search, setSearch] = useState('');
  const zone = original?.timezone ?? resolveNewRecordDefaultTimezone();
  const [start, setStart] = useState(() => {
    const selected = moment.utc(date ?? '', 'YYYY-MM-DD', true);
    return (!revisionId && selected.isValid() ? selected : moment.tz(zone).add(1, 'day')).format('DD/MM/YYYY');
  });
  const [chosen, setChosen] = useState<PlannerTemplate>();
  const [rows, setRows] = useState<Row[]>([]);
  const [preview, setPreview] = useState<Command>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const positions = useRef<Record<string, number>>({});
  const scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  if (editable && original && loaded === undefined) {
    setRows(original.items.slice().sort((a,b) => a.localStart.localeCompare(b.localStart)).map(item => ({
      day: item.clientItemId, date: moment.utc(item.localStart.slice(0,10)).format('DD/MM/YYYY'),
      start: item.localStart.slice(11,16), end: item.localEnd.slice(11,16),
    })));
    setLoaded(original.proposalVersion);
  }
  React.useEffect(() => { scroll.current?.scrollTo?.({y: 0, animated: false}); }, [chosen, preview]);
  const frame = (content: React.ReactNode, footer?: React.ReactNode) => <View style={{flex: 1, backgroundColor: theme.canvas}}><ScrollView ref={scroll} keyboardShouldPersistTaps="handled"
    style={[styles.screen, {backgroundColor: theme.canvas}]} contentContainerStyle={[styles.content, coachFrame]}>
    <CoachHeading title={preview ? 'Xem trước' : revisionId ? 'Chỉnh sửa đề xuất' : 'Tạo đề xuất'} back={'/coaching/' + relationshipId + '/schedule-proposals'}
      />
    {allowed && <View style={{flexDirection:'row', alignItems:'center', gap:8}}>
      <ChatAvatar canCoach={false} name={person?.counterparty.displayName || 'Học viên'} />
      <Text style={{color:theme.textPrimary,flex:1}}>{person?.counterparty.displayName || 'Học viên'}</Text>
    </View>}
    {content}
  </ScrollView>{footer && <View style={[coachFrame, {padding: 12, gap: 6}]}>{footer}</View>}</View>;
  if (relationship.isPending || sharing.isPending) return frame(<WorkoutState busy title="Đang tải" message="" />);
  if (!allowed || !student || !user) return frame(<WorkoutState title="Không thể tạo đề xuất" message="Kiểm tra quan hệ huấn luyện hiện tại." />);
  if (revisionId) {
    if (revision.isPending || (editable && (snapshot.isPending || loaded === undefined)))
      return frame(<WorkoutState busy title="Đang mở đề xuất" message="" />);
    if (!editable || !original || revision.isError || snapshot.isError || original.proposalVersion !== loaded ||
        !snapshot.data?.version.lockedAt || snapshot.data.version.effectiveUntil !== null ||
        snapshot.data.version.id !== original.sourcePlanVersionId ||
        !original.items.length || !original.items.every(item => snapshot.data.sessions.some(session => session.id === item.planSessionId)))
      return frame(<WorkoutState title="Không thể chỉnh sửa" message="Đề xuất hoặc giáo án đã thay đổi. Hãy mở lại từ danh sách." />);
  }
  if (!revisionId && library.isPending) return frame(<WorkoutState busy title="Đang mở Kho giáo án" message="" />);
  if (library.isError && !chosen) return frame(<WorkoutState title="Chưa tải được Kho giáo án" message="" onRetry={() => void library.refetch()} />);
  const input = (label: string, value: string, update: (s: string) => void, minDate?: string, dateError?: string) => {
    const day = moment.utc(value, 'DD/MM/YYYY', true);
    return <DateInputField label={label} minDate={minDate} error={dateError} value={day.isValid() ? day.format('YYYY-MM-DD') : ''}
      onChange={iso => update(iso ? moment.utc(iso).format('DD/MM/YYYY') : '')} />;
  };
  const libraryError = (message: string) => {
    scroll.current?.scrollTo?.({y: 0});
    setError(message);
  };
  const warning = error ? <Text accessibilityRole="alert" style={{color: theme.textPrimary}}>{error}</Text> : null;
  if (!chosen && !original) return frame(<>
    <Text style={[styles.h2, {color: theme.textPrimary}]}>Kho giáo án</Text>
    {library.data?.length ? input('Ngày bắt đầu', start, setStart) :
      <WorkoutState title="Kho giáo án còn trống" message="" />}
    {warning}
    {(library.data?.length ?? 0) > 5 && <TextInput accessibilityLabel="Tìm giáo án" placeholder="Tìm giáo án"
      value={search} onChangeText={setSearch} style={{minHeight: 44, color: theme.textPrimary, padding: 10, backgroundColor: theme.surface}} />}
    {library.data?.filter(t => t.name.toLowerCase().includes(search.trim().toLowerCase())).map(template => <Pressable accessibilityRole="button" testID={'template-' + template.id} key={template.id} onPress={() => {
      const first = moment.utc(start, 'DD/MM/YYYY', true);
      if (!first.isValid()) return libraryError('Nhập ngày bắt đầu theo dạng 21/12/2026.');
      const next = templateRows(template, first.format('YYYY-MM-DD'));
      if (!next.length) return libraryError('Giáo án này chưa có bài tập.');
      const missing = next.flatMap(row => template.days[row.day].exercises)
        .filter(e => e.source === 'CUSTOM' || (!e.catalogVariationId && !e.id));
      if (missing.length) return libraryError('Hãy liên kết các bài sau trong Kho giáo án trước khi gửi: ' + missing.map(e => e.name).join(', '));
      setRows(next); setChosen(template); setError('');
    }}><WorkoutCard><View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
      <AppIcon name="calendar" color={theme.primary} /><Text style={[styles.label, {flex: 1, color: theme.textPrimary}]}>{template.name}</Text>
      <Text style={{color:theme.textSecondary}}>{Object.values(template.days).filter(day => day.exercises.length).length} buổi</Text>
      <AppIcon name="chevron" color={theme.textSecondary} /></View></WorkoutCard></Pressable>)}
    <WorkoutButton label="Tạo giáo án" secondary onPress={() => router.push('/personalize' as never)} />
  </>);
  // Keep source order for preview and submission. Compare local ISO times, not display dates.
  const origin = chosen ? moment.utc(start, 'DD/MM/YYYY', true) : undefined;
  const minDate = origin?.format('YYYY-MM-DD');
  const beforeStart = rows.map(row => !!origin && moment.utc(row.date, 'DD/MM/YYYY', true).isBefore(origin, 'day'));
  const candidates = templateSlots(rows, zone);
  const earliest = origin && !beforeStart.includes(true) ? candidates.reduce<string | undefined>(
    (first, slot) => slot && (!first || slot.localStart < first) ? slot.localStart : first, undefined,
  ) : undefined;
  const firstDate = earliest ? moment.utc(earliest.slice(0, 10), 'YYYY-MM-DD', true) : undefined;
  const restDays = firstDate && origin ? firstDate.diff(origin, 'days') : 0;
  const review = () => {
    if (!rows.length) return setError('Cần ít nhất một buổi tập.');
    const early = beforeStart.indexOf(true);
    if (early >= 0) {
      scroll.current?.scrollTo?.({y: positions.current[rows[early].day] ?? 0});
      return setError('');
    }
    const invalid = candidates.findIndex(slot =>
      !slot || Date.parse(slot.localStart + slot.startUtcOffset) <= Date.now());
    if (invalid >= 0) scroll.current?.scrollTo?.({y: positions.current[rows[invalid].day] ?? 0});
    if (chosen && rows.some(r => chosen.days[r.day].exercises.some(e => e.source === 'CUSTOM' || (!e.catalogVariationId && !e.id))))
      return setError('Có bài tự nhập chưa liên kết với thư viện bài tập. Hãy chọn bài trong thư viện trước khi gửi.');
    const slots = candidates.filter(slot => slot !== null);
    if (slots.length !== rows.length) return setError('Kiểm tra ngày và giờ. Hãy chọn khung giờ hợp lệ, không trùng giờ đổi mùa.');
    if (slots.some(slot => moment.parseZone(slot.localStart + slot.startUtcOffset).valueOf() <= Date.now()))
      return setError('Chọn giờ bắt đầu trong tương lai.');
    const tooLate = slots.findIndex(slot => Date.parse(slot.localStart + slot.startUtcOffset) > Date.now() + 90 * 86400000);
    if (tooLate >= 0) {
      scroll.current?.scrollTo?.({y: positions.current[rows[tooLate].day] ?? 0});
      return setError('Chọn ngày tập trong 90 ngày tới.');
    }
    if (original) {
      const anchors = slots.map(slot => moment.utc(slot.localStart).startOf('isoWeek')
        .subtract(original.items.find(item => item.clientItemId === slot.day)!.weekNumber - 1, 'weeks').format('YYYY-MM-DD'));
      const mismatch = anchors.findIndex(anchor => anchor !== anchors[0]);
      if (mismatch >= 0) {
        scroll.current?.scrollTo?.({y: positions.current[rows[mismatch].day] ?? 0});
        return setError('Buổi ' + (mismatch + 1) + ' lệch tuần. Hãy giữ khoảng cách giữa các tuần của giáo án.');
      }
    }
    const intervals = slots.map(slot => [Date.parse(slot.localStart + slot.startUtcOffset), Date.parse(slot.localEnd + slot.endUtcOffset)]);
    const conflict = intervals.findIndex(([a,b],i) => intervals.slice(i+1).some(([c,d]) => a < d && c < b));
    if (conflict >= 0) {
      scroll.current?.scrollTo?.({y: positions.current[rows[conflict].day] ?? 0});
      return setError('Các buổi tập bị trùng giờ. Hãy chọn lại thời gian.');
    }
    setPreview({templateId: chosen?.id ?? original!.planId, templateVersion: chosen?.version ?? original!.proposalVersion, commandKey: createCommandKey(), timezone: zone, slots});
    setError('');
  };
  const submit = async () => {
    if (!preview || sending.current || (original && revision.isFetching)) return;
    sending.current = true; setBusy(true); setError('');
    try {
      const result = original ? await workoutScheduleProposalApi.revise(student, original.proposalId, original.proposalVersion, {
        planId: original.planId, sourcePlanVersionId: original.sourcePlanVersionId,
        expectedPlanAggregateVersion: original.observedPlanAggregateVersion,
        commandKey: preview.commandKey, timezone: zone,
        weekAnchorDate: moment.utc(preview.slots[0].localStart).startOf('isoWeek')
          .subtract(original.items.find(item => item.clientItemId === preview.slots[0].day)!.weekNumber - 1, 'weeks').format('YYYY-MM-DD'),
        items: preview.slots.map(({day, ...times}) => {
          const {clientItemId, planSessionId, weekNumber, dayNumber, sequenceNumber, appointmentId} =
            original.items.find(item => item.clientItemId === day)!;
          return {clientItemId, planSessionId, weekNumber, dayNumber, sequenceNumber, appointmentId, ...times};
        }),
      }) : await workoutScheduleProposalApi.fromTemplate(student, preview);
      void invalidatePlanner(client);
      void client.invalidateQueries({queryKey: workoutScheduleProposalQueryKeys.trainer(user.id, student)});
      router.replace(('/coaching/' + relationshipId + '/schedule-proposals/' + result.proposal.proposalId) as never);
    } catch (reason) {
      setError(proposalErrorMessage(reason));
      if (reason instanceof ApiError && reason.status === 409) void (original ? revision.refetch() : library.refetch());
      sending.current = false; setBusy(false);
    }
  };
  return frame(<>
    <Text style={[styles.h2, {color: theme.textPrimary}]}>{chosen?.name ?? original?.sourcePlanName}</Text>

    {firstDate && <View style={{gap:4}}>
      {restDays > 0 && <Text style={{color:theme.textSecondary}}>Bắt đầu giáo án: {start}</Text>}
      <Text style={{color:theme.textSecondary}}>Buổi đầu tiên: {firstDate.format('DD/MM/YYYY')}</Text>
      {restDays > 0 && <Text style={{color:theme.textSecondary}}>{restDays} ngày đầu chưa có buổi tập.</Text>}
    </View>}
    {rows.map((row, i) => {
      const item = original?.items.find(entry => entry.clientItemId === row.day);
      const session = snapshot.data?.sessions.find(entry => entry.id === item?.planSessionId);
      const day = chosen?.days[row.day] ?? {title: item?.sourceSessionName, exercises: session?.prescriptions?.map(p =>
        ({name: p.exercise.exerciseName || p.exercise.variationName})) ?? []};
      const slot = preview?.slots[i];
      const change = (patch: Partial<Row>) => setRows(current => current.map(r => r.day === row.day ? {...r, ...patch} : r));
      const duration = (moment.utc(row.end, 'HH:mm').diff(moment.utc(row.start, 'HH:mm'), 'minutes') + 1440) % 1440;
      return <View key={row.day} onLayout={e => {positions.current[row.day] = e.nativeEvent.layout.y;}}><WorkoutCard>
        <Text style={[styles.label, {color: theme.textPrimary}]}>{day.title?.trim() && day.title.trim() !== (chosen?.name ?? original?.sourcePlanName)?.trim() ? day.title : 'Buổi ' + (i + 1)}</Text>
        {slot ? <Text style={{color: theme.textPrimary}}>{sessionTime(slot.localStart + slot.startUtcOffset, slot.localEnd + slot.endUtcOffset)}</Text> : <>
          {input('Ngày tập', row.date, date => change({date}), minDate,
            beforeStart[i] ? 'Chọn ngày tập từ ' + start + ' trở đi hoặc đổi ngày bắt đầu giáo án.' : undefined)}
          <View style={{flexDirection: 'row', gap: 12}}>
            <ScheduleTime label="Bắt đầu" value={row.start} onChangeText={start => change({start})} />
            <ScheduleTime label="Kết thúc" value={row.end} onChangeText={end => change({end})} />
          </View>
          <View style={{flexDirection: 'row', alignItems: 'center'}}>
            <DurationChips minutes={duration} onSelect={minutes =>
              change({end: moment.utc(row.start,'HH:mm').add(minutes,'minutes').format('HH:mm')})} />
            {rows.length > 1 && <Pressable accessibilityRole="button" accessibilityLabel={'Bỏ buổi ' + (i+1)}
              style={{padding: 12}} onPress={() => setRows(current => current.filter(entry => entry.day !== row.day))}>
              <Text style={{color:theme.primary, fontSize:20}}>×</Text></Pressable>}
          </View>
        </>}
        <Text style={{color: theme.textSecondary}}>{day.exercises.map(ex => ex.name).join(' · ')}</Text>
      </WorkoutCard></View>;
    })}
  </>, <>
    {warning}
    <WorkoutButton testID="library-proposal-submit" label={preview ? 'Gửi đề xuất' : 'Xem trước'} busy={busy} disabled={busy} onPress={preview ? () => void submit() : review} />
    {(!original || preview) && <WorkoutButton label={preview ? 'Chỉnh sửa' : 'Đổi giáo án'} secondary disabled={busy}
      onPress={() => {setError(''); if (preview) setPreview(undefined); else setChosen(undefined);}} />}
  </>);
}
