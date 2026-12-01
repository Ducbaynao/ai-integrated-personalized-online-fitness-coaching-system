import React, { useEffect, useRef, useState } from 'react';
import { GestureResponderEvent, Platform, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { bodyValueLabel } from './bodyMetricData';

/** Responder termination and a stationary hold both cancel the release write. */
export function MetricRuler({ label, value, min, max, vertical = false, disabled, isCurrent, onPreviewLock, onManual, onCommit }: {
  label: string; value: number | null; min: number; max: number; vertical?: boolean; disabled: boolean;
  isCurrent: () => boolean; onPreviewLock: (locked: boolean) => void; onManual: () => void; onCommit: (value: number) => void;
}) {
  const [preview, setPreview] = useState<{ value: number; owner: () => boolean } | null>(null);
  const gesture = useRef<{ x: number; y: number; start: number; changed: boolean; value: number; manual: boolean } | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = () => { if (hold.current) clearTimeout(hold.current); hold.current = null; };
  const cancel = () => { clearTimer(); gesture.current = null; setPreview(null); onPreviewLock(false); };
  useEffect(() => () => { if (hold.current) clearTimeout(hold.current); gesture.current = null; onPreviewLock(false); }, [onPreviewLock]);
  useEffect(() => { if (disabled) { if (hold.current) clearTimeout(hold.current); gesture.current = null; onPreviewLock(false); } }, [disabled, onPreviewLock]);
  const begin = (event: GestureResponderEvent) => {
    if (disabled || !isCurrent()) return;
    const start = value ?? Math.max(min, Math.min(max, vertical ? 170 : 70));
    gesture.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY, start, changed: false, value: start, manual: false };
    onPreviewLock(true);
    const captured = gesture.current;
    hold.current = setTimeout(() => { hold.current = null; if (gesture.current !== captured || captured.changed || !isCurrent()) return; captured.manual = true; setPreview(null); onPreviewLock(false); onManual(); }, 400);
  };
  const move = (event: GestureResponderEvent) => {
    const current = gesture.current;
    if (!current || current.manual || !isCurrent()) return;
    const dx = event.nativeEvent.pageX - current.x, dy = event.nativeEvent.pageY - current.y;
    if (!current.changed && Math.hypot(dx, dy) <= 8) return;
    if (!current.changed && Math.abs(vertical ? dy : dx) <= Math.abs(vertical ? dx : dy)) { cancel(); return; }
    clearTimer(); current.changed = true;
    current.value = Math.max(min, Math.min(max, Math.round((current.start - (vertical ? dy / 4 : dx / 16)) * 10) / 10));
    setPreview({ value: current.value, owner: isCurrent });
  };
  const release = () => {
    const current = gesture.current;
    cancel();
    if (current && !current.manual && current.changed && isCurrent() && (value === null || current.value !== value)) onCommit(current.value);
  };
  const shown = !disabled && preview?.owner === isCurrent ? preview.value : value;
  const centre = Math.round(shown ?? (vertical ? 170 : 70));
  return <View style={vertical ? styles.verticalContainer : styles.container}>
    <Text style={[styles.caption, vertical && styles.heightLabel]}>{label}</Text><Text accessibilityLiveRegion="polite" style={[styles.value, vertical && styles.heightValue]}>{bodyValueLabel(shown)}<Text style={[styles.caption, vertical && styles.heightLabel]}>{vertical ? '\ncm' : ' kg'}</Text></Text>
    <View testID={vertical ? 'height-ruler' : 'weight-ruler'} accessibilityRole="adjustable" accessibilityLabel={`${label}. Trượt để chọn; giữ để nhập chính xác.`} accessibilityValue={shown == null ? { min, max, text: 'Chưa có số đo' } : { min, max, now: shown ?? undefined }} accessibilityState={{ disabled }}
      onAccessibilityAction={event => { if (disabled || !isCurrent()) return; if (event.nativeEvent.actionName === 'activate') onManual(); }} accessibilityActions={[{ name: 'activate', label: 'Nhập chính xác' }]}
      onStartShouldSetResponder={() => !disabled && isCurrent()} onResponderGrant={begin} onResponderMove={move} onResponderRelease={release} onResponderTerminate={cancel} onResponderTerminationRequest={() => true}
      style={[vertical ? styles.vertical : styles.dial, Platform.OS === 'web' && webRulerStyle, disabled && { opacity: 0.5 }]}>
      <View pointerEvents="none" style={vertical ? styles.verticalMarks : styles.marks}>{Array.from({ length: 11 }, (_, i) => <View key={i} style={vertical ? styles.verticalMark : styles.mark}><View style={[styles.tick, vertical && { width: i % 2 ? 8 : 16, height: 1 }, !vertical && { height: i % 2 ? 12 : 22 }]} /><Text style={styles.number}>{centre + (vertical ? 5 - i : i - 5)}</Text></View>)}</View>
      <View pointerEvents="none" style={vertical ? styles.heightNeedle : styles.needle} />
    </View>
    {!vertical ? <Text style={styles.caption}>Trượt trái/phải · Giữ yên để nhập</Text> : null}
  </View>;
}
const styles = StyleSheet.create({ heightLabel: { fontSize: 10, lineHeight: 13 }, heightValue: { fontSize: 16, lineHeight: 20 }, container: { gap: 8, paddingVertical: 16 }, verticalContainer: { width: 46, alignItems: 'center', gap: 6 }, caption: { ...typography.caption, color: palette.textSecondary, textAlign: 'center' }, value: { ...typography.h3, color: palette.textPrimary, textAlign: 'center' }, dial: { height: 78, overflow: 'hidden', borderRadius: 16, backgroundColor: palette.brandSoft }, marks: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 12 }, mark: { alignItems: 'center', gap: 6 }, tick: { width: 1, backgroundColor: palette.borderStrong }, number: { ...typography.caption, fontSize: 9, color: palette.textSecondary }, needle: { width: 2, height: 40, backgroundColor: palette.primary, position: 'absolute', left: '50%', top: 0 }, vertical: { height: 305, width: 44, backgroundColor: palette.brandSoft, borderRadius: 12, overflow: 'hidden' }, verticalMarks: { flex: 1, justifyContent: 'space-around' }, verticalMark: { flexDirection: 'row', alignItems: 'center', gap: 4 }, heightNeedle: { position: 'absolute', top: '50%', left: 0, height: 2, width: 38, backgroundColor: palette.primary } });

const webRulerStyle: ViewStyle & { touchAction: 'none' } = { touchAction: 'none' };
