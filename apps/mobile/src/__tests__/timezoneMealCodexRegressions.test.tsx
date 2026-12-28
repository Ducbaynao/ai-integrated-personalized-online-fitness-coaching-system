import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { formatTimezoneDisplay } from '@/features/shared/timezoneUtils';
import { HomeScreen } from '@/features/auth/HomeScreen';
import PushSettingsScreen from '@/features/chat/PushSettingsScreen';
import { AppointmentCreateScreen } from '@/features/appointments/AppointmentScreens';
import { getUserTimezone } from '@/services/aiProgressSummaryApi';
import { useAuth } from '@/features/auth/AuthContext';
import { pushApi, reminderApi } from '@/services/pushApi';
import { appointmentApi } from '@/services/appointmentApi';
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
jest.mock('@/services/coachingApi', () => ({ createCommandKey: jest.fn(() => 'stable-cmd-key') }));
jest.mock('@/services/pushApi', () => ({
  pushCategories: [
    ['CHAT', 'Tin nhắn'],
    ['WORKOUT', 'Buổi tập'],
  ],
  pushApi: { list: jest.fn(), set: jest.fn() },
  reminderApi: { list: jest.fn(), set: jest.fn() },
}));
jest.mock('@/services/appointmentApi', () => ({
  appointmentApi: {
    detail: jest.fn(),
    create: jest.fn(),
    reschedule: jest.fn(),
  },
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
  return tree;
}

async function settle(ticks = 5) {
  for (let i = 0; i < ticks; i++) {
    await renderer.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}


describe('Codex P7-009/P7-011 Defect & Requirement Gap Regressions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSharingSummary as jest.Mock).mockReturnValue({
      data: {
        relationshipStatus: 'ACTIVE',
        items: [
          { dataScope: 'NUTRITION_GOAL', state: 'ALLOWED', accessLevel: 'VIEW' },
          { dataScope: 'NUTRITION_LOGS', state: 'ALLOWED', accessLevel: 'VIEW' },
        ],
      },
      isPending: false,
      isError: false,
    });
    (pushApi.list as jest.Mock).mockResolvedValue([]);
    (reminderApi.list as jest.Mock).mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    renderer.act(() => {
      trees.splice(0).forEach((t) => t.unmount());
    });
    clients.splice(0).forEach((c) => c.clear());
  });

  it('TZ-2: PushSettingsScreen with CHAT saved as Asia/Tokyo does NOT pre-confirm or allow enabling WORKOUT without explicit confirmation', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'student-1', timezone: 'Asia/Tokyo' },
      activeCapability: 'STUDENT',
    });
    (pushApi.list as jest.Mock).mockResolvedValue([
      { eventType: 'CHAT', enabled: true, timezone: 'Asia/Tokyo', quietHoursStart: null, quietHoursEnd: null },
    ]);

    const tree = renderWithQuery(<PushSettingsScreen />);
    await settle();

    renderer.act(() => tree.root.findByProps({ testID: 'push-target-category-WORKOUT' }).props.onPress());
    const confirmBtn = tree.root.findByProps({ testID: 'push-confirm-timezone-button' });
    expect(confirmBtn.props.label).toBe('Xác nhận và bật');
    expect(pushApi.set).not.toHaveBeenCalled();
  });

  it('TZ-3: Brand-new Appointment & AI intents default to Asia/Ho_Chi_Minh even when account or device timezone is non-VN', async () => {
    jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'en-US',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'America/Los_Angeles',
    } as Intl.ResolvedDateTimeFormatOptions);
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'student-ny', timezone: 'America/New_York', capabilities: { hasStudentProfile: true } },
      activeCapability: 'STUDENT',
    });

    const apptTree = renderWithQuery(<AppointmentCreateScreen studentId="trainer-1" />);
    await settle();
    expect(JSON.stringify(apptTree.root.findByProps({ testID: 'appointment-timezone-display' }).props.children)).toContain('Giờ Việt Nam');

    expect(getUserTimezone('America/New_York')).toBe('Asia/Ho_Chi_Minh');
    expect(getUserTimezone()).toBe('Asia/Ho_Chi_Minh');
  });

  it('TZ-4: Non-VN stored zones render friendly localized labels without raw IANA codes while unknown stays unknown', () => {
    for (const zone of ['America/New_York', 'Asia/Bangkok', 'Asia/Tokyo', 'Europe/London', 'Etc/UTC']) {
      const display = formatTimezoneDisplay(zone);
      expect(display).not.toBe(zone);
      expect(display).not.toMatch(/[A-Za-z_]+\/[A-Za-z_]+/);
      expect(display).not.toBe('Giờ Việt Nam');
    }
    expect(formatTimezoneDisplay('Asia/Ho_Chi_Minh')).toBe('Giờ Việt Nam');
    expect(formatTimezoneDisplay(null, 'Múi giờ cũ chưa được ghi')).toBe('Múi giờ cũ chưa được ghi');

    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'u-ny',
        email: 'ny@example.com',
        displayName: 'An',
        accountStatus: 'ACTIVE',
        timezone: 'America/New_York',
        capabilities: { hasStudentProfile: true, hasTrainerProfile: false },
      },
      activeCapability: 'STUDENT',
      isLoading: false,
      logout: jest.fn(),
      refreshUser: jest.fn(),
    });
    const homeTree = renderWithQuery(<HomeScreen />);
    const homeJson = JSON.stringify(homeTree.toJSON());
    expect(homeJson).not.toContain('America/New_York');
    expect(homeJson).toContain(formatTimezoneDisplay('America/New_York'));
  });

  it('TZ-2b & TZ-3b: Push actor switch clears confirmation and existing Appointment reschedule keeps non-VN timezone', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'student-1', timezone: 'Asia/Ho_Chi_Minh' },
      activeCapability: 'STUDENT',
    });
    (pushApi.list as jest.Mock).mockResolvedValue([]);
    const pushTree = renderWithQuery(<PushSettingsScreen />);
    await settle();

    renderer.act(() => {
      pushTree.root.findByProps({ testID: 'push-target-category-CHAT' }).props.onPress();
    });
    const staleConfirm = pushTree.root.findByProps({ testID: 'push-confirm-timezone-button' }).props.onPress;

    // Switch actor -> confirmation state must reset cleanly
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'student-2', timezone: 'Asia/Tokyo' },
      activeCapability: 'STUDENT',
    });
    const client = clients.at(-1)!;
    renderer.act(() => {
      pushTree.update(<QueryClientProvider client={client}><PushSettingsScreen /></QueryClientProvider>);
    });
    await settle();
    renderer.act(() => staleConfirm());
    expect(pushTree.root.findAllByProps({ testID: 'push-confirm-timezone-button' })).toHaveLength(0);
    expect(pushApi.set).not.toHaveBeenCalled();

    // Existing NY Appointment reschedule keeps America/New_York in payload/display with friendly label
    (appointmentApi.detail as jest.Mock).mockResolvedValue({
      appointmentId: 'apt-ny',
      version: 3,
      studentId: 'student-1',
      trainerId: 'trainer-1',
      coachingPeriodId: 'p1',
      plannedWorkoutId: null,
      status: 'CONFIRMED',
      startAt: '2026-11-10T15:00:00Z',
      endAt: '2026-11-10T16:00:00Z',
      timezone: 'America/New_York',
      localStart: '2026-11-10T10:00',
      localEnd: '2026-11-10T11:00',
      startUtcOffset: '-05:00',
      endUtcOffset: '-05:00',
    });
    const apptTree = renderWithQuery(<AppointmentCreateScreen studentId="trainer-1" appointmentId="apt-ny" />);
    await settle();
    expect(JSON.stringify(apptTree.root.findByProps({ testID: 'appointment-timezone-display' }).props.children)).toContain('Giờ Miền Đông Hoa Kỳ (New York)');
  });
});
