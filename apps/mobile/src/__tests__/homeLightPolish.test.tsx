import React from 'react';
import renderer from 'react-test-renderer';
import { HomeScreen } from '@/features/auth/HomeScreen';
import { StudentProfileFooterHub } from '@/features/daily-diary/StudentProfileFooterHub';
import { useAuth } from '@/features/auth/AuthContext';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/design-system/components/AppIcon', () => ({ AppIcon: () => null }));
jest.mock('@/features/daily-diary/StudentDailyDiaryHome', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    StudentDailyDiaryHome: () => ReactActual.createElement('View', { testID: 'student-daily-diary-home' }),
  };
});

const legacyHubEntries = [
  ['profile-nav-workout-plans', '/workout-plans'],
  ['profile-nav-workout-schedule', '/workouts/schedule'],
  ['profile-nav-workout-current', '/workouts/current'],
  ['profile-nav-workout-history', '/workouts/history'],
  ['profile-nav-goals', '/goals'],
  ['profile-nav-nutrition', '/nutrition'],
  ['profile-nav-measurements', '/measurements'],
  ['profile-nav-progress', '/progress'],
  ['profile-nav-coaching', '/coaching'],
  ['profile-nav-notifications', '/notifications'],
  ['profile-nav-push', '/notifications/push'],
] as const;

function renderHome(hasStudentProfile = true, hasTrainerProfile = false, logout = jest.fn()) {
  (useAuth as jest.Mock).mockReturnValue({
    status: 'AUTHENTICATED',
    user: {
      displayName: 'Học viên có tên tiếng Việt dài',
      email: 'layout-preview@example.test',
      roles: ['STUDENT'],
      status: 'ACTIVE',
      capabilities: { hasStudentProfile, hasTrainerProfile, canCoach: false },
    },
    activeCapability: 'STUDENT',
    logout,
    setActiveCapability: jest.fn(),
  });
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => {
    tree = renderer.create(<HomeScreen />);
  });
  expect(tree.root.findAllByProps({testID: "profile-nav-attention"})).toHaveLength(0);
  return tree;
}

function renderProfileHub(hasStudentProfile = true, hasTrainerProfile = false, logout = jest.fn()) {
  (useAuth as jest.Mock).mockReturnValue({
    status: 'AUTHENTICATED',
    user: {
      displayName: 'Học viên có tên tiếng Việt dài',
      email: 'layout-preview@example.test',
      roles: ['STUDENT'],
      status: 'ACTIVE',
      capabilities: { hasStudentProfile, hasTrainerProfile, canCoach: false },
    },
    activeCapability: 'STUDENT',
    logout,
    setActiveCapability: jest.fn(),
  });
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => {
    tree = renderer.create(<StudentProfileFooterHub />);
  });
  expect(tree.root.findAllByProps({testID: "profile-nav-attention"})).toHaveLength(0);
  return tree;
}

function action(tree: renderer.ReactTestRenderer, testID: string) {
  return tree.root.findByProps({ testID }).findByProps({ accessibilityRole: 'button' });
}

describe('Student Home diary and Profile Hub preserve all legacy entries', () => {
  beforeEach(() => jest.clearAllMocks());

  it('renders StudentDailyDiaryHome when active capability is STUDENT', () => {
    const tree = renderHome(true, false);
    expect(tree.root.findByProps({ testID: 'student-daily-diary-home' })).toBeDefined();
    renderer.act(() => tree.unmount());
  });

  it('retains legacy Student entries and trainer activation without a manual role switcher', () => {
    const tree = renderProfileHub(true, false);
    for (const [testID, route] of legacyHubEntries) {
      const button = action(tree, testID);
      expect(button.props.accessibilityRole).toBe('button');
      expect(button.props.accessibilityLabel.length).toBeGreaterThan(0);
      renderer.act(() => button.props.onPress());
      expect(mockPush).toHaveBeenLastCalledWith(route);
    }
    renderer.act(() => action(tree, 'profile-cross-activate-trainer-button').props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith('/(onboarding)/trainer');
    renderer.act(() => tree.unmount());

    const dualTree = renderProfileHub(true, true);
    expect(dualTree.root.findAllByProps({ testID: 'capability-switcher' })).toHaveLength(0);
    expect(dualTree.root.findAllByProps({ testID: 'profile-cross-activate-trainer-card' })).toHaveLength(0);
    renderer.act(() => dualTree.unmount());
  });

  it('hides Student actions on Home fallback without the Student capability and blocks repeated logout', async () => {
    let finish!: () => void;
    const logout = jest.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const tree = renderHome(false, true, logout);
    expect(tree.root.findAllByProps({ testID: 'student-daily-diary-home' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'student-cross-activate-card' })).toHaveLength(0);

    renderer.act(() => { void action(tree, 'logout-button').props.onPress(); });
    const pending = action(tree, 'logout-button');
    expect(pending.props.disabled).toBe(true);
    expect(pending.props.accessibilityState).toEqual({ disabled: true, busy: true });
    renderer.act(() => { void pending.props.onPress(); });
    expect(logout).toHaveBeenCalledTimes(1);
    await renderer.act(async () => { finish(); });
    expect(action(tree, 'logout-button').props.disabled).toBe(false);
    renderer.act(() => tree.unmount());
  });

  it('confirms logout before calling logout in Profile Hub and blocks double-submit', async () => {
    let finish!: () => void;
    const logout = jest.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const tree = renderProfileHub(true, false, logout);

    renderer.act(() => { action(tree, 'logout-button').props.onPress(); });
    expect(logout).not.toHaveBeenCalled();

    renderer.act(() => { action(tree, 'logout-cancel-button').props.onPress(); });
    expect(logout).not.toHaveBeenCalled();

    renderer.act(() => { action(tree, 'logout-button').props.onPress(); });
    renderer.act(() => { void action(tree, 'logout-confirm-button').props.onPress(); });
    expect(logout).toHaveBeenCalledTimes(1);
    renderer.act(() => { void action(tree, 'logout-confirm-button').props.onPress(); });
    expect(logout).toHaveBeenCalledTimes(1);

    await renderer.act(async () => { finish(); });
    renderer.act(() => tree.unmount());
  });
});
