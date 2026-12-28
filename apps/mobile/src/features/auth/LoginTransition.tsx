import { View, AnimatedView, AnimatedText } from '@/design-system/surfaces';
import React, { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import { useChatMotion } from '@/features/chat/MotionSurface';
import { getPendingCoachingQrIntent } from '@/features/coaching/pendingQrIntent';
import { useAuth } from './AuthContext';
import { getAuthenticatedHomeRoute } from './routeGuard';
import type { CurrentUserResponse } from '@/types/auth';

type Mark = { x: number; y: number; size: number };
type Flight = { source: Mark | null; progress: Animated.Value; actor: string };
type Anchor = React.ComponentRef<typeof View>;
type Transition = {
  begin: (user: CurrentUserResponse, source: Mark | null) => void;
  target: React.RefCallback<Anchor>;
  progress?: Animated.Value;
};
const Context = createContext<Transition | null>(null);
export const useLoginTransition = () => useContext(Context);

export function LoginTransitionProvider({ children }: React.PropsWithChildren) {
  const { user, status } = useAuth();
  const motion = useChatMotion();
  const [target, setTarget] = useState<Anchor | null>(null);
  const [flight, setFlight] = useState<Flight | null>(null);
  const begin = useCallback((account: CurrentUserResponse, source: Mark | null) => {
    if (!motion || getAuthenticatedHomeRoute(account) !== '/(app)' || getPendingCoachingQrIntent()) return;
    setFlight({ actor: account.id, source, progress: new Animated.Value(0) });
  }, [motion]);
  const finish = useCallback(() => setFlight(null), []);
  const active = motion && status === 'AUTHENTICATED' && user?.id === flight?.actor ? flight : null;
  if (flight && !active) setFlight(null);
  return <Context.Provider value={{ begin, target: setTarget, progress: active?.progress }}>
    {children}
    {active && <LogoFlight flight={active} target={target} finish={finish} />}
  </Context.Provider>;
}

const driver = Platform.OS !== 'web';
const size = 78;
const phases = Array.from({ length: 33 }, (_, i) => i / 32);
const breaths = phases.map(t => (1 - Math.cos(4 * Math.PI * t)) / 2);
function LogoFlight({ flight, target, finish }: {
  flight: Flight; target: Anchor | null; finish: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const { progress } = flight;
  const [destination, setDestination] = useState<Mark | null>(null);
  const [lift] = useState(() => new Animated.Value(0));
  const mid = { x: width / 2, y: height * .42, size: Math.min(134, width * .35) };
  // The keyboard can scroll the sign-in mark out of view before native measurement finishes.
  const measured = flight.source;
  const source = measured && measured.size > 0 &&
    measured.x >= measured.size/2 && measured.x <= width-measured.size/2 &&
    measured.y >= measured.size/2 && measured.y <= height-measured.size/2
    ? measured : { x:mid.x, y:mid.y, size:Math.min(size,mid.size*.58) };
  const [raised, setRaised] = useState(false);
  useLayoutEffect(() => {
    const up = Animated.timing(lift, { toValue: 1, duration: 320, easing: Easing.inOut(Easing.cubic), useNativeDriver: driver });
    up.start(({ finished }) => { if (finished) setRaised(true); });
    return () => up.stop();
  }, [lift]);

  // A delayed route may not have mounted at all when the first animation ends.
  // Wait for the actual header ref, not a fixed animation deadline.
  useLayoutEffect(() => {
    if (destination) return;
    const safety = setTimeout(finish, 10000);
    return () => clearTimeout(safety);
  }, [destination, finish]);

  useLayoutEffect(() => {
    if (!raised || !target || destination) return;
    let closed = false;
    let frame: number;
    let previous: Mark | undefined;
    const locate = () => {
      if (closed) return;
      target.measureInWindow((x,y,w,h) => {
        if (closed) return;
        const valid = w > 0 && h > 0 && x >= 0 && y >= 0 && x+w <= width && y+h <= height;
        const next = { x:x+w/2, y:y+h/2, size:w };
        // A tab or native stack can still be translating on its first layout.
        if (valid && previous && Math.abs(previous.x-next.x)<0.5 &&
            Math.abs(previous.y-next.y)<0.5 && previous.size===w) {
          setDestination(next);
          return;
        }
        previous = valid ? next : undefined;
        frame = requestAnimationFrame(locate);
      });
    };
    frame = requestAnimationFrame(locate);
    return () => { closed = true; cancelAnimationFrame(frame); };
  }, [raised, target, destination, width, height]);

  useLayoutEffect(() => {
    if (!destination) return;
    const down = Animated.timing(progress, { toValue: 1, duration: 530, easing: Easing.linear, useNativeDriver: driver });
    down.start(({finished}) => { if (finished) finish(); });
    return () => down.stop();
  }, [destination, progress, finish]);

  const [pulse] = useState(() => new Animated.Value(0));
  const [waiting, setWaiting] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [glow] = useState(() => new Animated.Value(0));
  const [caption] = useState(() => new Animated.Value(0));
  useLayoutEffect(() => {
    if (destination) return;
    const start = setTimeout(() => setWaiting(true), 500);
    const hint = setTimeout(() => setShowHint(true), 3000);
    return () => { clearTimeout(start); clearTimeout(hint); };
  }, [destination]);

  useLayoutEffect(() => {
    if (!waiting) return;
    // Two breaths per cycle. Fade the current breath into the flight instead of resetting its scale.
    const loop = Animated.loop(Animated.timing(pulse, {
      toValue: 1, duration: 2800, easing: Easing.linear, useNativeDriver: driver, isInteraction: false,
    }));
    const fadeIn = Animated.timing(glow, { toValue: 1, duration: 300, useNativeDriver: driver });
    fadeIn.start();
    loop.start();
    return () => { loop.stop(); fadeIn.stop(); };
  }, [glow, pulse, waiting]);

  useLayoutEffect(() => {
    if (!showHint) return;
    const reveal = Animated.timing(caption, { toValue: 1, duration: 200, useNativeDriver: driver });
    reveal.start();
    return () => reveal.stop();
  }, [showHint, caption]);

  const release = progress.interpolate({inputRange:[0,.35,1],outputRange:[1,0,0]});
  const breath = pulse.interpolate({ inputRange: phases, outputRange: breaths });
  const breathingScale = Animated.add(1, Animated.multiply(.08, Animated.multiply(breath,release)));
  const diameter = mid.size * 1.12;
  const ring = (second:boolean) => {
    const phase = pulse.interpolate(second
      ? {inputRange:[0,.49999,.5,1], outputRange:[.5,1,0,.5]}
      : {inputRange:[0,1], outputRange:[0,1]});
    return <AnimatedView style={[StyleSheet.absoluteFill, {
      borderRadius:diameter/2, borderWidth:1, borderColor:'#976FFF', backgroundColor:'#9965FF10',
      opacity:phase.interpolate({inputRange:[0,.22,1],outputRange:[0,.44,0]}),
      transform:[{scale:phase.interpolate({inputRange:[0,1],outputRange:[.8,2.36]})}],
    }]} />;
  };
  const position = (key: keyof Mark) => destination
    ? progress.interpolate({ inputRange:[0,.17,.40,.7,.94,1], outputRange:[0,.055,.4,.88,1,1].map(t => mid[key]+(destination[key]-mid[key])*t) })
    : lift.interpolate({ inputRange:[0,1], outputRange:[source[key],mid[key]] });
  const fade = progress.interpolate({inputRange:[0,.62,1],outputRange:[1,0,0]});
  const white = progress.interpolate({inputRange:[0,.55,.85,1],outputRange:[0,0,1,1]});
  return <View pointerEvents="auto" accessible={false} testID="login-transition" style={styles.overlay}>
    <AnimatedView style={[StyleSheet.absoluteFill,{ backgroundColor:'#FAF9FD', opacity:fade }]} />
    {waiting && <AnimatedView testID="login-waves" pointerEvents="none" style={{
      position:'absolute',left:mid.x-diameter/2,top:mid.y-diameter/2,width:diameter,height:diameter,
      opacity:Animated.multiply(glow,release),
    }}>
      <AnimatedView style={[StyleSheet.absoluteFill,{
        opacity:breath.interpolate({inputRange:[0,1],outputRange:[.4,1]}),
        transform:[{scale:breath.interpolate({inputRange:[0,1],outputRange:[.85,1.1]})}],
      }]}>
        {[1.05,1.28,1.55,1.85,2.12].map(scale => <View key={scale} style={[StyleSheet.absoluteFill,{
          borderRadius:diameter/2,backgroundColor:'#9970FF0B',transform:[{scale}],
        }]} />)}
      </AnimatedView>
      {ring(false)}
      {ring(true)}
    </AnimatedView>}
    {showHint && <AnimatedText accessibilityLiveRegion="polite" testID="login-wait-caption" style={{
      position:'absolute',top:mid.y+diameter*1.15,left:12,right:12,textAlign:'center',
      fontSize:14,color:'#706789',opacity:Animated.multiply(caption,release),
    }}>Đang chuẩn bị trang chủ…</AnimatedText>}
    <AnimatedView style={{ position:'absolute', top:-size/2, left:-size/2, width:size,height:size,
      transform:[{translateX:position('x')},{translateY:position('y')},{scale:Animated.multiply(Animated.divide(position('size'),size),breathingScale)}] }}>
      <Image accessible={false} style={styles.icon} source={require('../../../assets/brand/gymstar-mark.png')} />
      <Animated.Image accessible={false} style={[styles.icon,{opacity:white}]} source={require('../../../assets/brand/white.png')} />
    </AnimatedView>
  </View>;
}
const styles = StyleSheet.create({ overlay:{ ...StyleSheet.absoluteFill, zIndex:1000, elevation:12 }, icon:{ position:'absolute',width:size,height:size,resizeMode:'contain' } });

export function HomeArrival({ children, order }: React.PropsWithChildren<{order:number}>) {
  const progress = useLoginTransition()?.progress;
  const start = .08 + order*.115;
  const opacity = progress?.interpolate({inputRange:[start,start+.55],outputRange:[0,1],extrapolate:'clamp'});
  return <AnimatedView style={opacity && { opacity, transform:[{translateY:opacity.interpolate({inputRange:[0,1],outputRange:[16,0]})}] }}>
    {children}
  </AnimatedView>;
}
