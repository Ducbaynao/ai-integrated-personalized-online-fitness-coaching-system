import { Animated, Easing, Platform } from 'react-native';
import { useMotion } from '@/design-system/feedback';
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getAuthSessionBinding } from '@/services/apiClient';

let session = -1;
const played = new Set<string>();
/** Presentation only. Accessibility always receives final values, never these frames. */
export function useChartIntro(card: string, ready: boolean) {
  const motion = useMotion();
  const { authEpoch } = getAuthSessionBinding();
  const [opacity] = useState(() => new Animated.Value(1));
  useFocusEffect(useCallback(() => {
    if (session !== authEpoch) { session = authEpoch; played.clear(); }
    if (!ready || played.has(card)) return;
    played.add(card);
    if (!motion) return;
    opacity.setValue(0.25);
    const animation = Animated.timing(opacity, {
      toValue: 1,
      duration: 1500,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start();
    return () => {
      animation.stop();
      opacity.setValue(1);
    };
  }, [authEpoch, card, ready, motion, opacity]));
  return motion ? opacity : 1;
}
