import React, { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DateInputField } from '@/components/ui/DateInputField';
import { GymStarSheet } from '../daily-diary/components/GymStarSheet';
import { PlannerTimeSelector } from '../daily-diary/components/PlannerTimePicker';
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
import { formatTimezoneDisplay, resolveNewRecordDefaultTimezone } from '../shared/timezoneUtils';
import { sessionTime } from '../shared/sessionTime';
import { workoutScheduleProposalQueryKeys } from './workoutScheduleProposalQueries';
import { templateRows, templateSlots, type Row } from './templateSlots';
import { proposalErrorMessage } from './proposalPresentation';

type Command = Parameters<typeof workoutScheduleProposalApi.fromTemplate>[1];

export function LibraryProposal({relationshipId, date}: {relationshipId: string; date?: string}) {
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
    enabled: !!allowed, gcTime: 0,
  });
  const zone = resolveNewRecordDefaultTimezone();
  const [start, setStart] = useState(() => (date ? moment.utc(date) : moment.tz(zone).add(1, 'day')).format('DD/MM/YYYY'));
  const [chosen, setChosen] = useState<PlannerTemplate>();
  const [rows, setRows] = useState<Row[]>([]);
  const [preview, setPreview] = useState<Command>();
  const [error, setError] = useState('');
  const [clock, setClock] = useState<{day: string; part: 'start' | 'end'; value: string}>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const frame = (content: React.ReactNode) => <ScrollView keyboardShouldPersistTaps="handled"
    style={[styles.screen, {backgroundColor: theme.canvas}]} contentContainerStyle={[styles.content, coachFrame]}>
    <CoachHeading title="Tạo đề xuất" back={'/coaching/' + relationshipId + '/schedule-proposals'}
      name={allowed ? person?.counterparty.displayName : undefined} />
    {allowed && clock ? <GymStarSheet title="Chọn giờ" onClose={() => setClock(undefined)}>
      <PlannerTimeSelector initialValue={clock.value} onCommit={() => {}} onDone={value => {
        setRows(current => current.map(r => r.day === clock.day ? {...r, [clock.part]: value} : r));
        setClock(undefined);
      }} />
    </GymStarSheet> : null}
    {content}
  </ScrollView>;
  if (relationship.isPending || sharing.isPending) return frame(<WorkoutState busy title="Đang tải" message="" />);
  if (!allowed || !student || !user) return frame(<WorkoutState title="Không thể tạo đề xuất" message="Kiểm tra quan hệ huấn luyện hiện tại." />);
  if (library.isPending) return frame(<WorkoutState busy title="Đang mở Kho giáo án" message="" />);
  if (library.isError && !chosen) return frame(<WorkoutState title="Chưa tải được Kho giáo án" message="" onRetry={() => void library.refetch()} />);
  const input = (label: string, value: string, update: (s: string) => void) => {
    const day = moment.utc(value, 'DD/MM/YYYY', true);
    return <DateInputField label={label} value={day.isValid() ? day.format('YYYY-MM-DD') : ''}
      onChange={iso => update(iso ? moment.utc(iso).format('DD/MM/YYYY') : '')} />;
  };
  const time = (label: string, row: Row, part: 'start' | 'end') => (
    <Pressable accessibilityRole="button" accessibilityLabel={label + ' ' + row[part]}
      style={{flex: 1, minHeight: 44, justifyContent: 'center'}}
      onPress={() => setClock({day: row.day, part, value: row[part]})}>
      <Text style={{color: theme.textSecondary}}>{label}</Text>
      <Text style={[styles.label, {color: theme.primary}]}>{row[part]}</Text>
    </Pressable>
  );
  const warning = error ? <Text accessibilityRole="alert" style={{color: theme.textPrimary}}>{error}</Text> : null;
  if (!chosen) return frame(<>
    <Text style={[styles.h2, {color: theme.textPrimary}]}>Kho giáo án</Text>
    {library.data?.length ? input('Ngày bắt đầu', start, setStart) :
      <WorkoutState title="Kho giáo án còn trống" message="" />}
    {warning}
    {library.data?.map(template => <Pressable accessibilityRole="button" testID={'template-' + template.id} key={template.id} onPress={() => {
      const first = moment.utc(start, 'DD/MM/YYYY', true);
      if (!first.isValid()) return setError('Nhập ngày bắt đầu theo dạng 21/12/2026.');
      const next = templateRows(template, first.format('YYYY-MM-DD'));
      if (!next.length) return setError('Giáo án này chưa có bài tập.');
      setRows(next); setChosen(template); setError('');
    }}><WorkoutCard><Text style={[styles.label, {color: theme.textPrimary}]}>{template.name}</Text></WorkoutCard></Pressable>)}
    <WorkoutButton label="Tạo giáo án" secondary onPress={() => router.push('/personalize' as never)} />
  </>);
  const review = () => {
    if (rows.some(r => chosen.days[r.day].exercises.some(e => e.source === 'CUSTOM' || (!e.catalogVariationId && !e.id))))
      return setError('Có bài tự nhập chưa liên kết với thư viện bài tập. Hãy chọn bài trong thư viện trước khi gửi.');
    const slots = templateSlots(rows, zone).filter(slot => slot !== null);
    if (slots.length !== rows.length) return setError('Kiểm tra ngày và giờ. Hãy chọn khung giờ hợp lệ, không trùng giờ đổi mùa.');
    if (slots.some(slot => moment.parseZone(slot.localStart + slot.startUtcOffset).valueOf() <= Date.now()))
      return setError('Chọn giờ bắt đầu trong tương lai.');
    setPreview({templateId: chosen.id, templateVersion: chosen.version, commandKey: createCommandKey(), timezone: zone, slots});
    setError('');
  };
  const submit = async () => {
    if (!preview || sending.current) return;
    sending.current = true; setBusy(true); setError('');
    try {
      const result = await workoutScheduleProposalApi.fromTemplate(student, preview);
      void invalidatePlanner(client);
      void client.invalidateQueries({queryKey: workoutScheduleProposalQueryKeys.trainer(user.id, student)});
      router.replace(('/coaching/' + relationshipId + '/schedule-proposals/' + result.proposal.proposalId) as never);
    } catch (reason) {
      setError(proposalErrorMessage(reason));
      if (reason instanceof ApiError && reason.status === 409) void library.refetch();
      sending.current = false; setBusy(false);
    }
  };
  return frame(<>
    <Text style={[styles.h2, {color: theme.textPrimary}]}>{chosen.name}</Text>
    <Text style={{color: theme.textSecondary}}>{formatTimezoneDisplay(zone)}</Text>
    {rows.map((row, i) => {
      const day = chosen.days[row.day];
      const slot = preview?.slots[i];
      const change = (patch: Partial<Row>) => setRows(current => current.map(r => r.day === row.day ? {...r, ...patch} : r));
      return <WorkoutCard key={row.day}>
        <Text style={[styles.label, {color: theme.textPrimary}]}>{day.title || 'Buổi ' + (i + 1)}</Text>
        {slot ? <Text style={{color: theme.textPrimary}}>{sessionTime(slot.localStart + slot.startUtcOffset, slot.localEnd + slot.endUtcOffset)}</Text> : <>
          {input('Ngày tập', row.date, date => change({date}))}
          <View style={{flexDirection: 'row', gap: 12}}>
            {time('Bắt đầu', row, 'start')}
            {time('Kết thúc', row, 'end')}
          </View>
        </>}
        <Text style={{color: theme.textSecondary}}>{day.exercises.map(ex => ex.name).join(' · ')}</Text>
      </WorkoutCard>;
    })}
    {warning}
    <WorkoutButton testID="library-proposal-submit" label={preview ? 'Gửi đề xuất' : 'Xem trước'} busy={busy} disabled={busy} onPress={preview ? () => void submit() : review} />
    <WorkoutButton label={preview ? 'Chỉnh sửa' : 'Đổi giáo án'} secondary disabled={busy}
      onPress={() => {setError(''); if (preview) setPreview(undefined); else setChosen(undefined);}} />
  </>);
}
