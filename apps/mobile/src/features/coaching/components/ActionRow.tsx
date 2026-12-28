import { Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet } from 'react-native';
import { AppIcon } from '@/design-system/components/AppIcon';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { useColorScheme } from '@/hooks/use-color-scheme';

export function ActionRow({ icon, label, accessibilityLabel, detail, onPress, testID, disabled, divider }: {
  icon: React.ComponentProps<typeof AppIcon>['name'];
  label: string; accessibilityLabel?: string; detail?: string; onPress: () => void;
  testID?: string; disabled?: boolean; divider?: boolean;
}) {
  const theme = getSemanticColors(useColorScheme() === 'dark');
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} testID={testID} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [styles.row, {
      opacity: disabled ? 0.45 : pressed ? 0.65 : 1, borderColor: theme.border,
      borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
    }]}>
    <AppIcon name={icon} color={theme.primary} size={22} />
    <View style={styles.caption}>
      <Text style={[typography.label, { color: theme.textPrimary }]}>{label}</Text>
      {detail ? <Text style={[typography.bodySmall, { color: theme.textSecondary }]}>{detail}</Text> : null}
    </View>
    <AppIcon name="chevron" color={theme.textSecondary} size={18} />
  </Pressable>;
}

const styles = StyleSheet.create({
  row: { minHeight: 52, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
  caption: { flex: 1, minWidth: 0, gap: 3 },
});
