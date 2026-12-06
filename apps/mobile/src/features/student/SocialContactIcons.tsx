import React from 'react';
import Svg, { Circle, Path, Rect, Text as SvgText } from 'react-native-svg';
import type { SocialPlatform } from './personalProfileData';

/** Exact vector marks from the GymStar prototype for Student/Trainer contact links. */
export function SocialPlatformIcon({ platform, color = '#1877F2', size = 27 }: { platform: SocialPlatform; color?: string; size?: number }) {
  if (platform === 'zalo') {
    return (
      <Svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
        <Path
          d="M26 22a13 13 0 1 0-12 6l5 2-1-4"
          fill="none"
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <SvgText x={3} y={20} fill={color} fontFamily="Arial, sans-serif" fontSize={11} fontWeight="700">
          Zalo
        </SvgText>
      </Svg>
    );
  }
  if (platform === 'facebook') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <Circle cx={12} cy={12} r={11} fill={color} />
        <Path
          d="M13 23V13h3l.5-3H13V8.5c0-1 .5-1.5 1.5-1.5H17V4h-3c-3 0-4.5 1.5-4.5 4.5V10H7v3h2.5v10"
          fill="#FFFFFF"
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <Rect x={3} y={3} width={18} height={18} rx={5} stroke={color} strokeWidth={1.8} />
      <Circle cx={12} cy={12} r={4} stroke={color} strokeWidth={1.8} />
      <Circle cx={17.5} cy={6.5} r={1} fill={color} />
    </Svg>
  );
}

export function EditPencilIcon({ color = '#7055DB', size = 17 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <Path
        d="m16 3 5 5-12 12-6 1 1-6Zm-12 12 5 5M13 6l5 5"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function LogoutDoorIcon({ color = '#CD3F53', size = 20 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <Path
        d="M9 4H4v16h5m5-13 5 5-5 5m-5-5h14"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
