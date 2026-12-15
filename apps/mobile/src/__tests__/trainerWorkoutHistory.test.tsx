import { MeasurementsScreen } from '@/features/measurements/MeasurementsScreen';
import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TrainerWorkoutHistory } from '@/features/coaching/TrainerWorkoutHistory';
import { coachingApi } from '@/services/coachingApi';
import { workoutExecutionApi } from '@/services/workoutExecutionApi';

let mockPath = '/coaching/rel/workout-history';
jest.mock('@/features/measurements/MeasurementsScreen', () => ({ MeasurementsScreen: () => null }));
jest.mock('expo-router', () => ({
  usePathname: () => mockPath,
  useRouter: () => ({ push: (path: string) => { mockPath = path; } }),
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

it('shows loading while cached access is checked again on detail mount', async () => {
  const client = new QueryClient();
  const key = ['coaching', 'workout-access', 'actor', 'rel', { authEpoch: 5, capabilityEpoch: 7 }];
  client.setQueryData(key, { student: 'subject' });
  (coachingApi.getRelationship as jest.Mock).mockImplementationOnce(() => new Promise(() => {}));
  let tree!: renderer.ReactTestRenderer;
  mockPath = '/coaching/rel/workout-history/log-34';
  try {
    await renderer.act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}>
        <TrainerWorkoutHistory relationshipId="rel" executionId="log-34" />
      </QueryClientProvider>);
    });
    expect(client.isFetching({ queryKey: key })).toBe(1);
    expect(JSON.stringify(tree.toJSON())).toContain('Đang tải dữ liệu');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Chưa có quyền');
  } finally {
    renderer.act(() => tree.unmount());
    client.clear();
    mockPath = '/coaching/rel/workout-history';
  }
});

it.each([true, false])('pages and evicts history on revocation (implicit=%s)', async implicit => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  (workoutExecutionApi.history as jest.Mock).mockClear();
  const key = ['workout-executions', 'trainer'];
  const access = { dataScope: 'WORKOUT_HISTORY', state: 'ALLOWED', decision: 'ALLOW',
    permissionId: implicit ? null : 'grant', version: implicit ? null : 1, validFrom: '2026-01-01T00:00:00Z', accessLevel: 'VIEW', historyFrom: '2026-01-01T00:00:00Z' };
  (coachingApi.getRelationship as jest.Mock).mockResolvedValue({
    relationship: { id: 'rel', studentId: 'subject', status: 'ACTIVE', trainerId: 'actor' },
    currentPeriod: { startedAt: '2026-01-01T00:00:00Z', id: 'period', relationshipId: 'rel', trainerId: 'actor', mode: 'HUMAN_COACH' },
  });
  const summary = { relationshipId: 'rel', relationshipStatus: 'ACTIVE', items: [access] };
  (coachingApi.getSharingSummary as jest.Mock).mockResolvedValue(summary);
  (workoutExecutionApi.history as jest.Mock).mockImplementation((page: number) => Promise.resolve({
    page, totalPages: 2, items: Array.from({length: page ? 15 : 20}, (_, i) =>
      ({ studentId: 'subject', executionId: 'log-' + (20 * page + i), performedStartedAt: '2026-01-01T00:00:00Z', status: 'COMPLETED' })),
  }));
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => {
    tree = renderer.create(<QueryClientProvider client={client}><TrainerWorkoutHistory relationshipId="rel" /></QueryClientProvider>);
  });
  const shown = (id: string) => tree.root.findAllByProps({ testID: id }).length > 0;
  try {
    await waitFor(() => shown('workout-history-log-0'));
    expect(client.getQueryCache().findAll({ queryKey: key })[0].queryKey[2]).toMatchObject({
      actor: 'actor', student: 'subject', grant: implicit ? null : 'grant', period: 'period', authEpoch: 5, capabilityEpoch: 7,
    });
    await renderer.act(async () => { await tree.root.findByProps({ accessibilityLabel: 'Tải thêm lịch sử' }).props.onPress(); });
    await waitFor(() => shown('workout-history-log-34'));
    const scroll = tree.root.findByProps({testID: 'workout-history-screen'});
    const renderPath = () => tree.update(<QueryClientProvider client={client}>
      <TrainerWorkoutHistory relationshipId="rel" />
      {mockPath.endsWith('/log-34') ? <TrainerWorkoutHistory relationshipId="rel" executionId="log-34" /> : null}
    </QueryClientProvider>);
    await renderer.act(async () => {
      tree.root.findByProps({testID: 'workout-history-log-34'}).props.onPress();
      renderPath();
    });
    expect(mockPath).toBe('/coaching/rel/workout-history/log-34');
    await renderer.act(async () => { mockPath = '/coaching/rel/workout-history'; renderPath(); });
    expect(tree.root.findByProps({testID: 'workout-history-screen'})).toBe(scroll);
    for (let i = 0; i < 35; i++) expect(shown('workout-history-log-' + i)).toBe(true);
    expect(workoutExecutionApi.history).toHaveBeenCalledTimes(2);
    expect(workoutExecutionApi.history).toHaveBeenLastCalledWith(1, 20, 'subject', expect.objectContaining({ aborted: false }));
    (coachingApi.getSharingSummary as jest.Mock).mockResolvedValue({ ...summary, items: [{ ...access, state: 'REVOKED' }] });
    await renderer.act(async () => { await client.invalidateQueries({ queryKey: ['coaching', 'workout-access'] }); });
    await waitFor(() => !shown('workout-history-screen') && client.getQueryCache().findAll({ queryKey: key }).length === 0);
  } finally {
    renderer.act(() => tree.unmount());
    client.clear();
  }
});

it.each([true, false])('drops read-only measurements on switch or scope loss (implicit=%s)', async implicit => {
  const client = new QueryClient();
  const read = (id: string) => {
    mockPath = '/coaching/' + id + '/measurements';
    return <QueryClientProvider client={client}><TrainerWorkoutHistory relationshipId={id} measurements /></QueryClientProvider>;
  };
  (coachingApi.getRelationship as jest.Mock).mockImplementation(async (id: string) => ({
    relationship: {id, studentId: 'subject-' + id, trainerId: 'actor', status: 'ACTIVE'},
    currentPeriod: {startedAt: '2026-01-01T00:00:00Z', id: 'period-' + id, relationshipId: id, trainerId: 'actor', mode: 'HUMAN_COACH'},
  }));
  (coachingApi.getSharingSummary as jest.Mock).mockImplementation(async (id: string) => ({
    relationshipId: id, relationshipStatus: 'ACTIVE', items: [{dataScope: 'BODY_METRICS', decision: 'ALLOW',
      state: 'ALLOWED', permissionId: implicit ? null : 'grant', version: implicit ? null : 1, validFrom: '2026-01-01T00:00:00Z', accessLevel: implicit ? 'VIEW' : 'MANAGE', historyFrom: '2026-01-01T00:00:00Z'}],
  }));
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(read('a')); });
  const subjects = () => tree.root.findAllByType(MeasurementsScreen).map(node => node.props.studentId);
  try {
    await waitFor(() => subjects().includes('subject-a'));
    expect(tree.root.findByType(MeasurementsScreen).props.readOnly).toBe(true);
    await renderer.act(async () => tree.update(read('b')));
    expect(subjects()).not.toContain('subject-a');
    await waitFor(() => subjects().includes('subject-b'));
    (coachingApi.getSharingSummary as jest.Mock).mockResolvedValue({relationshipId: 'b', relationshipStatus: 'ACTIVE', items: []});
    await renderer.act(async () => { await client.invalidateQueries({queryKey: ['coaching', 'measurement-access']}); });
    await waitFor(() => subjects().length === 0);
  } finally {
    renderer.act(() => tree.unmount());
    client.clear();
  }
});
