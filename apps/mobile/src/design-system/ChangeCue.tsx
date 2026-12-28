import React, { useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, type StyleProp, type ViewStyle } from 'react-native';
import { useMotion } from './feedback';
import { AnimatedView } from './surfaces';

type Props = React.PropsWithChildren<{
  value: string | number | boolean;
  kind?: 'day' | 'select' | 'update' | 'fade';
  style?: StyleProp<ViewStyle>;
  enter?: boolean;
  testID?: string;
}>;

// Keep child identity, focus and scroll position intact even when changes arrive in bursts.
export function ChangeCue({value, kind = 'update', style, enter, children, testID}: Props) {
  const motion = useMotion();
  const previous = useRef(enter ? undefined : value);
  const [p] = useState(() => new Animated.Value(1));
  const [x] = useState(() => new Animated.Value(0));
  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = value;
    if (!motion || value === last || (kind === 'select' && !value)) {
      p.setValue(1);
      x.setValue(0);
      return;
    }
    p.setValue(0);
    x.setValue(kind === 'day' && typeof value === 'string' && typeof last === 'string'
      ? (value > last ? 8 : -8) : 0);
    const config = {duration: kind === 'select' ? 150 : 185, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false};
    const animation = Animated.parallel([
      Animated.timing(p, {...config, toValue: 1}),
      Animated.timing(x, {...config, toValue: 0}),
    ]);
    animation.start();
    return () => animation.stop();
  }, [motion, value, kind, p, x]);
  return <AnimatedView testID={testID} style={[motion && {
    opacity: p.interpolate({inputRange: [0,1], outputRange: [kind === 'select' ? 0.8 : 0.55, 1]}),
    transform: [
      {translateX: x},
      {translateY: p.interpolate({inputRange: [0,1], outputRange: [kind === 'update' ? 4 : 0, 0]})},
      {scale: p.interpolate({inputRange: [0,1], outputRange: [kind === 'select' ? 0.94 : 1, 1]})},
    ],
  }, style]}>{children}</AnimatedView>;
}
