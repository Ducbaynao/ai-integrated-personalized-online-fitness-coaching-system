import { request, type AuthSessionBinding } from '@/services/apiClient';

export type RankCode = 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM' | 'DIAMOND' | 'LEGEND';
export type Rank = { code: RankCode; name: string; minExp: number };
export type RankUp = { id: string; rank: Rank; day: string; earnedAt: string };
export type Experience = {
  totalExp: number;
  currentRank: Rank;
  nextRank: Rank | null;
  remainingExp: number | null;
  expPerDay: number;
  pendingExp: number;
  today: string;
  timezone: string;
  nextRolloverAt: string;
};

export function experienceApi(actorId: string, binding: AuthSessionBinding) {
  const { authEpoch, capabilityEpoch } = binding;
  const session = { expectedAuthEpoch: authEpoch, expectedCapabilityEpoch: capabilityEpoch };
  const path = '/me/experience';
  const key = ['experience', actorId, authEpoch, capabilityEpoch] as const;

  return {
    key,
    summary: (signal: AbortSignal) => request<Experience>(path, { ...session, signal }),
    ranks: (signal: AbortSignal) => request<Rank[]>(path + '/ranks', { ...session, signal }),
    rankUps: (signal: AbortSignal) => request<RankUp[]>(path + '/rank-ups', { ...session, signal }),
    acknowledge: (id: string) => request<void>(
      path + '/rank-ups/' + encodeURIComponent(id) + '/acknowledgement',
      { ...session, method: 'POST' },
    ),
  };
}
