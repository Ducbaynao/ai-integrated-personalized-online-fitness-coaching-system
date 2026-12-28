import { createContext, useEffect, useState } from 'react';
import { useInfiniteQuery, type QueryClient } from '@tanstack/react-query';
import { coachingApi } from '@/services/coachingApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { queryReadScope } from '@/features/shared/queryReadScope';
import type { CoachingRelationship } from '@/types/coaching';
import type { ChatConversation } from '@/services/chatApi';

export const InvitationContext = createContext({ since: Number.POSITIVE_INFINITY, pending: false, visible: (_id: string) => {} });

export function useDelayedName(value: string) {
  const [name, setName] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setName(value.trim().slice(0,120)), 300);
    return () => clearTimeout(timer);
  }, [value]);
  return name;
}

type List = 'INCOMING' | 'OUTGOING' | 'contacts';
export function useConnectionList(actor: string, role: string, list: List, term = '') {
  const binding = getAuthSessionBinding();
  const result = useInfiniteQuery({
    queryKey: ['connection-list', actor, binding.authEpoch, binding.capabilityEpoch, role, list, term],
    enabled: !!actor, gcTime: 0, retry: false, initialPageParam: 0, staleTime: 5000,
    refetchInterval: 45000, refetchOnReconnect: 'always',
    queryFn: ({pageParam, signal}) => {
      const scope = queryReadScope(binding, signal);
      return list === 'contacts' ? coachingApi.getRelationships(pageParam,20,scope,term,true)
        : coachingApi.getPending(list,pageParam,20,scope);
    },
    getNextPageParam: page => page.items.length === page.size ? page.page + 1 : undefined,
  });
  const rows = result.isError && !result.isFetchNextPageError ? [] : Array.from(new Map(
    result.data?.pages.flatMap(page => page.items.map(item => [item.id, item] as const))).values());
  return {...result, rows};
}

export function usableContact(row: CoachingRelationship, actor: string) {
  return row.status === 'ACTIVE' && !!row.periodId &&
    (row.studentId === actor && row.counterparty.userId === row.trainerId ||
     row.trainerId === actor && row.counterparty.userId === row.studentId);
}
export function matchesConversation(row: CoachingRelationship, thread: ChatConversation) {
  return row.periodId === thread.coachingPeriodId && row.trainerId === thread.trainerId && row.studentId === thread.studentId;
}
export const calendarPath = (row: CoachingRelationship) =>
  `/personalize?relationshipId=${row.id}&periodId=${row.periodId}&studentId=${row.studentId}&fromMessages=1`;
export const composePath = (row: CoachingRelationship) => `/chat/new?studentId=${row.studentId}&periodId=${row.periodId}`;

// Several mounted chat surfaces can observe the same commit. Share one trailing reconciliation.
const scheduled = new WeakMap<QueryClient, Map<string, ReturnType<typeof setTimeout>>>();
export function reconcileConnections(cache: QueryClient, actor: string) {
  let timers = scheduled.get(cache);
  if (!timers) { timers = new Map(); scheduled.set(cache, timers); }
  const binding = getAuthSessionBinding();
  const id = [actor,binding.authEpoch,binding.capabilityEpoch].join('/');
  if (timers.has(id)) return;
  timers.set(id, setTimeout(() => {
    timers.delete(id);
    if (!queryReadScope(binding).shouldContinue()) return;
    void cache.invalidateQueries({predicate: ({queryKey: key}) => {
      if (key[0] === 'coaching') return ['relationships','relationship','sharing','current','pending'].includes(String(key[1]));
      if (key[0]==='period-thread') return key[2]===actor;
      if (key[1] !== actor) return false;
      if (key[0]==='schedule-notice') return key[2]===binding.authEpoch && key[3]===binding.capabilityEpoch;
      if (key[0]==='planner-proposals') return key.at(-1)==='context';
      return ['friend-coaching','connection-list','connection-target','planner-relationships','chat-participants','qr-state'].includes(String(key[0]))
        || key.includes('coach-current') || key.includes('coaching-threads');
    }});
  }, 100));
}
