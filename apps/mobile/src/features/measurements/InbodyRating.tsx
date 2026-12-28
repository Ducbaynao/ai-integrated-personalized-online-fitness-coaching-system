import { Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import React, { useLayoutEffect, useState } from 'react';
import { Animated, StyleSheet, useWindowDimensions } from 'react-native';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { move, useChatMotion } from '@/features/chat/MotionSurface';

export function InbodyRating({ options, stateKey, label, value, onChange, disabled = false }: {
  disabled?: boolean;
  options: string[][];
  stateKey: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const choices = options.filter(([code]) => code !== '');
  const selected = choices.findIndex(([code]) => code === value);
  const [width, setWidth] = useState(0);
  const [index] = useState(() => new Animated.Value(Math.max(0, selected)));
  const motion = useChatMotion();
  const { width: viewport } = useWindowDimensions();
  useLayoutEffect(() => {
    if (selected < 0 || !motion) index.setValue(Math.max(0, selected));
    else move(index, selected, 220);
    return () => index.stopAnimation();
  }, [index, selected, motion]);

  return (
    <View style={styles.track}>
      <View style={styles.buttons} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        {selected >= 0 && width > 0 && (
          <AnimatedView pointerEvents="none" style={[styles.slider, {
            width: width / choices.length, transform: [{ translateX: Animated.multiply(index, width / choices.length) }],
          }]} />
        )}
        {choices.map(([code, title], i) => (
          <Pressable key={code} testID={'inbody-' + stateKey + '-' + code}
            accessibilityRole="button" accessibilityLabel={label + ' · ' + title}
            disabled={disabled} aria-pressed={selected === i}
            accessibilityState={{ selected: selected === i }}
            style={({ pressed }) => [styles.button, pressed && styles.pressed,
              !width && selected === i && styles.active]}
            onPress={() => onChange(selected === i ? '' : code)}>
            <Text style={[styles.choice, viewport <= 360 && styles.small, selected === i && styles.chosen]}>
              {title}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { borderRadius: 14, padding: 4, backgroundColor: '#F5F4FB' },
  buttons: { flexDirection: 'row' },
  slider: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: 11,
    backgroundColor: palette.primary, boxShadow: '0 3px 8px #45209C2D' },
  button: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  active: { backgroundColor: palette.primary },
  pressed: { transform: [{ scale: 0.96 }] },
  choice: { ...typography.label, fontSize: 12.5, textAlign: 'center', color: '#605B76', letterSpacing: -0.2 },
  small: { fontSize: 11.5, letterSpacing: -0.35 },
  chosen: { color: '#FFFFFF', fontWeight: '600' },
});
