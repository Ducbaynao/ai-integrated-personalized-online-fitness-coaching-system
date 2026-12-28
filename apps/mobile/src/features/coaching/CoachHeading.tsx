import { Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';

import { useRouter } from 'expo-router';
import { AppIcon } from '@/design-system/components/AppIcon';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { screenBack } from '@/features/shared/screenBack';

export const coachFrame = { width: '100%', maxWidth: 600, alignSelf: 'center' } as const;

export function CoachHeading({ title, name, action, back = '/coaching' }: { title: string; name?: string; action?: React.ReactNode; back?: string }) {
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  return <View>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => screenBack(router, back as never)}
        style={{ width: 44, height: 44, justifyContent: 'center' }}>
        <AppIcon name="back" color={theme.primary} />
      </Pressable>
      <Text accessibilityRole="header" style={[typography.h2, { flex: 1, color: theme.textPrimary }]}>{title}</Text>
      {action}
    </View>
    {name ? <Text style={[typography.body, { color: theme.textSecondary, marginVertical: 6 }]}>{name}</Text> : null}
  </View>;
}
