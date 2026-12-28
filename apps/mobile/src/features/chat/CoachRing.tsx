import { View } from '@/design-system/surfaces';
import React, { memo, useId } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { colors } from '@/design-system/tokens/colors';

const ring = colors.coachRing;

// Project onto the radius 36 degrees clockwise from noon. On the stroke
// centerline a stop at cos(delta) is delta degrees away from the highlight.
export const CoachRing = memo(function CoachRing({ size }: { size: number }) {
  const id = 'coach' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const width = Math.max(1.5, size / 30);
  const center = size / 2;
  const r = center - width / 2;
  const angle = Math.PI / 5;
  return <View pointerEvents="none" accessible={false} testID="chat-coach-ring" style={StyleSheet.absoluteFill}>
    <Svg width={size} height={size}>
      <Defs>
        <LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={center} y1={center}
          x2={center + r * Math.sin(angle)} y2={center - r * Math.cos(angle)}>
          <Stop offset={0} stopColor={ring.blue} />
          <Stop offset={0.62} stopColor={ring.blue} />
          <Stop offset={0.77} stopColor={ring.sky} />
          <Stop offset={0.81} stopColor={ring.soft} />
          <Stop offset={0.93} stopColor={ring.mist} />
          <Stop offset={0.99} stopColor={ring.lavender} />
        </LinearGradient>
      </Defs>
      <Circle cx={center} cy={center} r={r} stroke={`url(#${id})`} strokeWidth={width} fill="none" />
    </Svg>
  </View>;
});
