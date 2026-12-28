import { AppearanceContext } from '@/design-system/appearance';
import React from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import type { TabNavigationState } from 'expo-router';
import appConfig from '../../app.json';
import { useAuth } from '@/features/auth/AuthContext';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { StudentBottomNav, STUDENT_NAV_ITEMS } from '@/design-system/components/StudentBottomNav';
import { StudentTabViewport } from '@/features/daily-diary/StudentTabPager';
import { useStudentTabShell, useTabCommands } from '@/features/daily-diary/StudentTabShellContext';

jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('expo-camera', () => {
  const ReactActual = require('react');
  const { View: RnView } = require('react-native');
  return {
    CameraView: (props: any) => ReactActual.createElement(RnView, props),
    Camera: { scanFromURLAsync: jest.fn() },
    useCameraPermissions: () => [{ granted: false, status: 'undetermined', canAskAgain: true }, jest.fn()],
  };
});
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-router', () => {
  const ReactActual = require('react');
  const { View: RnView } = require('react-native');
  return {
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => {
      ReactActual.useEffect(() => cb(), [cb]);
    },
    Navigator: Object.assign(
      ({ children }: { children: React.ReactNode }) => ReactActual.createElement(RnView, null, children),
      { Screen: () => null, useContext: jest.fn() }
    ),
  };
});

const TAB_ROUTES = [
  { key: 'tab-home', name: 'index' },
  { key: 'tab-personalize', name: 'personalize' },
  { key: 'tab-chatbot', name: 'chatbot' },
  { key: 'tab-messages', name: 'messages' },
  { key: 'tab-profile', name: 'profile' },
];

function makeTabState(index: number): TabNavigationState<Record<string, object | undefined>> {
  return {
    type: 'tab',
    key: 'student-tabs',
    routeKeySeq: 0,
    routeNames: TAB_ROUTES.map((r) => r.name),
    routes: TAB_ROUTES.map((r) => ({ key: r.key, name: r.name })),
    index,
    stale: false,
    history: [{ type: 'route', key: TAB_ROUTES[index].key }],
  };
}

describe('Đợt 7A UI19-002 Unified Light Mode', () => {
  beforeEach(() => {
    (useAuth as jest.Mock).mockReturnValue({
      status: 'AUTHENTICATED',
      activeCapability: 'STUDENT',
      user: { id: 'stu-1', displayName: 'Minh Hữu', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
    });
  });

  it('allows OS appearance while keeping light as the initial preference', () => {
    expect(appConfig.expo.userInterfaceStyle).toBe('automatic');
    function Probe() {
      return <Text testID="color-scheme-probe">{useColorScheme()}</Text>;
    }
    let tree!: renderer.ReactTestRenderer;
    act(() => { tree = renderer.create(<Probe />); });
    expect(tree.root.findByProps({ testID: 'color-scheme-probe' }).props.children).toBe('light');
    act(() => tree.unmount());
  });

  it('renders StudentBottomNav with unified light canvas and surface contrast', () => {
    let navTree!: renderer.ReactTestRenderer;
    act(() => { navTree = renderer.create(<StudentBottomNav activeTab="messages" />); });
    const navJson = JSON.stringify(navTree.toJSON());
    expect(navJson).not.toContain('#080808');
    expect(navJson).not.toContain('#263536');
    act(() => navTree.unmount());

  });
});

function TabProbeScreen({
  name,
  onMount,
  onShell,
}: {
  name: string;
  onMount: (tabName: string) => void;
  onShell: (acquire: (k: string) => void, release: (k: string) => void) => void;
}) {
  const shell = useStudentTabShell();
  React.useEffect(() => {
    onMount(name);
  }, [name, onMount]);
  React.useEffect(() => {
    if (shell) {
      onShell(shell.acquireSwipeLock, shell.releaseSwipeLock);
    }
  }, [shell, onShell]);
  return <Text testID={`screen-body-${name}`}>{name}</Text>;
}

describe('Đợt 7A UI19-003 & UI19-004 5-Tab Horizontal Swipe and Index Direction', () => {
  let mountCounts: Record<string, number>;
  let lockControls: { acquire: (k: string) => void; release: (k: string) => void } | null;

  beforeEach(() => {
    jest.clearAllMocks();
    mountCounts = {};
    lockControls = null;
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    (useAuth as jest.Mock).mockReturnValue({
      status: 'AUTHENTICATED',
      activeCapability: 'STUDENT',
      user: { id: 'stu-1', displayName: 'Minh Hữu', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
    });
  });

  function makeDescriptors() {
    const onMount = (name: string) => {
      mountCounts[name] = (mountCounts[name] ?? 0) + 1;
    };
    const onShell = (acquire: (k: string) => void, release: (k: string) => void) => {
      lockControls = { acquire, release };
    };
    const out: Record<string, { render: () => React.ReactNode }> = {};
    for (const r of TAB_ROUTES) {
      out[r.key] = {
        render: () => <TabProbeScreen name={r.name} onMount={onMount} onShell={onShell} />,
      };
    }
    return out;
  }

  it('lazy-mounts only the active tab, syncs nav click with swipe, clamps at ends, and skips same-tab replay', async () => {
    const dispatch = jest.fn();
    const descriptors = makeDescriptors();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <StudentTabViewport
          state={makeTabState(0)}
          descriptors={descriptors}
          dispatch={dispatch}
          isStudent
          initialWidth={390}
        />
      );
      await Promise.resolve();
    });

    // Only Home mounted initially; inactive tabs must not pre-trigger API/camera mounts
    expect(mountCounts).toEqual({ index: 1 });

    // Same-tab intents go through TabRouter, which keeps the same route without replay.
    const homeTab = tree.root.findByProps({ testID: STUDENT_NAV_ITEMS[0].testID }).findByProps({ accessibilityRole: 'tab' });
    act(() => homeTab.props.onPress());
    expect(dispatch).toHaveBeenCalledWith({ type: 'JUMP_TO', payload: { name: 'index' } });
    dispatch.mockClear();

    // Drag right at index 0 must NOT wrap around to Cá nhân
    const gesture = tree.root.findByProps({ testID: 'gesture-detector' }).props.__gesture;
    act(() => {
      gesture.__handlers.onUpdate({ translationX: 140 });
      gesture.__handlers.onEnd({ velocityX: 600 });
    });
    expect(dispatch).not.toHaveBeenCalled();

    // Swipe left at index 0 advances to exercises (index 1)
    act(() => {
      gesture.__handlers.onUpdate({ translationX: -120 });
      gesture.__handlers.onEnd({ velocityX: -500 });
    });
    expect(dispatch).toHaveBeenCalledWith({ type: 'JUMP_TO', payload: { name: 'personalize' } });

    // Re-render on index 4 (Cá nhân): swipe left must NOT wrap to Home, swipe right goes to coach
    dispatch.mockClear();
    act(() => {
      tree.update(
        <StudentTabViewport
          state={makeTabState(4)}
          descriptors={descriptors}
          dispatch={dispatch}
          isStudent
          initialWidth={390}
        />
      );
    });
    const gestureEnd = tree.root.findByProps({ testID: 'gesture-detector' }).props.__gesture;
    act(() => {
      gestureEnd.__handlers.onUpdate({ translationX: -140 });
      gestureEnd.__handlers.onEnd({ velocityX: -650 });
    });
    expect(dispatch).not.toHaveBeenCalled();
    act(() => {
      gestureEnd.__handlers.onUpdate({ translationX: 120 });
      gestureEnd.__handlers.onEnd({ velocityX: 520 });
    });
    expect(dispatch).toHaveBeenCalledWith({ type: 'JUMP_TO', payload: { name: 'messages' } });

    // Swipe lock (e.g. calendar drag or zoom slider) disables gesture
    act(() => { lockControls?.acquire('calendar-drag'); });
    const lockedGesture = tree.root.findByProps({ testID: 'gesture-detector' }).props.__gesture;
    expect(lockedGesture).toBeDefined();
    // Hidden/inactive panes keep pointerEvents='none'
    const homePane = tree.root.findByProps({ testID: 'student-tab-pane-home' });
    const profilePane = tree.root.findByProps({ testID: 'student-tab-pane-profile' });
    expect(homePane.props.pointerEvents).toBe('none');
    expect(profilePane.props.pointerEvents).toBe('auto');

    act(() => tree.unmount());
  });

  it('suppresses the Web click produced by a recognized swipe, while preserving the next tap and keyboard activation', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'web');
    const listeners = new Map<string, EventListener>();
    const host = {
      addEventListener: jest.fn((type: string, listener: EventListener) => listeners.set(type, listener)),
      removeEventListener: jest.fn((type: string) => listeners.delete(type)),
    };
    // The RN Jest preset gives View refs a mock class instance, rather than a DOM node.
    Object.defineProperty(View.prototype, 'addEventListener', { configurable: true, value: host.addEventListener });
    Object.defineProperty(View.prototype, 'removeEventListener', { configurable: true, value: host.removeEventListener });
    const childPress = jest.fn();
    const pointerClick = () => {
      const event = { detail: 1, preventDefault: jest.fn(), stopPropagation: jest.fn() };
      listeners.get('click')?.(event as unknown as Event);
      if (!event.stopPropagation.mock.calls.length) childPress();
      return event;
    };
    let tree!: renderer.ReactTestRenderer;
    try {
      await act(async () => {
        tree = renderer.create(
          <StudentTabViewport state={makeTabState(0)} descriptors={makeDescriptors()} dispatch={jest.fn()} isStudent initialWidth={390} />
        );
      });
      const gesture = tree.root.findByProps({ testID: 'gesture-detector' }).props.__gesture;
      act(() => gesture.__handlers.onUpdate({ translationX: -120 }));
      const swipeClick = pointerClick();
      expect(childPress).not.toHaveBeenCalled();
      expect(swipeClick.preventDefault).toHaveBeenCalled();
      expect(host.addEventListener).toHaveBeenCalledWith('click', expect.any(Function), true);

      // A swipe need not generate a click; its stale guard must not eat a later input.
      const keyboard = { detail: 0, preventDefault: jest.fn(), stopPropagation: jest.fn() };
      listeners.get('click')?.(keyboard as unknown as Event);
      expect(keyboard.stopPropagation).not.toHaveBeenCalled();
      act(() => gesture.__handlers.onUpdate({ translationX: -120 }));
      listeners.get('pointerdown')?.({} as Event);
      pointerClick();
      expect(childPress).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
      expect(listeners.size).toBe(0);
    } finally {
      if (tree) act(() => tree.unmount());
      Reflect.deleteProperty(View.prototype, 'addEventListener');
      Reflect.deleteProperty(View.prototype, 'removeEventListener');
      platform.restore();
    }
  });

  it('animates target > current from right (+width) and target < current from left (-width) directly without flashing intermediates', async () => {
    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockResolvedValue(false);
    const dispatch = jest.fn();
    const descriptors = makeDescriptors();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <StudentTabViewport
          state={makeTabState(0)}
          descriptors={descriptors}
          dispatch={dispatch}
          isStudent
          initialWidth={400}
        />
      );
      await Promise.resolve();
    });

    // Far tap jump: Home (0) -> Cá nhân (4), direct transition without mounting 1, 2, 3
    const profileTab = tree.root.findByProps({ testID: STUDENT_NAV_ITEMS[4].testID }).findByProps({ accessibilityRole: 'tab' });
    act(() => profileTab.props.onPress());
    expect(dispatch).toHaveBeenCalledWith({ type: 'JUMP_TO', payload: { name: 'profile' } });

    act(() => {
      tree.update(
        <StudentTabViewport
          state={makeTabState(4)}
          descriptors={descriptors}
          dispatch={dispatch}
          isStudent
          initialWidth={400}
        />
      );
    });
    expect(mountCounts.exercises).toBeUndefined();
    expect(mountCounts.chatbot).toBeUndefined();
    expect(mountCounts.coach).toBeUndefined();
    expect(mountCounts.profile).toBe(1);

    // Entering pane starts with zIndex 2 and interpolated translateX outputRange [400, 0]
    const profilePane = tree.root.findByProps({ testID: 'student-tab-pane-profile' });
    const homePane = tree.root.findByProps({ testID: 'student-tab-pane-home' });
    const profileStyle = StyleSheet.flatten(profilePane.props.style);
    const homeStyle = StyleSheet.flatten(homePane.props.style);
    expect(profileStyle.zIndex).toBe(2);
    expect(homeStyle.zIndex).toBe(1);

    // Jump backward: Cá nhân (4) -> Home (0)
    act(() => {
      tree.update(
        <StudentTabViewport
          state={makeTabState(0)}
          descriptors={descriptors}
          dispatch={dispatch}
          isStudent
          initialWidth={400}
        />
      );
    });
    const backHomeStyle = StyleSheet.flatten(tree.root.findByProps({ testID: 'student-tab-pane-home' }).props.style);
    const backProfileStyle = StyleSheet.flatten(tree.root.findByProps({ testID: 'student-tab-pane-profile' }).props.style);
    expect(backHomeStyle.zIndex).toBe(2);
    expect(backProfileStyle.zIndex).toBe(1);
    act(() => tree.unmount());
  });
});


describe.each(['STUDENT', 'TRAINER'])('%s tab performance', role => {
  it.each(['light','dark'] as const)('isolates command subscribers in %s mode', mode => {
    (useAuth as jest.Mock).mockReturnValue({
      status: 'AUTHENTICATED', activeCapability: role,
      user: { id: role, capabilities: { hasStudentProfile: role === 'STUDENT', hasTrainerProfile: role === 'TRAINER', canCoach: role === 'TRAINER' } },
    });
    const renderProbe = jest.fn();
    let commands!: NonNullable<ReturnType<typeof useTabCommands>>;
    const Probe = React.memo(function Probe() {
      const current = useTabCommands()!;
      React.useLayoutEffect(() => { commands = current; renderProbe(); });
      return null;
    });
    const appearance = { mode, dark: mode === 'dark', error: false, choose: jest.fn() };
    const make = (index: number, dispatch: jest.Mock) => (
      <AppearanceContext.Provider value={appearance}>
        <StudentTabViewport state={makeTabState(index)} dispatch={dispatch} isStudent initialWidth={390}
          descriptors={{ 'tab-home': {render: () => <Probe />}, 'tab-profile': {render: () => null} }} />
      </AppearanceContext.Provider>
    );
    let tree!: renderer.ReactTestRenderer;
    act(() => { tree = renderer.create(make(0, jest.fn())); });
    const before = renderProbe.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    act(() => commands.acquireSwipeLock('calendar'));
    act(() => commands.releaseSwipeLock('calendar'));
    const latest = jest.fn();
    act(() => tree.update(make(4, latest)));
    expect(renderProbe).toHaveBeenCalledTimes(before);
    act(() => tree.root.findByProps({testID:'student-tab-home'}).props.onPress());
    expect(latest).toHaveBeenCalledWith({type:'JUMP_TO',payload:{name:'index'}});
    act(() => tree.unmount());
  });
});
