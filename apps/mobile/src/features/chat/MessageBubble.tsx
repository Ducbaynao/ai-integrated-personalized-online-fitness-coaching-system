import { panY } from '@/design-system/webTouch';
import { Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import {useSwipeReply} from './SwipeReply';
import {Reveal,useChatMotion} from './ChatMotion';
import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '@/design-system/tokens/colors';
import { ORDINARY_INSTANT_TIMEZONE } from '@/localization/instantDisplay';
import { messageSeparator, messageTime } from './chatMessageTime';

export const MessageSelectionContext = createContext(false);
const MessageTimeContext = createContext<{toggle:()=>void;reply?:()=>void;menu?:()=>void} | null>(null);

/** Media activation owns its event. Long press/custom action exposes time without a visible control. */
export function MessageContentAction(props: React.ComponentProps<typeof Pressable>) {
  const controls = React.useContext(MessageTimeContext);
  const toggle=controls?.toggle;
  return <Pressable {...props}
    onPress={event => { event?.stopPropagation?.(); props.onPress?.(event); }}
    onLongPress={controls?.menu || toggle || props.onLongPress}
    accessibilityHint={toggle ? 'Giữ để xem thao tác tin nhắn' : props.accessibilityHint}
    accessibilityActions={toggle ? [{ name: 'activate' }, { name: 'toggleTime', label: 'Bật hoặc tắt giờ tin nhắn' },...(controls?.reply?[{name:'reply',label:'Trả lời tin nhắn'}]:[])] : props.accessibilityActions}
    onAccessibilityAction={toggle ? event => {
      if (event.nativeEvent.actionName === 'toggleTime') toggle();
      else if(event.nativeEvent.actionName==='reply')controls?.reply?.();
      else if (event.nativeEvent.actionName === 'activate') props.onPress?.(event as never);
    } : props.onAccessibilityAction} />;
}

/** Whole-width time/separator row; only the inner surface is aligned as a bubble. */
export function MessageBubble({ onReply, grouped, arrive, id, style, children, details, messageRef, onRowLayout, interactive = false, mine = false,
  highlighted, sentAt, previousSentAt, timezone = ORDINARY_INSTANT_TIMEZONE, onInspect }: {
  onReply?:()=>void; grouped?:boolean; arrive?:boolean; id: string; style: StyleProp<ViewStyle>; children: React.ReactNode; details: React.ReactNode;
  onRowLayout?: React.ComponentProps<typeof View>['onLayout'];
  messageRef?: (id: string, node: Pick<React.ComponentRef<typeof View>, 'measureInWindow'> | null) => void;
  interactive?: boolean; mine?: boolean; sentAt?: unknown; previousSentAt?: unknown; timezone?: string;
  highlighted?: boolean;
  onInspect?: (id: string) => void;
}) {
  const swipe=useSwipeReply(mine,onReply);
  const [expanded, setExpanded] = useState(false);
  const reduceMotion=!useChatMotion();
  const expandedRef = useRef(false);
  const [gap] = useState(() => new Animated.Value(0));
  const clockOpacity = useMemo(() => gap.interpolate({ inputRange: [0, 24], outputRange: [0, 1], extrapolate: 'clamp' }), [gap]);
  const presentation = useMemo(() => ({ time: messageTime(sentAt, timezone), separator: messageSeparator(previousSentAt, sentAt, timezone) }), [sentAt, previousSentAt, timezone]);
  const duplicateClock = presentation.separator?.kind === 'time' && presentation.separator.label === presentation.time?.clock;
  const gapTarget = duplicateClock ? 4 : 24;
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
    accessibilityActions:onReply?[{name:'reply',label:'Trả lời tin nhắn'}]:undefined,
    onAccessibilityAction:(e:{nativeEvent:{actionName:string}})=>{if(e.nativeEvent.actionName==='reply')onReply?.();},
    onLongPress:swipe.open, accessibilityState: { expanded }, onPress: toggle };
  const surface = [style, { alignSelf: 'auto' as const, maxWidth: '78%' as const, flexShrink: 1 },
    grouped && !presentation.separator && (mine?{borderTopRightRadius:6}:{borderTopLeftRadius:6}),
    expanded && !interactive && { backgroundColor: mine ? colors.brand[700] : colors.brand[100] }];

  return <View ref={register} onLayout={onRowLayout} collapsable={false} testID={`message-row-${id}`} style={[s.row,!grouped && {marginTop:6},swipe.sheet && {backgroundColor:colors.brand[50],borderRadius:16}]}>
    {highlighted && <Highlight/>}
    {presentation.separator ? <Text testID={`message-separator-${id}`} style={s.separator}>{presentation.separator.label}</Text> : null}
    <AnimatedView pointerEvents="none" style={{ height: gap, overflow: 'hidden', opacity: clockOpacity }}>
      {expanded && !duplicateClock ? <Text testID={`message-time-${id}`} style={s.clock}>{presentation.time?.clock ?? 'Chưa rõ thời điểm'}</Text> : null}
    </AnimatedView>
    <MessageSelectionContext.Provider value={expanded}><MessageTimeContext.Provider value={{toggle,reply:onReply,menu:swipe.open}}>
      <View {...swipe.handlers} style={{justifyContent:'center',...panY}}>
        {swipe.hint}
      <AnimatedView style={{transform:swipe.transform}}><Reveal run={!!arrive} y={mine?12:7} x={mine?4:-4} scale={0.985} style={[s.line, { justifyContent: mine ? 'flex-end' : 'flex-start' }]}>
        {mine && swipe.trigger}
        {interactive ? <Pressable {...action} accessibilityRole={undefined} role="group" accessible={false}
          accessibilityLabel="Tin nhắn có nội dung đính kèm" accessibilityHint="Chạm vùng trống để xem giờ, giữ để xem thao tác"
          {...{ onKeyDown: event => {
            const key = (event.nativeEvent as { key?: string }).key;
            // RN Web PressResponder owns Enter on keyup; only supply Space for a neutral group.
            if (event.target === event.currentTarget && key === ' ') { event.preventDefault(); toggle(); }
          } }}
          style={surface}>{children}</Pressable> : <Pressable {...action}
          accessibilityLabel={undefined}
          accessibilityHint="Bật hoặc tắt giờ gửi của tin nhắn"
          style={surface}>{children}</Pressable>}
        {!mine && swipe.trigger}
      </Reveal></AnimatedView>
      </View>
      {swipe.sheet}
      {expanded ? <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 4 }}>{details}</View> : null}
    </MessageTimeContext.Provider></MessageSelectionContext.Provider>
  </View>;
}
function Highlight(){
  const motion=useChatMotion();
  const [opacity]=useState(()=>new Animated.Value(motion?0:1));
  React.useLayoutEffect(()=>{
    if(!motion){opacity.setValue(1);return;}
    const config={useNativeDriver:Platform.OS!=='web',isInteraction:false};
    Animated.sequence([
      Animated.timing(opacity,{...config,toValue:1,duration:130}),
      Animated.timing(opacity,{...config,toValue:0,duration:320})
    ]).start();
    return ()=>opacity.stopAnimation();
  },[motion,opacity]);
  return <AnimatedView pointerEvents="none" style={[StyleSheet.absoluteFill,{borderRadius:14,backgroundColor:'#E6DEFF',opacity}]}/>;
}
const s = StyleSheet.create({
  row: { width: '100%', alignSelf: 'stretch' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  separator: { color: colors.neutral[700], textAlign: 'center', fontSize: 12, lineHeight: 18, paddingVertical: 8 },
  clock: { color: colors.neutral[700], textAlign: 'center', fontSize: 12, lineHeight: 20, paddingBottom: 4, fontVariant: ['tabular-nums'] },
});
