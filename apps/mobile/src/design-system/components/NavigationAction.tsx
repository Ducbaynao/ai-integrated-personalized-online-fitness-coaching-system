import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { colors, getSemanticColors } from '../tokens/colors';
import { radius } from '../tokens/radius';
import { layout, spacing, iconSize } from '../tokens/spacing';
import { typography } from '../tokens/typography';
import { AppIcon, AppIconName } from './AppIcon';
import { useWorkspacePresentation } from '../WorkspacePresentation';

export function NavigationAction({ title, icon, onPress, testID, accessibilityLabel, description, tile = false, isDark, leading }: {
  title: string; icon: AppIconName; onPress: () => void; testID?: string; accessibilityLabel: string; description?: string; tile?: boolean; isDark?: boolean; leading?: React.ReactNode;
}) {
  const systemDark = useColorScheme() === 'dark';
  const theme = getSemanticColors(isDark ?? systemDark);
  const [focused, setFocused] = useState(false);
  const workspace = useWorkspacePresentation();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={() => onPress()}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed }) => [styles.action, tile && styles.tile, workspace && styles.workspaceAction, {
        backgroundColor: pressed ? theme.surfaceSubtle : theme.surface,
        borderColor: focused ? theme.primary : theme.border,
      }]}>
      {leading ?? <View style={[styles.icon, workspace && styles.workspaceIcon, { backgroundColor: theme.brandSoft }]}>
        <AppIcon name={icon} color={colors.brand[700]} size={workspace ? iconSize.small : iconSize.medium} />
      </View>}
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
  workspaceAction: { minHeight: layout.buttonHeight, borderRadius: radius.lg },
  workspaceIcon: { width: 32, height: 32, borderRadius: radius.full },
});
