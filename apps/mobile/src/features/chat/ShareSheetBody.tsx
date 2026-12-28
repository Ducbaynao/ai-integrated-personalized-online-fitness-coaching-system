import { ScrollView, Text, View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet } from 'react-native';
import { colors } from '@/design-system/tokens/colors';

export function ShareSheetBody({ children, actions, error }: {
  children: React.ReactNode; actions?: React.ReactNode; error?: string;
}) {
  return <View style={styles.body}>
    <ScrollView testID="share-scroll" style={styles.body} contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      {children}
      {error && !actions ? <Text accessibilityRole="alert">{error}</Text> : null}
    </ScrollView>
    {actions ? <View testID="share-actions" style={styles.footer}>
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {actions}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  body: { flexShrink: 1, minHeight: 0 },
  content: { padding: 12, gap: 10 },
  footer: { flexShrink: 0, gap: 8, padding: 12, borderTopWidth: 1, borderColor: colors.neutral[200] },
});
