import { Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet } from 'react-native';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';

export function Choice({ id, label, selected, disabled, onPress }: {
  id: string;
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={id}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.option, selected && styles.selected, pressed && styles.pressed]}
    >
      <Text style={[styles.text, selected && styles.selectedText]}>{selected ? '✓ ' : ''}{label}</Text>
    </Pressable>
  );
}

export function OtherChoice({ id, disabled, onPress }: {
  id: string; disabled: boolean; onPress: () => void;
}) {
  return (
    <Pressable testID={id} disabled={disabled} onPress={onPress}
      accessibilityRole="button" style={styles.option}>
      <Text style={styles.text}>＋ Khác</Text>
    </Pressable>
  );
}

export function ChoiceFooter({ count, id, disabled, onPress }: {
  count: number; id: string; disabled: boolean; onPress: () => void;
}) {
  const locked = disabled || !count;
  return (
    <View style={styles.footer}>
      <Text accessibilityLiveRegion="polite" style={styles.count}>
        {count ? 'Đã chọn ' + count + ' mục' : 'Có thể chọn nhiều'}
      </Text>
      <Pressable testID={id} accessibilityRole="button" disabled={locked}
        accessibilityState={{ disabled: locked }}
        style={({ pressed }) => [styles.next, locked && styles.disabled, pressed && styles.pressed]}
        onPress={() => { if (!locked) onPress(); }}>
        <Text style={styles.nextText}>Tiếp tục</Text>
      </Pressable>
    </View>
  );
}

export const styles = StyleSheet.create({
  root: { gap: 12 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    justifyContent: 'center', minHeight: 44, maxWidth: '100%', borderWidth: 1,
    borderColor: palette.borderStrong, backgroundColor: palette.surface, borderRadius: 16,
    paddingHorizontal: 12, paddingVertical: 9,
  },
  selected: { backgroundColor: palette.brandSoft, borderColor: colors.brand[300] },
  text: { ...typography.bodySmall, color: palette.textPrimary },
  selectedText: { color: palette.primaryPressed, fontWeight: '600' },
  input: {
    ...typography.body, minHeight: 46, maxHeight: 120, paddingHorizontal: 12, paddingVertical: 10,
    borderColor: palette.borderStrong, borderWidth: 1, borderRadius: 14, color: palette.textPrimary,
  },
  footer: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  count: { ...typography.bodySmall, color: colors.neutral[700] },
  next: {
    minHeight: 44, backgroundColor: palette.primary, borderRadius: 22, paddingHorizontal: 20,
    paddingVertical: 10, justifyContent: 'center', alignItems: 'center',
  },
  nextText: { ...typography.label, color: palette.textOnPrimary },
  error: { ...typography.bodySmall, color: palette.dangerPressed },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
});
