import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
    {onPress ? checked ? <AppIcon name="check" size={22} color={colors.brand[600]} /> : <View style={s.circle} /> : null}
  </>;
  if (!onPress) return <View style={s.row}>{body}</View>;
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled }}
    accessibilityLabel={[name, value, showUnit && unit, time].filter(Boolean).join(', ')}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    onPress={onPress} disabled={disabled}
    style={({ pressed }) => [s.row, (pressed || checked) && s.selected, focused && s.focus]}>{body}</Pressable>;
}

export function SharedMeasurements({ snapshot, compact }: { snapshot: Snapshot; compact?: boolean }) {
  const sections = snapshot.sections;
  return <View style={{ gap: 8 }}>
    {sections.slice(0, compact ? 1 : sections.length).map((section, index) =>
      <ReadingRow key={index} reading={frozenReading(section)} />)}
    {compact && sections.length > 1 ? <Text style={s.time}>Còn {sections.length - 1} chỉ số</Text> : null}
  </View>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, minHeight: 60,
    borderWidth: 1, borderRadius: 16, borderColor: colors.neutral[200], backgroundColor: colors.neutral[0] },
  selected: { borderColor: colors.brand[300], backgroundColor: colors.brand[50] },
  focus: { borderColor: colors.brand[600] },
  label: { flex: 1, minWidth: 0, gap: 4 },
  name: { ...typography.label, color: colors.neutral[800] },
  time: { ...typography.caption, color: colors.neutral[700] },
  value: { ...typography.h3, color: colors.neutral[900], maxWidth: '48%', textAlign: 'right' },
  unit: { ...typography.bodySmall, color: colors.neutral[700] },
  circle: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: colors.neutral[500] },
});
