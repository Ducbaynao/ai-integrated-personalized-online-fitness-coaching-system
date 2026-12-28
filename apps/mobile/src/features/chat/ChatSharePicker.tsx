import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { DatePickerModal } from '@/components/ui/DatePickerModal';
import { contentApi, type Selection, type Target } from '@/services/chatContentApi';
import { getAuthSessionBinding, ApiError } from '@/services/apiClient';
import { measurementApi } from '@/services/measurementApi';
import { createCommandKey } from '@/services/coachingApi';
import { getTodayInTimezone, measurementDay } from '@/features/daily-diary/dailyDiaryCalendar';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { addDaysIso, formatDisplayDateVi } from '@/features/chatbot/planRangeDateUtils';
import { Reveal } from './MotionSurface';
import { ShareSheetBody } from './ShareSheetBody';
import type { Measurement } from '@/types/measurement';
import { measurementReading, ReadingRow } from './SharedMeasurements';
import { TemplateSharePicker } from './TemplateSharePicker';

const MAX_READINGS = 32;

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
  const [noHistory, setNoHistory] = useState(false);
  const [calendar, setCalendar] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState<{ version: string; selection: Selection; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const uncertain = pending !== null;
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const query = useQuery({
    queryKey: ['share-measurements', binding.authEpoch, binding.capabilityEpoch, target.channel, target.thread, timezone, day],
    gcTime: 0, retry: false, enabled: !busy && !denied && !uncertain,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const valid = new Map<string, Measurement>();
      for (let page = 0; ; page++) {
        const result = await measurementApi.getMeasurements(
          { fromDate: day, toDate: day, timezone, page, size: 25 },
          { ...binding, shouldContinue: () => !signal.aborted && live() });
        for (const row of result.content) {
          if (row.validationStatus === 'VALID' && !row.supersededById) valid.set(row.id, row);
        }
        if (!result.hasMore || signal.aborted || !live()) break;
        if (!result.content.length || result.page !== page) throw new Error('Invalid measurement page');
      }
      return [...valid.values()];
    },
    staleTime: Infinity,
  });
  const rows = query.data ?? [];
  const [expanded, setExpanded] = useState(false);
  const [onlySelected, setOnlySelected] = useState(false);
  const latest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const previous = latest.get(row.metricCode);
    if (!previous || Date.parse(row.measuredAt) > Date.parse(previous.measuredAt)) latest.set(row.metricCode, row);
  }
  const ids = selected.filter(id => rows.some(row => row.id === id));
  const collapsed = rows.filter(row => latest.get(row.metricCode)?.id === row.id || ids.includes(row.id));
  const filtered = onlySelected && ids.length > 0;
  const visible = filtered ? rows.filter(row => ids.includes(row.id)) : expanded ? rows : collapsed;
  const otherCount = rows.length - collapsed.length;
  const frozen = busy || uncertain;
  const latestIds = [...latest.values()].map(row => row.id);
  const allSelected = latestIds.every(id => ids.includes(id));
  const repeated = new Set(rows.filter(row => ids.includes(row.id)).map(row => row.metricCode)).size < ids.length;
  const toggleAll = () => {
    if (lock.current || uncertain || !live()) return;
    const next = allSelected ? [] : [...new Set([...ids, ...latestIds])];
    if (next.length > MAX_READINGS) return setError('Chọn tối đa ' + MAX_READINGS + ' lần đo.');
    setError('');
    setOnlySelected(false);
    setSelected(next);
  };
  const toggle = (id: string) => {
    if (lock.current || uncertain || !live()) return;
    setError('');
    if (ids.includes(id)) {
      if (ids.length === 1) setOnlySelected(false);
      setSelected(ids.filter(old => old !== id));
    }
    else if (ids.length < MAX_READINGS) setSelected([...ids, id]);
    else setError('Chọn tối đa ' + MAX_READINGS + ' lần đo.');
  };
  const submit = async () => {
    if (!live() || lock.current || denied || (!pending && (!ids.length || query.isError || query.isFetching))) return;
    lock.current = true;
    setBusy(true);
    setError('');
    onSending(true);
    let command = pending;
    try {
      if (!command) {
        const selection: Selection = { kind: 'METRICS', timezone, measurements: ids };
        const view = await contentApi.preview({ ...target, live }, selection);
        if (!live()) return;
        command = { version: view.version, selection, key: createCommandKey() };
      }
      await contentApi.share({ ...target, live }, command.selection, command.version, command.key);
      if (live()) done();
    } catch (e) {
      if (!live()) return;
      const status = e instanceof ApiError ? e.status : 0;
      const retry = !!command && (!status || status === 408 || status === 429 || status >= 500);
      setPending(retry ? command : null);
      if (status === 403 || status === 401) {
        setDenied(true); setSelected([]);
      } else if (status === 409 || status === 404) {
        setSelected([]); setOnlySelected(false); void query.refetch();
        setError('Số đo đã thay đổi. Hãy chọn lại.');
      } else setError(retry ? 'Chưa xác nhận được kết quả gửi.' : 'Không thể chia sẻ chỉ số. Hãy thử lại.');
    } finally {
      lock.current = false;
      if (live()) { setBusy(false); onSending(false); }
    }
  };
  const label = day === today ? 'Hôm nay · ' + formatDisplayDateVi(day).slice(0, 5) : formatDisplayDateVi(day);
  const change = (next: string | null) => {
    if (next && next <= today && !uncertain && live() && !lock.current) { setCalendar(false); setDay(next); }
  };
  if (denied || (query.error instanceof ApiError && query.error.status === 403)) return <ShareSheetBody><Text accessibilityRole="alert">Không còn quyền chia sẻ chỉ số.</Text></ShareSheetBody>;
  const findLatest = async () => {
    if (lock.current || uncertain || !live()) return;
    lock.current=true; setBusy(true); setError('');
    try {
      for (let page=0;live();page++) {
        const result=await measurementApi.getMeasurements({sort:'desc',page,size:50},{...binding,shouldContinue:live});
        if (!live()) return;
        for (const row of result.content) {
          if (row.validationStatus !== 'VALID' || row.supersededById) continue;
          const date = measurementDay(row.measuredAt, timezone);
          if (date && date <= today) { setDay(date); return; }
        }
        if(!result.hasMore || !result.content.length){setNoHistory(true);return;}
      }
    } catch {if(live())setError('Chưa tải được số đo gần nhất. Hãy thử lại.');}
    finally {lock.current=false;if(live())setBusy(false);}
  };
  const sendLabel = busy ? 'Đang gửi…' : uncertain ? 'Thử gửi lại' : !ids.length ? 'Gửi số đo'
    : 'Gửi ' + ids.length + (repeated ? ' lần đo' : ' chỉ số');
  const actions = !query.isError && rows.length ? <AppButton label={sendLabel}
    loading={busy} disabled={busy || !ids.length || query.isFetching} onPress={() => void submit()} /> : null;
  return <ShareSheetBody actions={actions} error={error}>
      <Text style={s.recipient}>Gửi đến {group ? 'nhóm ' : ''}<Text style={typography.label}>{recipient}</Text></Text>
      <View style={s.nav}>
        <Pressable accessibilityRole="button" accessibilityLabel="Ngày trước" disabled={frozen} onPress={() => change(addDaysIso(day, -1))} style={s.arrow}><Text style={s.symbol}>‹</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={'Chọn ngày đo, ' + label} disabled={frozen} onPress={() => setCalendar(true)} style={s.date}>
          <Text style={s.label}>{label}</Text><AppIcon name="calendar" size={16} color={colors.neutral[700]} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Ngày sau" disabled={frozen || day >= today} onPress={() => change(addDaysIso(day, 1))} style={[s.arrow, day >= today && s.muted]}><Text style={s.symbol}>›</Text></Pressable>
      </View>
      {calendar ? <DatePickerModal visible title="Chọn ngày đo" value={day} maxDate={today} onConfirm={change} onCancel={() => setCalendar(false)} /> : null}
      {query.isPending ? <ActivityIndicator accessibilityLabel="Đang tải chỉ số" />
        : query.isError ? <><Text accessibilityRole="alert">Chưa tải được chỉ số.</Text>
          <AppButton label="Thử lại" variant="secondary" onPress={() => void query.refetch()} /></>
        : <>
          {!rows.length && <Reveal y={5} style={s.empty}>
            <AppIcon name="measurement" size={26} color={colors.brand[600]} />
            <Text accessibilityLiveRegion="polite" style={s.note}>
              {noHistory ? 'Chưa có số đo hợp lệ để chia sẻ.' : 'Chưa có số đo trong ngày.'}
            </Text>
            {!noHistory && <AppButton label="Xem lần đo gần nhất" variant="secondary"
              loading={busy} disabled={busy} onPress={() => void findLatest()} />}
          </Reveal>}
          {rows.length > 0 && <>
            <View style={s.toolbar}>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: filtered }}
                accessibilityLabel={filtered ? 'Hiện tất cả số đo' : 'Chỉ hiện số đo đã chọn'}
                disabled={!ids.length || busy} onPress={() => setOnlySelected(!filtered)} style={s.more}>
                <View style={[s.pill, filtered && s.activePill]}>
                  <Text accessibilityLiveRegion="polite" style={[s.count, filtered && s.activeText]}>
                    {filtered ? 'Bỏ lọc' : 'Đã chọn ' + ids.length + '/' + (expanded ? rows.length : collapsed.length)}
                  </Text>
                  {!!ids.length && <AppIcon name="filter" size={15} color={filtered ? colors.neutral[0] : colors.brand[600]} />}
                </View>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={frozen} style={s.more} onPress={toggleAll}
                accessibilityLabel={allSelected ? 'Bỏ chọn hết' : 'Chọn tất cả'}>
                <Text style={s.action}>{allSelected ? 'Bỏ chọn hết' : 'Chọn tất cả'}</Text>
              </Pressable>
            </View>
            {!filtered && rows.length > latest.size && <Text style={s.hint}>“Chọn tất cả” lấy lần đo mới nhất của mỗi chỉ số.</Text>}
            <Reveal style={s.list} duration={160} y={5}>
              {visible.map(row => (
                <ReadingRow key={row.id} reading={measurementReading(row, timezone)}
                  checked={ids.includes(row.id)} onPress={() => toggle(row.id)} disabled={frozen} />
              ))}
            </Reveal>
          </>}
          {!filtered && (expanded || otherCount > 0) && <Pressable accessibilityRole="button" accessibilityState={{expanded}} style={s.more}
            onPress={() => setExpanded(value => !value)}><Text style={s.note}>{expanded ? 'Thu gọn' : 'Xem ' + otherCount + ' lần đo khác'}</Text></Pressable>}
        </>}
  </ShareSheetBody>;
}

const s = StyleSheet.create({
  empty: { alignItems: 'center', gap: 10, paddingVertical: 12 },
  recipient: { ...typography.bodySmall, color: colors.neutral[700] },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 16, backgroundColor: colors.brand[50], paddingHorizontal: 10, paddingVertical: 6 },
  activePill: { backgroundColor: colors.brand[600] },
  activeText: { color: colors.neutral[0] },
  count: { ...typography.label, color: colors.brand[700] },
  action: { ...typography.label, color: colors.brand[700] },
  list: { borderRadius: 16, overflow: 'hidden', borderColor: colors.neutral[200], borderWidth: 1 },
  hint: { ...typography.caption, color: colors.neutral[700] },
  muted: { opacity: 0.35 },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.brand[50], borderRadius: 14 },
  arrow: { minWidth: 44, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  symbol: { color: colors.neutral[700], fontSize: 24 },
  date: { flexDirection: 'row', flex: 1, justifyContent: 'center', alignItems: 'center', gap: 6, minHeight: 44 },
  label: { ...typography.caption, color: colors.neutral[700], flexShrink: 1, textAlign: 'center' },
  note: { ...typography.bodySmall, color: colors.neutral[700], textAlign: 'center' },
  more: { minHeight: 44, justifyContent: 'center' },
});
