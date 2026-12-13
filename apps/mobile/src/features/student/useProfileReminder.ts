import { useSyncExternalStore } from 'react';
import { getAuthSessionBinding } from '@/services/apiClient';

let deferred: string | null = null;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useProfileReminder(actor?: string) {
  const key = actor + ':' + getAuthSessionBinding().authEpoch;
  const later = useSyncExternalStore(subscribe, () => deferred === key, () => false);
  return { later, defer: () => {
    if (!actor) return;
    deferred = key;
    listeners.forEach(listener => listener());
  }};
}
