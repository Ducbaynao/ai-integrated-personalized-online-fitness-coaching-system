import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, type LayoutChangeEvent, type NativeScrollEvent } from 'react-native';
import { useFocusEffect } from 'expo-router';

function foreground() {
  return AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
    && (Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState !== 'hidden');
}

export function useReadingFocus() {
  const [active, setActive] = useState(false);
  useFocusEffect(useCallback(() => {
    const check = () => setActive(foreground());
    check();
    const subscription = AppState.addEventListener('change', check);
    const web = Platform.OS === 'web' && typeof document !== 'undefined';
    if (web) document.addEventListener('visibilitychange', check);
    return () => {
      setActive(false);
      subscription.remove();
      if (web) document.removeEventListener('visibilitychange', check);
    };
  }, []));
  return active;
}

type Bounds = {y:number; height:number};

// Row layouts and scroll offsets share the ScrollView content coordinate system.
// Require a stable viewport and the end of the row, including for very tall messages.
export function useReadViewport(enabled: boolean) {
  const focused = useReadingFocus();
  const viewport = useRef<Bounds>({y:0, height:0});
  const layouts = useRef(new Map<string, Bounds>());
  const session = useMemo(() => ({active:enabled && focused}), [enabled, focused]);
  const [snapshot, setSnapshot] = useState<{session:typeof session; ids:Set<string>}>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    if (!session.active) return;
    timer.current = setTimeout(() => {
      const {y, height} = viewport.current;
      if (!foreground() || height <= 0) return;
      const next = new Set<string>();
      for (const [id, row] of layouts.current) {
        const end = row.y + row.height;
        const overlap = end - Math.max(y, row.y);
        if (row.height > 0 && end <= y + height + 1 && overlap >= Math.min(row.height, height) * 0.6) {
          next.add(id);
        }
      }
      setSnapshot({session, ids:next});
    }, 400);
  }, [session]);
  useEffect(() => {
    schedule();
    return () => clearTimeout(timer.current);
  }, [schedule]);
  function update() {
    setSnapshot(undefined);
    schedule();
  }
  return {
    visible: snapshot?.session === session ? snapshot.ids : undefined, active: session.active,
    row(id:string, event:LayoutChangeEvent) {
      const {y,height} = event.nativeEvent.layout;
      layouts.current.set(id,{y,height});
      update();
    },
    layout(event:LayoutChangeEvent) {
      viewport.current.height = event.nativeEvent.layout.height;
      update();
    },
    scroll(event:NativeScrollEvent) {
      viewport.current = {y:event.contentOffset.y, height:event.layoutMeasurement.height};
      update();
    },
  };
}
