import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { colors, getSemanticColors } from '../tokens/colors';
import { radius } from '../tokens/radius';
import { spacing, layout, iconSize } from '../tokens/spacing';
import { typography } from '../tokens/typography';
import { AppIcon, AppIconName } from './AppIcon';
import { useWorkspacePresentation } from '../WorkspacePresentation';

type AppButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  icon?: AppIconName;
  accessibilityLabel?: string;
  accessibilityRole?: 'button';
  testID?: string;
  size?: 'medium' | 'large';
  accessibilityHint?: string;
  tone?: 'brand' | 'danger';
  style?: StyleProp<ViewStyle>;
  isDark?: boolean;
};

export function AppButton({ label, onPress, variant = 'primary', disabled = false, loading = false, icon, accessibilityLabel, testID, size = 'medium', accessibilityHint, tone = 'brand', style, isDark: darkOverride }: AppButtonProps) {
  const systemDark = useColorScheme() === 'dark';
  const isDark = darkOverride ?? systemDark;
  const theme = getSemanticColors(isDark);
  const [focused, setFocused] = useState(false);
  const workspace = useWorkspacePresentation();
  const unavailable = disabled || loading;
  const destructive = variant === 'danger' || tone === 'danger';
  const dangerForeground = isDark ? theme.dangerText : theme.dangerPressed;
  const filled = variant === 'primary' || variant === 'danger';
  const foreground = disabled
    ? (isDark ? theme.textSecondary : colors.neutral[700])
    : filled ? theme.textOnPrimary : destructive ? dangerForeground : theme.primary;

  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      aria-busy={loading} accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: unavailable, busy: loading }} disabled={unavailable}
      onPress={() => { if (!unavailable) return onPress(); }} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed }) => [styles.button, {
        minHeight: size === 'large' ? layout.largeButtonHeight : layout.buttonHeight,
        borderWidth: workspace ? 1 : 2,
        borderRadius: workspace ? radius.lg : radius.md,
        backgroundColor: disabled ? theme.surfaceSubtle
          : destructive && filled ? theme.dangerPressed
          : variant === 'primary' ? (pressed ? theme.primaryPressed : theme.primary)
          : pressed ? theme.surfaceSubtle : variant === 'secondary' ? theme.surface : 'transparent',
        borderColor: focused ? workspace ? theme.primary : theme.textPrimary : disabled ? theme.border
          : variant === 'secondary' ? (destructive ? dangerForeground : workspace ? theme.border : theme.borderStrong) : 'transparent',
        opacity: pressed && variant === 'danger' ? 0.85 : 1,
      }, style]}>
      {loading ? <ActivityIndicator color={foreground} /> : icon ? <AppIcon name={icon} color={foreground} size={iconSize.small} /> : null}
      <Text style={[styles.label, { color: foreground }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    maxWidth: '100%', minHeight: layout.buttonHeight, minWidth: layout.minimumTouchTarget, borderWidth: 2, borderRadius: radius.md,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
  },
  label: { ...typography.label, flexShrink: 1, textAlign: 'center' },
});
