import { Pressable, Text, View } from '@/design-system/surfaces';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { colors, getSemanticColors } from '../tokens/colors';
import { radius } from '../tokens/radius';
import { layout, spacing, iconSize } from '../tokens/spacing';
import { typography } from '../tokens/typography';
import { AppIcon, AppIconName } from './AppIcon';

export function NavigationAction({ title, icon, onPress, testID, accessibilityLabel, description, grouped = false, tile = false, primary, isDark }: {
  title: string; icon: AppIconName; onPress: () => void; testID?: string; accessibilityLabel: string; description?: string; grouped?: boolean; tile?: boolean; primary?: boolean; isDark?: boolean;
}) {
  const systemDark = useColorScheme() === 'dark';
  const theme = getSemanticColors(isDark ?? systemDark);
  const [focused, setFocused] = useState(false);
  if (primary) return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}
      style={({pressed}) => ({minHeight: 48, borderRadius: 14, flexDirection: 'row', gap: 8, alignItems: 'center',
        justifyContent: 'center', backgroundColor: theme.primary, opacity: pressed ? 0.8 : 1})}>
      <AppIcon name={icon} color={colors.neutral[0]} />
      <Text style={[styles.title, { color: colors.neutral[0] }]}>{title}</Text>
    </Pressable>
  );
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={() => onPress()}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed }) => [styles.action, grouped && {borderWidth: 0, borderRadius: 0, paddingVertical: 6}, tile && styles.tile, {
        backgroundColor: pressed ? theme.surfaceSubtle : theme.surface,
        borderColor: focused ? theme.primary : theme.border,
      }]}>
      <View style={[styles.icon, grouped && {width: 34, height: 34}, { backgroundColor: theme.brandSoft }]}>
        <AppIcon name={icon} color={colors.brand[700]} />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.title, { color: theme.textPrimary }]}>{title}</Text>
        {description ? <Text style={[styles.description, { color: theme.textPrimary }]}>{description}</Text> : null}
      </View>
      {!tile && <AppIcon name="chevron" color={theme.textSecondary} size={iconSize.small} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  action: {
    minHeight: layout.minimumTouchTarget, borderRadius: radius.lg, borderWidth: 1,
    padding: spacing.md, gap: spacing.md, flexDirection: 'row', alignItems: 'center',
  },
  tile: { flexDirection: 'column', alignItems: 'flex-start', flexGrow: 1, flexBasis: '45%', minWidth: 0 },
  icon: { width: layout.minimumTouchTarget, height: layout.minimumTouchTarget, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  copy: { maxWidth: '100%', flexShrink: 1, flexGrow: 1, minWidth: 0, gap: spacing.xs },
  title: { ...typography.label },
  description: typography.bodySmall,
});
