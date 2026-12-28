import { Pressable, Text, TextInput, View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet } from 'react-native';
import { colors, getSemanticColors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';

export function totalMonths(years: string, months: string) {
  return years.trim() || months.trim() ? Number(years) * 12 + Number(months) : null;
}

export function splitPeriod(total?: number | null) {
  if (total == null) return { years: '', months: '' };
  // Older profiles can contain a fractional month. Keep its original precision.
  const years = Math.floor(total / 12);
  const fraction = String(total).split('.')[1];
  return { years: String(years), months: String(Math.floor(total) % 12) + (fraction ? '.' + fraction : '') };
}

export function periodError(years: string, months: string) {
  if (!/^\d{0,3}$/.test(years.trim()) || !/^\d{0,2}$/.test(months.trim()) || Number(months) > 11) {
    return 'Nhập số năm tròn và từ 0 đến 11 tháng lẻ.';
  }
  return null;
}

interface Props {
  years: string;
  trainingExperienceMonths: string;
  changePeriod: (years: string, months: string) => void;
  isSubmitting: boolean;
  isDark?: boolean;
  editing?: boolean;
}

export function TrainingPeriodFields({
  years, trainingExperienceMonths, changePeriod, isSubmitting, isDark = false, editing = false,
}: Props) {
  const months = totalMonths(years, trainingExperienceMonths);
  const theme = getSemanticColors(isDark);
  const text = { color: theme.textPrimary };
  const muted = { color: theme.textSecondary };
  const accent = isDark ? colors.brand[300] : colors.brand[700];
  const option = (selected: boolean) => ({
    borderColor: selected ? accent : theme.border,
    backgroundColor: selected ? theme.brandSoft : theme.surface,
  });
  return (
    <>
      <View style={[styles.row, styles.months]}>
        <Text style={[styles.label, text]}>Đã tập bao lâu?</Text>
        <Text style={[typography.caption, muted]}>Tùy chọn</Text>
      </View>
      <View style={styles.row}>
        <View style={[styles.stepper, { backgroundColor: theme.surfaceSubtle }]}>
          <TextInput testID={editing ? 'personal-years' : 'years-input'} accessibilityLabel="Số năm đã tập"
            keyboardType="number-pad" inputMode="numeric" placeholder="—" placeholderTextColor={theme.textSecondary}
            value={years} onChangeText={value => changePeriod(value, trainingExperienceMonths)}
            editable={!isSubmitting} style={[styles.number, text]} />
          <Text style={[typography.bodySmall, muted]}>năm</Text>
        </View>
        <View style={[styles.stepper, { backgroundColor: theme.surfaceSubtle }]}>
          <TextInput testID={editing ? 'personal-months' : 'months-input'} accessibilityLabel="Số tháng lẻ đã tập"
            keyboardType="number-pad" inputMode="numeric" placeholder="—" placeholderTextColor={theme.textSecondary}
            value={trainingExperienceMonths} onChangeText={value => changePeriod(years, value)}
            editable={!isSubmitting} style={[styles.number, text]} />
          <Text style={[typography.bodySmall, muted]}>tháng</Text>
        </View>
      </View>
      <View style={styles.chips}>
        {[0, 3, 6, 12, 24].map(n => (
          <Pressable key={n} testID={(editing ? 'personal-months-' : 'months-') + n} accessibilityRole="button" accessibilityState={{ selected: months === n }}
            accessibilityLabel={n ? n + ' tháng' : 'Chưa tập'} disabled={isSubmitting}
            style={[styles.chip, option(months === n), n === 0 && styles.firstPreset]} onPress={() => changePeriod(String(Math.floor(n / 12)), String(n % 12))}>
            <Text style={[styles.chipText, text, months === n && { color: accent, fontWeight: '700' }]}>{n === 0 ? 'Chưa tập' : n < 12 ? n + ' th' : n / 12 + ' năm'}</Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { ...typography.label, fontSize: 15, lineHeight: 21 },
  months: { marginTop: 15, marginBottom: 7 },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, borderRadius: 15 },
  number: { ...typography.h3, flex: 1, minHeight: 48, minWidth: 0, padding: 0 },
  chips: { flexDirection: 'row', gap: 6, marginTop: 10 },
  chip: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  firstPreset: { flex: 1.6 },
  chipText: { ...typography.bodySmall, fontSize: 12, fontWeight: '500', textAlign: 'center' },
});
