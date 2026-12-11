import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';

const KNEE_OPTION = 'Đau gối nhẹ';

export function LimitationsChoices({ initial, busy, onSubmit }: {
  initial: Record<string, unknown>; busy: boolean;
  onSubmit: (selection: Record<string, unknown>) => void;
}) {
  const initialItems = Array.isArray(initial.limitations) ? initial.limitations.map(String) : [];
  const [knee, setKnee] = useState(initialItems.includes(KNEE_OPTION));
  const [custom, setCustom] = useState(initialItems.filter(item => item !== KNEE_OPTION).join('\n'));
  const [none, setNone] = useState(initial.noLimitations === true && initialItems.length === 0);
  const [error, setError] = useState('');
  const items = custom.split(/[;\n]/u).map(item => item.trim()).filter(Boolean);
  const canContinue = none || knee || items.length > 0;

  return <View style={styles.root} testID="range-limitations-choices">
    <View style={styles.options}>
      <Pressable testID="inline-chip-lim-none" accessibilityRole="checkbox"
        accessibilityState={{ checked: none, disabled: busy }} disabled={busy}
        style={[styles.chip, none && styles.selected]}
        onPress={() => {
          if (busy) return;
          setNone(value => !value); setKnee(false); setCustom(''); setError('');
        }}><Text style={styles.text}>{none ? '✓ ' : ''}Không có hạn chế</Text></Pressable>
      <Pressable testID="inline-chip-lim-knee" accessibilityRole="checkbox"
        accessibilityState={{ checked: knee, disabled: busy }} disabled={busy}
        style={[styles.chip, knee && styles.selected]}
        onPress={() => { if (!busy) { setKnee(value => !value); setNone(false); setError(''); } }}>
        <Text style={styles.text}>{knee ? '✓ ' : ''}{KNEE_OPTION}</Text>
      </Pressable>
    </View>
    <TextInput testID="range-limitations-custom" accessibilityLabel="Hạn chế vận động khác"
      placeholder="Mô tả hạn chế khác, mỗi hạn chế một dòng" placeholderTextColor={palette.textSecondary}
      value={custom} multiline maxLength={1000} editable={!busy} style={styles.input}
      onChangeText={value => { setCustom(value); if (value.trim()) setNone(false); setError(''); }} />
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    <Pressable testID="range-limitations-continue" accessibilityRole="button"
      disabled={busy || !canContinue} accessibilityState={{ disabled: busy || !canContinue }}
      style={[styles.next, (busy || !canContinue) && styles.disabled]}
      onPress={() => {
        if (busy || !canContinue) return;
        if (items.some(item => item.length > 64)) {
          setError('Mỗi hạn chế tối đa 64 ký tự. Bạn có thể tách thành nhiều dòng.'); return;
        }
        const limitations = [...new Map((knee ? [KNEE_OPTION, ...items] : items)
          .map(item => [item.toLocaleLowerCase('vi'), item])).values()];
        onSubmit({ limitations: none ? [] : limitations, noLimitations: none, requireGeneration: true });
      }}><Text style={styles.nextText}>{busy ? 'Đang gửi…' : 'Tiếp tục'}</Text></Pressable>
  </View>;
}

const styles = StyleSheet.create({
  root: { gap: 10 }, options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, borderWidth: 1, borderColor: palette.primary, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 12 },
  selected: { backgroundColor: palette.brandSoft }, text: { ...typography.bodySmall, color: palette.textPrimary },
  input: { ...typography.bodySmall, minHeight: 80, textAlignVertical: 'top', borderWidth: 1, borderColor: palette.border, borderRadius: 12, padding: 12, color: palette.textPrimary },
  next: { minHeight: 44, backgroundColor: palette.primary, borderRadius: 12, padding: 12, alignItems: 'center' },
  nextText: { ...typography.bodySmall, color: palette.textOnPrimary }, error: { ...typography.bodySmall, color: palette.dangerText },
  disabled: { opacity: 0.45 },
});
