import { Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { radius } from '@/design-system/tokens/radius';
import { spacing, layout } from '@/design-system/tokens/spacing';

export function LibraryActions({ canShare, disabled, onClose, children }: {
  canShare: boolean; disabled: boolean; onClose: () => void; children?: React.ReactNode;
}) {
  if (!canShare && !children) return null;
  const shareColor = children ? palette.primaryPressed : palette.textOnPrimary;
  return <View testID="planner-library-actions" style={styles.bar}>
    {canShare && <Pressable testID="planner-library-share" accessibilityRole="button"
      accessibilityLabel="Chia sẻ qua Tin nhắn" accessibilityState={{ disabled }} disabled={disabled}
      onPress={() => {
        onClose();
        router.push('/(app)/(tabs)/messages' as never);
      }}
      style={({ pressed }) => [styles.share, !children && styles.onlyShare, (disabled || pressed) && styles.dim]}>
      <AppIcon name="plane" size={18} color={shareColor} />
      <Text style={[styles.label, { color: shareColor }]}>{children ? 'Chia sẻ' : 'Chia sẻ qua Tin nhắn'}</Text>
    </Pressable>}
    {children ? <View style={styles.primary}>{children}</View> : null}
  </View>;
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm, paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm, borderTopWidth: 1, borderColor: palette.border, backgroundColor: palette.canvas },
  share: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, maxWidth: '40%',
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md,
    minHeight: layout.buttonHeight, backgroundColor: palette.aiSurface },
  onlyShare: { flex: 1, maxWidth: '100%', backgroundColor: palette.primary },
  primary: { flex: 1, minWidth: 0, justifyContent: 'center' },
  dim: { opacity: 0.65 },
  label: { ...typography.label, flexShrink: 1, textAlign: 'center' },
});
