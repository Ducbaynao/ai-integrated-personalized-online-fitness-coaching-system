import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import moment from 'moment-timezone';
import {
  formatTimezoneDisplay,
  getSupportedTimezoneOptions,
  resolveLatestStrategyVersionTimezone,
  resolveStrategyGoalTimezone,
} from '@/features/shared/timezoneUtils';
import { formatScheduleTime } from '@/features/workout-schedule/scheduleDisplay';
import { formatProposalInstant } from '@/features/workout-schedule-proposals/proposalPresentation';
import PushSettingsScreen from '@/features/chat/PushSettingsScreen';
import { useAuth } from '@/features/auth/AuthContext';
import { pushApi, reminderApi } from '@/services/pushApi';
import { useSharingSummary } from '@/features/coaching/coachingQueries';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
}));
jest.mock('@/components/CapabilitySwitcher', () => ({ CapabilitySwitcher: () => null }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/coaching/coachingQueries', () => ({
  useRelationships: jest.fn(() => ({ data: { pages: [{ items: [] }] } })),
  useSharingSummary: jest.fn(() => ({ data: undefined, isPending: false, isError: false })),
}));
jest.mock('@/services/coachingApi', () => ({ createCommandKey: jest.fn(() => 'r2-cmd-key') }));
jest.mock('@/services/pushApi', () => ({
  pushCategories: [
    ['CHAT', 'Tin nhắn'],
    ['WORKOUT', 'Buổi tập'],
  ],
  pushApi: { list: jest.fn(), set: jest.fn() },
  reminderApi: { list: jest.fn(), set: jest.fn() },
}));

const clients: QueryClient[] = [];
const trees: renderer.ReactTestRenderer[] = [];

function renderWithQuery(node: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  clients.push(client);
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => {
    tree = renderer.create(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  });
  trees.push(tree);
  return { tree, client };
}

async function settle(ticks = 6) {
  for (let i = 0; i < ticks; i++) {
    await renderer.act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}


describe('P7-009/P7-011 Codex Review R2 Regressions (all 5 P2s)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSharingSummary as jest.Mock).mockReturnValue({ data: undefined, isPending: false, isError: false });
    (pushApi.list as jest.Mock).mockResolvedValue([]);
    (reminderApi.list as jest.Mock).mockResolvedValue([]);
  });

  afterEach(() => {
    moment.now = () => Date.now();
    jest.restoreAllMocks();
    renderer.act(() => {
      trees.splice(0).forEach((t) => t.unmount());
    });
    clients.splice(0).forEach((c) => c.clear());
  });

  it('P2-4 (TZ2-binding): Push confirmation is bound to category & immutable session/operation identity across A->B->A and stale callbacks', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'actor-A', timezone: 'Asia/Tokyo' },
      activeCapability: 'STUDENT',
    });
    (pushApi.set as jest.Mock).mockResolvedValue({ eventType: 'CHAT', enabled: true, timezone: 'Asia/Ho_Chi_Minh', quietHoursStart: null, quietHoursEnd: null });

    const { tree, client } = renderWithQuery(<PushSettingsScreen />);
    await settle();

    renderer.act(() => tree.root.findByProps({ testID: 'push-target-category-CHAT' }).props.onPress());
    // Capture actor A's confirm callback before anything changes
    const staleActorAConfirm = tree.root.findByProps({ testID: 'push-confirm-timezone-button' }).props.onPress;

    // Only explicit confirmation in the CHAT sheet saves. Opening WORKOUT must never opt in.
    await renderer.act(async () => { staleActorAConfirm(); });
    await settle();
    renderer.act(() => tree.root.findByProps({ testID: 'push-target-category-WORKOUT' }).props.onPress());
    expect(pushApi.set).toHaveBeenCalledTimes(1);
    expect(pushApi.set).toHaveBeenCalledWith('CHAT', expect.objectContaining({ enabled: true, timezone: 'Asia/Tokyo' }));

    // 2. Switch actor A -> B -> invoke stale A confirm callback -> WORKOUT must NOT be confirmed!
    (pushApi.set as jest.Mock).mockClear();
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'actor-B', timezone: 'Asia/Tokyo' },
      activeCapability: 'STUDENT',
    });
    renderer.act(() => {
      tree.update(<QueryClientProvider client={client}><PushSettingsScreen /></QueryClientProvider>);
    });
    await settle();
    renderer.act(() => {
      staleActorAConfirm();
    });
    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'push-target-category-CHAT' }).props.onPress();
    });
    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'push-target-category-WORKOUT' }).props.onPress();
    });
    expect(pushApi.set).not.toHaveBeenCalled();

    // 3. Switch B -> A (return to actor A): old A confirm callback from first session is STILL dead!
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'actor-A', timezone: 'Asia/Tokyo' },
      activeCapability: 'STUDENT',
    });
    renderer.act(() => {
      tree.update(<QueryClientProvider client={client}><PushSettingsScreen /></QueryClientProvider>);
    });
    await settle();
    renderer.act(() => {
      staleActorAConfirm();
    });
    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'push-target-category-CHAT' }).props.onPress();
    });
    expect(pushApi.set).not.toHaveBeenCalled();
  });

  it('P2-5 (TZ4-offset): Historical labels use event instant offset (or omit offset) instead of wall-clock November offset', () => {
    // Wall clock in November (Auckland DST +13:00)
    moment.now = () => Date.parse('2026-11-15T00:00:00Z');

    // Generic label omits wall-clock offset
    expect(formatTimezoneDisplay('Pacific/Auckland')).not.toContain('UTC+13:00');
    expect(formatTimezoneDisplay('Pacific/Auckland')).not.toContain('UTC+12:00');
    expect(formatTimezoneDisplay('Pacific/Auckland')).not.toContain('Pacific/Auckland');

    // July historical instant in Auckland MUST NOT declare +13:00; with instant it uses +12:00
    const julyLabel = formatScheduleTime('2026-07-01T00:00:00Z', 'Pacific/Auckland');
    expect(julyLabel).not.toContain('+13:00');
    expect(julyLabel).toContain('UTC+12:00');

    // December historical instant in Auckland uses +13:00
    const decLabel = formatScheduleTime('2026-12-01T00:00:00Z', 'Pacific/Auckland');
    expect(decLabel).toContain('UTC+13:00');
    expect(decLabel).not.toContain('+12:00');

    // Other DST zones via formatTimezoneDisplay(..., instant) & formatProposalInstant
    expect(formatTimezoneDisplay('America/New_York', undefined, '2026-07-01T12:00:00Z')).toContain('UTC-04:00');
    expect(formatTimezoneDisplay('America/New_York', undefined, '2026-12-01T12:00:00Z')).toContain('UTC-05:00');
    expect(formatTimezoneDisplay('Europe/London', undefined, '2026-07-01T12:00:00Z')).toContain('UTC+01:00');
    expect(formatTimezoneDisplay('Europe/London', undefined, '2026-12-01T12:00:00Z')).toContain('UTC+00:00');
    expect(formatProposalInstant('2026-07-01T12:00:00Z', 'Pacific/Auckland')).not.toContain('+13:00');
    expect(formatProposalInstant('2026-07-01T12:00:00Z', 'Pacific/Auckland')).toContain('UTC+12:00');
  });

  it('P2-1b & P2-3b: Full TZDB catalog supports canonical + aliases without raw IANA text, and structural latest helper stays separate from day resolver', () => {
    const catalog = getSupportedTimezoneOptions();
    const byId = new Map(catalog.map((entry) => [entry.timezone, entry]));
    expect(byId.has('Pacific/Auckland')).toBe(true);
    expect(byId.has('Asia/Saigon')).toBe(true);
    expect(byId.has('America/Argentina/Buenos_Aires')).toBe(true);
    expect(byId.get('Asia/Saigon')!.label).not.toBe(byId.get('Asia/Ho_Chi_Minh')!.label);
    for (const sample of ['Pacific/Auckland', 'Asia/Saigon', 'America/Argentina/Buenos_Aires', 'Europe/Kyiv', 'Asia/Kolkata']) {
      expect(byId.get(sample)!.label).not.toContain('/');
    }

    const unorderedEnded = {
      timezone: 'America/New_York',
      versions: [
        { effectiveFrom: '2026-02-01', effectiveUntil: '2026-03-01', dateSemantics: 'HALF_OPEN', timezone: 'America/New_York', versionNumber: 2 },
        { effectiveFrom: '2026-01-01', effectiveUntil: '2026-02-01', dateSemantics: 'HALF_OPEN', timezone: 'Asia/Bangkok', versionNumber: 1 },
      ],
    };
    expect(resolveStrategyGoalTimezone(unorderedEnded, '2026-01-31')).toBe('Asia/Bangkok');
    expect(resolveStrategyGoalTimezone(unorderedEnded, '2026-11-01')).toBeNull();
    expect(resolveLatestStrategyVersionTimezone(unorderedEnded)).toBe('America/New_York');
  });

  it('P2-4b: Push async stale rejection/finally does not corrupt newer op, capability switch A->B->A invalidates old callback, and opt-out still works', async () => {
    let rejectFirstOp!: (err: Error) => void;
    (pushApi.set as jest.Mock).mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectFirstOp = reject; }),
    );
    (pushApi.list as jest.Mock).mockResolvedValue([
      { eventType: 'WORKOUT', enabled: true, timezone: 'Asia/Tokyo', quietHoursStart: null, quietHoursEnd: null },
    ]);
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'dual-1' }, activeCapability: 'STUDENT' });

    const { tree, client } = renderWithQuery(<PushSettingsScreen />);
    await settle();

    renderer.act(() => tree.root.findByProps({ testID: 'push-target-category-CHAT' }).props.onPress());
    const staleStudentConfirm = tree.root.findByProps({ testID: 'push-confirm-timezone-button' }).props.onPress;
    renderer.act(() => staleStudentConfirm());
    // Leave the session while the enable operation is still running.
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'dual-1' }, activeCapability: 'TRAINER' });
    renderer.act(() => tree.update(<QueryClientProvider client={client}><PushSettingsScreen /></QueryClientProvider>));
    await settle();
    // Reject stale op #1 -> must NOT inject stale error into edited context
    await renderer.act(async () => {
      rejectFirstOp(new Error('stale failure'));
      await Promise.resolve();
    });
    await settle();
    expect(JSON.stringify(tree.toJSON())).not.toContain('stale failure');

    // Switch capability STUDENT -> TRAINER -> STUDENT: captured STUDENT confirm callback is permanently dead
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'dual-1' }, activeCapability: 'TRAINER' });
    renderer.act(() => {
      tree.update(<QueryClientProvider client={client}><PushSettingsScreen /></QueryClientProvider>);
    });
    await settle();
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'dual-1' }, activeCapability: 'STUDENT' });
    renderer.act(() => {
      tree.update(<QueryClientProvider client={client}><PushSettingsScreen /></QueryClientProvider>);
    });
    await settle();

    (pushApi.set as jest.Mock).mockResolvedValue({ eventType: 'WORKOUT', enabled: false, timezone: 'Asia/Tokyo', quietHoursStart: null, quietHoursEnd: null });
    renderer.act(() => staleStudentConfirm());
    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'push-target-category-CHAT' }).props.onPress();
    });
    expect(pushApi.set).toHaveBeenCalledTimes(1); // Only the initial unresolved op #1; stale confirm did not enable CHAT

    // Saved WORKOUT opt-out still works cleanly without re-confirming
    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'push-target-category-WORKOUT' }).props.onPress();
    });
    await renderer.act(async () => {
      tree.root.findByProps({ testID: 'push-disable' }).props.onPress();
    });
    expect(pushApi.set).toHaveBeenLastCalledWith('WORKOUT', {
      enabled: false,
      timezone: 'Asia/Tokyo',
      quietHoursStart: null,
      quietHoursEnd: null,
    });
  });
});
