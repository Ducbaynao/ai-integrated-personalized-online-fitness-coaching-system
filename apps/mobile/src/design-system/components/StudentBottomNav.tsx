import Reanimated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useAppearance } from '@/design-system/appearance';
import { nightColor } from '@/design-system/nightPalette';
import { Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import { InvitationContext } from '@/features/chat/connectionData';
import React, { useContext, useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import {
  STUDENT_TAB_ROUTES,
  useTabCommands,
  type StudentTabKey,
} from '@/features/daily-diary/StudentTabShellContext';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors } from '../tokens/colors';
import { layout, spacing } from '../tokens/spacing';

export type { StudentTabKey };

export const STUDENT_BOTTOM_NAV_CLEARANCE = 112;

type StudentBottomNavItem = {
  key: StudentTabKey;
  label: string;
  route: string;
  testID: string;
};

export const STUDENT_NAV_ITEMS: readonly StudentBottomNavItem[] = [
  { key: 'home', label: 'Trang chủ', route: STUDENT_TAB_ROUTES.home, testID: 'student-tab-home' },
  { key: 'personalize', label: 'Cá nhân hóa lịch tập và bữa ăn', route: STUDENT_TAB_ROUTES.personalize, testID: 'student-tab-personalize' },
  { key: 'chatbot', label: 'ChatGiHiHi', route: STUDENT_TAB_ROUTES.chatbot, testID: 'student-tab-chatbot' },
  { key: 'messages', label: 'Tin nhắn', route: STUDENT_TAB_ROUTES.messages, testID: 'student-tab-messages' },
  { key: 'profile', label: 'Cá nhân', route: STUDENT_TAB_ROUTES.profile, testID: 'student-tab-profile' },
];

export type StudentBottomNavProps = {
  activeTab: StudentTabKey;
  drag?: SharedValue<number>;
  pageWidth?: number;
  position?: Animated.AnimatedInterpolation<number>;
  variant?: 'light';
  allowActiveTabPress?: boolean;
};

const hints: Record<StudentTabKey, string> = {
  home: 'Trang chủ', personalize: 'Lịch tập và bữa ăn', chatbot: 'Trợ lý AI', messages: 'Tin nhắn', profile: 'Cá nhân',
};

function TabIcon({ tab, selected }: { tab: StudentTabKey; selected: boolean }) {
  const { dark } = useAppearance();
  const base = tab === 'chatbot' ? '#FFFFFF' : selected ? '#6946DE' : '#746F8A';
  const color = dark ? nightColor(base) : base;
  return (
    <Svg width={25} height={25} viewBox="0 0 24 24" fill="none" stroke={color}
      strokeWidth={selected ? 2.1 : 1.8} strokeLinecap="round" strokeLinejoin="round">
      {tab === 'home' && <Path d="M2.7 11.3c0-1.5.4-2.4 1.7-3.4l5.4-4.5c1.4-1.2 3-1.2 4.4 0l5.4 4.5c1.3 1 1.7 1.9 1.7 3.4l-.6 6.9c-.2 2.1-1.6 3.2-3.7 3.2H7c-2.1 0-3.5-1.1-3.7-3.2zM9.3 17.1h5.4" />}
      {tab === 'personalize' && <>
        <Rect x={3} y={4.6} width={18} height={16.8} rx={4} />
        <Path d="M7.6 2.4v4.2m8.8-4.2v4.2M3 10h18m-12.1 5.4 2.1 2 4.2-4.2" />
      </>}
      {tab === 'chatbot' && <>
        <Rect x={3.2} y={6.8} width={17.6} height={13.5} rx={5} />
        <Path d="M12 6.5V3.6M8.7 12.4v2.4m6.6-2.4v2.4M1.2 12v3m21.6-3v3" />
        <Circle cx={12} cy={2.9} r={1.6} fill={color} stroke="none" />
      </>}
      {tab === 'messages' && <>
        <Path d="M12 2.9c5.6 0 9.6 3.7 9.6 8.7s-4 9-9.6 9c-1.5 0-2.8-.3-4-.8L3.9 21c-.8.2-1.1-.2-.9-1l1.1-4a8.3 8.3 0 0 1-1.6-4.4c0-5 4-8.7 9.5-8.7Z" />
        <Path d="M8 11.8h.1m3.9 0h.1m3.9 0h.1" strokeWidth={2.6} />
      </>}
      {tab === 'profile' && <>
        <Circle cx={12} cy={7.1} r={4.4} />
        <Path d="M4.1 20.9v-1.2c0-3.1 3-5.1 7.9-5.1s7.9 2 7.9 5.1v1.2" />
      </>}
    </Svg>
  );
}

function AssistantBackground() {
  const id = 'assistant' + React.useId().replace(/[^a-z0-9]/gi, '');
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={52} height={52}>
        <Defs>
          <LinearGradient id={id} x1="0%" y1="0%" x2="80%" y2="100%">
            <Stop offset="0" stopColor="#A184FF" />
            <Stop offset="0.8" stopColor="#6946DE" />
          </LinearGradient>
        </Defs>
        <Rect width={52} height={52} rx={20} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

export function StudentBottomNav({ activeTab, position, drag, pageWidth = 0, allowActiveTabPress = false }: StudentBottomNavProps) {
  const router = useRouter();
  const {pending} = useContext(InvitationContext);
  const tabShell = useTabCommands();
  const insets = useContext(SafeAreaInsetsContext) ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const { status, user, activeCapability } = useAuth();

  const [width, setWidth] = useState(0);
  const [hint, setHint] = useState<StudentTabKey | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const showHint = (key: StudentTabKey) => {
    if (timer.current) clearTimeout(timer.current);
    setHint(key);
    timer.current = setTimeout(() => setHint(null), 1600);
  };
  const step = width / STUDENT_NAV_ITEMS.length;
  const indicatorDrag = useAnimatedStyle(() => ({
    transform: [{ translateX: drag && pageWidth ? -drag.get() * step / pageWidth : 0 }],
  }));
  const index = STUDENT_NAV_ITEMS.findIndex(item => item.key === activeTab);
  const offset = position ? Animated.multiply(position, step) : index * step;

  if (
    status !== 'AUTHENTICATED' ||
    !(activeCapability === 'STUDENT' ? user?.capabilities?.hasStudentProfile
      : activeCapability === 'TRAINER' && user?.capabilities?.hasTrainerProfile)
  ) {
    return null;
  }

  const handleNavigate = (item: StudentBottomNavItem) => {
    setHint(null);
    if (tabShell?.hostedInTabs) {
      // Let TabRouter resolve queued taps, including the currently rendered tab.
      // A render-time same-tab guard can drop the final tap in a rapid sequence.
      tabShell.navigateToTab(item.key);
      return;
    }
    if (item.key === activeTab && !allowActiveTabPress) return;
    router.replace(item.route as never);
  };

  return (
    <View testID="student-bottom-nav" accessibilityRole="tablist" accessibilityLabel="Điều hướng chính"
      style={[styles.wrapper, { paddingBottom: Math.max(spacing.md, insets.bottom) }]}>
      <View style={styles.bar} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        {STUDENT_NAV_ITEMS.map((item, i) => {
          const selected = item.key === activeTab;
          const assistant = item.key === 'chatbot';
          const lift = assistant ? -12 : 0;
          const translateY = position ? position.interpolate({
            inputRange: [i - 1, i, i + 1], outputRange: [lift, lift - 3, lift], extrapolate: 'clamp',
          }) : selected ? lift - 3 : lift;
          const tooltip = Platform.OS === 'web' ? { title: hints[item.key] } : {};
          return (
            <Pressable key={item.key} testID={item.testID} accessibilityRole="tab"
              accessibilityLabel={pending && item.key === 'messages' ? 'Tin nhắn, có lời mời' : item.label}
              accessibilityState={{ selected }} onPress={() => handleNavigate(item)}
              onLongPress={() => showHint(item.key)} delayLongPress={450} {...tooltip}
              hitSlop={{ top: assistant ? 16 : 0 }} style={styles.slot}>
              {({ pressed }) => (
                <AnimatedView pointerEvents="none" style={[styles.icon, assistant && styles.assistant,
                  { transform: [{ translateY }, { scale: pressed ? 0.9 : 1 }] }]}>
                  {assistant && <>
                    <View style={[styles.ring, selected && styles.selectedRing]} />
                    <AssistantBackground />
                  </>}
                  <View style={{ zIndex: 1 }}>
                    <TabIcon tab={item.key} selected={selected} />
                  </View>
                  {pending && item.key === 'messages' && <View testID="pending-invitation-dot" style={styles.dot} />}
                </AnimatedView>
              )}
            </Pressable>
          );
        })}
        {width > 0 && <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, indicatorDrag]}><AnimatedView pointerEvents="none" testID="student-tab-indicator"
          style={[styles.indicator, { left: step / 2 - 11, transform: [{ translateX: offset }] }]} /></Reanimated.View>}
        {hint && <View pointerEvents="none" style={[styles.hint, {
          bottom: hint === 'chatbot' ? 80 : 64,
          left: Math.max(0, Math.min(width - 144, step * (STUDENT_NAV_ITEMS.findIndex(item => item.key === hint) + 0.5) - 72)),
        }]}>
          <Text style={styles.hintText}>{hints[hint]}</Text>
        </View>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', paddingTop: 6,
    paddingHorizontal: 8, backgroundColor: colors.neutral[0], borderTopLeftRadius: 22, borderTopRightRadius: 22,
    boxShadow: '0 -5px 22px #31286610', pointerEvents: 'box-none',
  },
  bar: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, flexDirection: 'row' },
  slot: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 52 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  assistant: { width: 52, height: 52, borderRadius: 20, backgroundColor: '#6946DE', boxShadow: '0 7px 15px #6531C63A' },
  ring: { position: 'absolute', width: 62, height: 62, borderRadius: 25, backgroundColor: '#F8F8FD' },
  selectedRing: { borderWidth: 2, borderColor: '#6946DE', backgroundColor: '#FFFFFF' },
  dot: { zIndex: 2, position: 'absolute', top: 5, right: 5, width: 11, height: 11, borderRadius: 6,
    backgroundColor: '#D72D51', borderColor: '#FFFFFF', borderWidth: 2 },
  indicator: { position: 'absolute', bottom: 0, width: 22, height: 4, borderRadius: 2, backgroundColor: '#6946DE' },
  hint: { position: 'absolute', width: 144, alignItems: 'center' },
  hintText: { color: '#FFFFFF', backgroundColor: '#292342', fontSize: 13, fontWeight: '600',
    paddingVertical: 7, paddingHorizontal: 11, borderRadius: 12, overflow: 'hidden' },
});
