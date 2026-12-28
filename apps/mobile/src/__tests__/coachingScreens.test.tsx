import { TIME_BOUNDARY } from '@/test-utils/timeDisplayRegression';
import React from 'react';
import renderer from 'react-test-renderer';
import { SafeAreaView } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CoachingHubScreen } from '@/features/coaching/CoachingHubScreen';
import { CoachingActions } from '@/features/coaching/CoachingActions';
import { TrainerDirectoryScreen } from '@/features/coaching/TrainerDirectoryScreen';
import { StudentLookupScreen } from '@/features/coaching/StudentLookupScreen';
import { useAuth } from '@/features/auth/AuthContext';
import { coachingApi } from '@/services/coachingApi';
import { useRelationshipDetail, useRelationshipHistory, useRelationships, useTrainerDirectory } from '@/features/coaching/coachingQueries';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { ApiError } from '@/types/auth';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn(), useRouter: () => ({ push: mockPush, replace: mockReplace }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/coaching/coachingQueries', () => {
  const actual = jest.requireActual('@/features/coaching/coachingQueries');
  return { ...actual, useRelationships: jest.fn(), useRelationshipDetail: jest.fn(), useRelationshipHistory: jest.fn(), useSharingSummary: jest.fn(), useTrainerDirectory: jest.fn() };
});
jest.mock('@/services/coachingApi', () => {
  const actual = jest.requireActual('@/services/coachingApi');
  return { ...actual, coachingApi: { ...actual.coachingApi, relationshipAction: jest.fn(), setSharing: jest.fn(), revokeSharing: jest.fn(), resumeAction: jest.fn(), requestResume: jest.fn(), requestTrainer: jest.fn(), lookupStudent: jest.fn(), inviteStudent: jest.fn() } };
});

const student = {
  id: 'student-1', email: 'student@example.com', displayName: 'Học viên', status: 'ACTIVE', roles: ['STUDENT'],
  timezone: 'Asia/Ho_Chi_Minh', settings: { measurementSystem: 'METRIC', weekStartsOn: 1 },
  capabilities: { hasStudentProfile: true, hasTrainerProfile: false, canCoach: false },
};
const relationship = {
  id: 'relationship-1', studentId: 'student-1', trainerId: 'trainer-1',
  counterparty: { userId: 'trainer-1', displayName: 'Huấn luyện viên An' }, status: 'ACTIVE' as const,
  direction: 'OUTGOING' as const, requestedBy: 'student-1', requestedAt: '2026-01-01T00:00:00Z',
  acceptedAt: '2026-01-02T00:00:00Z', startedAt: '2026-01-02T00:00:00Z', endedAt: null, version: 3,
};
const queryClients: QueryClient[] = [];

function renderWithQueryClient(element: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  queryClients.push(queryClient);
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>); });
  return tree;
}

describe('coaching screens', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({ user: student, activeCapability: 'STUDENT' });
    (useRelationshipHistory as jest.Mock).mockReturnValue({ data: { pages: [{ items: [] }] }, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, refetch: jest.fn(), fetchNextPage: jest.fn() });
  });
  afterEach(() => { queryClients.splice(0).forEach((client) => client.clear()); });

  it('renders loading, empty, and retryable relationship states with accessible roles', () => {
    (useRelationships as jest.Mock).mockReturnValue({ data: undefined, isPending: true, isError: false, isRefetching: false, refetch: jest.fn() });
    let tree = renderWithQueryClient(<CoachingHubScreen />);
    expect(tree.root.findByType(SafeAreaView).props.edges).toEqual(['top']);
    expect(tree.root.findByProps({ accessibilityRole: 'progressbar' })).toBeTruthy();
    renderer.act(() => tree.unmount());

    (useRelationships as jest.Mock).mockReturnValue({ data: { pages: [{ items: [] }] }, isPending: false, isError: false, isRefetching: false, refetch: jest.fn() });
    tree = renderWithQueryClient(<CoachingHubScreen />);
    expect(tree.root.findByProps({ testID: 'relationships-empty' })).toBeTruthy();
    renderer.act(() => tree.unmount());

    const refetch = jest.fn();
    (useRelationships as jest.Mock).mockReturnValue({ data: undefined, isPending: false, isError: true, error: new ApiError(0, 'offline'), isRefetching: false, refetch });
    tree = renderWithQueryClient(<CoachingHubScreen />);
    const retry = tree.root.findByProps({ accessibilityLabel: 'Thử lại' });
    renderer.act(() => retry.props.onPress());
    expect(refetch).toHaveBeenCalledTimes(1);
    renderer.act(() => tree.unmount());
  });

  it('shows pending incoming relationships and opens the authoritative detail route', () => {
    (useRelationships as jest.Mock).mockReturnValue({
      data: { pages: [{ items: [{ ...relationship, status: 'PENDING', direction: 'INCOMING' }] }] },
      isPending: false, isError: false, isRefetching: false, refetch: jest.fn(), hasNextPage: false,
    });
    const tree = renderWithQueryClient(<CoachingHubScreen />);
    const row = tree.root.findByProps({ testID: 'relationship-relationship-1' });
    expect(row.props.accessibilityLabel).toContain('Đang chờ');
    renderer.act(() => row.props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/coaching/relationship-1');
    renderer.act(() => tree.unmount());
  });

  it('shows paused students separately and debounces scoped search without mixing roles', () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { ...student, id: 'trainer-1', capabilities: { hasStudentProfile: true, hasTrainerProfile: true, canCoach: true } },
      activeCapability: 'TRAINER',
    });
    const paused = { ...relationship, id: 'paused', counterparty: { displayName: 'Bình' }, status: 'PAUSED' };
    const otherRole = { ...paused, id: 'other', studentId: 'trainer-1', trainerId: 'someone' };
    (useRelationships as jest.Mock).mockReturnValue({ data: { pages: [{ items: [relationship] }, { items: [paused, otherRole] }] } });
    const tree = renderWithQueryClient(<CoachingHubScreen />);
    expect(tree.root.findAllByProps({ testID: 'relationship-paused' })).toHaveLength(0);
    renderer.act(() => tree.root.findByProps({ testID: 'hub-PAUSED' }).props.onPress());
    expect(tree.root.findByProps({ testID: 'relationship-paused' })).toBeTruthy();
    renderer.act(() => tree.root.findByProps({ testID: 'hub-ACTIVE' }).props.onPress());
    jest.useFakeTimers();
    try {
      renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Tìm học viên' }).props.onChangeText('bÌ'));
      renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Tìm học viên' }).props.onChangeText('bÌnh'));
      expect(tree.root.findAllByProps({ testID: 'relationship-relationship-1' })).toHaveLength(0);
      (useRelationships as jest.Mock).mockReturnValue({ data: { pages: [{ items: [paused, otherRole] }] } });
      renderer.act(() => jest.advanceTimersByTime(300));
      expect(useRelationships).toHaveBeenLastCalledWith('bÌnh', 'trainer-1');
      expect(useRelationships).not.toHaveBeenCalledWith('bÌ', 'trainer-1');
    } finally {
      jest.useRealTimers();
    }
    expect(tree.root.findByProps({ testID: 'relationship-paused' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'relationship-other' })).toHaveLength(0);
    renderer.act(() => tree.unmount());
  });

  it('keeps existing Trainer relationships visible but blocks invitation entry when canCoach is false', () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { ...student, id: 'trainer-1', capabilities: { hasStudentProfile: false, hasTrainerProfile: true, canCoach: false } },
      activeCapability: 'TRAINER',
    });
    (useRelationships as jest.Mock).mockReturnValue({ data: { pages: [{ items: [relationship] }] }, isPending: false, isError: false, isRefetching: false, refetch: jest.fn(), hasNextPage: false });
    const tree = renderWithQueryClient(<CoachingHubScreen />);
    expect(tree.root.findByProps({ testID: 'trainer-ineligible' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'relationship-relationship-1' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'lookup-student-button' })).toHaveLength(0);
    renderer.act(() => tree.unmount());
  });

  it('submits a Student request once and disables duplicate submission while pending', async () => {
    let finishRequest!: (value: unknown) => void;
    const pendingRequest = new Promise((resolve) => { finishRequest = resolve; });
    (coachingApi.requestTrainer as jest.Mock).mockReturnValue(pendingRequest);
    (useTrainerDirectory as jest.Mock).mockReturnValue({
      data: { pages: [{ items: [{ trainerId: 'trainer-1', displayName: 'Huấn luyện viên An' }] }] },
      isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, refetch: jest.fn(), fetchNextPage: jest.fn(),
    });
    const tree = renderWithQueryClient(<TrainerDirectoryScreen />);
    let submit = tree.root.findByProps({ accessibilityLabel: 'Gửi yêu cầu đến Huấn luyện viên An' });
    await renderer.act(async () => { submit.props.onPress(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    submit = tree.root.findByProps({ accessibilityLabel: 'Gửi yêu cầu đến Huấn luyện viên An' });
    expect(submit.props.accessibilityState.disabled).toBe(true);
    expect(coachingApi.requestTrainer).toHaveBeenCalledTimes(1);
    expect(coachingApi.requestTrainer).toHaveBeenCalledWith('trainer-1', expect.any(String), expect.objectContaining({ authEpoch: expect.any(Number), capabilityEpoch: expect.any(Number), shouldContinue: expect.any(Function) }));
    await renderer.act(async () => { finishRequest({ relationship, resume: null, currentPeriod: null }); await pendingRequest; });
    expect(mockReplace).toHaveBeenCalledWith('/coaching/relationship-1');
    renderer.act(() => tree.unmount());
  });

  it('clarifies verified and acceptingStudents requirement on TrainerDirectoryScreen and supports pull-to-refresh', () => {
    const refetch = jest.fn();
    (useTrainerDirectory as jest.Mock).mockReturnValue({
      data: { pages: [{ items: [] }] },
      isPending: false,
      isError: false,
      isRefetching: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      refetch,
      fetchNextPage: jest.fn(),
    });
    const tree = renderWithQueryClient(<TrainerDirectoryScreen />);
    expect(
      tree.root.findAll(
        (n) =>
          typeof n.props.children === 'string' &&
          n.props.children.includes('Chỉ liệt kê huấn luyện viên đã được Admin xác minh và đang mở nhận học viên.'),
      ).length,
    ).toBeGreaterThan(0);
    expect(tree.root.findByProps({ testID: 'trainer-no-results' })).toBeTruthy();
    const scrollView = tree.root.findByProps({ testID: 'trainer-directory-screen' });
    renderer.act(() => scrollView.props.refreshControl.props.onRefresh());
    expect(refetch).toHaveBeenCalledTimes(1);
    renderer.act(() => tree.unmount());
  });

  it('requires an exact valid email lookup before a Trainer invitation', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { ...student, id: 'trainer-1' }, activeCapability: 'TRAINER' });
    (coachingApi.lookupStudent as jest.Mock).mockResolvedValue({ studentId: 'student-1', displayName: 'Học viên Bình' });
    (coachingApi.inviteStudent as jest.Mock).mockResolvedValue({ relationship, resume: null, currentPeriod: null });
    const tree = renderWithQueryClient(<StudentLookupScreen />);
    const lookupButton = tree.root.findByProps({ testID: 'lookup-student-submit' });
    expect(tree.root.findByProps({ accessibilityLabel: 'Kiểm tra học viên' }).props.accessibilityState.disabled).toBe(true);
    renderer.act(() => tree.root.findByProps({ testID: 'student-email-input' }).props.onChangeText('student@example.com'));
    await renderer.act(async () => { lookupButton.props.onPress(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    const invite = tree.root.findByProps({ accessibilityLabel: 'Gửi lời mời đến Học viên Bình' });
    await renderer.act(async () => { invite.props.onPress(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(coachingApi.lookupStudent).toHaveBeenCalledWith('student@example.com');
    expect(coachingApi.inviteStudent).toHaveBeenCalledWith('student-1', expect.any(String), expect.objectContaining({ authEpoch: expect.any(Number), capabilityEpoch: expect.any(Number), shouldContinue: expect.any(Function) }));
    expect(mockReplace).toHaveBeenCalledWith('/coaching/relationship-1');
    renderer.act(() => tree.unmount());
  });

  it('requires an end reason and prevents duplicate lifecycle submission while pending', async () => {
    let finishMutation!: (value: unknown) => void;
    const pendingMutation = new Promise((resolve) => { finishMutation = resolve; });
    (coachingApi.relationshipAction as jest.Mock).mockReturnValue(pendingMutation);
    (useRelationshipDetail as jest.Mock).mockReturnValue({
      data: { relationship, resume: null, currentPeriod: { id: 'period-1', mode: 'HUMAN_COACH', relationshipId: relationship.id, trainerId: relationship.trainerId, startedAt: relationship.startedAt, endedAt: null } },
      isPending: false, isError: false, refetch: jest.fn(),
    });
    const tree = renderWithQueryClient(<CoachingActions relationshipId={relationship.id} />);
    expect(tree.root.findAllByProps({testID:'relationship-detail-screen'})).toHaveLength(0);
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Kết thúc huấn luyện' }).props.onPress());
    let confirm = tree.root.findByProps({ testID: 'confirm-lifecycle-action' }).findByProps({ accessibilityRole: 'button' });
    expect(confirm.props.accessibilityState.disabled).toBe(true);
    renderer.act(() => confirm.props.onPress({ nativeEvent: { timestamp: 1 } }));
    expect(coachingApi.relationshipAction).not.toHaveBeenCalled();
    renderer.act(() => tree.root.findByProps({ testID: 'end-reason-input' }).props.onChangeText('Hoàn tất chương trình'));
    confirm = tree.root.findByProps({ testID: 'confirm-lifecycle-action' }).findByProps({ accessibilityRole: 'button' });
    await renderer.act(async () => { confirm.props.onPress({ nativeEvent: { timestamp: 1 } }); await new Promise((resolve) => setTimeout(resolve, 0)); });
    confirm = tree.root.findByProps({ testID: 'confirm-lifecycle-action' }).findByProps({ accessibilityRole: 'button' });
    expect(confirm.props.accessibilityState.disabled).toBe(true);
    expect(confirm.props.accessibilityState).toEqual({ disabled: true, busy: true });
    renderer.act(() => confirm.props.onPress({ nativeEvent: { timestamp: 2 } }));
    expect(coachingApi.relationshipAction).toHaveBeenCalledTimes(1);
    expect(coachingApi.relationshipAction).toHaveBeenCalledWith(relationship.id, 'end', 3, 'Hoàn tất chương trình', expect.any(String), expect.objectContaining({ authEpoch: expect.any(Number), capabilityEpoch: expect.any(Number), shouldContinue: expect.any(Function) }));
    await renderer.act(async () => { finishMutation({ relationship: { ...relationship, status: 'ENDED' }, resume: null, currentPeriod: null }); await pendingMutation; });
    renderer.act(() => tree.unmount());
  });

  it('keeps historical actor and reason out of the relationship screen', () => {
    (useRelationshipDetail as jest.Mock).mockReturnValue({ data: { relationship: { ...relationship, status: 'ENDED' }, resume: null, currentPeriod: null }, isPending: false, isError: false, refetch: jest.fn() });
    (useRelationshipHistory as jest.Mock).mockReturnValue({ data: { pages: [{ items: [{ id: 'event-1', relationshipId: relationship.id, fromStatus: 'ACTIVE', toStatus: 'ENDED', changedBy: 'student-1', reason: 'Hoàn tất chương trình', changedAt: '2026-10-06T03:00:00Z' }] }] }, isPending: false, isError: false, hasNextPage: false, refetch: jest.fn() });
    const tree = renderWithQueryClient(<CoachingActions relationshipId={relationship.id} />);
    expect(tree.root.findAllByProps({testID: 'toggle-history'})).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Hoàn tất chương trình');
    renderer.act(() => tree.unmount());
  });

  it('does not fetch relationship history', async () => {
    (useRelationshipDetail as jest.Mock).mockReturnValue({ data: { relationship, resume: null, currentPeriod: null }, isPending: false, isError: false, refetch: jest.fn() });
    (useRelationshipHistory as jest.Mock).mockReturnValue({ data: { pages: [{ items: [{ id: 'event-1', fromStatus: 'PENDING', toStatus: 'ACTIVE', changedBy: 'student-1', reason: null, changedAt: TIME_BOUNDARY }] }] }, isPending: false, isError: false });
    const tree = renderWithQueryClient(<CoachingActions relationshipId={relationship.id} />);
    expect(JSON.stringify(tree.toJSON())).not.toContain(TIME_BOUNDARY);
    expect(useRelationshipHistory).not.toHaveBeenCalled();
  });

  describe.each(['STUDENT','TRAINER'])('chat actions for %s', capability => {
    it.each(['ACTIVE','PAUSED','PENDING','ENDED'])('shows only the permitted end action for %s', status => {
      const id = capability === 'TRAINER' ? relationship.trainerId : relationship.studentId;
      (useAuth as jest.Mock).mockReturnValue({user:{...student,id,capabilities:{canCoach:true}}, activeCapability:capability});
      (useRelationshipDetail as jest.Mock).mockReturnValue({data:{
        relationship:{...relationship,status},currentPeriod:{mode:'HUMAN_COACH'},
        resume:status==='PAUSED'?{status:'PENDING',requestedBy:'trainer-1'}:null
      }});
      const tree = renderWithQueryClient(<CoachingActions relationshipId={relationship.id} />);
      const buttons=tree.root.findAllByProps({accessibilityRole:'button'}).map(node=>node.props.accessibilityLabel);
      expect([...new Set(buttons)]).toEqual(['ACTIVE','PAUSED'].includes(status)?['Kết thúc huấn luyện']:[]);
      expect(tree.root.findAllByType(NavigationAction)).toHaveLength(0);
      expect(coachingApi.relationshipAction).not.toHaveBeenCalled();
      renderer.act(()=>tree.unmount());
    });
  });

  it('omits both student workout and relationship history', () => {
    (useAuth as jest.Mock).mockReturnValue({ activeCapability: 'TRAINER',
      user: { ...student, id: 'trainer-1', capabilities: { ...student.capabilities, hasTrainerProfile: true, canCoach: true } } });
    (useRelationshipDetail as jest.Mock).mockReturnValue({ data: { relationship }, isPending: false, isError: false });
    const tree = renderWithQueryClient(<CoachingActions relationshipId={relationship.id} />);
    expect(tree.root.findAllByProps({testID: 'open-workout-history'})).toHaveLength(0);
    expect(tree.root.findAllByProps({testID: 'toggle-history'})).toHaveLength(0);
    renderer.act(() => tree.unmount());
  });

  it('keeps retired nutrition proposals out of active and paused relationships', () => {
    const period = { id: 'period-1', mode: 'HUMAN_COACH' };
    (useRelationshipDetail as jest.Mock).mockReturnValue({ data: { relationship, currentPeriod: period }, isPending: false, isError: false });
    const tree = renderWithQueryClient(<CoachingActions relationshipId={relationship.id} />);
    const entry = () => tree.root.findAllByType(NavigationAction).find(node => node.props.testID === 'open-own-nutrition-strategy');
    expect(entry()).toBeUndefined();
    renderer.act(() => tree.unmount());
    (useRelationshipDetail as jest.Mock).mockReturnValue({ data: { relationship: { ...relationship, status: 'PAUSED' }, currentPeriod: period } });
    const paused = renderWithQueryClient(<CoachingActions relationshipId={relationship.id} />);
    expect(paused.root.findAllByProps({ testID: 'open-own-nutrition-strategy' })).toHaveLength(0);
    renderer.act(() => paused.unmount());
  });

});
