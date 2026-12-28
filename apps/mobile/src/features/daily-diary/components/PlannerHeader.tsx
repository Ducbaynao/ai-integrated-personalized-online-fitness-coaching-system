import { ChangeCue } from '@/design-system/ChangeCue';
import { Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import React, { useState } from 'react';
import { Animated, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { typography } from '@/design-system/tokens/typography';
import { useChatMotion } from '@/features/chat/MotionSurface';

type LibraryRef = React.RefObject<React.ComponentRef<typeof View> | null>;

interface HeaderProps {
  trainer: boolean;
  blocked: boolean;
  arriving?: boolean;
  libraryRef: LibraryRef;
  openLibrary: () => void;
  openExercises: () => void;
}

export function PlannerHeader({ arriving, trainer, blocked, libraryRef, openLibrary, openExercises }: HeaderProps) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width <= 390;
  const stacked = width < 346 * fontScale;
  return (
    <View style={styles.header}>
      <View style={styles.heading}>
        <Text style={styles.role}>{trainer ? 'HUẤN LUYỆN VIÊN' : 'HỌC VIÊN'}</Text>
        <Text accessibilityRole="header" style={[styles.title, compact && styles.compactTitle]}>Cá nhân hóa</Text>
      </View>
      <View style={[styles.links, stacked && styles.stacked]}>
        <Shortcut kind="exercises" blocked={blocked} compact={compact} stacked={stacked} onPress={openExercises} />
        <Shortcut kind="library" arriving={arriving} blocked={blocked} compact={compact} stacked={stacked} onPress={openLibrary}
          libraryRef={libraryRef} />
      </View>
    </View>
  );
}

interface ShortcutProps {
  kind: 'exercises' | 'library';
  blocked: boolean;
  compact: boolean;
  stacked: boolean;
  onPress: () => void;
  arriving?: boolean;
  libraryRef?: LibraryRef;
}

function Shortcut({ arriving, kind, blocked, compact, stacked, onPress, libraryRef }: ShortcutProps) {
  const book = kind === 'library';
  const label = book ? 'Kho giáo án' : 'Bài tập';
  const motion = useChatMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const animate = (pressed: boolean) => {
    Animated.timing(progress, {
      toValue: pressed ? 1 : 0,
      duration: motion ? (pressed ? 85 : 165) : 0,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  };
  const iconTransform = book
    ? [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) }]
    : [{ rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-16deg'] }) }];
  return (
    <Pressable testID={'personalization-' + kind} accessibilityRole="button" accessibilityLabel={label}
      disabled={blocked} onPress={onPress} onPressIn={() => animate(true)} onPressOut={() => animate(false)}
      style={[styles.target, stacked && styles.expand]}>
      <AnimatedView style={[styles.pill, compact && styles.compactPill, motion && {
        transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0.95] }) }],
      }]}>
        <AnimatedView pointerEvents="none" style={[styles.highlight, { opacity: progress }]} />
        <View ref={libraryRef} collapsable={false} style={!book && styles.dumbbell}>
          <ChangeCue value={!arriving} kind="select">
          <AnimatedView style={motion && { transform: iconTransform }}>
            <Svg width={18} height={18} viewBox="0 0 24 24" stroke="#FFFFFF" fill="none"
              strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              {book ? (
                <Path d="M12 6c-3-1.9-6.3-1.9-9.1-1.2a1 1 0 0 0-.8 1v12a.8.8 0 0 0 1 .8c3.1-.8 6-.6 8.9 1.1 2.9-1.7 5.8-1.9 8.9-1.1a.8.8 0 0 0 1-.8v-12a1 1 0 0 0-.8-1C18.3 4.1 15 4.1 12 6v13.7" />
              ) : <>
                <Rect x={3.5} y={5.5} width={4} height={13} rx={1.8} />
                <Rect x={16.5} y={5.5} width={4} height={13} rx={1.8} />
                <Path d="M7.5 12h9M1.4 10.4v3.2m21.2-3.2v3.2" />
              </>}
            </Svg>
          </AnimatedView>
          </ChangeCue>
        </View>
        <Text style={styles.linkText}>{label}</Text>
      </AnimatedView>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
    gap: 6, minHeight: 58, paddingHorizontal: 2 },
  heading: { flexGrow: 1 },
  role: { ...typography.caption, color: '#F4EDFF', fontSize: 10.5, fontWeight: '700', letterSpacing: 1.1 },
  title: { ...typography.h2, fontSize: 22, color: 'white' },
  compactTitle: { fontSize: 19 },
  links: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  stacked: { width: '100%' },
  expand: { flex: 1 },
  target: { minHeight: 44, justifyContent: 'center' },
  pill: { flexDirection: 'row', gap: 6, minHeight: 38, paddingHorizontal: 11, paddingVertical: 6,
    backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  compactPill: { paddingHorizontal: 8, gap: 4 },
  dumbbell: { transform: [{ rotate: '-42deg' }] },
  highlight: { ...StyleSheet.absoluteFill, borderRadius: 30, backgroundColor: 'rgba(255,255,255,0.12)' },
  linkText: { ...typography.caption, flexShrink: 1, fontSize: 12, color: 'white', fontWeight: '600' },
});
