import { useAppearance } from '@/design-system/appearance';
import { ActivityIndicator, Text, TextInput, View } from '@/design-system/surfaces';
import React, { useRef, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { PlannedWorkoutOccurrence, ReschedulePlannedWorkoutRequest } from '@/types/workoutSchedule';
import { workoutScheduleApi } from '@/services/workoutScheduleApi';
import { createCommandKey } from '@/services/coachingApi';
import { ApiError } from '@/types/auth';
import { validProposalOffsets } from '@/features/workout-schedule-proposals/proposalTime';
import { validateScheduleDestination, scheduleChangeErrorMessage } from '@/features/workout-schedule/scheduleChange';
import { formatTimezoneDisplay } from '@/features/shared/timezoneUtils';
import { AppButton } from '@/design-system/components/AppButton';
import { useDiaryScope } from '../useDiaryScope';
import { destinationOnDay } from './rescheduleDay';
import { CoachModal, coachStyles as styles, coachPalette as palette } from './CoachUi';

export function CoachRescheduleModal({ studentId, items, destinationDay, onClose, onApplied }: { studentId: string; items: PlannedWorkoutOccurrence[]; destinationDay?: string; onClose: () => void; onApplied: () => void }) {
  const { dark: appearanceDark } = useAppearance();
  const router = useRouter(); const cache = useQueryClient();
  const [id, setId] = useState(items.length === 1 ? items[0].occurrenceId : '');
  const [day, setDay] = useState(destinationDay ?? ''); const [offsets, setOffsets] = useState({ startUtcOffset: '', endUtcOffset: '' });
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [review, setReview] = useState(false);
  const [pending, setRetryIntent] = useState<Readonly<ReschedulePlannedWorkoutRequest> | null>(null); const lock = useRef(false);
  const live = useDiaryScope(studentId + ':move:' + id + ':' + items.map(item => item.occurrenceId).join(','));
  const query = useQuery({ queryKey: ['coach-wave5', studentId, 'move', id], enabled: !!id, queryFn: () => workoutScheduleApi.detail(id), staleTime: 0 });
  const item = query.data; const base = item ? destinationOnDay(item, day) : null;
  const destination = base ? { ...base, startUtcOffset: base.startUtcOffset || offsets.startUtcOffset, endUtcOffset: base.endUtcOffset || offsets.endUtcOffset } : null;
  const issue = destination ? validateScheduleDestination(destination) : 'Chọn ngày tập mới. Kiểm tra lại giờ tập nếu lịch cũ thiếu thông tin.';
  const clear = () => { setRetryIntent(null); setError(''); setOffsets({ startUtcOffset: '', endUtcOffset: '' }); };
  const submit = async () => {
    if (!live() || lock.current || !item || item.studentId !== studentId || !item.availableActions.includes('RESCHEDULE') || !destination || issue || query.isFetching || review) return;
    const command = pending ?? Object.freeze({ expectedOccurrenceVersion: item.occurrenceVersion, destination: Object.freeze({ ...destination }), commandKey: createCommandKey() });
    setRetryIntent(command); lock.current = true; setBusy(true); setError('');
    try {
      const result = await workoutScheduleApi.reschedule(id, command, live);
      if (!live()) return;
      if (result.changeType !== 'RESCHEDULE' || !result.replacementOccurrenceId) throw new Error('Chưa xác nhận lịch thay thế.');
      setRetryIntent(null); void cache.invalidateQueries({ predicate: entry => entry.queryKey.includes(studentId) }); onApplied();
    } catch (failure) {
      if (!live()) return; setError(scheduleChangeErrorMessage(failure));
      if (failure instanceof ApiError && [403, 404, 409].includes(failure.status)) { setRetryIntent(null); setReview(true); }
    } finally { lock.current = false; if (live()) setBusy(false); }
  };
  return <CoachModal title="Đổi lịch buổi tập" onClose={onClose} busy={busy} testID="coach-reschedule-modal" footer={<>
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {review ? <AppButton isDark={appearanceDark} label="Tải lại và xem lịch mới" onPress={() => { void query.refetch({ throwOnError: true }).then(() => { if (live()) { setReview(false); clear(); } }).catch(() => { if (live()) setError('Chưa tải lại được lịch.'); }); }} /> : <AppButton isDark={appearanceDark} label={pending ? 'Thử lại đúng yêu cầu đổi lịch' : 'Xác nhận đổi buổi đã chọn'} loading={busy} disabled={!item?.availableActions.includes('RESCHEDULE') || !!issue || query.isFetching || busy} onPress={() => { void submit(); }} />}
  </>}>
    <Text style={styles.body}>Chỉ chuyển một buổi dự kiến. Các buổi đã tập và bữa ăn vẫn giữ nguyên. Máy chủ kiểm tra trùng lịch và quyền giám sát.</Text>
    {items.length > 1 ? <><Text style={styles.label}>Ngày này có {items.length} buổi. Chọn đúng buổi cần chuyển:</Text>{items.map((row, index) => <AppButton key={row.occurrenceId} isDark={appearanceDark} variant={row.occurrenceId === id ? 'primary' : 'secondary'} label={(row.sessionSummary?.name || 'Buổi ' + (index + 1)) + ' · ' + (row.localStart?.slice(11, 16) || 'Chưa rõ giờ')} disabled={busy || !!pending} onPress={() => { setId(row.occurrenceId); clear(); }} />)}</> : null}
    {query.isPending && id ? <ActivityIndicator color={palette.primary} /> : query.isError ? <><Text style={styles.error}>Không tải được buổi tập.</Text><AppButton isDark={appearanceDark} label="Thử tải lại buổi tập" onPress={() => { void query.refetch(); }} /></> : item ? <View style={styles.card}>
      <Text style={styles.h2}>{item.sessionSummary?.name || 'Buổi tập'}</Text><Text style={styles.body}>Hiện tại: {item.localStart?.replace('T', ' ')} → {item.localEnd?.replace('T', ' ')} · {formatTimezoneDisplay(item.timezone)}</Text>
      {!item.availableActions.includes('RESCHEDULE') ? <Text style={styles.error}>Buổi này hiện không được phép đổi lịch. Mở chi tiết để kiểm tra trạng thái và điều kiện.</Text> : null}
      {item.linkedAppointmentId ? <Text style={styles.body}>Chọn giờ trong khoảng HLV đã xác nhận giám sát.</Text> : null}
      <AppButton isDark={appearanceDark} label="Xem buổi tập" variant="secondary" onPress={() => { onClose(); router.push(`/workouts/schedule/${id}` as never); }} />
    </View> : null}
    <Text style={styles.label}>Ngày mới (YYYY-MM-DD)</Text><TextInput accessibilityLabel="Ngày mới cho buổi tập" value={day} editable={!busy && !pending} onChangeText={value => { setDay(value); clear(); }} placeholder="YYYY-MM-DD" style={styles.input} />
    {base ? <>
      <Text style={styles.body}>Lịch mới: {base.localStart.replace('T', ' ')} → {base.localEnd.replace('T', ' ')} · {formatTimezoneDisplay(base.timezone)}</Text>
      {(['startUtcOffset','endUtcOffset'] as const).map(field => { const choices = validProposalOffsets(base.timezone, field === 'startUtcOffset' ? base.localStart : base.localEnd); return choices.length > 1 ? <View key={field} style={{ gap: 8 }}><Text style={styles.body}>Giờ {field === 'startUtcOffset' ? 'bắt đầu' : 'kết thúc'} bị lặp. Chọn UTC offset:</Text>{choices.map(choice => <AppButton key={choice.offset} isDark={appearanceDark} label={choice.offset} disabled={busy || !!pending} variant={offsets[field] === choice.offset ? 'primary' : 'secondary'} onPress={() => setOffsets(current => ({ ...current, [field]: choice.offset }))} />)}</View> : null; })}
    </> : null}
    {issue ? <Text style={styles.body}>{issue}</Text> : <Text style={styles.body}>Xác nhận chuyển buổi đã chọn sang ngày mới? Giữ nguyên múi giờ và khoảng giờ của buổi nguồn.</Text>}
  </CoachModal>;
}
