import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GestureResponderEvent, Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { bodyValueLabel } from './bodyMetricData';
const dial = colors.weightDial;

/** Responder termination and a stationary hold both cancel the release write. */
export function MetricRuler({ label, value, pendingValue, min, max, vertical = false, disabled, isCurrent, onPreviewLock, onManual, onCommit }: {
  label: string; value: number | null; min: number; max: number; vertical?: boolean; disabled: boolean;
  pendingValue?: number;
  isCurrent: () => boolean; onPreviewLock: (locked: boolean) => void; onManual: () => void; onCommit: (value: number) => void;
}) {
  const owner = useMemo(() => ({ value, disabled, isCurrent }), [value, disabled, isCurrent]);
  const [preview, setPreview] = useState<{ value: number; owner: object } | null>(null);
  const gesture = useRef<{ owner: object; x: number; y: number; start: number; changed: boolean; value: number; manual: boolean } | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = () => { if (hold.current) clearTimeout(hold.current); hold.current = null; };
  const cancel = () => { clearTimer(); gesture.current = null; setPreview(null); onPreviewLock(false); };
  useLayoutEffect(() => () => { if (hold.current) clearTimeout(hold.current); gesture.current = null; onPreviewLock(false); }, [owner, onPreviewLock]);
  const begin = (event: GestureResponderEvent) => {
    if (disabled || !isCurrent()) return;
    const start = value ?? Math.max(min, Math.min(max, vertical ? 170 : 70));
    if (!Number.isFinite(event.nativeEvent.pageX) || !Number.isFinite(event.nativeEvent.pageY)) return;
    gesture.current = { owner, x: event.nativeEvent.pageX, y: event.nativeEvent.pageY, start, changed: false, value: start, manual: false };
    onPreviewLock(true);
    const captured = gesture.current;
    hold.current = setTimeout(() => { hold.current = null; if (gesture.current !== captured || captured.changed || !isCurrent()) return; captured.manual = true; setPreview(null); onPreviewLock(false); onManual(); }, 400);
  };
  const move = (event: GestureResponderEvent) => {
    const current = gesture.current;
    if (!current || current.owner !== owner || current.manual || !isCurrent()) return;
    const dx = event.nativeEvent.pageX - current.x, dy = event.nativeEvent.pageY - current.y;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) { cancel(); return; }
    if (!current.changed && Math.hypot(dx, dy) <= 8) return;
    if (!current.changed && Math.abs(vertical ? dy : dx) <= Math.abs(vertical ? dx : dy)) { cancel(); return; }
    clearTimer(); current.changed = true;
    current.value = Math.max(min, Math.min(max, Math.round((current.start - (vertical ? dy / 4 : dx / 16)) * 10) / 10));
    setPreview({ value: current.value, owner });
  };
  const release = () => {
    const current = gesture.current;
    if (current?.owner !== owner) return;
    cancel();
    if (current && !current.manual && current.changed && isCurrent() && (value === null || current.value !== value)) onCommit(current.value);
  };
  const shown = pendingValue ?? (!disabled && preview?.owner === owner ? preview.value : value);
  const valueText = shown == null ? 'Chưa có số đo' : `${bodyValueLabel(shown)} ${vertical ? 'cm' : 'kg'}`;
  const centre = Math.round(shown ?? (vertical ? 170 : 70));
  const selected = shown ?? 70;
  const ticks = Array.from({ length: 55 }, (_, index) => (Math.floor(selected * 2) - 27 + index) / 2).filter(kg => kg >= min && kg <= max);
  return <View style={vertical ? styles.verticalContainer : styles.container}>
    <View style={!vertical && styles.readout}><Text style={[styles.caption, vertical && styles.heightLabel]}>{label}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Nhập chính xác ${label}`} disabled={disabled} onPress={() => { if (!disabled && isCurrent()) onManual(); }} style={styles.readoutButton}><Text accessibilityLiveRegion="polite" style={[styles.value, vertical && styles.heightValue]}>{bodyValueLabel(shown)}<Text style={[styles.caption, vertical && styles.heightLabel]}>{vertical ? '\ncm' : ' kg'}</Text></Text></Pressable></View>
    <View testID={vertical ? 'height-ruler' : 'weight-ruler'} accessibilityRole={Platform.OS === 'web' && shown == null ? 'text' : 'adjustable'}
      {...(Platform.OS === 'web' && shown != null ? { 'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': shown, 'aria-valuetext': valueText,
        tabIndex: disabled ? -1 : 0,
        onKeyDown: ((event) => {
          if (disabled || !isCurrent()) return;
          const key = event.nativeEvent.key;
          if (key === 'Enter') { event.preventDefault(); onManual(); return; }
          const step = ['ArrowUp', 'ArrowRight'].includes(key) ? 0.1 : ['ArrowDown', 'ArrowLeft'].includes(key) ? -0.1 : 0;
          if (step && shown != null) { event.preventDefault(); onCommit(Math.max(min, Math.min(max, Math.round((shown + step) * 10) / 10))); }
        }) as NonNullable<React.ComponentProps<typeof View>['onKeyDown']> } : {})} accessibilityLabel={`${label} · ${valueText}. Trượt để chọn; giữ để nhập chính xác.`} accessibilityValue={Platform.OS === 'web' ? undefined : shown == null ? { text: valueText } : { min, max, now: shown, text: valueText }} accessibilityState={{ disabled }}
      onAccessibilityAction={event => { if (disabled || !isCurrent()) return; if (event.nativeEvent.actionName === 'activate') onManual(); }} accessibilityActions={[{ name: 'activate', label: 'Nhập chính xác' }]}
      onStartShouldSetResponder={() => !disabled && isCurrent()} onResponderGrant={begin} onResponderMove={move} onResponderRelease={release} onResponderTerminate={cancel} onResponderTerminationRequest={() => true}
      style={[vertical ? styles.vertical : styles.dial, Platform.OS === 'web' && webRulerStyle, disabled && { opacity: 0.5 }]}>
      {!vertical ? <Svg pointerEvents="none" width="100%" height="100%" style={StyleSheet.absoluteFill}><Defs><LinearGradient id="weight-background" x1="0" y1="0" x2="0" y2="1"><Stop stopColor={dial.top} /><Stop offset={0.18} stopColor={dial.highlight} /><Stop offset={1} stopColor={dial.base} /></LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#weight-background)" /></Svg> : null}
      <View pointerEvents="none" style={vertical ? styles.verticalMarks : StyleSheet.absoluteFill}>{vertical ? Array.from({ length: 11 }, (_, i) => <View key={i} style={styles.verticalMark}><View style={[styles.tick, { width: i % 2 ? 8 : 16, height: 1 }]} /><Text style={styles.number}>{centre + 5 - i}</Text></View>) : ticks.map(kg => <View key={kg} testID={`weight-tick-${kg}`} style={[styles.weightTick, { transform: [{ translateX: (kg - selected) * 16 - 0.5 }], height: kg % 5 === 0 ? 24 : kg % 1 === 0 ? 17 : 11, backgroundColor: kg % 5 === 0 ? dial.major : dial.tick }]}>{kg % 5 === 0 ? <Text style={styles.weightNumber}>{kg}</Text> : null}</View>)}</View>
      {!vertical ? <Svg pointerEvents="none" width="100%" height="100%" style={StyleSheet.absoluteFill}><Defs><LinearGradient id="weight-fade"><Stop stopColor={dial.base} stopOpacity={0.86} /><Stop offset={0.2} stopColor={dial.base} stopOpacity={0} /><Stop offset={0.8} stopColor={dial.base} stopOpacity={0} /><Stop offset={1} stopColor={dial.base} stopOpacity={0.86} /></LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#weight-fade)" /></Svg> : null}
      <View pointerEvents="none" style={vertical ? styles.heightNeedle : styles.needle} />
      {!vertical ? <View pointerEvents="none" style={styles.needleTip} /> : null}
    </View>
    {!vertical ? <Text style={styles.caption}>Trượt trái/phải · Giữ yên để nhập</Text> : null}
  </View>;
}
const styles = StyleSheet.create({ heightLabel: { fontSize: 10, lineHeight: 13 }, heightValue: { fontSize: 16, lineHeight: 20 }, container: { gap: 7, paddingVertical: 12 }, verticalContainer: { width: 46, alignItems: 'center', gap: 6 }, caption: { ...typography.caption, color: palette.textSecondary, textAlign: 'center' }, value: { ...typography.h3, color: palette.textPrimary, textAlign: 'center' }, readout: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, readoutButton: { minHeight: 44, minWidth: 44, justifyContent: 'center' }, dial: { height: 70, overflow: 'hidden', borderRadius: 14, borderWidth: 1, borderColor: dial.border, backgroundColor: dial.base }, weightTick: { position: 'absolute', left: '50%', top: 10, width: 1 }, weightNumber: { ...typography.caption, position: 'absolute', top: 28, left: -23.5, width: 48, textAlign: 'center', fontSize: 11, color: dial.number }, needleTip: { position: 'absolute', left: '50%', marginLeft: -5, top: 4, borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 7, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: dial.needleTip }, marks: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 12 }, mark: { alignItems: 'center', gap: 6 }, tick: { width: 1, backgroundColor: palette.borderStrong }, number: { ...typography.caption, fontSize: 9, color: palette.textSecondary }, needle: { width: 2, backgroundColor: dial.needle, position: 'absolute', left: '50%', marginLeft: -1, top: 4, bottom: 34 }, vertical: { height: 305, width: 44, backgroundColor: palette.brandSoft, borderRadius: 12, overflow: 'hidden' }, verticalMarks: { flex: 1, justifyContent: 'space-around' }, verticalMark: { flexDirection: 'row', alignItems: 'center', gap: 4 }, heightNeedle: { position: 'absolute', top: '50%', left: 0, height: 2, width: 38, backgroundColor: palette.primary } });

const webRulerStyle: ViewStyle & { touchAction: 'none' } = { touchAction: 'none' };
