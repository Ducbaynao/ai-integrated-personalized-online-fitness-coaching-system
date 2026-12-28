import { useAppearance } from '@/design-system/appearance';
import { regions, neck, extremities } from './bodyGeometry';
import React, { useRef, useState } from 'react';
import { Platform } from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Path, Ellipse, G } from 'react-native-svg';

// Geometry from the owner-provided GymStar 3.10 body figure; implemented as native SVG.
const connectors = [
  ['CHEST_CIRCUMFERENCE', 'M145 118 117 105H6'],
  ['WAIST_CIRCUMFERENCE', 'M145 170 112 194H6'],
  ['FOREARM_CIRCUMFERENCE', 'M98 178 76 250H6'],
  ['THIGH_CIRCUMFERENCE', 'M148 280 112 300H6'],
  ['ARM_CIRCUMFERENCE', 'M226 123 244 110H334'],
  ['HIP_CIRCUMFERENCE', 'M194 211 234 230H334'],
  ['CALF_CIRCUMFERENCE', 'M195 363 234 382H334'],
] as const;

function BodyRegion({
  surface,
  code,
  d,
  highlighted,
  onPressChange,
  onSelect,
}: {
  code: string;
  d: string;
  surface: string;
  highlighted: boolean;
  onPressChange: (code: string | null) => void;
  onSelect: (code: string) => void;
}) {
  const {dark} = useAppearance();
  const origin = useRef<{ x: number; y: number } | null>(null);
  const cancel = () => {
    origin.current = null;
    onPressChange(null);
  };
  // SVG's Web adapter forwards native press handlers to DOM; track pointer movement so scroll never fires a tap.
  const webEvents = {
    onPointerDown: (event: React.PointerEvent<SVGPathElement>) => {
      if (!event.isPrimary || event.button !== 0) return;
      origin.current = { x: event.clientX, y: event.clientY };
      onPressChange(code);
    },
    onPointerMove: (event: React.PointerEvent<SVGPathElement>) => {
      if (origin.current && Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 8) {
        cancel();
      }
    },
    onPointerUp: () => {
      if (!origin.current) return;
      cancel();
      onSelect(code);
    },
    onPointerCancel: cancel,
    onPointerLeave: cancel,
  };
  const nativeEvents = {
    onPressIn: () => onPressChange(code),
    onPressOut: () => onPressChange(null),
    onPress: () => {
      onPressChange(null);
      onSelect(code);
    },
  };
  return (
    <Path
      d={d}
      fill={highlighted ? 'url(#' + surface + '-active)' : 'url(#' + surface + ')'}
      stroke={dark ? (highlighted ? '#C6FFF4' : '#262541') : (highlighted ? '#6247C8' : '#faf9fd')}
      strokeWidth={highlighted ? 2.4 : 2}
      strokeLinejoin="round"
      {...(Platform.OS === 'web' ? webEvents : nativeEvents)}
    />
  );
}

export function BodyFigure({
  onSelect,
  selectedCode = null,
}: {
  onSelect: (code: string) => void;
  selectedCode?: string | null;
}) {
  const {dark} = useAppearance();
  const [pressedCode, setPressedCode] = useState<string | null>(null);
  // Tabs can keep multiple figures mounted in the same Web document.
  const surface = 'body-surface-' + React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const activeCode = selectedCode ?? pressedCode;

  return (
    <Svg width="100%" height="100%" viewBox="0 0 340 470" accessibilityLabel="Mô hình cơ thể. Chạm một vùng để nhập số đo.">
      <Defs>
        <LinearGradient id={surface} x1="0%" y1="0%" x2="100%" y2={dark ? "28%" : "100%"}>
          <Stop offset={0} stopColor={dark ? '#9A91C9' : '#e6deee'} />
          <Stop offset={dark ? 0.32 : 0.55} stopColor={dark ? '#E9E7FF' : '#d2c6df'} />
          <Stop offset={1} stopColor={dark ? '#9588D0' : '#c6b7d5'} />
        </LinearGradient>
        <LinearGradient id={surface + '-active'} x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset={0} stopColor={dark ? '#ABFFED' : '#a78be6'} />
          <Stop offset={0.55} stopColor={dark ? '#55E3C0' : '#896bd6'} />
          <Stop offset={1} stopColor={dark ? '#169F91' : '#7253c4'} />
        </LinearGradient>
      </Defs>
      <Ellipse cx="170" cy="447" rx="46" ry="4" fill={dark ? "#9283D6" : "#dfd6e8"} opacity={0.35} />
      <G fill={'url(#' + surface + ')'} stroke={dark ? "#262541" : "#faf9fd"} strokeWidth={2} strokeLinejoin="round">
        <Ellipse cx="170" cy="43" rx="18" ry="24" />
        <Path d={neck} />
        {regions.map((region, index) => (
          <BodyRegion
            surface={surface}
            key={index}
            d={region.d}
            code={region.code}
            highlighted={activeCode === region.code}
            onPressChange={setPressedCode}
            onSelect={onSelect}
          />
        ))}
        <Path d={extremities} />
      </G>
      <Path
        fill="none"
        stroke={dark ? "#504A78" : "#b6a7cd"}
        strokeWidth={1}
        opacity={dark ? 0.8 : 0.5}
        d="M170 92v46m-31-29q15 12 27 3m35-3q-15 12-27 3m-4 41v30m-22-22h44m-42 14h40m-42 28 22 15 22-15m-47 42 5 56m45-56-5 56m-83-192 7 22m111-22-7 22"
      />
      {connectors.map(([code, path]) => (
        <Path key={code} d={path} fill="none" pointerEvents="none"
          stroke={dark ? (activeCode === code ? '#63E9CA' : '#8985B2') : (activeCode === code ? '#7055DB' : '#BEB0D1')}
          strokeWidth={activeCode === code ? (dark ? 2.4 : 2) : dark ? 1.5 : 1} />
      ))}
    </Svg>
  );
}
