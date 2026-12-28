import { SafeAreaView, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import {Reveal} from '@/features/chat/MotionSurface';
import {s as ui,usePlannerMotion} from './PlannerUi';
import {useProposalOverlay} from '@/features/chat/ModalChat';
import React from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { useWindowDimensions, Platform, StyleSheet } from 'react-native';

import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';

export function GymStarSheet({ chatMotion, bottom, anchorTop, swipeDown, bodyRef, scrollMemoryRef, title, onClose, onOpenProposal, headerAction, footer, children, maxWidth = 420, scrollEnabled = true, customBody = false }: {
  onOpenProposal?:()=>void;
  chatMotion?:boolean; bottom?:boolean; anchorTop?:boolean; swipeDown?:boolean; bodyRef?:React.RefObject<React.ComponentRef<typeof ScrollView>|null>;
  scrollMemoryRef?: React.MutableRefObject<number>;
  title: string; onClose: () => void; headerAction?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode; maxWidth?: number; scrollEnabled?: boolean; customBody?: boolean;
}) {
  const inner = React.useRef<React.ElementRef<typeof ScrollView>>(null);
  const scroll=bodyRef??inner;
  const start=React.useRef<number|null>(null);
  const motion=usePlannerMotion(!!bottom);
  const { height } = useWindowDimensions();
  const low = height <= 540;
  // Keep the day controls in place even when the selected workout changes height.
  const anchored = anchorTop && !bottom;
  const banner = useProposalOverlay(onOpenProposal);
  const Surface=chatMotion?Reveal:View;
  return <Modal visible transparent animationType={chatMotion?'none':bottom?(motion?'slide':'none'):'fade'} onRequestClose={onClose}>
    <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
    <SafeAreaView style={[styles.overlay,low && {padding:4},
      anchored && {justifyContent:'flex-start', paddingTop: low ? 4 : Math.max(12, (height - 720) / 2)},
      bottom && {justifyContent:'flex-end',padding:0}]}>
      <Pressable testID="gymstar-sheet-backdrop" accessibilityRole="button" accessibilityLabel="Đóng cửa sổ" onPress={onClose} style={StyleSheet.absoluteFill} />
      <Surface {...(chatMotion?{duration:250,y:42}:{})} accessibilityViewIsModal aria-modal role="dialog" accessibilityLabel={title} style={[styles.sheet, { maxWidth }, anchored && {maxHeight:"100%"}, low && {maxHeight:"100%", borderRadius:16},bottom && [ui.sheet,{borderBottomLeftRadius:0,borderBottomRightRadius:0}]]}>
        {bottom && <View style={ui.handle}/>}
        <View style={[bottom?ui.head:styles.head, low && {paddingVertical: 2}]}
          onTouchStart={swipeDown?e=>{start.current=(e.nativeEvent.touches?.[0]??e.nativeEvent).pageY;}:undefined}
          onTouchEnd={swipeDown?e=>{
            const y=start.current;
            start.current=null;
            if(y!=null && (e.nativeEvent.changedTouches?.[0]??e.nativeEvent).pageY-y>62)onClose();
          }:undefined}><Text numberOfLines={2} accessibilityRole="header" style={bottom?ui.headTitle:styles.title}>{title}</Text>
          {headerAction}
          <Pressable testID="gymstar-sheet-close" accessibilityRole="button" accessibilityLabel={`Đóng ${title}`} onPress={onClose} style={bottom?ui.icon:styles.close}>
            <AppIcon name="close" color={colors.neutral[700]} size={22} />
          </Pressable>
        </View>
        {customBody ? children : <ScrollView ref={scroll}
          onLayout={scrollMemoryRef ? () => scroll.current?.scrollTo({ y: scrollMemoryRef.current, animated: false }) : undefined}
          onScroll={scrollMemoryRef ? event => { scrollMemoryRef.current = event.nativeEvent.contentOffset.y; } : undefined}
          scrollEnabled={scrollEnabled} style={{flexShrink:1}} contentContainerStyle={[styles.body, low && {gap:8,paddingVertical:8}]} keyboardShouldPersistTaps="handled">{children}</ScrollView>}
        {footer}
      </Surface>
    </SafeAreaView>
    {banner}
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
