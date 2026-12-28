import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import type { AuthSessionBinding } from '@/services/apiClient';
import { experienceApi, type Experience, type RankUp } from '@/services/experienceApi';
import { RankCelebration } from './RankCelebration';

type State = {
  api: ReturnType<typeof experienceApi>;
  summary?: Experience;
  failed: boolean;
  retry: () => void;
};

const ExperienceContext = createContext<State | null>(null);
export const useExperience = () => useContext(ExperienceContext);

// Mounted once under the authenticated session key, including outside the profile tab.
export function ExperienceProvider({ actorId, binding, children }: React.PropsWithChildren<{
  actorId?: string;
  binding: AuthSessionBinding;
}>) {
  const { privateGate } = useAuth();
  const { authEpoch, capabilityEpoch } = binding;
  const api = useMemo(() => experienceApi(actorId ?? '', { authEpoch, capabilityEpoch }),
    [actorId, authEpoch, capabilityEpoch]);
  const client = useQueryClient();
  // AuthContext closes this gate on background and reopens it after a verified resume.
  // Stale queries refetch automatically when re-enabled.
  const enabled = !!actorId && !privateGate;
  const summary = useQuery({
    queryKey: [...api.key, 'summary'],
    queryFn: ({ signal }) => api.summary(signal),
    enabled,
    gcTime: 0,
  });
  const data = enabled && !summary.isError ? summary.data : undefined;
  // Wait for the server to reconcile closed days before asking for the new day's events.
  const eventsKey = [...api.key, 'rank-ups', data?.today, data?.currentRank.code] as const;
  const events = useQuery({
    queryKey: eventsKey,
    queryFn: ({ signal }) => api.rankUps(signal),
    enabled: !!data,
    gcTime: 0,
  });

  const rollover = data?.nextRolloverAt;
  const refetch = summary.refetch;
  useEffect(() => {
    if (!rollover) return;
    const delay = Date.parse(rollover) - Date.now();
    // On a fast device clock avoid a tight loop until the server crosses midnight.
    const timer = setTimeout(() => void refetch(), delay > 0 ? delay + 500 : 60_000);
    return () => clearTimeout(timer);
  }, [rollover, refetch, summary.dataUpdatedAt]);

  const acknowledge = async (id: string) => {
    await api.acknowledge(id);
    // An older pending-events response must not make an acknowledged event reappear.
    await client.cancelQueries({ queryKey: eventsKey });
    client.setQueryData<RankUp[]>(eventsKey, old => old?.filter(event => event.id !== id));
  };

  const event = !events.isError && events.data?.[0];
  return (
    <ExperienceContext.Provider value={enabled ? {
      api, summary: data, failed: summary.isError, retry: () => void refetch(),
    } : null}>
      {children}
      {data && event && event.rank.minExp <= data.totalExp ? (
        <RankCelebration key={event.id} event={event} summary={data} acknowledge={acknowledge} />
      ) : null}
    </ExperienceContext.Provider>
  );
}
