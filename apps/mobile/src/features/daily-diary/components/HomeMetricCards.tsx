import React, { useId, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { formatIsoDateShort, type WeightSevenDaySummary } from '../dailyDiaryCalendar';
import type { SevenDayEnergySummary } from '../dailyDiaryQueries';
import { useChartIntro } from '../useChartIntro';
import { AppIcon } from '@/design-system/components/AppIcon';

export type MetricQuery<T> = { data?: T; isPending: boolean; isError: boolean; refetch: () => unknown };
export const metricNumber = (value: number, fraction = 0) => value.toLocaleString('vi-VN', { maximumFractionDigits: fraction, minimumFractionDigits: fraction });

type Kind = 'weight' | 'energy';
type Queries = {
  weight: MetricQuery<WeightSevenDaySummary>;
  energy: MetricQuery<SevenDayEnergySummary>;
};
const ink = colors.dashboard;

function MetricPlot({ values, kind, selected, intro }: {
  values: (number | null)[]; kind: Kind; selected: number; intro: number;
}) {
  const [width, setWidth] = useState(0);
  const id = 'weight' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const known = values.filter((v): v is number => v != null);
  const height = 78;
  const step = width / Math.max(1, values.length);
  const x = (i: number) => step * (i + 0.5);
  const max = Math.max(0, ...known);
  const range = Math.max(0.4, max - Math.min(...known));
  const y = (v: number) => 10 + (max - v) / range * (height - 26);
  // Start a new path after each missing measurement. A gap is not an observation.
  const lines: string[] = [];
  const areas: string[] = [];
  let first = 0;
  if (kind === 'weight') values.forEach((v, i) => {
    if (v == null) return;
    if (values[i - 1] == null) {
      first = i;
      lines.push(`M${x(i)} ${y(v)}`);
    } else lines[lines.length - 1] += ` L${x(i)} ${y(v)}`;
    if (values[i + 1] == null && i > first) {
      areas.push(`${lines.at(-1)} V${height} H${x(first)} Z`);
    }
  });
  return <View testID={`home-${kind}-plot`} aria-hidden importantForAccessibility="no-hide-descendants"
    onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ height, opacity: 0.25 + intro * 0.75 }}>
    {width > 0 && known.length > 0 && <Svg width={width} height={height}>
      {kind === 'weight' ? <>
        <Defs><LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor={ink.trendWeight} stopOpacity={0.25} />
          <Stop offset="100%" stopColor={ink.trendWeight} stopOpacity={0.01} />
        </LinearGradient></Defs>
        {areas.length > 0 && <Path d={areas.join(' ')} fill={`url(#${id})`} />}
        <Path d={lines.join(' ')} stroke={ink.trendWeight} strokeWidth={2.5} fill="none" strokeLinejoin="round" />
        {values.map((v, i) => v == null ? null : <Circle key={i} cx={x(i)} cy={y(v)}
          r={i === selected ? 5.5 : 2.5} fill={ink.trendWeight} stroke={colors.neutral[0]} strokeWidth={i === selected ? 2 : 0} />)}
      </> : values.map((v, i) => {
        if (v == null) return null;
        const h = Math.max(2, v / Math.max(1, max) * (height - 6));
        const w = Math.min(29, step * 0.62);
        return <Rect key={i} x={x(i) - w / 2} y={height - h} width={w} height={h} rx={5}
          fill={ink.trendEnergy} opacity={i === selected ? 1 : 0.45} />;
      })}
    </Svg>}
  </View>;
}

function MetricState({ query, children }: { query: MetricQuery<unknown>; children: React.ReactNode }) {
  if (query.isPending) return <View style={styles.state}><ActivityIndicator color={colors.brand[600]} /><Text style={styles.note}>Đang tải…</Text></View>;
  if (query.isError) return <View style={styles.state}><Text accessibilityRole="alert" style={styles.note}>Chưa tải được</Text><Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại biểu đồ" onPress={e => { e.stopPropagation(); void query.refetch(); }} style={styles.retry}><Text style={styles.link}>Thử lại</Text></Pressable></View>;
  return <>{children}</>;
}

function weightContext(data?: WeightSevenDaySummary) {
  if (!data?.latestObservedDate) return { date: '', comparison: '' };
  const first = data.points.find(p => p.value != null);
  const date = 'Đo ngày ' + formatIsoDateShort(data.latestObservedDate)
    + (data.points.at(-1)?.dateKey.slice(0, 4) !== data.latestObservedDate.slice(0, 4) ? '/' + data.latestObservedDate.slice(0, 4) : '');
  const delta = data.deltaValue;
  if (!first || delta == null) return { date, comparison: '' };
  const change = delta === 0 ? 'Ổn định' : (delta > 0 ? 'Tăng ' : 'Giảm ')
    + metricNumber(Math.abs(delta), Math.abs(delta) < 0.1 ? 2 : 1) + ' kg';
  return { date, comparison: change + ' so với ' + formatIsoDateShort(first.dateKey) };
}

export function HomeMetricCards({ weight, energy, day }: Queries & { day: string }) {
  const [kind, setKind] = useState<Kind>('weight');
  const [selection, setSelection] = useState<{ end: string; point: string }>();
  const w = weight.isError || weight.isPending ? undefined : weight.data;
  const e = energy.isError || energy.isPending ? undefined : energy.data;
  const context = weightContext(w);
  const latest = w?.latestValue;
  const kcal = e?.todayIntakeKcal;
  const tabs = [
    { key: 'weight', name: 'Cân nặng', icon: 'measurement', unit: 'kg', value: latest == null ? '—' : metricNumber(latest, 1),
      label: latest == null ? 'Cân nặng chưa có số đo' : `Cân nặng ${metricNumber(latest, 1)} kg. ${context.date}. ${context.comparison}`, query: weight },
    { key: 'energy', name: 'Đã nạp', icon: 'nutrition', unit: 'kcal', value: kcal == null ? '—' : metricNumber(kcal) + (e?.todayIntakePartial ? '+' : ''),
      label: 'Lượng ăn thực tế đã ghi ' + (kcal == null ? 'chưa xác định' : metricNumber(kcal) + (e?.todayIntakePartial ? ' trở lên' : '') + ' kcal'), query: energy },
  ] as const;
  return <View style={styles.card}>
    <View style={styles.row}>{tabs.map(tab => {
      const active = kind === tab.key;
      const isWeight = tab.key === 'weight';
      const tone = isWeight ? ink.trendWeight : ink.energyText;
      const status = tab.query.isError ? 'Chưa tải được' : tab.query.isPending ? 'Đang tải' : '';
      return <Pressable key={tab.key} testID={`home-${tab.key}-card`} accessibilityRole="button"
        accessibilityState={{selected: active}} accessibilityLabel={status ? tab.name + ', ' + status : tab.label}
        onPress={() => setKind(tab.key)} style={[styles.tab, active && (isWeight ? styles.weight : styles.energy)]}>
        <View style={styles.cap}>
          <AppIcon name={tab.icon} size={16} color={tone} />
          <Text style={styles.label}>{tab.name}</Text>
          {active && <AppIcon name="check" size={14} color={tone} />}
        </View>
        {status ? <Text style={styles.note}>{status}</Text> :
          <Text testID={isWeight ? 'home-weight-value' : 'home-calorie-in-value'} style={styles.value}>
            {tab.value}<Text style={styles.unit}> {tab.unit}</Text>
          </Text>}
        {isWeight && latest != null && w?.latestObservedDate !== day && <Text style={styles.note}>{context.date}</Text>}
        {!isWeight && e?.todayIntakePartial && <Text style={styles.note}>Tạm tính</Text>}
      </Pressable>;
    })}</View>
    <HomeMetricDetail weight={weight} energy={energy} kind={kind}
      selectedDate={selection?.end === day ? selection.point : undefined}
      onSelect={point => setSelection({end: day, point})} />
  </View>;
}

function HomeMetricDetail({ kind, weight, energy, selectedDate, onSelect }: Queries & {
  kind: Kind; selectedDate?: string; onSelect: (key: string) => void;
}) {
  const isWeight = kind === 'weight';
  const query = isWeight ? weight : energy;
  const intro = useChartIntro(kind, !query.isPending && !query.isError && Boolean(query.data));
  const points = isWeight ? weight.data?.points.map(p => ({ date: p.dateKey, value: p.value, partial: false, conflict: false })) ?? []
    : energy.data?.days.map(p => ({ date: p.dateKey, value: p.intakeKcal,
      partial: p.intakeCompleteness !== 'NOT_LOGGED' && p.intakePartial, conflict: p.intakeCompleteness === 'TIMEZONE_CONFLICT' })) ?? [];
  const selected = points.find(p => p.date === selectedDate) ?? points.at(-1);
  const current = selected?.value;
  const reading = current == null ? (selected?.partial ? 'Chưa đủ dữ liệu' : 'Chưa ghi nhận') :
    metricNumber(current, isWeight ? 1 : 0) + (isWeight ? ' kg' : ' kcal') + (selected?.partial ? '+' : '');
  const comparison = isWeight && !selectedDate && current != null ? weightContext(weight.data).comparison : '';
  return <MetricState query={query}>
    <View style={styles.info}>
      <Text style={styles.note}>{isWeight ? 'Cân nặng' : 'Nhật ký'} · 7 ngày</Text>
      <View style={styles.selected} accessibilityLiveRegion="polite">
        {comparison ? <Text style={styles.summary}>{comparison}</Text> : <>
          {selected && <Text style={styles.summary}>{formatIsoDateShort(selected.date)} · </Text>}
          <Text testID="selected-metric-value" style={styles.summary}>{reading}</Text>
        </>}
      </View>
    </View>
    {points.length > 0 && <View>
      <MetricPlot kind={kind} intro={intro} selected={selected ? points.indexOf(selected) : -1} values={points.map(p => p.value)} />
      <View style={styles.axis}>{points.map(p => {
        const active = selected === p;
        return <Pressable key={p.date} accessibilityRole="button" accessibilityLabel={formatIsoDateShort(p.date)}
          accessibilityState={{selected: active}} onPress={() => onSelect(p.date)} style={styles.hit}>
          <Text style={[styles.axisLabel, active && styles.activeDay]}>{Number(p.date.slice(-2))}</Text>
        </Pressable>;
      })}</View>
    </View>}
    {selected?.partial && <Text style={styles.note}>Chưa đầy đủ · Tổng tạm tính từ nhật ký, không phải kcal của kế hoạch.</Text>}
    {!isWeight && (selected?.conflict ?? energy.data?.todayIntakeState === 'TIMEZONE_CONFLICT') && <Text accessibilityRole="alert" style={styles.note}>Nhật ký ngày này đang dùng múi giờ khác.</Text>}
  </MetricState>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral[0], borderRadius: 20, padding: 13, paddingBottom: 8, borderWidth: 1, borderColor: colors.neutral[200] },
  row: { flexDirection: 'row', gap: 6 },
  tab: { flex: 1, minWidth: 0, minHeight: 68, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 13, borderWidth: 1, borderColor: 'transparent', justifyContent: 'center', gap: 2 },
  weight: { backgroundColor: ink.weightSoft, borderColor: ink.weight },
  energy: { backgroundColor: ink.energySoft, borderColor: ink.energy },
  cap: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  label: { ...typography.caption, color: colors.neutral[700], flex: 1, fontWeight: '600' },
  value: { ...typography.h2, fontSize: 23, color: colors.neutral[900], letterSpacing: -0.6 },
  unit: { ...typography.caption, fontWeight: '400', color: ink.trendText, letterSpacing: 0 },
  info: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 3, marginTop: 10, marginBottom: 5, gap: 3 },
  selected: { flexDirection: 'row', flexWrap: 'wrap', flexShrink: 1 },
  summary: { ...typography.caption, fontWeight: '600', color: colors.neutral[900], flexShrink: 1 },
  axis: { flexDirection: 'row', marginTop: -78 },
  hit: { flex: 1, alignItems: 'center', paddingTop: 82, justifyContent: 'flex-end' },
  axisLabel: { ...typography.caption, minWidth: 26, padding: 5, textAlign: 'center', color: ink.trendText, borderRadius: 9, overflow: 'hidden' },
  activeDay: { color: colors.brand[700], backgroundColor: colors.brand[50], fontWeight: '700' },
  state: { minHeight: 122, alignItems: 'center', justifyContent: 'center' },
  note: { ...typography.caption, color: ink.trendText },
  retry: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  link: { ...typography.label, color: colors.brand[600] },
});
