import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

const schedules = new Set(['appointments', 'workout-schedule-proposals',
  'workout-schedule-change-proposals', 'planned-workouts', 'workout-recurrence',
  'planner-proposals', 'planner-trainer-month']);

export function refreshOnRoute(path: string, key: readonly unknown[]) {
  const root = String(key[0]);
  if (root === 'appointments' && key.includes('participants')) return false;
  if (root === 'daily-diary' && key[1] === 'month-schedule') return path === '/' || path === '/personalize';
  if (schedules.has(root)) return path === '/' || /series|appointments|schedule|workouts|coaching|calendar|planner|personalize|change-proposals/.test(path);
  if (root === 'nutrition-strategy') return !key.includes('catalog') && /nutrition|personalize/.test(path);
  if (root === 'workout-plans') return /workout|program/.test(path) && !key.includes('versions');
  return root === 'coaching' && ['relationship', 'relationships', 'sharing'].includes(String(key[1])) &&
    !key.includes('history') && /coaching|appointments/.test(path);
}

export function canRefresh(status: string, error: unknown) {
  const code = (error as {status?: number} | null)?.status;
  return status === 'success' || (status === 'error' &&
    (!code || code >= 500 || code === 408 || code === 429));
}

export function invalidatePlanner(client: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    ['planner-proposals'], ['daily-diary', 'month-schedule'], ['planner-trainer-month'],
  ].map(queryKey => client.invalidateQueries({ queryKey })));
}

export function minimumAge(path: string, key: readonly unknown[]) {
  const root = String(key[0]);
  if ((root === 'planner-proposals' && path === '/personalize') ||
      (root === 'appointments' && (path === '/' || path.includes('appointments'))) ||
      (root.startsWith('workout-schedule-') && path.includes('proposals')) ||
      (root === 'workout-recurrence' && path.includes('series')) ||
      (root === 'planned-workouts' && path.includes('schedule'))) return 2000;
  return 14000;
}

// One clock per authenticated stack, including Back to an already mounted list.
export function useCoachingRefresh(path: string, actor?: string) {
  const client = useQueryClient();
  useEffect(() => {
    if (!actor) return;
    const refresh = (tick = false) => {
      if (AppState.currentState === 'background' || (typeof document !== 'undefined' && document.hidden)) return;
      void client.refetchQueries({type: 'active', predicate: query =>
        query.state.fetchStatus === 'idle' && canRefresh(query.state.status, query.state.error) &&
        (!tick || Date.now() - Math.max(query.state.dataUpdatedAt, query.state.errorUpdatedAt) >= minimumAge(path, query.queryKey)) &&
        refreshOnRoute(path, query.queryKey)}, {cancelRefetch: false});
    };
    const focus = () => refresh();
    focus();
    if (typeof window !== 'undefined') window.addEventListener?.('online', focus);
    const timer = setInterval(() => refresh(true), 4000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', focus);
    return () => {
      clearInterval(timer);
      subscription.remove();
      if (typeof window !== 'undefined') window.removeEventListener?.('online', focus);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', focus);
    };
  }, [client, path, actor]);
}
