import { useMotion } from '@/design-system/feedback';
import { ActivityIndicator, Pressable, Text } from '@/design-system/surfaces';
import React, { useState } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { colors, getSemanticColors } from '../tokens/colors';
import { radius } from '../tokens/radius';
import { spacing, layout, iconSize } from '../tokens/spacing';
import { typography } from '../tokens/typography';
import { AppIcon, AppIconName } from './AppIcon';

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
  const motion = useMotion();
  const systemDark = useColorScheme() === 'dark';
  const isDark = darkOverride ?? systemDark;
  const theme = getSemanticColors(isDark);
  const [focused, setFocused] = useState(false);
  const unavailable = disabled || loading;
  const backOnly = icon === 'back' && variant === 'ghost' && label === 'Quay lại';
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
        backgroundColor: disabled ? theme.surfaceSubtle
          : destructive && filled ? theme.dangerPressed
          : variant === 'primary' ? (pressed ? theme.primaryPressed : theme.primary)
          : pressed ? theme.surfaceSubtle : variant === 'secondary' ? theme.surface : 'transparent',
        borderColor: focused ? theme.textPrimary : disabled ? theme.border
          : variant === 'secondary' ? (destructive ? dangerForeground : theme.borderStrong) : 'transparent',
        opacity: pressed && variant === 'danger' ? 0.85 : 1,
      }, motion && pressed && !unavailable && {transform:[{scale:0.98}]}, backOnly && {width:44,height:44,minHeight:44,paddingHorizontal:0,paddingVertical:0,alignSelf:'flex-start'}, style]}>
      {loading ? <ActivityIndicator color={foreground} /> : icon ? <AppIcon name={icon} color={foreground} size={backOnly ? iconSize.medium : iconSize.small} /> : null}
      {!backOnly ? <Text style={[styles.label, { color: foreground }]}>{label}</Text> : null}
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
