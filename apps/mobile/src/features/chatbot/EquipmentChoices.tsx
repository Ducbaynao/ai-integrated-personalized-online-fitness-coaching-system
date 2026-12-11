import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';

const OPTIONS = [['DUMBBELL', 'Tạ đơn'], ['BARBELL', 'Tạ đòn'], ['BENCH', 'Ghế tập'],
  ['CABLE_MACHINE', 'Máy cáp'], ['RESISTANCE_BAND', 'Dây kháng lực']] as const;

export function EquipmentChoices({ initial, busy, onSubmit }: {
  initial: Record<string, unknown>; busy: boolean;
  onSubmit: (selection: Record<string, unknown>) => void;
}) {
  const [selected, setSelected] = useState<string[]>(Array.isArray(initial.equipment) ? initial.equipment.map(String).filter(e => e !== 'BODYWEIGHT') : []);
  const [bodyweight, setBodyweight] = useState(initial.bodyweightOnly === true);
  const [custom, setCustom] = useState('');
  const [error, setError] = useState('');
  const customItems = custom.split(/[,;\n]/u).map(s => s.trim()).filter(Boolean);
  const canContinue = bodyweight || selected.length > 0 || customItems.length > 0;
  const toggle = (value: string) => {
    setBodyweight(false);
    setSelected(prev => prev.includes(value) ? prev.filter(item => item !== value) : [...prev, value]);
  };
  return <View style={styles.root} testID="range-equipment-choices">
    <View style={styles.options}>
      {OPTIONS.map(([value, label]) => <Pressable key={value} testID={`inline-chip-eq-${value === 'DUMBBELL' ? 'db' : value === 'RESISTANCE_BAND' ? 'band' : value}`}
        accessibilityRole="checkbox" accessibilityState={{ checked: selected.includes(value), disabled: busy }}
        disabled={busy} onPress={() => toggle(value)} style={[styles.chip, selected.includes(value) && styles.selected]}>
        <Text>{selected.includes(value) ? '✓ ' : ''}{label}</Text>
      </Pressable>)}
      <Pressable testID="inline-chip-eq-bw" accessibilityRole="checkbox"
        accessibilityState={{ checked: bodyweight, disabled: busy }} disabled={busy}
        onPress={() => { setBodyweight(prev => !prev); setSelected([]); setCustom(''); }} style={[styles.chip, bodyweight && styles.selected]}>
        <Text>{bodyweight ? '✓ ' : ''}Không dùng dụng cụ</Text>
      </Pressable>
    </View>
    <TextInput testID="range-equipment-custom" accessibilityLabel="Dụng cụ khác"
      placeholder="Dụng cụ khác, cách nhau bằng dấu phẩy" value={custom} editable={!busy}
      maxLength={500} onChangeText={text => { setCustom(text); if (text.trim()) setBodyweight(false); setError(''); }} style={styles.input} />
    {error ? <Text accessibilityRole="alert">{error}</Text> : null}
    <Pressable testID="range-equipment-continue" accessibilityRole="button" disabled={busy || !canContinue}
      accessibilityState={{ disabled: busy || !canContinue }} style={[styles.next, (busy || !canContinue) && styles.disabled]}
      onPress={() => {
        if (busy || !canContinue) return;
        if (customItems.some(s => s.length > 64)) { setError('Mỗi tên dụng cụ tối đa 64 ký tự.'); return; }
        const equipment = [...new Set([...selected, ...customItems.map(s => s.toUpperCase().replace(/[ -]/gu, '_'))])];
        onSubmit({ equipment: bodyweight ? [] : equipment, bodyweightOnly: bodyweight, allowBodyweight: true });
      }}><Text style={styles.nextText}>{busy ? 'Đang gửi…' : 'Tiếp tục'}</Text></Pressable>
  </View>;
}
const styles = StyleSheet.create({
  root: { gap: 10 }, options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: palette.primary, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 12 },
  selected: { backgroundColor: palette.brandSoft },
  input: { borderWidth: 1, borderColor: palette.border, borderRadius: 12, padding: 12, color: palette.textPrimary },
  next: { backgroundColor: palette.primary, borderRadius: 12, padding: 12, alignItems: 'center' },
  nextText: { color: palette.textOnPrimary }, disabled: { opacity: 0.45 },
});
