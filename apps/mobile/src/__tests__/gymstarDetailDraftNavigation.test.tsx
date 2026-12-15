import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { router, Stack } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChatbotSessionProvider } from '@/features/chatbot/ChatbotSession';
import NotFound from '@/app/+not-found';
import { WorkoutPlanBuilderScreen } from '@/features/workout-plan/WorkoutPlanBuilderScreen';
import { workoutPlanApi } from '@/services/workoutPlanApi';
import { InbodyScreen } from '@/features/measurements/InbodyScreen';
import { exportInbodyPdf } from '@/features/measurements/exportInbodyPdf';

jest.unmock('expo-router');
jest.mock('@/features/measurements/useBodySnapshot', () => ({ useBodySnapshot: () => ({ catalog: { isPending: false, isError: false }, queries: [], rows: {} }) }));
jest.mock('@/features/measurements/exportInbodyPdf', () => ({ exportInbodyPdf: jest.fn() }));
let mockGate: 'checking' | null = null;
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ privateGate: mockGate, user: { id: 'synthetic-draft-owner', capabilities: { hasStudentProfile: true } }, activeCapability: 'STUDENT' }) }));
jest.mock('@/services/workoutPlanApi', () => ({ workoutPlanApi: { create: jest.fn() } }));
jest.mock('@/features/workout-plan/workoutPlanQueries', () => ({ useWorkoutPlan: () => ({}), useWorkoutPlanVersion: () => ({}), workoutPlanQueryKeys: { student: (id: string) => ['plan', id] } }));
jest.mock('@/features/workout-plan/useWorkoutPlanContext', () => ({ useWorkoutPlanContext: () => ({ opened: true, ready: true, refresh: async () => true }) }));
jest.mock('@/features/workout-plan/components/WorkoutPlanContextNotice', () => ({ WorkoutPlanContextNotice: () => null }));
jest.mock('@/features/exercise/exerciseQueries', () => ({ useExerciseDetail: () => ({}) }));
jest.mock('@/features/exercise/ExercisePicker', () => ({ ExercisePicker: () => null }));
jest.mock('expo-linking', () => ({ ...jest.requireActual('expo-linking'), createURL: (path: string) => 'fitness-test://' + path, resolveScheme: () => 'fitness-test', addEventListener: () => ({ remove() {} }) }));

describe('actual supplemental forms through the real Expo stack', () => {
  let tree: renderer.ReactTestRenderer; let client: QueryClient;
  beforeEach(async () => {
    process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
    jest.clearAllMocks();
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const context = getMockContext({ _layout: () => <QueryClientProvider client={client}><Stack screenOptions={{ animation: 'none', headerShown: false }} /></QueryClientProvider>,
      index: () => <Text>Home</Text>, profile: () => <Text testID="profile-parent">Profile</Text>, '+not-found': NotFound,
      inbody: InbodyScreen, builder: () => <WorkoutPlanBuilderScreen mode="create" /> });
    await act(async () => { tree = renderer.create(<ExpoRoot context={context} location="/profile" />); });
  });
  afterEach(async () => { await act(async () => tree?.unmount()); client.clear(); });
  it('uses the real InBody form: fixed header Back, repeat Continue, discarded draft and inert old callbacks', async () => {
    await act(async () => router.push('/inbody'));
    const back = () => tree.root.findByProps({ testID: 'inbody-fixed-header' }).findByProps({ accessibilityRole: 'button', accessibilityLabel: 'Quay lại' }).props.onPress();
    await act(async () => back());
    expect(tree.root.findByProps({ testID: 'profile-parent' })).toBeTruthy();
    await act(async () => router.push('/inbody'));
    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.onChangeText('18.5'));
    await act(async () => back());
    const obsolete = tree.root.findByProps({ label: 'Bỏ bản nhập' }).props.onPress;
    await act(async () => tree.root.findByProps({ label: 'Tiếp tục nhập' }).props.onPress());
    await act(async () => obsolete());
    expect(tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.value).toBe('18,5');
    await act(async () => router.back());
    await act(async () => tree.root.findByProps({ label: 'Bỏ bản nhập' }).props.onPress());
    expect(tree.root.findByProps({ testID: 'profile-parent' })).toBeTruthy();
    await act(async () => router.push('/inbody'));
    await act(async () => obsolete());
    expect(tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.value).toBe('');
    expect(exportInbodyPdf).not.toHaveBeenCalled();
  });
  it('keeps the active route and draft through a foreground verification in an Expo Stack', async () => {
    await act(async () => tree.unmount());
    let refreshLayout!: () => void;
    function Layout() {
      const [, refresh] = React.useReducer(n => n + 1, 0);
      refreshLayout = refresh;
      return <ChatbotSessionProvider><Stack screenOptions={{ animation:'none' }} /></ChatbotSessionProvider>;
    }
    const context = getMockContext({
      _layout: Layout,
      index: () => <Text>Home</Text>,
      conversation: function Conversation() {
        const [draft, setDraft] = React.useState('');
        return <Text testID="draft" onPress={() => setDraft('saved')}>{draft}</Text>;
      },
    });
    const app = () => <ExpoRoot context={context} location="/" />;
    await act(async () => { tree = renderer.create(app()); });
    await act(async () => router.push('/conversation' as never));
    await act(async () => tree.root.findByProps({testID:'draft'}).props.onPress());
    expect(tree.root.findByProps({testID:'draft'}).props.children).toBe('saved');
    try {
      mockGate = 'checking';
      await act(async () => refreshLayout());
      expect(tree.root.findAllByProps({children:'Đang xác minh phiên…'}).length).toBeGreaterThan(0);
    } finally {
      mockGate = null;
      await act(async () => refreshLayout());
    }
    expect(tree.root.findByProps({testID:'draft'}).props.children).toBe('saved');
  });

  it('redirects the retired editor link through the safe fallback', async () => {
    await act(async () => router.push('/profile/details' as never));
    expect(tree.root.findAllByProps({ testID: 'student-profile-screen' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ children: 'Home' }).length).toBeGreaterThan(0);
  });
  it('protects the plan draft from native Back without creating or applying a plan', async () => {
    await act(async () => router.push('/builder' as never));
    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Tên kế hoạch' }).props.onChangeText('Bản nháp chưa lưu'));
    await act(async () => router.back());
    await act(async () => tree.root.findByProps({ label: 'Tiếp tục nhập' }).props.onPress());
    expect(tree.root.findByProps({ accessibilityLabel: 'Tên kế hoạch' }).props.value).toBe('Bản nháp chưa lưu');
    await act(async () => router.back());
    await act(async () => tree.root.findByProps({ label: 'Bỏ bản nhập' }).props.onPress());
    expect(tree.root.findAllByProps({ testID: 'workout-plan-builder-screen' })).toHaveLength(0);
    expect(workoutPlanApi.create).not.toHaveBeenCalled();
  });
});
