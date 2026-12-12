import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TrainerWorkoutHistory } from '@/features/coaching/TrainerWorkoutHistory';
import { coachingApi } from '@/services/coachingApi';
import { workoutExecutionApi } from '@/services/workoutExecutionApi';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn() }),
  useFocusEffect: (callback: () => () => void) => jest.requireActual('react').useEffect(callback, [callback]),
}));
jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'actor', status: 'ACTIVE', capabilities: { canCoach: true, hasStudentProfile: true } },
    activeCapability: 'TRAINER' }),
}));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 5, capabilityEpoch: 7 }) }));
jest.mock('@/services/coachingApi', () => ({ coachingApi: { getRelationship: jest.fn(), getSharingSummary: jest.fn() } }));
jest.mock('@/features/workout-execution/WorkoutExecutionScreen', () => ({ WorkoutExecutionDetailScreen: () => null }));
jest.mock('@/services/workoutExecutionApi', () => ({ WORKOUT_EXECUTION_PAGE_SIZE: 20, workoutExecutionApi: { history: jest.fn() } }));

const waitFor = async (predicate: () => boolean) => {
  for (let i = 0; i < 50 && !predicate(); i++) {
    await renderer.act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
  expect(predicate()).toBe(true);
};

it('uses the verified relationship, pages, and evicts the trainer cache when sharing is revoked', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const key = ['workout-executions', 'trainer'];
  const access = { dataScope: 'WORKOUT_HISTORY', state: 'ALLOWED', decision: 'ALLOW',
    permissionId: 'grant', version: 1, accessLevel: 'VIEW', historyFrom: '2026-01-01T00:00:00Z' };
  (coachingApi.getRelationship as jest.Mock).mockResolvedValue({
    relationship: { id: 'rel', studentId: 'subject', status: 'ACTIVE', trainerId: 'actor' },
    currentPeriod: { id: 'period', relationshipId: 'rel', trainerId: 'actor', mode: 'HUMAN_COACH' },
  });
  const summary = { relationshipId: 'rel', relationshipStatus: 'ACTIVE', items: [access] };
  (coachingApi.getSharingSummary as jest.Mock).mockResolvedValue(summary);
  (workoutExecutionApi.history as jest.Mock).mockImplementation((page: number) => Promise.resolve({
    page, totalPages: 2, items: [{ studentId: 'subject', executionId: 'log-' + page, status: 'COMPLETED' }],
  }));
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => {
    tree = renderer.create(<QueryClientProvider client={client}><TrainerWorkoutHistory relationshipId="rel" /></QueryClientProvider>);
  });
  const shown = (id: string) => tree.root.findAllByProps({ testID: id }).length > 0;
  try {
    await waitFor(() => shown('workout-history-log-0'));
    expect(client.getQueryCache().findAll({ queryKey: key })[0].queryKey[2]).toMatchObject({
      actor: 'actor', student: 'subject', grant: 'grant', period: 'period', authEpoch: 5, capabilityEpoch: 7,
    });
    await renderer.act(async () => { await tree.root.findByProps({ accessibilityLabel: 'Tải thêm lịch sử' }).props.onPress(); });
    await waitFor(() => shown('workout-history-log-1'));
    expect(workoutExecutionApi.history).toHaveBeenLastCalledWith(1, 20, 'subject', expect.objectContaining({ aborted: false }));
    (coachingApi.getSharingSummary as jest.Mock).mockResolvedValue({ ...summary, items: [{ ...access, state: 'REVOKED' }] });
    await renderer.act(async () => { await client.invalidateQueries({ queryKey: ['coaching', 'workout-access'] }); });
    await waitFor(() => !shown('workout-history-screen') && client.getQueryCache().findAll({ queryKey: key }).length === 0);
  } finally {
    renderer.act(() => tree.unmount());
    client.clear();
  }
});
