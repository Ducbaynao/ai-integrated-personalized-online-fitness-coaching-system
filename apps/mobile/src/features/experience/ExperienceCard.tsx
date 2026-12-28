import { Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import React, { useEffect, useId, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as c } from '@/design-system/tokens/colors';
import { typography as type } from '@/design-system/tokens/typography';
import { Reveal, useChatMotion } from '@/features/chat/MotionSurface';
import { type Experience } from '@/services/experienceApi';
import { useExperience } from './ExperienceProvider';
import { RankBadge } from './RankBadge';
import { RankDetails } from './RankDetails';

function CardBackground() {
  const id = 'rank' + useId().replace(/[^a-z0-9]/gi, '');
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox="0 0 346 96" preserveAspectRatio="none" aria-hidden>
        <Defs>
          <LinearGradient id={id} x1="0%" y1="0%" x2="100%" y2="20%">
            <Stop offset="0" stopColor="#4829a3" />
            <Stop offset={0.4} stopColor="#4522ad" />
            <Stop offset="1" stopColor="#7050df" />
          </LinearGradient>
          <RadialGradient id={id + 'glow'} cx="9%" cy="75%" r="46%">
            <Stop offset="0" stopColor="#9560ee" />
            <Stop offset="1" stopColor="#9560ee" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={'url(#' + id + ')'} />
        <Rect width="100%" height="100%" fill={'url(#' + id + 'glow)'} />
        <Circle cx="48" cy="0" r="108" fill="none" stroke="white" strokeWidth={30} opacity={0.045} />
        <Circle cx="48" cy="0" r="93" fill="none" stroke="white" opacity={0.12} />
      </Svg>
    </View>
  );
}

function ExpBar({ totalExp, nextRank, pendingExp }: Experience) {
  const id = 'exp' + useId().replace(/[^a-z0-9]/gi, '');
  const motion = useChatMotion();
  const value = nextRank ? totalExp / nextRank.minExp : 1;
  const pending = nextRank ? Math.min(1 - value, pendingExp / nextRank.minExp) : 0;
  const [progress] = useState(() => new Animated.Value(value));
  useEffect(() => {
    if (!motion) {
      progress.setValue(value);
      return;
    }
    const fill = Animated.timing(progress, {
      toValue: value, duration: 560, easing: Easing.inOut(Easing.cubic), useNativeDriver: false,
    });
    fill.start();
    return () => fill.stop();
  }, [motion, progress, value]);

  return (
    <View style={s.track}>
      <AnimatedView style={[s.fill, { width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}>
        <Svg width="100%" height="100%" aria-hidden>
          <Defs>
            <LinearGradient id={id} x1="0%" x2="100%" y1="0%" y2="0%">
              <Stop offset="0" stopColor="#b6f87c" />
              <Stop offset="1" stopColor="#e3ff9b" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={'url(#' + id + ')'} />
        </Svg>
      </AnimatedView>
      <AnimatedView style={[s.stripes, {
        left: progress.interpolate({inputRange: [0, 1], outputRange: ['0%', '100%']}),
        right: `${Math.max(0, 1 - value - pending) * 100}%`,
      }]}>
          <Svg width={48} height={7} aria-hidden>
            <Path d="M-5 7l7 -7M0 7l7 -7M5 7l7 -7M10 7l7 -7M15 7l7 -7M20 7l7 -7M25 7l7 -7M30 7l7 -7M35 7l7 -7"
              stroke="#e2ffb5" strokeWidth={2} />
          </Svg>
      </AnimatedView>
    </View>
  );
}

function Score({ summary, onPress }: { summary: Experience; onPress: () => void }) {
  const { width } = useWindowDimensions();
  const { currentRank, totalExp, pendingExp, nextRank, remainingExp } = summary;
  const previous = useRef(totalExp);
  const [award, setAward] = useState(0);
  useEffect(() => {
    const diff = totalExp - previous.current;
    previous.current = totalExp;
    if (diff <= 0) return;
    setAward(diff);
    const timer = setTimeout(() => setAward(0), 2500);
    return () => clearTimeout(timer);
  }, [totalExp]);

  const goal = nextRank ? `Còn ${remainingExp} EXP lên ${nextRank.name}` : 'Đã đạt hạng cao nhất';
  const limit = nextRank ? ` / ${nextRank.minExp} EXP` : ' EXP';
  const pending = pendingExp > 0 ? `Chờ +${pendingExp} EXP khi chốt ngày` : '';
  return (
    <Pressable accessibilityRole="button" testID="experience-card" onPress={onPress}
      accessibilityLabel={`Hạng ${currentRank.name}, ${totalExp}${limit}. ${goal}. ${pending}`}
      accessibilityHint="Xem chi tiết hạng và cách nhận EXP"
      style={({ pressed }) => [s.card, pressed && s.pressed]}>
      <CardBackground />
      <Reveal key={currentRank.code} scale={0.7} duration={420}>
        <RankBadge code={currentRank.code} width={Math.min(96, Math.max(62, width * 0.205))} />
      </Reveal>
      <View style={s.info}>
        <View style={s.line}>
          <Text style={s.title}>Hạng {currentRank.name}</Text>
          <Text style={s.limit}><Text style={s.exp}>{totalExp}</Text>{limit}</Text>
        </View>
        <ExpBar key={currentRank.name} {...summary} />
        <View style={s.last}>
          {award > 0 ? (
            <Reveal y={8} scale={0.95} duration={340}>
              <Text accessibilityLiveRegion="polite" style={s.award}>+{award} EXP</Text>
            </Reveal>
          ) : <Text style={s.goal}>{goal}</Text>}
          <AppIcon name="chevron" color={c.textOnPrimary} size={15} />
        </View>
      </View>
    </Pressable>
  );
}

export const ExperienceCard = React.memo(ExperienceCardContent);
function ExperienceCardContent() {
  const state = useExperience();
  const [open, setOpen] = useState(false);
  if (!state) return null;
  const { api, summary, failed, retry } = state;
  if (!summary) return failed ? (
    <Pressable accessibilityRole="button" onPress={retry} style={s.placeholder}>
      <Text style={s.retry}>Chưa tải được hạng GymStar. Thử lại</Text>
    </Pressable>
  ) : (
    <View accessibilityLabel="Đang tải hạng GymStar" accessible style={s.placeholder}>
      <View style={s.skeleton} />
    </View>
  );

  return (
    <>
      <Score summary={summary} onPress={() => setOpen(true)} />
      {open && <RankDetails api={api} summary={summary} onClose={() => setOpen(false)} />}
    </>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', paddingLeft: 9, paddingRight: 15, paddingVertical: 14,
    borderRadius: 20, overflow: 'hidden', backgroundColor: c.primaryPressed, marginBottom: 16, marginTop: 2,
    gap: 9, boxShadow: '0px 6px 14px #41249017' },
  pressed: { opacity: 0.88, transform: [{ scale: 0.985 }] },
  info: { flex: 1, gap: 7 },
  line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 4 },
  title: { ...type.label, color: c.textOnPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  limit: { ...type.caption, fontSize: 11.5, color: c.textOnPrimary, fontVariant: ['tabular-nums'] },
  exp: { fontSize: 14, fontWeight: '700' },
  track: { height: 7, backgroundColor: '#ffffff40', overflow: 'hidden', borderRadius: 6 },
  fill: { height: '100%', borderRadius: 6, overflow: 'hidden' },
  stripes: { position: 'absolute', height: '100%', overflow: 'hidden' },
  last: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 3 },
  goal: { ...type.caption, color: c.textOnPrimary, flexShrink: 1 },
  award: { ...type.label, color: '#dcff96', fontWeight: '700' },
  placeholder: { borderRadius: 20, minHeight: 88, marginBottom: 16, backgroundColor: c.brandSoft, alignItems: 'center', justifyContent: 'center' },
  retry: { ...type.label, color: c.primaryPressed },
  skeleton: { width: '80%', height: 8, backgroundColor: c.aiSurface, borderRadius: 8 },
});
