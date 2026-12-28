import {useState} from 'react';
import { useDelayedName } from '../chat/connectionData';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { coachingApi } from '@/services/coachingApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { ApiError } from '@/types/auth';
import { queryReadScope, assertQueryReadScope } from '@/features/shared/queryReadScope';
import type { CoachingRelationship } from '@/types/coaching';

export type PlannerPerson = CoachingRelationship & { periodId: string; writable: boolean; grantVersion: number | null };

export function foldName(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').trim();
}

export async function plannerPerson(actor: string, id: string, scope: ReturnType<typeof queryReadScope>): Promise<PlannerPerson | null> {
  assertQueryReadScope(scope);
  try {
    const {relationship: rel, currentPeriod: period} = await coachingApi.getRelationship(id, scope);
    assertQueryReadScope(scope);
    if (rel?.id !== id || rel.status !== 'ACTIVE' || rel.trainerId !== actor ||
        period?.mode !== 'HUMAN_COACH' || period.endedAt || period.relationshipId !== id || period.trainerId !== actor) return null;
    const summary = await coachingApi.getSharingSummary(id, scope);
    assertQueryReadScope(scope);
    const grant = summary.items.find(g => g.dataScope === 'WORKOUT_PLAN');
    if (summary.relationshipId !== id || summary.relationshipStatus !== 'ACTIVE' ||
        grant?.state !== 'ALLOWED' || !grant.accessLevel) return null;
    return {...rel, periodId: period.id, grantVersion: grant.version,
      writable: ['CONTRIBUTE','MANAGE'].includes(grant.accessLevel)};
  } catch (error) {
    if (error instanceof ApiError && [403,404].includes(error.status)) return null;
    throw error;
  }
}

function useRosterPage(actor:string, enabled:boolean, query:string) {
  const binding = getAuthSessionBinding();
  const key = ['planner-relationships', actor, binding.authEpoch, binding.capabilityEpoch];
  const roster = useInfiniteQuery({
    queryKey: [...key, 'roster',query], enabled, staleTime:5000, refetchInterval:45000, refetchOnWindowFocus:'always',gcTime:0, retry:false, initialPageParam:0,
    queryFn: async ({pageParam, signal}) => {
      const scope = queryReadScope(binding,signal);
      const result = await coachingApi.getRelationships(pageParam, 20, scope,query,true);
      assertQueryReadScope(scope);
      const people: PlannerPerson[] = [];
      const active = result.items.filter(row=>row.trainerId === actor && row.status === 'ACTIVE');
      for(const row of active) {
        if(row.periodId && row.workoutAccess && row.counterparty.userId===row.studentId)
          people.push({...row,periodId:row.periodId,grantVersion:row.grantVersion??null,
            writable:row.workoutAccess==='CONTRIBUTE' || row.workoutAccess==='MANAGE'});
      }
      // Older deployments omit all access fields. A null value on a modern response denies access.
      const legacy=active.filter(row=>!('periodId' in row) && !('workoutAccess' in row));
      for (let i=0; i<legacy.length && !query; i+=3) {
        const batch = await Promise.all(legacy.slice(i,i+3).map(row=>plannerPerson(actor,row.id,scope)));
        people.push(...batch.filter((row):row is PlannerPerson=>!!row));
      }
      return {people, next: result.items.length === (result.size||20) ? pageParam+1 : undefined};
    },
    getNextPageParam: page => page.next,
  });
  const people = Array.from(new Map(roster.data?.pages.flatMap(page=>page.people.map(p=>[p.id,p] as const))).values());
  return {roster, people:roster.isError && !roster.isFetchNextPageError ? [] : people};
}

export function usePlannerRoster(actor: string, trainer: boolean, target: string | null | undefined, list=true) {
  const binding = getAuthSessionBinding();
  const key = ['planner-relationships', actor, binding.authEpoch, binding.capabilityEpoch];
  const [term,search]=useState('');
  const query=useDelayedName(term);
  // The proposal inbox must stay scoped to the roster while the picker searches.
  const enabled = list && trainer && !!actor;
  const directory = useRosterPage(actor,enabled,'');
  const filtered = useRosterPage(actor,enabled && !!query,query);
  const current = useQuery({
    queryKey:[...key, 'selected', target], enabled:trainer && !!target, retry:false, gcTime:0,
    refetchInterval:20000, refetchOnReconnect:'always',refetchOnWindowFocus:'always',
    queryFn: ({signal})=>plannerPerson(actor,target!,queryReadScope(binding,signal)),
  });
  return {term,search,searching:query!==term.trim().slice(0,120),
    ...(query ? filtered : directory), directory, current};
}
