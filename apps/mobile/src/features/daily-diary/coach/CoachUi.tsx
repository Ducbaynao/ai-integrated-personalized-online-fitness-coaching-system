import { useMotion } from '@/design-system/feedback';
import { Pressable, ScrollView, Text, View, AnimatedView } from '@/design-system/surfaces';
import { KeyboardSafeOverlay } from '@/design-system/components/ModalSurface';
import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { Animated, StyleSheet } from 'react-native';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';

export const coachPalette = palette;
export function CoachModal({ title, subtitle, onClose, busy = false, children, footer, testID }: { title: string; subtitle?: string; onClose: () => void; busy?: boolean; children: React.ReactNode; footer?: React.ReactNode; testID?: string }) {
  return <Modal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
    <KeyboardSafeOverlay style={coachStyles.backdrop}>
      <Pressable accessibilityRole="button" accessibilityLabel="Đóng cửa sổ" disabled={busy} style={StyleSheet.absoluteFill} onPress={onClose} />
      <View testID={testID} accessibilityViewIsModal style={coachStyles.modal}>
        <View style={coachStyles.modalHead}>
          <View style={{ flex: 1, gap: 4 }}>{subtitle ? <Text style={coachStyles.eyebrow}>{subtitle}</Text> : null}<Text accessibilityRole="header" style={coachStyles.h2}>{title}</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel={'Đóng ' + title} disabled={busy} onPress={onClose} style={coachStyles.iconButton}><AppIcon name="close" color={palette.textSecondary} /></Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={coachStyles.modalBody}>{children}</ScrollView>
        {footer ? <View style={coachStyles.footer}>{footer}</View> : null}
      </View>
    </KeyboardSafeOverlay>
  </Modal>;
}

export function CoachCalendar({ month, onMonth, dates, selected, onSelect }: { month: string; onMonth: (delta: number) => void; dates: readonly string[]; selected: string; onSelect: (day: string) => void }) {
  const [year, number] = month.split('-').map(Number);
  const leading = (new Date(year, number - 1, 1).getDay() + 6) % 7;
  const count = new Date(year, number, 0).getDate();
  return <View style={{ gap: 12 }}>
    <View style={coachStyles.row}><Text accessibilityRole="header" style={[coachStyles.label, { flex: 1 }]}>Tháng {number}, {year}</Text>{[-1, 1].map(delta => <Pressable key={delta} accessibilityRole="button" accessibilityLabel={delta < 0 ? 'Tháng trước' : 'Tháng sau'} style={coachStyles.iconButton} onPress={() => onMonth(delta)}><AppIcon name={delta < 0 ? 'back' : 'arrow'} color={palette.textPrimary} size={18} /></Pressable>)}</View>
    <View style={coachStyles.week}>{['T2','T3','T4','T5','T6','T7','CN'].map(day => <Text key={day} style={coachStyles.weekday}>{day}</Text>)}</View>
    <View style={coachStyles.week}>
      {Array.from({ length: leading }, (_, index) => <View key={'blank-' + index} style={coachStyles.dayCell} />)}
      {Array.from({ length: count }, (_, index) => {
        const day = month + '-' + String(index + 1).padStart(2, '0'); const planned = dates.includes(day);
        return <Pressable key={day} testID={'coach-proposal-day-' + day} accessibilityRole="button" accessibilityLabel={`Ngày ${index + 1} tháng ${number}${planned ? ', có đề xuất' : ', không có đề xuất'}`} accessibilityState={{ selected: day === selected }} hitSlop={2} style={coachStyles.dayCell} onPress={() => onSelect(day)}><View style={[coachStyles.dayFace, planned && coachStyles.planned, day === selected && coachStyles.selected]}><Text style={[coachStyles.dayNumber, planned && { color: palette.dangerText }]}>{index + 1}</Text></View></Pressable>;
      })}
    </View>
  </View>;
}

export function CoachSuccess({ title, message, onClose }: { title: string; message: string; onClose: () => void }) {
  const motion = useMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const closeRef = useRef(onClose); useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const animation = Animated.timing(progress, { toValue: 1, duration: motion ? 480 : 0, useNativeDriver: false }); animation.start();
    const timer = setTimeout(() => closeRef.current(), 2600);
    return () => { animation.stop(); clearTimeout(timer); };
  }, [progress, motion]);
  const quarter = (from: number, until: number) => progress.interpolate({ inputRange: [from, until], outputRange: [palette.aiSurface, palette.primary], extrapolate: 'clamp' });
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}><View style={coachStyles.backdrop}><View accessibilityViewIsModal testID="coach-success" style={coachStyles.success}>
    <AnimatedView style={[coachStyles.successRing, { borderTopColor: quarter(0, 0.25), borderRightColor: quarter(0.25, 0.5), borderBottomColor: quarter(0.5, 0.75), borderLeftColor: quarter(0.75, 1) }]}><AppIcon name="like" color={palette.primary} size={36} /></AnimatedView>
    <Text accessibilityRole="header" style={coachStyles.h2}>{title}</Text><Text accessibilityLiveRegion="polite" style={coachStyles.body}>{message}</Text>
  </View></View></Modal>;
}

export const coachStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.canvas }, content: { padding: layout.mobileScreenPadding, paddingTop: spacing.xl, gap: spacing.lg },
  eyebrow: { ...typography.caption, letterSpacing: 1.2, color: palette.textSecondary }, title: { ...typography.h1, fontSize: 30, color: palette.textPrimary }, h2: { ...typography.h3, color: palette.textPrimary }, label: { ...typography.label, color: palette.textPrimary }, body: { ...typography.bodySmall, color: palette.textSecondary }, error: { ...typography.bodySmall, color: palette.dangerText },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 }, card: { backgroundColor: palette.surface, borderColor: palette.border, borderWidth: 1, borderRadius: 18, padding: 18, gap: 12 },
  avatar: { width: 74, height: 74, borderRadius: 37, borderWidth: 4, borderColor: palette.surface, backgroundColor: palette.aiSurface, alignItems: 'center', justifyContent: 'center' }, initials: { ...typography.h2, color: palette.primary },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: palette.brandSoft },
  backdrop: { flex: 1, backgroundColor: 'rgba(30,25,43,0.48)', alignItems: 'center', justifyContent: 'center', padding: 12 }, modal: { width: '100%', maxWidth: 430, maxHeight: '92%', borderRadius: 22, backgroundColor: palette.surface, flexShrink: 1, overflow: 'hidden' },
  modalHead: { padding: 18, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderColor: palette.border }, modalBody: { padding: 16, gap: 16 }, footer: { borderTopWidth: 1, borderColor: palette.border, padding: 14, gap: 10 },
  week: { flexDirection: 'row', flexWrap: 'wrap' }, weekday: { ...typography.caption, width: '14.285714%', textAlign: 'center', color: palette.textSecondary }, dayCell: { width: '14.285714%', minHeight: 44, padding: 3 }, dayFace: { flex: 1, minHeight: 38, borderWidth: 1, borderColor: palette.border, borderRadius: 11, justifyContent: 'center', alignItems: 'center' }, dayNumber: { ...typography.bodySmall, color: palette.textPrimary }, planned: { backgroundColor: palette.dangerSurface, borderColor: palette.dangerSurface }, selected: { borderColor: palette.primary, borderWidth: 2 },
  badge: { ...typography.caption, color: palette.dangerText, backgroundColor: palette.dangerSurface, borderRadius: 6, padding: 5, alignSelf: 'flex-start' }, input: { ...typography.body, minHeight: 48, borderWidth: 1, borderColor: palette.border, borderRadius: 12, padding: 12, color: palette.textPrimary },
  success: { width: '100%', maxWidth: 360, backgroundColor: palette.surface, borderRadius: 22, padding: 24, alignItems: 'center', gap: 16 }, successRing: { width: 88, height: 88, borderRadius: 44, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
});
