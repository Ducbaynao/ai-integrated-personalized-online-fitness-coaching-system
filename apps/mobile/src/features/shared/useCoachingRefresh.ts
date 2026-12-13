import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

const schedules = new Set(['appointments', 'workout-schedule-proposals',
  'workout-schedule-change-proposals', 'planned-workouts']);

export function refreshOnRoute(path: string, key: readonly unknown[]) {
  const root = String(key[0]);
  if (root === 'appointments' && key.includes('participants')) return false;
  if (schedules.has(root)) return path === '/' || /appointments|schedule|workouts|coaching|calendar|planner|personalize|change-proposals/.test(path);
  if (root === 'nutrition-strategy') return !key.includes('catalog') && /nutrition|personalize/.test(path);
  if (root === 'workout-plans') return /workout|program/.test(path) && !key.includes('versions');
  return root === 'coaching' && ['relationship', 'relationships', 'sharing'].includes(String(key[1])) &&
    !key.includes('history') && /coaching|appointments/.test(path);
}

// One clock per authenticated stack, including Back to an already mounted list.
export function useCoachingRefresh(path: string, actor?: string) {
  const client = useQueryClient();
  useEffect(() => {
    if (!actor) return;
    const refresh = (tick = false) => {
      if (AppState.currentState === 'background' || (typeof document !== 'undefined' && document.hidden)) return;
      void client.refetchQueries({type: 'active', predicate: query =>
        query.state.fetchStatus === 'idle' && query.state.status === 'success' &&
        (!tick || Date.now() - query.state.dataUpdatedAt > 10000) &&
        refreshOnRoute(path, query.queryKey)}, {cancelRefetch: false});
    };
    const focus = () => refresh();
    focus();
    const timer = setInterval(() => refresh(true), 15000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', focus);
    return () => {
      clearInterval(timer);
      subscription.remove();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', focus);
    };
  }, [client, path, actor]);
}
