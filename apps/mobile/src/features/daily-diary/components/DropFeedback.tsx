import React, { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet } from 'react-native';
import { AnimatedView, Text } from '@/design-system/surfaces';
import { useMotion } from '@/design-system/feedback';
import { TEMPLATE_GHOST_SIZE } from './templateCalendarDrag';
import { useColorScheme } from '@/design-system/appearance';

export type Landing = { day: number; x: number; y: number; toX: number; toY: number };

// Separate from the live gesture so a second drag never fights a previous animation.
export function DropFeedback({ landing, clear }: {landing: Landing; clear: () => void}) {
  const [p] = useState(() => new Animated.Value(0));
  const motion = useMotion();
  const dark = useColorScheme() === 'dark';
  React.useLayoutEffect(() => {
    if (!motion) { clear(); return; }
    p.setValue(0);
    const run = Animated.timing(p, {toValue: 1, duration: 160, easing: Easing.out(Easing.cubic),
      isInteraction: false, useNativeDriver: Platform.OS !== 'web'});
    run.start(({finished}) => { if (finished) clear(); });
    return () => run.stop();
  }, [landing, motion, p, clear]);
  const move = (a: number,b: number) => p.interpolate({inputRange:[0,1],outputRange:[a,b]});
  return <AnimatedView pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={{position:'absolute', left:0, top:0, zIndex:100, width:TEMPLATE_GHOST_SIZE,height:TEMPLATE_GHOST_SIZE,
      alignItems:'center',justifyContent:'center',borderRadius:15,backgroundColor:dark?'#524299':'#E5DEFF',
      opacity:p.interpolate({inputRange:[0,.65,1],outputRange:[1,.85,0]}),
      transform:[{translateX:move(landing.x,landing.toX)}, {translateY:move(landing.y,landing.toY)}, {scale:move(1.08,.8)}]}}>
    <Text style={{color:dark?'#FFFFFF':'#35226A',fontWeight:'700'}}>{landing.day}</Text>
  </AnimatedView>;
}

export function useLanding() {
  const [landing, setLanding] = useState<Landing | null>(null);
  const clear = React.useCallback(() => setLanding(null), []);
  return {setLanding, overlay: landing ? <DropFeedback landing={landing} clear={clear}/> : null};
}

export function SavedDay({stamp}: {stamp: number}) {
  const motion = useMotion();
  const [progress] = useState(() => new Animated.Value(1));
  const dark = useColorScheme() === 'dark';
  useEffect(() => {
    if (!motion) { progress.setValue(1); return; }
    progress.setValue(0);
    const run = Animated.timing(progress,{toValue:1,duration:420,useNativeDriver:Platform.OS !== 'web',isInteraction:false});
    run.start();
    return () => run.stop();
  }, [stamp, motion, progress]);
  return <AnimatedView pointerEvents="none" style={[StyleSheet.absoluteFill,{borderWidth:2,borderRadius:12,
    borderColor:dark?'#80E9CE':'#00745F',opacity:progress.interpolate({inputRange:[0,.35,1],outputRange:[.7,1,0]})}]} />;
}
