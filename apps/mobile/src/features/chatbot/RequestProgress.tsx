import { ChangeCue } from '@/design-system/ChangeCue';
import { useMotion } from '@/design-system/feedback';
import { Text, View, AnimatedView } from '@/design-system/surfaces';
import React, { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, type TextProps } from 'react-native';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';

// No server progress is inferred. Report elapsed waiting time on the device.
export function RequestProgress({ label, style }: { label: string; style?: TextProps['style'] }) {
  const [seconds, setSeconds] = useState(0);
  const [opacity] = useState(() => new Animated.Value(1));
  const motion = useMotion();
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 5000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    opacity.setValue(1);
    if (!motion) return;
    const driver = Platform.OS !== 'web';
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.25, duration: 600, useNativeDriver: driver, isInteraction: false }),
      Animated.timing(opacity, { toValue: 1, duration: 600, useNativeDriver: driver, isInteraction: false }),
    ]));
    pulse.start();
    return () => pulse.stop();
  }, [opacity, motion]);
  return (
    <View style={styles.row}>
      <AnimatedView style={[styles.dot, { opacity }]} />
      <ChangeCue kind="fade" value={seconds < 5 ? 0 : seconds < 20 ? 1 : 2} style={styles.status}><Text accessibilityLiveRegion="polite" style={[style, styles.status]} testID="request-progress">
        {seconds < 5 ? label : seconds < 20 ? `${label} · ${seconds} giây`
          : `Vẫn đang chờ kết quả (${seconds} giây). Bạn không cần gửi lại.`}
      </Text></ChangeCue>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: palette.primary },
  status: { flexShrink: 1, fontSize: 14, lineHeight: 21 },
});
