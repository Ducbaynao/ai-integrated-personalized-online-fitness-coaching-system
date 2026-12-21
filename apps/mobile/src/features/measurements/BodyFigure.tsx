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

const regions = [
  {
    code: 'CHEST_CIRCUMFERENCE',
    d: 'M153 85 133 91Q124 97 128 115l7 28h70l7-28q4-18-5-24l-20-6Z',
  },
  {
    code: 'WAIST_CIRCUMFERENCE',
    d: 'M136 148h68l-8 42h-52Z',
  },
  {
    code: 'HIP_CIRCUMFERENCE',
    d: 'M144 195h52l10 28-29 13h-14l-29-13Z',
  },
  {
    code: 'ARM_CIRCUMFERENCE',
    d: 'M126 91q-11 0-16 16l-10 35q9 11 18 1l13-34Z',
  },
  {
    code: 'ARM_CIRCUMFERENCE',
    d: 'M214 91q11 0 16 16l10 35q-9 11-18 1l-13-34Z',
  },
  {
    code: 'FOREARM_CIRCUMFERENCE',
    d: 'm100 148-10 44q3 9 11 8l15-50q-8 5-16-2Z',
  },
  {
    code: 'FOREARM_CIRCUMFERENCE',
    d: 'm240 148 10 44q-3 9-11 8l-15-50q8 5 16-2Z',
  },
  {
    code: 'THIGH_CIRCUMFERENCE',
    d: 'm135 230 27 12-5 76q-10 11-23 0l-4-56Z',
  },
  {
    code: 'THIGH_CIRCUMFERENCE',
    d: 'm205 230-27 12 5 76q10 11 23 0l4-56Z',
  },
  {
    code: 'CALF_CIRCUMFERENCE',
    d: 'M135 342h19q2 20-3 37l-7 32h-15l1-38Z',
  },
  {
    code: 'CALF_CIRCUMFERENCE',
    d: 'M186 342h19l5 31 1 38h-15l-7-32q-5-17-3-37Z',
  },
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
      stroke={highlighted ? '#6247C8' : '#faf9fd'}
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
  const [pressedCode, setPressedCode] = useState<string | null>(null);
  // Tabs can keep multiple figures mounted in the same Web document.
  const surface = 'body-surface-' + React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const activeCode = selectedCode ?? pressedCode;

  return (
    <Svg width="100%" height="100%" viewBox="0 0 340 470" accessibilityLabel="Mô hình cơ thể. Chạm một vùng để nhập số đo.">
      <Defs>
        <LinearGradient id={surface} x1="0" y1="0" x2="1" y2="1">
          <Stop stopColor="#e6deee" />
          <Stop offset={0.55} stopColor="#d2c6df" />
          <Stop offset={1} stopColor="#c6b7d5" />
        </LinearGradient>
        <LinearGradient id={surface + '-active'} x1="0" y1="0" x2="1" y2="1">
          <Stop stopColor="#a78be6" />
          <Stop offset={0.55} stopColor="#896bd6" />
          <Stop offset={1} stopColor="#7253c4" />
        </LinearGradient>
      </Defs>
      <Ellipse cx="170" cy="447" rx="46" ry="4" fill="#dfd6e8" opacity=".35" />
      <G fill={'url(#' + surface + ')'} stroke="#faf9fd" strokeWidth={2} strokeLinejoin="round">
        <Ellipse cx="170" cy="43" rx="18" ry="24" />
        <Path d="M160 69h20l4 13h-28Z" />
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
        <Path d="m89 198-4 19q1 9 8 8l8-20Z M251 198l4 19q-1 9-8 8l-8-20Z M135 324q10 7 20 0l-1 13h-19Z M185 324q10 7 20 0v13h-19Z M129 416h15l-1 14q-4 9-25 5l-2-6Z M196 416h15l13 13-2 6q-21 4-25-5Z" />
      </G>
      <Path
        fill="none"
        stroke="#b6a7cd"
        strokeWidth={1}
        opacity={0.5}
        d="M170 92v46m-31-29q15 12 27 3m35-3q-15 12-27 3m-4 41v30m-22-22h44m-42 14h40m-42 28 22 15 22-15m-47 42 5 56m45-56-5 56m-83-192 7 22m111-22-7 22"
      />
      {connectors.map(([code, path]) => (
        <Path key={code} d={path} fill="none" pointerEvents="none"
          stroke={activeCode === code ? '#7055DB' : '#BEB0D1'}
          strokeWidth={activeCode === code ? 2 : 1} />
      ))}
    </Svg>
  );
}
