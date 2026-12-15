import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useInfiniteQuery } from '@tanstack/react-query';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { DatePickerModal } from '@/components/ui/DatePickerModal';
import { contentApi, type Preview, type Selection, type Target } from '@/services/chatContentApi';
import { getAuthSessionBinding, ApiError } from '@/services/apiClient';
import { measurementApi } from '@/services/measurementApi';
import { createCommandKey } from '@/services/coachingApi';
import { getTodayInTimezone } from '@/features/daily-diary/dailyDiaryCalendar';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { addDaysIso, formatDisplayDateVi } from '@/features/chatbot/planRangeDateUtils';
import { ShareSheetBody } from './ShareSheetBody';
import { SharedSnapshotView } from './SharedSnapshotView';
import { measurementReading, ReadingRow } from './SharedMeasurements';
import { TemplateSharePicker } from './TemplateSharePicker';

type Props = {
  hasStudentProfile?: boolean;
  onLeaveForProfile?: () => void;
  target: Target; recipient: string; group?: boolean; kind: 'PLAN' | 'METRICS';
  timezone: string; done: () => void; onSending: (value: boolean) => void;
};

export function ChatSharePicker(props: Props) {
  const binding = getAuthSessionBinding();
  const key = [binding.authEpoch, binding.capabilityEpoch, props.target.channel, props.target.thread, props.timezone].join(':');
  if (props.kind === 'METRICS' && props.hasStudentProfile === false) {
    return <ShareSheetBody><Text style={s.note}>Hoàn thiện hồ sơ cá nhân để ghi và chia sẻ số đo của bạn.</Text>
      <AppButton label="Hoàn thiện hồ sơ cá nhân" onPress={() => {
        props.onLeaveForProfile?.();
        router.push('/profile/chat-completion' as never);
      }} /></ShareSheetBody>;
  }
  return props.kind === 'PLAN' ? <TemplateSharePicker key={key} {...props} /> : <MeasurementSharePicker key={key} {...props} />;
}

function MeasurementSharePicker(props: Props) {
  const today = getTodayInTimezone(props.timezone);
  const [day, setDay] = useState(today);
  return <MeasurementDay key={day} {...props} today={today} day={day} setDay={setDay} />;
}

function MeasurementDay({ target, group, recipient, timezone, done, onSending, day, today, setDay }:
  Props & { day: string; today: string; setDay: (day: string) => void }) {
  const binding = getAuthSessionBinding();
  const scope = useDiaryScope([target.channel, target.thread, timezone, day].join(':'));
  const live = () => scope() && target.live();
  const [calendar, setCalendar] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ view: Preview; selection: Selection; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const query = useInfiniteQuery({
    queryKey: ['share-measurements', binding.authEpoch, binding.capabilityEpoch, target.channel, target.thread, timezone, day],
    gcTime: 0, retry: false, initialPageParam: 0, enabled: !preview && !denied,
    queryFn: ({ pageParam }) => measurementApi.getMeasurements(
      { fromDate: day, toDate: day, timezone, page: pageParam, size: 25 },
      { ...binding, shouldContinue: live }),
    getNextPageParam: last => last.hasMore ? last.page + 1 : undefined,
  });
  const rows = [...new Map(query.data?.pages.flatMap(page => page.content)
    .filter(row => row.validationStatus === 'VALID' && !row.supersededById)
    .map(row => [row.id, row])).values()];
  const [expanded, setExpanded] = useState(false);
  const latest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const previous = latest.get(row.metricCode);
    if (!previous || Date.parse(row.measuredAt) > Date.parse(previous.measuredAt)) latest.set(row.metricCode, row);
  }
  const ids = selected.filter(id => rows.some(row => row.id === id));
  const collapsed = rows.filter(row => latest.get(row.metricCode)?.id === row.id || ids.includes(row.id));
  const otherCount = rows.length - collapsed.length;
  const toggle = (id: string) => {
    if (lock.current || !live()) return;
    setError('');
    if (ids.includes(id)) setSelected(ids.filter(old => old !== id));
    else if (ids.length < 16) setSelected([...ids, id]);
    else setError('Chọn tối đa 16 lần đo.');
  };
  const submit = async () => {
    if (!live() || lock.current || denied || (!preview && (!ids.length || query.isError || query.isFetching))) return;
    lock.current = true;
    setBusy(true);
    setError('');
    let retry = false;
    try {
      if (preview) {
        onSending(true);
        await contentApi.share({ ...target, live }, preview.selection, preview.view.version, preview.key);
        if (live()) done();
      } else {
        const selection: Selection = { kind: 'METRICS', timezone, measurements: ids };
        const view = await contentApi.preview({ ...target, live }, selection);
        if (live()) setPreview({ view, selection, key: createCommandKey() });
      }
    } catch (e) {
      if (!live()) return;
      const status = e instanceof ApiError ? e.status : 0;
      retry = !!preview && (!status || status === 408 || status === 429 || status >= 500);
      setUncertain(retry);
      if (status === 403 || status === 401) {
        setDenied(true); setPreview(null); setSelected([]);
      } else if (status === 409 || status === 404) {
        setPreview(null); setSelected([]); void query.refetch();
        setError('Số đo đã thay đổi. Hãy chọn lại.');
      } else setError(retry ? 'Chưa xác nhận được kết quả gửi.' : 'Không thể chia sẻ chỉ số. Hãy thử lại.');
    } finally {
      lock.current = false;
      if (live()) { setBusy(false); if (preview) onSending(retry); }
    }
  };
  const label = day === today ? 'Hôm nay · ' + formatDisplayDateVi(day).slice(0, 5) : formatDisplayDateVi(day);
  const change = (next: string | null) => {
    if (next && live() && !lock.current) { setCalendar(false); setDay(next); }
  };
  if (denied || (query.error instanceof ApiError && query.error.status === 403)) return <ShareSheetBody><Text accessibilityRole="alert">Không còn quyền chia sẻ chỉ số.</Text></ShareSheetBody>;
  const actions = preview ? <>
      <AppButton label={uncertain ? 'Thử gửi lại' : 'Xác nhận chia sẻ'} disabled={busy} loading={busy} onPress={() => void submit()} />
      {!uncertain ? <AppButton label="Quay lại" variant="secondary" disabled={busy} onPress={() => setPreview(null)} /> : null}
    </> : !query.isError && rows.length ? <AppButton label={ids.length ? 'Xem trước (' + ids.length + ')' : 'Xem trước'}
      loading={busy} disabled={busy || !ids.length || query.isFetching} onPress={() => void submit()} /> : null;
  return <ShareSheetBody key={preview ? 'preview' : 'picker'} actions={actions} error={error}>
    {group ? <Text style={typography.label}>Nhóm · {recipient}</Text> : null}
    {preview ? <>
      <SharedSnapshotView snapshot={preview.view.snapshot} />
    </> : <>
      <View style={s.nav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Ngày trước" disabled={busy} onPress={() => change(addDaysIso(day, -1))} style={s.arrow}><Text style={s.symbol}>‹</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={'Chọn ngày đo, ' + label} disabled={busy} onPress={() => setCalendar(true)} style={s.date}>
          <Text style={s.label}>{label}</Text><AppIcon name="calendar" size={16} color={colors.neutral[700]} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Ngày sau" disabled={busy} onPress={() => change(addDaysIso(day, 1))} style={s.arrow}><Text style={s.symbol}>›</Text></Pressable>
      </View>
      {calendar ? <DatePickerModal visible title="Chọn ngày đo" value={day} onConfirm={change} onCancel={() => setCalendar(false)} /> : null}
      {query.isPending ? <ActivityIndicator accessibilityLabel="Đang tải chỉ số" />
        : query.isError ? <><Text accessibilityRole="alert">Chưa tải được chỉ số.</Text>
          <AppButton label="Thử lại" variant="secondary" onPress={() => void (query.isFetchNextPageError ? query.fetchNextPage({ cancelRefetch: false }) : query.refetch())} /></>
        : <>
          {!rows.length && !query.hasNextPage ? <Text style={s.note}>Chưa có số đo trong ngày.</Text> : null}
          {(expanded ? rows : collapsed).map(row => <ReadingRow key={row.id} reading={measurementReading(row, timezone)}
            checked={ids.includes(row.id)} onPress={() => toggle(row.id)} disabled={busy} />)}
          {(expanded || otherCount > 0) && <Pressable accessibilityRole="button" accessibilityState={{expanded}} style={s.more}
            onPress={() => setExpanded(value => !value)}><Text style={s.note}>{expanded ? 'Thu gọn' : 'Xem ' + otherCount + ' lần đo khác'}</Text></Pressable>}
          {query.hasNextPage ? <Pressable accessibilityRole="button" accessibilityLabel="Xem thêm" disabled={busy || query.isFetching}
            style={s.more} onPress={() => void query.fetchNextPage({ cancelRefetch: false })}>
            {query.isFetchingNextPage ? <ActivityIndicator /> : <Text style={s.note}>Xem thêm</Text>}
          </Pressable> : null}

        </>}
    </>}
  </ShareSheetBody>;
}

const s = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  arrow: { minWidth: 44, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.neutral[0], borderWidth: 1, borderColor: colors.neutral[200] },
  symbol: { color: colors.neutral[700], fontSize: 24 },
  date: { flexDirection: 'row', flex: 1, justifyContent: 'center', alignItems: 'center', gap: 6, minHeight: 44 },
  label: { ...typography.caption, color: colors.neutral[700], flexShrink: 1, textAlign: 'center' },
  note: { ...typography.bodySmall, color: colors.neutral[700], textAlign: 'center' },
  more: { minHeight: 44, justifyContent: 'center' },
});
