import { SafeAreaView, Pressable, ScrollView, Text, View, AnimatedView } from '@/design-system/surfaces';
import React, { useEffect, useId, useRef, useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { Animated, Easing, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { typography as type } from '@/design-system/tokens/typography';
import { lightSemanticColors as c } from '@/design-system/tokens/colors';
import { Reveal, useChatMotion } from '@/features/chat/MotionSurface';
import type { Experience, RankUp } from '@/services/experienceApi';
import { RankBadge } from './RankBadge';

const lime = '#dcff96';
const indigo = '#2e196e';
const confetti = [lime, '#ffc338', '#fff', '#cbb8ff', '#ffadfc'];

function Confetti() {
  const [fall] = useState(() => new Animated.Value(0));
  const { height } = useWindowDimensions();
  useEffect(() => {
    const animation = Animated.timing(fall, {
      duration: 2900, toValue: 1, useNativeDriver: Platform.OS !== 'web', easing: Easing.linear,
    });
    animation.start();
    return () => animation.stop();
  }, [fall]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: 36 }, (_, i) => {
        const start = ((i * 7) % 19) / 65;
        const inputRange = [start, start + 0.68];
        return (
          <AnimatedView key={i} style={[s.piece, {
            left: `${(i * 41) % 100}%`, backgroundColor: confetti[i % confetti.length],
            transform: [
              { translateY: fall.interpolate({ inputRange, outputRange: [0, height + 40], extrapolate: 'clamp' }) },
              { translateX: fall.interpolate({ inputRange, outputRange: [0, (i % 7 - 3) * 16] }) },
              { rotate: fall.interpolate({ inputRange, outputRange: ['0deg', i % 2 ? '520deg' : '-610deg'] }) },
            ],
          }]} />
        );
      })}
    </View>
  );
}

export function RankCelebration({ event, summary, acknowledge }: {
  event: RankUp;
  summary: Experience;
  acknowledge: (id: string) => Promise<void>;
}) {
  const motion = useChatMotion();
  const { width, height } = useWindowDimensions();
  const id = 'win' + useId().replace(/[^a-z0-9]/gi, '');
  const lock = useRef(false);
  const [status, setStatus] = useState<'ready' | 'busy' | 'failed' | 'later'>('ready');
  const confirm = async () => {
    if (lock.current) return;
    lock.current = true;
    setStatus('busy');
    try {
      await acknowledge(event.id);
    } catch {
      lock.current = false;
      setStatus('failed');
    }
  };

  if (status === 'later') return null;
  const busy = status === 'busy';
  const { totalExp, expPerDay } = summary;
  return (
    <Modal visible transparent animationType={motion ? 'fade' : 'none'}
      onRequestClose={() => status === 'failed' ? setStatus('later') : void confirm()}>
      <SafeAreaView style={s.overlay}>
        <Reveal scale={0.86} y={25} duration={320} role="dialog" accessibilityViewIsModal aria-modal
          accessibilityLabel="Thăng hạng GymStar" style={s.panel}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg width="100%" height="100%" aria-hidden>
              <Defs>
                <RadialGradient id={id} cx="50%" cy="38%" r="68%">
                  <Stop offset="0" stopColor="#a97bff" />
                  <Stop offset=".55" stopColor="#633ad6" />
                  <Stop offset="1" stopColor={indigo} />
                </RadialGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={'url(#' + id + ')'} />
            </Svg>
          </View>
          {motion && <Confetti />}
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={s.body}>
            <Text style={s.kicker}>THĂNG HẠNG</Text>
            <Reveal scale={0.3} duration={570}>
              <RankBadge code={event.rank.code} width={Math.min(300, width * 0.72, height * 0.42)} />
            </Reveal>
            <Text accessibilityRole="header" style={s.title}>Hạng {event.rank.name}!</Text>
            <Text style={s.total}>{totalExp / expPerDay} ngày tập · {totalExp} EXP tích lũy</Text>
            <Reveal y={14} duration={550}>
              <Text style={s.bonus}>+{expPerDay} EXP</Text>
            </Reveal>
          </ScrollView>
          {status === 'failed' && (
            <View style={s.error}>
              <Text accessibilityRole="alert" style={s.total}>Chưa lưu được xác nhận.</Text>
              <Pressable accessibilityRole="button" style={s.defer} onPress={() => setStatus('later')}>
                <Text style={s.total}>Để sau</Text>
              </Pressable>
            </View>
          )}
          <Pressable testID="rank-ack" accessibilityRole="button" disabled={busy} accessibilityState={{ busy }}
            onPress={confirm} style={({ pressed }) => [s.action, (busy || pressed) && { opacity: 0.78 }]}>
            <Text style={s.label}>{busy ? 'Đang lưu…' : status === 'failed' ? 'Thử lại' : 'Tuyệt vời!'}</Text>
          </Pressable>
        </Reveal>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#180d3bc0', justifyContent: 'center', alignItems: 'center', padding: 12 },
  panel: { width: '100%', maxWidth: 390, maxHeight: '100%', borderRadius: 30, overflow: 'hidden', backgroundColor: indigo },
  body: { alignItems: 'center', gap: 12, paddingHorizontal: 15, paddingVertical: 36 },
  kicker: { ...type.caption, letterSpacing: 1.8, color: c.textOnPrimary, fontWeight: '700' },
  title: { ...type.display, color: c.textOnPrimary, textAlign: 'center' },
  total: { ...type.label, textAlign: 'center', color: c.textOnPrimary },
  bonus: { ...type.body, paddingHorizontal: 20, paddingVertical: 6, borderRadius: 24, overflow: 'hidden',
    backgroundColor: '#ffffff1c', color: lime, fontWeight: '700' },
  action: { minHeight: 52, margin: 20, marginTop: 8, padding: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: lime, borderRadius: 16 },
  label: { ...type.body, color: indigo, fontWeight: '700' },
  piece: { width: 7, height: 12, borderRadius: 2, position: 'absolute', top: -22 },
  error: { paddingHorizontal: 12, justifyContent: 'center', flexWrap: 'wrap', flexDirection: 'row', alignItems: 'center' },
  defer: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
});
