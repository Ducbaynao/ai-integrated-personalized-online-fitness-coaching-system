import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const key = 'gymstar.feedback.v1';
type Options = { motion: boolean; vibration: boolean };
let options: Options = { motion: true, vibration: true };
let reduced = false;
let disconnect: (() => void) | undefined;
let ready = false;
let error = false;
let writes = Promise.resolve();
const subscribers = new Set<() => void>();
const initial = { ...options, reduced, ready, error };
let state = initial;
const snapshot = () => state;
function notify() {
  state = { ...options, reduced, ready, error };
  subscribers.forEach(fn => fn());
}
function subscribe(fn: () => void) {
  subscribers.add(fn);
  if (subscribers.size === 1) disconnect = observeMotion();
  return () => {
    subscribers.delete(fn);
    if (!subscribers.size) disconnect?.();
  };
}

export const motionEnabled = () => options.motion && !reduced;
export const vibrationEnabled = () => options.vibration && Platform.OS !== 'web';
export function useMotion() {
  return useSyncExternalStore(subscribe, motionEnabled, () => false);
}
export function useFeedback() {
  return useSyncExternalStore(subscribe, snapshot, () => initial);
}

export async function restoreFeedback() {
  if (ready) return;
  try {
    const raw = Platform.OS === 'web' ? window.localStorage.getItem(key) : await SecureStore.getItemAsync(key);
    if (ready) return;
    if (raw) {
      const saved = JSON.parse(raw);
      options = { motion: saved?.motion !== false, vibration: saved?.vibration !== false };
    }
  } catch { error = true; }
  finally { ready = true; notify(); }
}

export function changeFeedback(name: keyof Options, value: boolean) {
  options = { ...options, [name]: value };
  const current = options;
  notify();
  writes = writes.then(async () => {
    try {
      if (Platform.OS === 'web') window.localStorage.setItem(key, JSON.stringify(current));
      else await SecureStore.setItemAsync(key, JSON.stringify(current));
      error = false;
    } catch { error = true; }
    if (options === current) notify();
  });
  return writes;
}

// The OS always takes precedence, including changes while a screen is open.
function observeMotion() {
  const media = Platform.OS === 'web' && typeof window !== 'undefined'
    ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined;
  let active = true;
  let changed = false;
  const update = (value: boolean) => {
    if (!active) return;
    changed = true;
    if (value !== reduced) { reduced = value; notify(); }
  };
  if (media) {
    const sync = () => update(media.matches);
    sync();
    media.addEventListener?.('change', sync);
    return () => media.removeEventListener?.('change', sync);
  }
  const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', update);
  void AccessibilityInfo.isReduceMotionEnabled?.()?.then(value => {
    if (!changed) update(value);
  }).catch(() => {});
  return () => { active = false; sub?.remove?.(); };
}
