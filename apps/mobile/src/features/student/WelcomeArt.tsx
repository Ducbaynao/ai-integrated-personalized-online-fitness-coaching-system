import { AnimatedView } from '@/design-system/surfaces';
import React, { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

const driver = Platform.OS !== 'web';
const lime = '#E0FF89';

export function WelcomeBackground() {
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 400 205" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="gsSky" x1="0%" y1="70%" x2="100%" y2="15%">
          <Stop stopColor="#4324AE" /><Stop offset=".64" stopColor="#7049EF" /><Stop offset="1" stopColor="#A48AFF" />
        </LinearGradient>
      </Defs>
      <Rect width="400" height="205" fill="url(#gsSky)" />
      <G transform="rotate(-32 302 102)" fill="none" stroke="#FFFFFF">
        <Ellipse cx="302" cy="102" rx="176" ry="76" opacity=".24" />
        <Ellipse cx="302" cy="102" rx="192" ry="92" strokeWidth="32" opacity=".06" />
      </G>
    </Svg>
  );
}

function Plate({ x, height, width }: { x: number; height: number; width: number }) {
  return (
    <G x={x} y={60 - height / 2}>
      <Rect width={width} height={height} rx={width * .42} fill="url(#gsRim)" />
      <Ellipse cx={width * .64} cy={height / 2} rx={width * .36} ry={height / 2} fill="url(#gsFace)" />
    </G>
  );
}

function Dumbbell() {
  return (
    <G>
      <Defs>
        <LinearGradient id="gsRim" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop stopColor="#FFFFFF" /><Stop offset=".12" stopColor="#D5C7FF" />
          <Stop offset=".42" stopColor="#A593FF" /><Stop offset=".89" stopColor="#502EB7" />
          <Stop offset="1" stopColor="#957BFF" />
        </LinearGradient>
        <LinearGradient id="gsFace" x1="0%" y1="0%" x2="95%" y2="90%">
          <Stop stopColor="#FFFFFF" /><Stop offset=".42" stopColor="#D6CAFF" /><Stop offset="1" stopColor="#A989FF" />
        </LinearGradient>
        <LinearGradient id="gsBar" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop stopColor="#B5A6D6" /><Stop offset=".23" stopColor="#FFFFFF" />
          <Stop offset=".9" stopColor="#65529F" /><Stop offset="1" stopColor="#AC97F7" />
        </LinearGradient>
      </Defs>
      <Rect x="25" y="50" width="110" height="20" fill="url(#gsBar)" />
      {Array.from({ length: 11 }, (_, i) => <Rect key={i} x={65 + i * 4} y="50" width="1" height="20" fill="#594A95" opacity=".24" />)}
      <Plate x={10} height={63} width={34} />
      <Plate x={28} height={85} width={39} />
      <Plate x={100} height={85} width={39} />
      <Plate x={121} height={63} width={34} />
      <Rect x="140" y="46" width="19" height="28" fill="#A4D44A" rx="9" />
      <Ellipse cx="153" cy="60" rx="7" ry="14" fill={lime} />
    </G>
  );
}

export function WelcomeArt({ page, level, reduce }: { page: number; level: number; reduce: boolean }) {
  const [lift] = useState(() => new Animated.Value(0));
  const [angle] = useState(() => new Animated.Value(-31));
  const target = page === 2 ? -8 : page === 1 ? -14 : [-18, -32, -44][level] ?? -31;
  useEffect(() => {
    if (reduce) { lift.setValue(0); return; }
    const drift = (toValue: number) => Animated.timing(lift, {
      toValue, duration: 2100, easing: Easing.inOut(Easing.sin), useNativeDriver: driver, isInteraction: false,
    });
    const loop = Animated.loop(Animated.sequence([drift(-5), drift(4)]));
    loop.start();
    return () => loop.stop();
  }, [lift, reduce]);
  useEffect(() => {
    if (reduce) { angle.setValue(target); return; }
    const turn = Animated.spring(angle, { toValue: target, friction: 6, useNativeDriver: driver });
    turn.start();
    return () => turn.stop();
  }, [angle, target, reduce]);
  return (
    <AnimatedView pointerEvents="none" style={{ position: 'absolute', right: '3%', top: 52, width: '43%', height: 120, transform: [
      { translateY: lift }, { rotate: angle.interpolate({ inputRange: [-90, 90], outputRange: ['-90deg', '90deg'] }) },
    ] }}>
      <Svg width="100%" height="100%" viewBox="0 0 170 120">
        <Path fill={lime} d="M52 1 Q53 12 62 13 Q53 14 52 25 Q51 14 42 13 Q51 12 52 1 M123 99 Q124 107 131 108 Q124 109 123 117 Q122 109 115 108 Q122 107 123 99" />
        {page === 0 ? <Dumbbell /> : page === 1 ? (
          <G>
            <Rect x="31" y="26" width="108" height="79" rx="17" fill="#9979F9" />
            <Rect x="34" y="21" width="108" height="79" rx="17" fill="#EEE8FF" />
            <Circle cx="67" cy="52" r="11" fill="#7955DF" />
            <Path d="M49 81 Q51 66 67 66 Q83 66 85 81 M96 50 H125 M96 64 H115" fill="none" stroke="#7955DF" strokeWidth="6" strokeLinecap="round" />
          </G>
        ) : (
          <G>
            <Circle cx="82" cy="65" r="47" fill="#A1C959" />
            <Circle cx="85" cy="60" r="47" fill={lime} />
            <Path d="M64 60 L79 75 L107 46" stroke="#482F9D" strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </G>
        )}
      </Svg>
    </AnimatedView>
  );
}

const symbols = {
  BEGINNER: 'M12 21v-6C12 10 9 8 3 8c0 5 3 8 9 8 M12 13C12 6 15 3 21 3c0 6-3 9-9 9',
  INTERMEDIATE: 'M14 2 3 14h8l-1 8 11-13h-8z',
  ADVANCED: 'M12 22C2 22 2 12 7 8c0 3 2 4 2 4 4-4 2-10 2-10 13 8 12 20 1 20z M10 21q-2-3 3-7 4 6 0 7',
  check: 'M5 12l5 5L20 7', next: 'M3 12h18m-7-7 7 7-7 7', back: 'M21 12H3m7-7-7 7 7 7',
};
export function WelcomeIcon({ name, color }: { name: keyof typeof symbols; color: string }) {
  return <Svg width={20} height={20} viewBox="0 0 24 24"><Path d={symbols[name]} fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></Svg>;
}
