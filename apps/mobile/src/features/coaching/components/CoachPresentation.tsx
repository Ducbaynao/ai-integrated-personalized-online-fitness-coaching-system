import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { MessengerAvatar } from '@/features/chat/MessengerUi';

export function CoachIdentity({ name, status, caption, coach = false, children }: {
  name: string; status: string; caption?: string; coach?: boolean; children?: React.ReactNode;
}) {
  return <View style={coachPresentation.identity}>
    <MessengerAvatar name={name} coach={coach} />
    <Text accessibilityRole="header" aria-level={1} style={coachPresentation.name}>{name}</Text>
    <View style={coachPresentation.badge}><Text style={coachPresentation.badgeText}>{status}</Text></View>
    {caption ? <Text style={coachPresentation.caption}>{caption}</Text> : null}
    {children}
  </View>;
}

export function CoachDisclosure({ title, testID, children }: { title: string; testID?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return <View style={coachPresentation.disclosure} testID={testID}>
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }}
      onPress={() => setOpen(value => !value)} style={({ pressed }) => [coachPresentation.disclosureButton, pressed && { backgroundColor: colors.brand[50] }]}>
      <Text style={coachPresentation.sectionTitle}>{title}</Text><AppIcon name={open ? 'up' : 'down'} size={20} color={colors.neutral[500]} />
    </Pressable>
    {open ? <View style={coachPresentation.disclosureBody}>{children}</View> : null}
  </View>;
}

export const coachPresentation = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral[50] },
  content: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, alignSelf: 'center', padding: layout.prototypeScreenPadding, paddingTop: spacing.sm, paddingBottom: spacing.xxl, gap: spacing.lg },
  identity: { backgroundColor: colors.brand[50], borderRadius: radius.xl, borderWidth: 1, borderColor: colors.neutral[200], padding: spacing.xl, alignItems: 'center', gap: spacing.md },
  name: { ...typography.h2, color: colors.neutral[900], textAlign: 'center' },
  badge: { borderRadius: radius.full, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, backgroundColor: colors.neutral[0] },
  badgeText: { ...typography.caption, color: colors.brand[700] },
  caption: { ...typography.bodySmall, color: colors.neutral[500] },
  body: { ...typography.bodySmall, color: colors.neutral[900] },
  title: { ...typography.h1, color: colors.neutral[900] },
  sectionTitle: { ...typography.label, color: colors.neutral[900] },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  disclosure: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral[200], backgroundColor: colors.neutral[0], overflow: 'hidden' },
  disclosureButton: { minHeight: layout.buttonHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, padding: spacing.lg },
  disclosureBody: { padding: spacing.lg, paddingTop: 0, gap: spacing.md },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg,
    minHeight: 72, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral[200], backgroundColor: colors.neutral[0] },
  listCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  setRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: 1, borderColor: colors.neutral[200] },
});
