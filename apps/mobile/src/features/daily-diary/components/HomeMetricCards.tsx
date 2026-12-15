import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { formatIsoDateShort, type WeightSevenDaySummary } from '../dailyDiaryCalendar';
import type { SevenDayEnergySummary } from '../dailyDiaryQueries';
import { useChartIntro } from '../useChartIntro';
import { AppIcon } from '@/design-system/components/AppIcon';

export type MetricQuery<T> = { data?: T; isPending: boolean; isError: boolean; refetch: () => unknown };
export const metricNumber = (value: number, fraction = 0) => value.toLocaleString('vi-VN', { maximumFractionDigits: fraction, minimumFractionDigits: fraction });

export function MetricPlot({ values, kind, expanded = false, selectedIndex, intro = 1 }: { values: (number | null)[]; kind: 'weight' | 'energy'; expanded?: boolean; selectedIndex?: number; intro?: number }) {
  const [width, setWidth] = useState(0);
  const height = expanded ? 180 : 58;
  const known = values.filter((v): v is number => v !== null);
  const floor = kind === 'weight' && known.length ? Math.min(...known) - 0.25 : 0;
  const max = Math.max(floor + (kind === 'weight' ? 0.5 : 1), ...known);
  const x = (i: number) => expanded ? width * (i + 0.5) / values.length : 6 + (i / Math.max(1, values.length - 1)) * Math.max(0, width - 12);
  const y = (v: number) => 8 + ((v - floor) / (max - floor)) * (height - 20);
  return <View testID={`home-${kind}-plot`} accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ height, position: 'relative', marginTop: 12 }}>
    <View style={[StyleSheet.absoluteFill, { width: width * intro, overflow: 'hidden' }]}>
      {kind === 'weight' ? values.map((v, i) => {
        if (v === null) return null;
        const previous = i > 0 ? values[i - 1] : null;
        const start = previous == null ? null : { x: x(i - 1), y: y(previous) };
        const end = { x: x(i), y: y(v) };
        const dx = start ? end.x - start.x : 0, dy = start ? end.y - start.y : 0;
        const length = Math.hypot(dx, dy);
        return <React.Fragment key={i}>
          {start ? <>
            {Array.from({ length: 12 }, (_, j) => <View key={j} style={{ position: 'absolute', left: start.x + dx * j / 12, bottom: 0, height: start.y + dy * ((j + 0.5) / 12), width: dx / 12 + 0.5, backgroundColor: colors.dashboard.weight, opacity: 0.12 }} />)}
            <View style={{ position: 'absolute', left: (start.x + end.x - length) / 2, bottom: (start.y + end.y) / 2, width: length, height: 2, backgroundColor: colors.dashboard.weight, transform: [{ rotate: `${-Math.atan2(dy, dx)}rad` }] }} />
          </> : null}
          <View style={{ position: 'absolute', left: end.x - 3, bottom: end.y - 2, width: 6, height: 6, borderRadius: 3, transform: [{scale: selectedIndex === i ? 2 : 1}], backgroundColor: colors.dashboard.weight }} />
        </React.Fragment>;
      }) : <View style={{ width, height, flexDirection: 'row', alignItems: 'flex-end', gap: expanded ? 12 : 8, paddingHorizontal: 4 }}>
        {values.map((v, i) => <View key={i} style={{ flex: 1, height: v === null ? 0 : Math.max(2, y(v) * intro), opacity: expanded && selectedIndex !== i ? 0.45 : 1, backgroundColor: colors.dashboard.energy, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />)}
      </View>}
    </View>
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

export function HomeMetricCards({ weight, energy, onOpen, weightRef, energyRef }: {
  weight: MetricQuery<WeightSevenDaySummary>; energy: MetricQuery<SevenDayEnergySummary>; onOpen: (kind: 'weight' | 'energy') => void; weightRef?: React.Ref<React.ComponentRef<typeof View>>; energyRef?: React.Ref<React.ComponentRef<typeof View>>;
}) {
  const weightIntro = useChartIntro('weight', !weight.isPending && !weight.isError && Boolean(weight.data));
  const energyIntro = useChartIntro('energy', !energy.isPending && !energy.isError && Boolean(energy.data));
  const value = weight.isError || weight.isPending ? null : weight.data?.latestValue;
  const kcal = energy.isError || energy.isPending ? null : energy.data?.todayIntakeKcal;
  const context = weightContext(value == null ? undefined : weight.data);
  const energyDay = energy.data?.days.at(-1)?.dateKey;
  const caption = [context.date, context.comparison].filter(Boolean).join('. ');
  return <View style={styles.row}>
    <Pressable ref={weightRef} testID="home-weight-card" accessibilityRole="button" accessibilityLabel={`Cân nặng ${value == null ? 'chưa có số đo' : metricNumber(value, 1) + ' kg. ' + caption}. Mở biểu đồ cân nặng`} onPress={() => onOpen('weight')} style={[styles.card, styles.weight]}>
      <MetricState query={weight}><View style={styles.readout}><Text testID="home-weight-value" style={styles.value}>{value == null ? '—' : metricNumber(value, 1)}<Text style={styles.unit}> kg</Text></Text></View>
        {context.date ? <Text style={styles.metricCaption}>{context.date}</Text> : null}
        {context.comparison ? <Text style={styles.metricCaption}>{context.comparison}</Text> : null}
        <View style={{ marginTop: 'auto' }}>
          <MetricPlot values={weight.data?.points.map(p => p.value) ?? []} kind="weight" intro={weightIntro} />
        </View>
      </MetricState>
    </Pressable>
    <Pressable ref={energyRef} testID="home-energy-card" accessibilityRole="button" accessibilityLabel={`Lượng ăn thực tế đã ghi ${kcal == null ? 'chưa xác định' : metricNumber(kcal) + (energy.data?.todayIntakePartial ? ' trở lên' : '') + ' kcal'}. Mở biểu đồ dinh dưỡng`} onPress={() => onOpen('energy')} style={[styles.card, styles.energy]}>
      <MetricState query={energy}><View style={styles.readout}><Text testID="home-calorie-in-value" style={styles.value}>{kcal == null ? '—' : metricNumber(kcal) + (energy.data?.todayIntakePartial ? '+' : '')}<Text style={styles.unit}> kcal</Text></Text><AppIcon name="nutrition" size={19} color={colors.dashboard.energyText} /></View>
        {energyDay ? <Text style={styles.metricCaption}>Nhật ký {formatIsoDateShort(energyDay)}</Text> : null}
        {energy.data?.todayIntakePartial && kcal != null ? <Text style={styles.metricCaption}>Tổng tạm tính</Text> : null}
        <View style={{ marginTop: 'auto' }}>
          <MetricPlot values={energy.data?.days.map(p => p.intakeKcal) ?? []} kind="energy" intro={energyIntro} />
        </View>
      </MetricState>
    </Pressable>
  </View>;
}

export function HomeMetricDetail({ kind, weight, energy }: { kind: 'weight' | 'energy'; weight: MetricQuery<WeightSevenDaySummary>; energy: MetricQuery<SevenDayEnergySummary> }) {
  const query = kind === 'weight' ? weight : energy;
  const points = kind === 'weight' ? weight.data?.points.map(p => ({ date: p.dateKey, value: p.value, partial: false })) ?? []
    : energy.data?.days.map(p => ({ date: p.dateKey, value: p.intakeKcal, partial: p.intakeCompleteness !== 'NOT_LOGGED' && p.intakePartial })) ?? [];
  const [selectedDate, setSelectedDate] = useState('');
  const selected = points.find(p => p.date === selectedDate) ?? points[points.length - 1];
  const current = selected?.value;
  return <MetricState query={query}>
    <Text testID="selected-metric-value" style={[styles.expandedValue, { color: kind === 'weight' ? colors.dashboard.weight : colors.dashboard.energyText }]}>{current == null ? (selected?.partial ? 'Chưa đủ dữ liệu' : 'Chưa ghi nhận') : `${metricNumber(current, kind === 'weight' ? 1 : 0)} ${kind === 'weight' ? 'kg' : 'kcal'}${kind === 'energy' && selected?.partial ? '+' : ''}`}</Text>
    <MetricPlot kind={kind} expanded selectedIndex={points.indexOf(selected)} values={points.map(p => p.value)} />
    <View style={styles.axis}>{points.map(p => {
      const active = selected?.date === p.date;
      return <Pressable key={p.date} accessibilityRole="button" accessibilityLabel={formatIsoDateShort(p.date)}
        accessibilityState={{selected: active}} onPress={() => setSelectedDate(p.date)}
        style={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10,
          backgroundColor: active ? colors.brand[50] : undefined }}>
        <Text style={styles.axisLabel}>{formatIsoDateShort(p.date)}</Text>
      </Pressable>;
    })}</View>
    {selected ? <Text accessibilityLiveRegion="polite" style={styles.note}>
      {formatIsoDateShort(selected.date)} · {selected.value == null ? (selected.partial ? 'Chưa đủ dữ liệu' : 'Chưa ghi nhận') :
        metricNumber(selected.value, kind === 'weight' ? 1 : 0) + (kind === 'weight' ? ' kg' : ' kcal') + (selected.partial ? '+ · Chưa đầy đủ' : '')}
    </Text> : null}
    {kind === 'weight' && current == null && weight.data?.latestObservedDate && weight.data.latestValue != null &&
      selected?.date === points.at(-1)?.date ? <Text style={styles.note}>
      {weightContext(weight.data).date} · {metricNumber(weight.data.latestValue, 1)} kg
    </Text> : null}
    {kind === 'energy' && selected?.partial ? <Text style={styles.note}>Tổng tạm tính từ nhật ký, không phải kcal của kế hoạch.</Text> : null}
    {kind === 'energy' && energy.data?.todayIntakeState === 'TIMEZONE_CONFLICT' ? <Text accessibilityRole="alert" style={styles.note}>Nhật ký ngày này đang dùng múi giờ khác.</Text> : null}
  </MetricState>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 11 }, card: { flex: 1, minWidth: 0, padding: 12, borderRadius: 20, borderWidth: 1, minHeight: 129, overflow: 'hidden' },
  weight: { backgroundColor: colors.dashboard.weightSoft, borderColor: colors.dashboard.weightBorder, backgroundImage: `linear-gradient(155deg, ${colors.dashboard.weightSoft}, ${colors.neutral[0]} 80%)` },
  energy: { backgroundColor: colors.dashboard.energySoft, borderColor: colors.dashboard.energyBorder, backgroundImage: `linear-gradient(155deg, ${colors.dashboard.energySoft}, ${colors.neutral[0]} 80%)` },
  readout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 33, gap: 2 },
  value: { fontFamily: fontFamily.bold, fontWeight: '700', fontSize: 23, lineHeight: 32, color: colors.neutral[900], flexShrink: 1 },
  unit: { fontFamily: fontFamily.regular, fontWeight: '400', fontSize: 10, color: colors.neutral[500] }, metricCaption: { ...typography.caption, color: colors.neutral[700], marginTop: 2 },
  state: { minHeight: 90, justifyContent: 'center', alignItems: 'center', gap: 4 }, note: { ...typography.bodySmall, color: colors.neutral[500] },
  retry: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }, link: { ...typography.label, color: colors.brand[600] },
  expandedValue: { ...typography.h1 }, axis: { flexDirection: 'row', justifyContent: 'space-between' }, axisLabel: { ...typography.caption, fontSize: 10, flex: 1, textAlign: 'center', color: colors.neutral[500] },
});
