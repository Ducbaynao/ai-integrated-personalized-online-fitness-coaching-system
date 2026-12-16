import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useProposalAcceptance } from '@/features/workout-schedule-proposals/useProposalAcceptance';
import { coachingApi } from '@/services/coachingApi';

jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
jest.mock('@/services/coachingApi', () => ({ coachingApi: {
  getCurrentContext: async () => ({
    relationship: { id: 'r', status: 'ACTIVE', trainerId: 'coach', studentId: 'student' },
    currentPeriod: { id: 'period', relationshipId: 'r', mode: 'HUMAN_COACH', trainerId: 'coach' },
  }),
  getSharingSummary: jest.fn(),
} }));

const sharing = coachingApi.getSharingSummary as jest.Mock;
function grant(level: string) {
  return { relationshipId: 'r', relationshipStatus: 'ACTIVE', items: [
    { dataScope: 'WORKOUT_PLAN', state: level === 'REVOKED' ? 'REVOKED' : 'ALLOWED', accessLevel: level },
  ] };
}

it.each(['VIEW', 'REVOKED', 'CONTRIBUTE', 'MANAGE', 'OFFLINE', 'STALE'])(
  'checks %s access and updates the decision on refetch', async level => {
    const client = new QueryClient();
    const source = { studentId: 'student', status: 'PENDING', coachingPeriodId: 'period',
      proposingTrainerId: level === 'STALE' ? 'previous' : 'coach' };
    let reason: string | null = 'pending';
    function Probe() {
      reason = useProposalAcceptance('student', source);
      return null;
    }
    sharing.mockResolvedValue(grant(level));
    if (level === 'OFFLINE') sharing.mockRejectedValueOnce(new Error('offline'));
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
    });
    async function settle() {
      await renderer.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    }
    try {
      await settle();
      expect(reason === null).toBe(['CONTRIBUTE','MANAGE'].includes(level));
      if (level === 'STALE') return;
      sharing.mockResolvedValue(grant('MANAGE'));
      await renderer.act(async () => { await client.invalidateQueries(); });
      await settle();
      expect(reason).toBeNull();
      sharing.mockResolvedValue(grant('VIEW'));
      await renderer.act(async () => { await client.invalidateQueries(); });
      await settle();
      expect(reason).toContain('HLV');
    } finally {
      renderer.act(() => tree.unmount());
      client.clear();
    }
  },
);
