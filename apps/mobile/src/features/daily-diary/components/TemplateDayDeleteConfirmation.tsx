import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton } from '@/design-system/components/AppButton';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';

export function TemplateDayDeleteConfirmation({ day, dayLabel, onCancel, onConfirm }: {
  day: number; dayLabel?: string; onCancel: () => void; onConfirm: () => void;
}) {
  const displayDay = dayLabel ?? `ngày ${day}`;
  return (
    <View style={styles.overlay}>
      <Pressable testID="template-clear-day-backdrop" accessibilityRole="button"
        accessibilityLabel="Hủy xóa toàn bộ kế hoạch" onPress={onCancel} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={styles.safeWrap} pointerEvents="box-none">
        <View testID="template-clear-day-confirm" accessibilityViewIsModal aria-modal role="dialog" style={styles.card}>
          <Text accessibilityRole="header" style={styles.title}>{`Xóa toàn bộ kế hoạch ${displayDay}?`}</Text>
          <View style={styles.row}>
            <AppButton testID="cancel-clear-day" label="Giữ lại" variant="secondary" onPress={onCancel} style={styles.flexBtn} />
            <Pressable testID="confirm-clear-day" accessibilityRole="button" accessibilityLabel="Xóa" onPress={onConfirm} style={styles.dangerButton}>
              <Text style={styles.dangerText}>Xóa</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#25203880', justifyContent: 'center', alignItems: 'center' },
  safeWrap: { flex: 1, width: '100%', justifyContent: 'center', alignItems: 'center', padding: 12 },
  card: { width: '100%', maxWidth: 360, padding: spacing.lg, gap: spacing.md, borderRadius: radius.xl,
    backgroundColor: palette.surface, borderWidth: 1, borderColor: colors.neutral[200] },
  title: { ...typography.label, color: palette.textPrimary },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  flexBtn: { flex: 1 },
  dangerButton: { flex: 1, minHeight: 48, paddingHorizontal: spacing.md, borderRadius: radius.lg,
    backgroundColor: palette.dangerText, alignItems: 'center', justifyContent: 'center' },
  dangerText: { ...typography.label, color: palette.textOnPrimary },
});
