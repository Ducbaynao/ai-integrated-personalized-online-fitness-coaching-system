import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { ORDINARY_INSTANT_TIMEZONE } from '@/localization/instantDisplay';
import { messageSeparator, messageTime } from './chatMessageTime';

export const MessageSelectionContext = createContext(false);

/** Whole-width time/separator row; only the inner surface is aligned as a bubble. */
export function MessageBubble({ id, style, children, details, messageRef, interactive = false, mine = false,
  sentAt, previousSentAt, timezone = ORDINARY_INSTANT_TIMEZONE, onInspect }: {
  id: string; style: StyleProp<ViewStyle>; children: React.ReactNode; details: React.ReactNode;
  messageRef?: (id: string, node: Pick<React.ComponentRef<typeof View>, 'measureInWindow'> | null) => void;
  interactive?: boolean; mine?: boolean; sentAt?: unknown; previousSentAt?: unknown; timezone?: string;
  onInspect?: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false), [reduceMotion, setReduceMotion] = useState(true);
  const expandedRef = useRef(false);
  const [gap] = useState(() => new Animated.Value(0));
  const clockOpacity = useMemo(() => gap.interpolate({ inputRange: [0, 24], outputRange: [0, 1], extrapolate: 'clamp' }), [gap]);
  const presentation = useMemo(() => ({ time: messageTime(sentAt, timezone), separator: messageSeparator(previousSentAt, sentAt, timezone) }), [sentAt, previousSentAt, timezone]);
  const duplicateClock = presentation.separator?.kind === 'time' && presentation.separator.label === presentation.time?.clock;
  const gapTarget = duplicateClock ? 4 : 24;
  useEffect(() => {
    let active = true;
    void Promise.resolve(AccessibilityInfo.isReduceMotionEnabled()).then(value => {
      if (active && typeof value === 'boolean') setReduceMotion(value);
    }).catch(() => {});
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', value => setReduceMotion(value));
    return () => { active = false; listener?.remove(); };
  }, []);
  useEffect(() => {
    gap.stopAnimation();
    gap.setValue(expandedRef.current ? gapTarget : 0);
  }, [gap, gapTarget, reduceMotion]);
  useEffect(() => () => gap.stopAnimation(), [gap]);
  const toggle = useCallback(() => {
    onInspect?.(id);
    const next = !expandedRef.current;
    expandedRef.current = next;
    setExpanded(next);
    gap.stopAnimation();
    if (reduceMotion) gap.setValue(next ? gapTarget : 0);
    else Animated.timing(gap, { toValue: next ? gapTarget : 0, duration: 140, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [id, onInspect, gap, gapTarget, reduceMotion]);
  const register = useCallback((node: React.ComponentRef<typeof View> | null) => messageRef?.(id, node), [id, messageRef]);
  const action = { testID: `message-bubble-${id}`, accessibilityRole: 'button' as const,
    accessibilityLabel: expanded ? 'Ẩn giờ tin nhắn' : 'Xem giờ tin nhắn',
    accessibilityState: { expanded }, onPress: toggle };
  const surface = [style, { alignSelf: 'auto' as const, maxWidth: interactive ? '82%' as const : '88%' as const, flexShrink: 1 },
    expanded && { backgroundColor: mine ? colors.brand[700] : colors.brand[100] }];
  const timeAction = <Pressable {...action} style={s.timeAction}><AppIcon name="clock" size={16} color={colors.neutral[500]} /></Pressable>;
  return <View ref={register} collapsable={false} testID={`message-row-${id}`} style={s.row}>
    {presentation.separator ? <Text testID={`message-separator-${id}`} style={s.separator}>{presentation.separator.label}</Text> : null}
    <Animated.View pointerEvents="none" style={{ height: gap, overflow: 'hidden', opacity: clockOpacity }}>
      {expanded && !duplicateClock ? <Text testID={`message-time-${id}`} style={s.clock}>{presentation.time?.clock ?? 'Chưa rõ thời điểm'}</Text> : null}
    </Animated.View>
    <MessageSelectionContext.Provider value={expanded}>
      <View style={[s.line, { justifyContent: mine ? 'flex-end' : 'flex-start' }]}>
        {interactive && mine ? timeAction : null}
        {interactive ? <View style={surface}>{children}</View> : <Pressable {...action}
          accessibilityLabel={undefined}
          accessibilityHint="Bật hoặc tắt giờ gửi của tin nhắn"
          style={surface}>{children}</Pressable>}
        {interactive && !mine ? timeAction : null}
      </View>
      {expanded ? <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 4 }}>{details}</View> : null}
    </MessageSelectionContext.Provider>
  </View>;
}
const s = StyleSheet.create({
  row: { width: '100%', alignSelf: 'stretch' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  separator: { color: colors.neutral[700], textAlign: 'center', fontSize: 12, lineHeight: 18, paddingVertical: 8 },
  clock: { color: colors.neutral[700], textAlign: 'center', fontSize: 12, lineHeight: 20, paddingBottom: 4, fontVariant: ['tabular-nums'] },
  timeAction: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
});
