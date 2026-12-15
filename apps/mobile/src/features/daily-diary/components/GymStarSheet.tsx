import React from 'react';
import { useWindowDimensions, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';

export function GymStarSheet({ scrollMemoryRef, title, onClose, headerAction, footer, children, maxWidth = 420, scrollEnabled = true, customBody = false }: {
  scrollMemoryRef?: React.MutableRefObject<number>;
  title: string; onClose: () => void; headerAction?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode; maxWidth?: number; scrollEnabled?: boolean; customBody?: boolean;
}) {
  const scroll = React.useRef<React.ElementRef<typeof ScrollView>>(null);
  const low = useWindowDimensions().height <= 540;
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
    <SafeAreaView style={[styles.overlay, low && {padding: 4}]}>
      <Pressable testID="gymstar-sheet-backdrop" accessibilityRole="button" accessibilityLabel="Đóng cửa sổ" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal aria-modal role="dialog" accessibilityLabel={title} style={[styles.sheet, { maxWidth }, low && {maxHeight:"100%", borderRadius:16}]}>
        <View style={[styles.head, low && {paddingVertical: 2}]}><Text numberOfLines={2} accessibilityRole="header" style={styles.title}>{title}</Text>
          {headerAction}
          <Pressable testID="gymstar-sheet-close" accessibilityRole="button" accessibilityLabel={`Đóng ${title}`} onPress={onClose} style={styles.close}>
            <AppIcon name="close" color={colors.neutral[700]} size={22} />
          </Pressable>
        </View>
        {customBody ? children : <ScrollView ref={scroll}
          onLayout={scrollMemoryRef ? () => scroll.current?.scrollTo({ y: scrollMemoryRef.current, animated: false }) : undefined}
          onScroll={scrollMemoryRef ? event => { scrollMemoryRef.current = event.nativeEvent.contentOffset.y; } : undefined}
          scrollEnabled={scrollEnabled} style={{flexShrink:1}} contentContainerStyle={[styles.body, low && {gap:8,paddingVertical:8}]} keyboardShouldPersistTaps="handled">{children}</ScrollView>}
        {footer}
      </View>
    </SafeAreaView>
    </KeyboardAvoidingView>
  </Modal>;
}
const styles = StyleSheet.create({
  keyboard: { flex: 1 },
  overlay: { flex: 1, backgroundColor: '#25203880', justifyContent: 'center', alignItems: 'center', padding: 12 },
  sheet: { width: '100%', maxWidth: 420, maxHeight: '90%', borderRadius: 26, overflow: 'hidden', backgroundColor: colors.neutral[0] },
  head: { flexWrap: 'wrap', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderColor: colors.neutral[200] },
  title: { ...typography.h2, color: colors.neutral[900], flex: 1 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.neutral[50], alignItems: 'center', justifyContent: 'center' },
  body: { padding: 12, gap: 16 },
});
