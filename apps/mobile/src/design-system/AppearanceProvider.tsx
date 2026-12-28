import { restoreFeedback, motionEnabled, useMotion } from '@/design-system/feedback';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, useColorScheme as useSystem, useWindowDimensions, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { getSemanticColors } from './tokens/colors';
import { AppearanceContext, type Mode, type Origin } from './appearance';

const KEY = 'gymstar.appearance.v1';
function read() {
  return Platform.OS === 'web' ? window.localStorage.getItem(KEY) : SecureStore.getItemAsync(KEY);
}
async function save(mode: Mode) {
  if (Platform.OS === 'web') window.localStorage.setItem(KEY, mode);
  else await SecureStore.setItemAsync(KEY, mode);
}

export function AppearanceProvider({ children }: React.PropsWithChildren) {
  const system = useSystem();
  const [mode, setMode] = useState<Mode>('light');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [origin, setOrigin] = useState<Origin>();
  const [motion] = useState(() => new Animated.Value(0));
  const allowMotion = useMotion();
  const writes = useRef(Promise.resolve());
  const { width, height } = useWindowDimensions();
  const dark = mode === 'system' ? system === 'dark' : mode === 'dark';
  const palette = getSemanticColors(dark);
  useEffect(() => {
    let active = true;
    async function restore() {
      try {
        const stored = await read();
        if (active && (stored === 'system' || stored === 'dark' || stored === 'light')) setMode(stored);
      } catch { if (active) setError(true); }
      finally { if (active) setReady(true); }
    }

    void restoreFeedback().then(restore);
    return () => { active = false; };
  }, []);
  const choose = useCallback((next: Mode, point?: Origin) => {
    if (point && motionEnabled() && dark !== (next === 'system' ? system === 'dark' : next === 'dark')) {
      motion.stopAnimation();
      motion.setValue(0);
      setOrigin(point);
      Animated.timing(motion, { toValue: 1, duration: 480, useNativeDriver: Platform.OS !== 'web' })
        .start(({finished}) => { if (finished) setOrigin(undefined); });
    }
    setMode(next);
    writes.current = writes.current.then(() => save(next)).then(() => setError(false), () => setError(true));
  }, [dark, motion, system]);
  const value = useMemo(() => ({ mode, dark, choose, error }), [mode, dark, choose, error]);
  const nav = useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, background: palette.canvas, card: palette.surface,
      text: palette.textPrimary, border: palette.border, primary: palette.primary } };
  }, [palette, dark]);
  if (!ready) return null;
  return <AppearanceContext.Provider value={value}>
    <ThemeProvider value={nav}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {children}
      {allowMotion && origin && <View pointerEvents="none" style={[StyleSheet.absoluteFill, {overflow:'hidden', zIndex:9999}]}>
        <Animated.View style={{ position:'absolute', left:origin.x-50, top:origin.y-50, width:100, height:100,
          borderRadius:50, backgroundColor:dark ? '#a18aff' : '#fff',
          opacity:motion.interpolate({inputRange:[0,0.45,1],outputRange:[0.36,0.18,0]}),
          transform:[{scale:motion.interpolate({inputRange:[0,1],outputRange:[0.2,Math.hypot(width,height)/50]})}] }} />
      </View>}
    </ThemeProvider>
  </AppearanceContext.Provider>;
}
