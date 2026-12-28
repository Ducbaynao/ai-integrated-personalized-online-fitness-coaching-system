import { vibrationEnabled } from '@/design-system/feedback';
import { ActivityIndicator, Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import React, { useLayoutEffect, useState } from 'react';
import { Animated, PanResponder, StyleSheet, useWindowDimensions } from 'react-native';
import { selectionAsync } from 'expo-haptics';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { move } from '@/features/chat/MotionSurface';
import { useTabCommands } from '@/features/daily-diary/StudentTabShellContext';
import type { SavedInbodyTriggerProps } from './SavedInbodyExport';

const lockKey = 'inbody-slide';

interface SlideConfig {
  disabled: boolean;
  travel: number;
  request: () => void;
  acquire?: (key: string) => void;
  release?: (key: string) => void;
}

function createSlider(initial: SlideConfig) {
  const offset = new Animated.Value(0);
  let config = initial;
  let dragged = false;
  const reset = () => {
    config.release?.(lockKey);
    move(offset, 0, 200);
  };
  const pan = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
      Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy),
    onPanResponderGrant: () => {
      dragged = true;
      config.acquire?.(lockKey);
      offset.stopAnimation();
    },
    onPanResponderMove: (_, { dx }) => {
      if (!config.disabled) offset.setValue(Math.min(config.travel, Math.max(0, dx)));
    },
    onPanResponderRelease: (_, { dx }) => {
      reset();
      if (!config.disabled && dx >= config.travel * 0.8) {
        if (vibrationEnabled()) void selectionAsync().catch(() => {});
        config.request();
      }
    },
    onPanResponderTerminate: reset,
  });

  return {
    offset, pan,
    update(next: SlideConfig) { config = next; },
    begin() { dragged = false; },
    didDrag: () => dragged,
  };
}

export function InbodySlider({ enabled, disabled, busy, request, onOpen, empty }: SavedInbodyTriggerProps) {
  const { width } = useWindowDimensions();
  const compact = width <= 390;
  const travel = compact ? 90 : 100;
  const shell = useTabCommands();
  const release = shell?.releaseSwipeLock;
  const acquire = shell?.acquireSwipeLock;
  // Taking the pager lock re-renders the tab shell. Keep the same responder until release.
  const [slider] = useState(() => createSlider({ disabled, travel, request, acquire, release }));
  const { offset, pan } = slider;
  useLayoutEffect(() => {
    slider.update({ disabled, travel, request, acquire, release });
  });
  useLayoutEffect(() => {
    if (disabled) offset.setValue(0);
    return () => release?.(lockKey);
  }, [disabled, offset, release]);

  return (
    <View style={styles.wrap}>
      <View style={[styles.track, disabled && styles.locked]}>
        <AnimatedView style={{ opacity: offset.interpolate({
          inputRange: [0, travel * 0.55], outputRange: [1, 0], extrapolate: 'clamp',
        }) }}>
          <Pressable testID="inbody-slide-export" accessibilityRole="button" accessibilityLabel="Xuất PDF"
            accessibilityState={{ disabled, busy }} disabled={disabled} onPress={request}
            style={[styles.pdf, { width: travel }]}>
            {busy ? <ActivityIndicator size="small" color={palette.primary} /> :
              <AppIcon name={disabled ? 'plannerLock' : 'summary'} size={15}
                color={disabled ? palette.textSecondary : palette.primary} />}
            <Text style={[styles.pdfText, disabled && { color: palette.textSecondary }]}>Xuất PDF</Text>
          </Pressable>
        </AnimatedView>
        <AnimatedView {...pan.panHandlers} style={[styles.thumb, { width: compact ? 78 : 88, transform: [{ translateX: offset }] }]}>
          <Pressable testID="inbody-open-button" accessibilityRole="button" accessibilityLabel="InBody"
            accessibilityHint={disabled ? 'Chạm để nhập chỉ số.' : 'Chạm để nhập chỉ số. Gạt sang phải để xuất PDF.'}
            disabled={!enabled || busy}
            onPressIn={() => {
              slider.begin();
              acquire?.(lockKey);
            }}
            onPressOut={() => { if (!slider.didDrag()) release?.(lockKey); }}
            onPress={() => { if (!slider.didDrag()) onOpen?.(); }}
            style={[styles.handle, disabled && styles.idle]}>
            <Text style={[styles.name, disabled && { color: palette.primary }]}>InBody</Text>
            {!disabled && <AppIcon name="chevron" color="#FFFFFF" size={16} />}
          </Pressable>
        </AnimatedView>
      </View>
      {empty && <Text style={styles.hint}>Lưu chỉ số để xuất PDF</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 3 },
  track: { flexDirection: 'row-reverse', alignItems: 'center', backgroundColor: palette.brandSoft,
    padding: 3, borderRadius: 26 },
  locked: { backgroundColor: '#EEEDF4' },
  thumb: { zIndex: 1 },
  handle: { minHeight: 44, backgroundColor: palette.primary, borderRadius: 23, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 2, boxShadow: '0 3px 8px #5630B232' },
  idle: { backgroundColor: '#FFFFFF', boxShadow: '0 2px 5px #37206311' },
  name: { ...typography.label, fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  pdf: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  pdfText: { ...typography.label, fontSize: 12, color: palette.primary },
  hint: { ...typography.caption, fontSize: 11, color: palette.textSecondary },
});
