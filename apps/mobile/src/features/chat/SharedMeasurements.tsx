import { Pressable, Text, View } from '@/design-system/surfaces';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Reveal } from './MotionSurface';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { sharedMetricLabel } from '@/localization/progressLabels';
import type { Measurement } from '@/types/measurement';
import type { Snapshot } from '@/services/chatContentApi';

type Reading = { name: string; value: string; unit: string; time: string };
const localized = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 20 });

export function measurementReading(row: Measurement, timezone: string): Reading {
  const value = row.numericValue != null && Number.isFinite(row.numericValue)
    ? localized.format(row.numericValue)
    : row.textValue?.trim() || (row.booleanValue == null ? '—' : row.booleanValue ? 'Có' : 'Không');
  const time = Number.isFinite(Date.parse(row.measuredAt))
    ? new Date(row.measuredAt).toLocaleTimeString('vi-VN', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    : '—';
  return { name: sharedMetricLabel(row.metricCode, row.metricDisplayName), value, unit: row.unitSymbol ?? '', time };
}

// METRICS v2 stores display lines, not live measurement IDs. Preserve the recorded
// local time even if the viewer later changes their timezone.
function frozenReading(section: Snapshot['sections'][number]): Reading {
  const [raw = '', stamp = ''] = section.items;
  const match = /^(.*?) · ([^·]+)$/.exec(raw);
  const value = match?.[1] ?? raw;
  const numeric = /^-?\d+(,\d+)?$/.test(value) ? Number(value.replace(',', '.')) : NaN;
  const [recorded] = stamp.split(' · ');
  const time = recorded.trim().replace(/^(\d{2}\/\d{2}\/\d{4}) (\d{2}:\d{2})(?::\d{2})? (?:UTC)?(?:[+-]\d{2}:\d{2}|Z)$/, '$2 · $1');
  return { name: sharedMetricLabel(undefined, section.heading), unit: match?.[2] ?? '', time,
    value: Number.isFinite(numeric) ? localized.format(numeric) : !value || value === 'Chưa có giá trị' ? '—' : value };
}

export function ReadingRow({ reading, checked, onPress, disabled }: {
  reading: Reading; checked?: boolean; onPress?: () => void; disabled?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const { name, value, unit, time } = reading;
  const showUnit = unit && value !== '—' && !value.endsWith(' ' + unit);
  const body = <>
    <View style={s.label}>
      <Text style={s.name}>{name}</Text>
      {time ? <Text style={s.time}>{time}</Text> : null}
    </View>
    <Text style={s.value}>{value}{showUnit ? <Text style={s.unit}> {unit}</Text> : null}</Text>
    {onPress ? checked ? <Reveal scale={0.65} duration={140} style={[s.circle, s.checked]}><AppIcon name="tick" size={15} color={colors.neutral[0]} /></Reveal> : <View style={s.circle} /> : null}
  </>;
  if (!onPress) return <View style={[s.row, s.option, !time && s.short]}>{body}</View>;
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled }}
    accessibilityLabel={[name, value, showUnit && unit, time].filter(Boolean).join(', ')}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    onPress={onPress} disabled={disabled}
    style={({ pressed }) => [s.row, s.option, (pressed || checked) && s.selected, focused && s.focus]}>{body}</Pressable>;
}

export function SharedMeasurements({ snapshot, compact }: { snapshot: Snapshot; compact?: boolean }) {
  const rows = snapshot.sections.map(frozenReading);
  if (!rows.length) return <Text style={s.time}>Không có số đo để hiển thị.</Text>;
  const unit = new Set(rows.map(row => row.name)).size === rows.length ? 'chỉ số' : 'lần đo';
  const sameTime = rows.every(row => row.time === rows[0].time);
  const date = rows[0].time.split(' · ')[1];
  const sameDay = date && rows.every(row => row.time.endsWith(' · ' + date));
  const stamp = sameTime ? rows[0].time : sameDay ? date : '';
  const displayRows = rows.map(row => ({
    ...row, time: sameTime ? '' : sameDay ? row.time.split(' · ')[0] : row.time,
  }));
  if (compact) {
    return <View style={s.stack}>
      {!!stamp && <Text style={s.time}>{stamp}</Text>}
      {displayRows.slice(0, 3).map(({ name, value, unit, time }, i) => (
        <View key={i} style={s.summary}>
          <View style={s.label}>
            <Text style={s.name}>{name}</Text>
            {!!time && <Text style={s.time}>{time}</Text>}
          </View>
          <Text style={[s.value, s.small]}>{value}
            {!!unit && value !== '—' && !value.endsWith(' ' + unit) && <Text style={s.unit}> {unit}</Text>}
          </Text>
        </View>
      ))}
      {rows.length > 3 && <Text style={s.time}>Còn {rows.length - 3} {unit}</Text>}
    </View>;
  }
  return <Reveal y={6} style={s.stack}>
    <View style={s.header}>
      <Text style={s.badge}>{rows.length} {unit}</Text>
      {!!stamp && <Text style={s.time}>{sameTime ? 'Đo lúc ' : 'Ngày đo '}{stamp}</Text>}
    </View>
    <View style={s.list}>
      {displayRows.map((reading, index) => <ReadingRow key={index} reading={reading} />)}
    </View>
  </Reveal>;
}

const s = StyleSheet.create({
  stack: { gap: 8 },
  short: { minHeight: 48 },
  summary: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  small: { fontSize: 16 },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  badge: { ...typography.label, color: '#12634E', backgroundColor: '#ECF9F5', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
  list: { borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: colors.neutral[200] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, minHeight: 60,
    borderWidth: 1, borderRadius: 16, borderColor: colors.neutral[200], backgroundColor: colors.neutral[0] },
  option: { borderRadius: 0, borderWidth: 0, borderBottomWidth: StyleSheet.hairlineWidth },
  checked: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand[600], borderColor: colors.brand[600] },
  selected: { backgroundColor: colors.brand[50] },
  focus: { borderColor: colors.brand[600] },
  label: { flex: 1, minWidth: 0, gap: 4 },
  name: { ...typography.label, color: colors.neutral[800] },
  time: { ...typography.caption, color: colors.neutral[700] },
  value: { ...typography.h3, color: colors.neutral[900], maxWidth: '48%', textAlign: 'right' },
  unit: { ...typography.bodySmall, color: colors.neutral[700] },
  circle: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: colors.neutral[500] },
});
