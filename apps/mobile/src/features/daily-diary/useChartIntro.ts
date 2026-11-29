import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getAuthSessionBinding } from '@/services/apiClient';

let session = -1;
const played = new Set<string>();
/** Presentation only. Accessibility always receives final values, never these frames. */
export function useChartIntro(card: string, ready: boolean) {
  const { authEpoch } = getAuthSessionBinding();
  const [progress, setProgress] = useState(1);
  const frame = useRef<number | null>(null);
  useFocusEffect(useCallback(() => {
    if (session !== authEpoch) { session = authEpoch; played.clear(); }
    if (!ready || played.has(card)) return;
    played.add(card);
    let start: number | null = null;
    let live = true;
    setProgress(0);
    const step = (now: number) => {
      if (!live) return;
      start ??= now;
      const t = Math.min(1, (now - start) / 1500);
      setProgress(1 - Math.pow(1 - t, 3));
      if (t < 1) frame.current = requestAnimationFrame(step);
      else frame.current = null;
    };
    frame.current = requestAnimationFrame(step);
    return () => {
      live = false;
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      setProgress(1);
    };
  }, [authEpoch, card, ready]));
  return progress;
}
