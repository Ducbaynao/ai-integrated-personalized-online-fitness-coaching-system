import React from 'react';
import { AccessibilityInfo, Animated, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { navigationRef } from 'expo-router/build/global-state/navigationRef';
import { router, Stack, usePathname, type Href } from 'expo-router';
import StudentTabsLayout from '@/app/(app)/(tabs)/_layout';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';
import { StudentDailyDiaryHome } from '@/features/daily-diary/StudentDailyDiaryHome';
import { StudentLibraryScreen } from '@/features/exercise/StudentLibraryScreen';
import ChatInboxRoute from '@/app/(app)/chat';

jest.mock('@/features/appointments/accountAgenda', () => ({ useAccountAgenda: () => ({ confirmed: [], names: new Map() }) }));
jest.unmock('expo-router');
jest.mock('@/features/daily-diary/monthlyPlannerQueries', () => ({ useMonthlyPlannerMonth: () => ({ data: undefined, isPending: false, isError: false, refetch: jest.fn() }) }));
jest.mock('react-native/Libraries/Lists/FlatList', () => {
  const ReactActual = jest.requireActual('react');
  const { View: NativeView } = jest.requireActual('react-native');
  return { __esModule: true, default: ReactActual.forwardRef(({ ListHeaderComponent, ListEmptyComponent, ...props }: any, ref: any) => {
    ReactActual.useImperativeHandle(ref, () => ({ scrollToOffset() {} }));
    return <NativeView {...props}>{ListHeaderComponent}{ListEmptyComponent}</NativeView>;
  }) };
});
let mockCapability: 'STUDENT' | 'TRAINER' = 'STUDENT';
jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({ status: 'AUTHENTICATED', activeCapability: mockCapability, user: { id: 'actor-test', timezone: 'Asia/Ho_Chi_Minh', capabilities: { hasStudentProfile: mockCapability === 'STUDENT', hasTrainerProfile: mockCapability === 'TRAINER' } } }),
}));
jest.mock('@tanstack/react-query', () => ({ ...jest.requireActual('@tanstack/react-query'), useQueryClient: () => ({ invalidateQueries: jest.fn() }), useQueries: () => [], useQuery: () => ({}) }));
jest.mock('@/features/chat/useChatUpdates', () => ({ useChatUpdates: jest.fn() }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
jest.mock('@/features/daily-diary/components/WeightSummaryCard', () => ({ WeightSummaryCard: () => null }));
jest.mock('@/features/daily-diary/components/EnergySummaryCard', () => ({ EnergySummaryCard: () => null }));
jest.mock('@/features/daily-diary/components/DayDiaryModal', () => ({ DayDiaryModal: () => null }));
jest.mock('@/features/daily-diary/coach/CoachRescheduleModal', () => ({ CoachRescheduleModal: () => null }));
jest.mock('@/features/daily-diary/dailyDiaryQueries', () => ({
  dailyDiaryQueryKeys: { all: ['diary'] },
  useSevenDayWeight: () => ({}), useSevenDayEnergy: () => ({}),
  useDiaryMonthSchedule: () => ({ data: [{ id: 'occ-test', status: 'SCHEDULED', plannedStartAt: new Date().toISOString(), timezone: 'Asia/Ho_Chi_Minh' }] }),
  useDiaryMonthNutrition: () => ({ data: [] }), useDiaryExecutions: () => ({ data: [] }),
}));
jest.mock('@/features/exercise/exerciseQueries', () => ({
  useExerciseCatalog: () => ({ data: { pages: [{ items: [], totalItems: 0 }] } }),
  useExerciseFilterMetadata: () => ({ data: { categories: [], tags: [], muscleGroups: [], equipment: [], difficulties: [], movementPatterns: [] } }),
}));
jest.mock('expo-linking', () => ({
  ...jest.requireActual('expo-linking'),
  createURL: (path: string) => 'fitness-test://' + path,
  resolveScheme: () => 'fitness-test',
  addEventListener: () => ({ remove() {} }),
}));

const names = ['index', 'personalize', 'chatbot', 'messages', 'profile'];
const tabs = ['home', 'personalize', 'chatbot', 'messages', 'profile'];
let shell: ReturnType<typeof useStudentTabShell>;
function Content({ name }: { name: string }) {
  const currentShell = useStudentTabShell();
  React.useEffect(() => { shell = currentShell; }, [currentShell]);
  const path = usePathname();
  return <View><Text testID={`content-${name}`}>{name}:{path}</Text>
    {name === 'index' ? <StudentDailyDiaryHome /> : name === 'personalize' ? <StudentLibraryScreen /> : null}
    <Pressable testID={`detail-${name}`} onPress={() => router.push('/exercises/42')}><Text>Detail</Text></Pressable>
  </View>;
}

describe('UI19-006 real Expo navigator → pager → bottom navigation', () => {
  let tree: renderer.ReactTestRenderer;
  beforeEach(() => {
    mockCapability = 'STUDENT';
    process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  });
  afterEach(async () => { if (tree) await act(async () => tree.unmount()); jest.restoreAllMocks(); jest.useRealTimers(); });
  async function mount(url = '/') {
    const context = getMockContext({
      _layout: () => <Stack screenOptions={{ headerShown: false, animation: 'none' }} />,
      '(app)/(tabs)/_layout': StudentTabsLayout,
      ...Object.fromEntries(names.map(name => [`(app)/(tabs)/${name}`, () => <Content name={name} />])),
      '(app)/exercises/[id]': () => <Text testID="detail-content">Exercise detail</Text>,
      '(app)/chat/index': ChatInboxRoute,
    });
    await act(async () => { tree = renderer.create(<ExpoRoot context={context} location={url} />); });
  }
  async function tap(tab: string) {
    await act(async () => { tree.root.findByProps({ testID: `student-tab-${tab}`, accessibilityRole: 'tab' }).props.onPress(); });
  }
  function expectTab(index: number) {
    const state = navigationRef.getRootState()!;
    let tabState: any = state;
    while (tabState.routes[tabState.index]?.state) tabState = tabState.routes[tabState.index].state;
    expect(tabState.routes[tabState.index!].name).toBe(names[index]);
    expect(shell?.activeTab).toBe(tabs[index]);
    const pane = tree.root.findByProps({ testID: `student-tab-pane-${tabs[index]}` });
    expect(pane.props.pointerEvents).toBe('auto');
    expect(pane.findByProps({ testID: `content-${names[index]}` }).props.children.join('')).toBe(`${names[index]}:${index ? '/' + names[index] : '/'}`);
    tabs.forEach((tab, i) => expect(tree.root.findByProps({ testID: `student-tab-${tab}`, accessibilityRole: 'tab' }).props.accessibilityState.selected).toBe(i === index));
  }
  it('creates every unvisited destination by tapping the real bottom bar and returns Home', async () => {
    await mount();
    expectTab(0);
    for (const index of [1, 2, 3, 4]) { await tap(tabs[index]); expectTab(index); await tap('home'); expectTab(0); }
  });
  it('keeps the same ordered shell for a Trainer-only capability without needing a Student profile', async () => {
    mockCapability = 'TRAINER';
    await mount(); expectTab(0);
    for (const index of [1, 2, 3, 4]) { await tap(tabs[index]); expectTab(index); }
    await tap('home'); expectTab(0);
  });
  it('maps the legacy inbox deep link to the canonical Messages tab without an extra screen', async () => {
    await mount('/chat'); expectTab(3);
    await act(async () => router.push('/exercises/42'));
    await act(async () => router.back()); expectTab(3);
  });
  it('keeps declared order after a far jump, repeated/rapid taps and swipes', async () => {
    await mount();
    await tap('profile'); expectTab(4);
    await tap('profile'); expectTab(4);
    await act(async () => {
      for (const tab of ['personalize', 'messages', 'chatbot', 'profile']) tree.root.findByProps({ testID: `student-tab-${tab}`, accessibilityRole: 'tab' }).props.onPress();
    });
    expectTab(4);
    await act(async () => tree.root.findByProps({ testID: 'student-tab-viewport' }).props.onLayout({ nativeEvent: { layout: { width: 390 } } }));
    const swipe = async (translationX: number) => act(async () => {
      tree.root.findByProps({ testID: 'gesture-detector' }).props.__gesture.__handlers.onEnd({ translationX, velocityX: translationX * 5 });
    });
    await swipe(130); expectTab(3);
    await swipe(130); expectTab(2);
    await tap('home'); expectTab(0);
    await swipe(-130); expectTab(1);
  });
  it('releases modal/calendar locks, permits nav while swipe is locked and preserves detail back', async () => {
    await mount();
    for (const key of ['test-modal-lock', 'test-drag-lock']) {
      await act(async () => shell!.acquireSwipeLock(key));
      expect(shell?.swipeLocked).toBe(true);
      await tap('personalize'); expectTab(1);
      await act(async () => shell!.releaseSwipeLock(key));
      expect(shell?.swipeLocked).toBe(false);
      await tap('home'); expectTab(0);
    }
    await tap('personalize');
    await act(async () => tree.root.findByProps({ testID: 'detail-personalize' }).props.onPress());
    expect(tree.root.findByProps({ testID: 'detail-content' })).toBeTruthy();
    await act(async () => router.back()); expectTab(1);
  });
  it('resolves the parent app and explicit tab Home entries to the same URL and preserves detail Back', async () => {
    await mount('/profile'); expectTab(4);
    // Runtime compatibility with the old parent-group alias remains protected,
    // although Expo 58 generated Href types only expose concrete leaf routes.
    await act(async () => router.replace('/(app)' as Href)); expectTab(0);
    await act(async () => router.push('/exercises/42'));
    expect(tree.root.findByProps({ testID: 'detail-content' })).toBeTruthy();
    await act(async () => router.back()); expectTab(0);
    await act(async () => router.replace('/(app)/(tabs)')); expectTab(0);
  });
  it('opens a cold deep link and uses declared order to return Home', async () => {
    await mount('/profile'); expectTab(4);
    await tap('home'); expectTab(0);
  });
  it('closes a hosted child filter and the real read-only Home calendar before tapping/swiping', async () => {
    await mount();
    await tap('personalize');
    await act(async () => tree.root.findByProps({testID:'library-filter'}).props.onPress());
    expect(shell?.swipeLocked).toBe(true);
    await act(async () => tree.root.findByType(Modal).props.onRequestClose());
    expect(shell?.swipeLocked).toBe(false);
    await tap('home'); expectTab(0);
    await act(async () => tree.root.findByProps({ testID: 'home-date-picker', accessibilityRole: 'button' }).props.onPress());
    expect(shell?.swipeLocked).toBe(true);
    await act(async () => tree.root.findByType(Modal).props.onRequestClose());
    expect(shell?.swipeLocked).toBe(false);
    await tap('messages'); expectTab(3); await tap('home'); expectTab(0);
    await act(async () => tree.root.findByProps({ testID: 'student-tab-viewport' }).props.onLayout({ nativeEvent: { layout: { width: 390 } } }));
    await act(async () => tree.root.findByProps({ testID: 'gesture-detector' }).props.__gesture.__handlers.onEnd({ translationX: -130, velocityX: -500 }));
    expectTab(1);
  });
  it('animates real far/back jumps in declared order even when routes were created out of order', async () => {
    (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockResolvedValue(false);
    jest.spyOn(Animated, 'timing').mockImplementation(() => ({ start: jest.fn(), stop: jest.fn(), reset: jest.fn() }));
    await mount();
    await act(async () => tree.root.findByProps({ testID: 'student-tab-viewport' }).props.onLayout({ nativeEvent: { layout: { width: 390 } } }));
    for (const [tab, index, offset] of [['profile', 4, 390], ['home', 0, -390], ['personalize', 1, 390], ['messages', 3, 390], ['chatbot', 2, -390]] as const) {
      await tap(tab); expectTab(index);
      const style = StyleSheet.flatten(tree.root.findByProps({ testID: `student-tab-pane-${tab}` }).props.style);
      expect(style.transform[0].translateX.__getValue()).toBe(offset);
    }
  });
});
