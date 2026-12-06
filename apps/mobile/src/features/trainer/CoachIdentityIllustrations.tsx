import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

const PURPLE = '#7055DB';
const PURPLE_SOFT = '#EFEAFD';
const INK = '#252038';
const CORAL = '#E1496A';
const GREEN = '#16A34A';

export function GuideIdCardIllustration({ size = 44 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <Rect x="4" y="10" width="40" height="28" rx="6" fill={PURPLE_SOFT} stroke={PURPLE} strokeWidth="2" />
      <Rect x="9" y="17" width="11" height="14" rx="2.5" fill="#FFFFFF" stroke={PURPLE} strokeWidth="1.6" />
      <Circle cx="14.5" cy="22" r="2.2" fill={PURPLE} />
      <Path d="M11 28c0.8-2 2.1-3 3.5-3s2.7 1 3.5 3" stroke={PURPLE} strokeWidth="1.6" strokeLinecap="round" />
      <Line x1="25" y1="19" x2="39" y2="19" stroke={PURPLE} strokeWidth="2.2" strokeLinecap="round" />
      <Line x1="25" y1="25" x2="36" y2="25" stroke={INK} strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
      <Line x1="25" y1="30" x2="33" y2="30" stroke={INK} strokeOpacity="0.3" strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

export function GuideNoMaskIllustration({ size = 44 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <Circle cx="24" cy="24" r="19" fill="#FFF1F4" stroke={CORAL} strokeWidth="1.8" />
      <Circle cx="24" cy="22" r="9.5" fill="#FFFFFF" stroke={INK} strokeWidth="1.7" />
      <Circle cx="20.5" cy="19.5" r="1.2" fill={INK} />
      <Circle cx="27.5" cy="19.5" r="1.2" fill={INK} />
      <Rect x="18" y="23" width="12" height="6.5" rx="2.5" fill={PURPLE_SOFT} stroke={PURPLE} strokeWidth="1.4" />
      <Line x1="11" y1="37" x2="37" y2="11" stroke={CORAL} strokeWidth="2.4" strokeLinecap="round" />
    </Svg>
  );
}

export function GuideOpenEyesIllustration({ size = 44 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <Circle cx="24" cy="24" r="19" fill={PURPLE_SOFT} stroke={PURPLE} strokeWidth="1.8" />
      <Path
        d="M10 24c3.5-5.5 8.2-8.2 14-8.2S34.5 18.5 38 24c-3.5 5.5-8.2 8.2-14 8.2S13.5 29.5 10 24z"
        fill="#FFFFFF"
        stroke={INK}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <Circle cx="24" cy="24" r="4.5" fill={PURPLE} />
      <Circle cx="25.5" cy="22.5" r="1.3" fill="#FFFFFF" />
    </Svg>
  );
}

export function GuideStraightFaceIllustration({ size = 44 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <Circle cx="24" cy="24" r="19" fill={PURPLE_SOFT} stroke={PURPLE} strokeWidth="1.8" />
      <Circle cx="24" cy="24" r="10.5" fill="#FFFFFF" stroke={INK} strokeWidth="1.7" />
      <Circle cx="20" cy="22" r="1.3" fill={INK} />
      <Circle cx="28" cy="22" r="1.3" fill={INK} />
      <Path d="M20.5 28c1 1.2 2.2 1.7 3.5 1.7s2.5-0.5 3.5-1.7" stroke={INK} strokeWidth="1.7" strokeLinecap="round" />
      <Line x1="24" y1="8" x2="24" y2="11.5" stroke={PURPLE} strokeWidth="2" strokeLinecap="round" />
      <Line x1="24" y1="36.5" x2="24" y2="40" stroke={PURPLE} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

export function CaptureTipIllustration({
  type,
  size = 36,
}: {
  type: 'blur' | 'corners' | 'glare';
  size?: number;
}) {
  if (type === 'blur') {
    return (
      <Svg width={size} height={size} viewBox="0 0 40 40" fill="none">
        <Rect x="4" y="9" width="32" height="22" rx="4" fill="rgba(255,255,255,0.12)" stroke="#FFFFFF" strokeWidth="1.6" />
        <Circle cx="15" cy="20" r="4" stroke="rgba(255,255,255,0.5)" strokeWidth="1.5" strokeDasharray="2 2" />
        <Line x1="22" y1="17" x2="31" y2="17" stroke="rgba(255,255,255,0.55)" strokeWidth="2" strokeLinecap="round" />
        <Line x1="8" y1="32" x2="32" y2="8" stroke={CORAL} strokeWidth="2.2" strokeLinecap="round" />
      </Svg>
    );
  }
  if (type === 'corners') {
    return (
      <Svg width={size} height={size} viewBox="0 0 40 40" fill="none">
        <Path d="M6 15V10a3 3 0 013-3h6M25 7h6a3 3 0 013 3v5M34 25v5a3 3 0 01-3 3h-6M15 33H9a3 3 0 01-3-3v-5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        <Rect x="11" y="13" width="18" height="14" rx="2" fill="rgba(167,139,250,0.28)" stroke="#A78BFA" strokeWidth="1.5" />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" fill="none">
      <Rect x="4" y="9" width="32" height="22" rx="4" fill="rgba(255,255,255,0.12)" stroke="#FFFFFF" strokeWidth="1.6" />
      <Circle cx="27" cy="16" r="4.5" fill="#FDE047" fillOpacity="0.85" />
      <Line x1="27" y1="8.5" x2="27" y2="10.5" stroke="#FDE047" strokeWidth="1.6" strokeLinecap="round" />
      <Line x1="33" y1="16" x2="35" y2="16" stroke="#FDE047" strokeWidth="1.6" strokeLinecap="round" />
      <Line x1="8" y1="32" x2="32" y2="8" stroke={CORAL} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

export function FacePoseGuideIllustration() {
  return (
    <View style={styles.poseCard} accessibilityLabel="Minh họa tư thế chụp khuôn mặt chuẩn">
      <Svg width={96} height={116} viewBox="0 0 96 116" fill="none">
        <Rect x="6" y="6" width="84" height="104" rx="14" fill="#F3EEFC" stroke={PURPLE} strokeWidth="1.6" strokeDasharray="5 4" />
        <Path
          d="M25 99c3-14 12-21 23-21s20 7 23 21"
          fill="#DDD1FA"
          stroke={PURPLE}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <Circle cx="48" cy="48" r="20" fill="#FFFFFF" stroke={INK} strokeWidth="2" />
        <Circle cx="41" cy="45" r="2.2" fill={INK} />
        <Circle cx="55" cy="45" r="2.2" fill={INK} />
        <Path d="M42.5 55.5c1.8 2 3.5 2.8 5.5 2.8s3.7-0.8 5.5-2.8" stroke={INK} strokeWidth="2" strokeLinecap="round" />
        <Circle cx="76" cy="20" r="9" fill={GREEN} />
        <Path d="M72 20l2.8 2.8L80 17.5" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
      <Text style={styles.poseBadge}>Tư thế chuẩn · Nhìn thẳng</Text>
    </View>
  );
}

export function SuccessCheckIllustration({ size = 76 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 80 80" fill="none">
      <Circle cx="40" cy="40" r="36" fill="#ECFDF3" stroke="#86EFAC" strokeWidth="3" />
      <Circle cx="40" cy="40" r="26" fill={GREEN} />
      <Path d="M29 40.5l7.5 7.5L52 32.5" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  poseCard: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FAF8FF',
    paddingVertical: 8,
    gap: 4,
  },
  poseBadge: {
    fontSize: 10,
    fontWeight: '600',
    color: PURPLE,
  },
});
