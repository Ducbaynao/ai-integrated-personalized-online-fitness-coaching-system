import React, { useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { typography } from '@/design-system/tokens/typography';
import { participantInitials } from './chatParticipants';

/** Native and web share the prototype's purple wash. No web-only backgroundImage. */
export function MessengerBackground() {
  const id = useId().replace(/:/g, '');
  return <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill}>
    <Svg width="100%" height={290}>
      <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={colors.brand[500]} />
        <Stop offset="0.35" stopColor={colors.dashboard.gradientMid} />
        <Stop offset="0.72" stopColor={colors.dashboard.gradientEnd} />
        <Stop offset="1" stopColor={colors.neutral[50]} />
      </LinearGradient></Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  </View>;
}

export function MessengerAvatar({ name, coach = false, small = false }: { name: string; coach?: boolean; small?: boolean }) {
  return <View accessible={false} style={[inboxUi.avatarRing, small && inboxUi.smallAvatar, coach && inboxUi.coachRing]}>
    <View style={inboxUi.avatarFace}><Text style={inboxUi.initials}>{participantInitials(name)}</Text></View>
  </View>;
}

export const inboxUi = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral[50] },
  content: { flexGrow: 1, width: '100%', maxWidth: layout.prototypeContentMaxWidth, alignSelf: 'center' },
  head: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.lg, gap: spacing.lg },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { ...typography.h1, color: colors.neutral[0], flex: 1 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  icon: { minWidth: layout.minimumTouchTarget, minHeight: layout.minimumTouchTarget, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.neutral[0], borderRadius: radius.full, paddingHorizontal: spacing.lg },
  searchInput: { ...typography.bodySmall, flex: 1, minWidth: 0, minHeight: layout.buttonHeight, color: colors.neutral[900], paddingVertical: spacing.md },
  people: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.lg },
  peopleScroll: { flexGrow: 0, flexShrink: 0 },
  person: { width: layout.featureIconContainer, alignItems: 'center', gap: spacing.sm },
  personName: { ...typography.caption, color: colors.neutral[700], textAlign: 'center' },
  avatarRing: { width: 58, height: 58, borderRadius: radius.full, borderWidth: 3, borderColor: colors.neutral[50], padding: spacing.xxs },
  smallAvatar: { width: 44, height: 44 },
  coachRing: { borderTopColor: colors.coachRing.top, borderRightColor: colors.coachRing.right, borderBottomColor: colors.coachRing.bottom, borderLeftColor: colors.coachRing.left },
  avatarFace: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radius.full, backgroundColor: colors.brand[100] },
  initials: { ...typography.label, color: colors.brand[700] },
  list: { paddingHorizontal: spacing.md, gap: spacing.sm },
  row: { minHeight: 84, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderWidth: 1, borderColor: colors.brand[100], borderRadius: radius.lg, backgroundColor: colors.neutral[0] },
  rowCopy: { flex: 1, minWidth: 0, gap: spacing.xs },
  rowTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  name: { ...typography.label, color: colors.neutral[900], flexShrink: 1 },
  meta: { ...typography.caption, color: colors.neutral[500] },
  notice: { marginHorizontal: spacing.lg, marginTop: spacing.md },
  empty: { padding: spacing.xl, gap: spacing.md },
});
