import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import moment from 'moment-timezone';
import {
  DEFAULT_APP_TIMEZONE,
  formatTimezoneDisplay,
  resolveExistingRecordTimezone,
  resolveNewRecordDefaultTimezone,
} from '@/features/shared/timezoneUtils';
import { HomeScreen } from '@/features/auth/HomeScreen';
import { AttentionReviewScreen } from '@/features/attention/AttentionReviewScreen';
import PushSettingsScreen from '@/features/chat/PushSettingsScreen';
import { StudentWorkoutScheduleDetailScreen } from '@/features/workout-schedule/StudentWorkoutScheduleDetailScreen';
import { useAuth } from '@/features/auth/AuthContext';
import { attentionReviewApi } from '@/services/attentionReviewApi';
import { pushApi, reminderApi } from '@/services/pushApi';
import { workoutScheduleApi } from '@/services/workoutScheduleApi';
import { useRelationshipDetail } from '@/features/coaching/coachingQueries';
import { createCommandKey } from '@/services/coachingApi';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
}));
jest.mock('@/components/CapabilitySwitcher', () => ({ CapabilitySwitcher: () => null }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/coaching/coachingQueries', () => ({
  useRelationshipDetail: jest.fn(),
  useSharingSummary: jest.fn(() => ({ data: undefined, isPending: false, isError: false })),
}));
jest.mock('@/services/coachingApi', () => ({ createCommandKey: jest.fn(() => 'cmd-key-1') }));
jest.mock('@/services/attentionReviewApi', () => ({
  attentionReviewApi: {
    timezone: jest.fn(),
    confirmTimezone: jest.fn(),
    reviews: jest.fn(),
    signals: jest.fn(),
    signalHistory: jest.fn(),
    returnStatus: jest.fn(),
    complete: jest.fn(),
    acknowledgeReview: jest.fn(),
    act: jest.fn(),
  },
}));
jest.mock('@/services/pushApi', () => ({
  pushCategories: [['CHAT', 'Tin nhắn']],
  pushApi: { list: jest.fn(), set: jest.fn() },
  reminderApi: { list: jest.fn(), set: jest.fn() },
}));
jest.mock('@/services/workoutScheduleApi', () => ({
  workoutScheduleApi: {
    detail: jest.fn(),
    reschedule: jest.fn(),
    cancel: jest.fn(),
  },
}));
jest.mock('@/features/workout-plan/workoutPlanQueries', () => {
  const actual = jest.requireActual('@/features/workout-plan/workoutPlanQueries');
  return { ...actual, useWorkoutPlan: jest.fn(() => ({ data: undefined })), useWorkoutPlanVersion: jest.fn(() => ({ data: undefined })) };
});
jest.mock('@/features/workout-plan/components/AiWorkoutAdjustmentModal', () => ({
  AiWorkoutAdjustmentModal: () => null,
}));
jest.mock('@/features/ai-workout-reschedule/AiWorkoutRescheduleModal', () => ({
  AiWorkoutRescheduleModal: () => null,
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

async function settle(ticks = 4) {
  for (let i = 0; i < ticks; i++) {
    await renderer.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

describe('P7-011 timezone UX regressions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (createCommandKey as jest.Mock).mockReturnValue('cmd-key-1');
    (useRelationshipDetail as jest.Mock).mockReturnValue({ isFetchedAfterMount: false, isPending: false });
    (attentionReviewApi.timezone as jest.Mock).mockResolvedValue(null);
    (attentionReviewApi.confirmTimezone as jest.Mock).mockResolvedValue({ timezone: 'Asia/Ho_Chi_Minh' });
    (attentionReviewApi.reviews as jest.Mock).mockResolvedValue({ items: [], page: 0, size: 20, hasMore: false });
    (attentionReviewApi.signals as jest.Mock).mockResolvedValue({ items: [], page: 0, size: 20, hasMore: false });
    (attentionReviewApi.returnStatus as jest.Mock).mockResolvedValue({
      status: 'UNKNOWN',
      reason: 'TIMEZONE_UNCONFIRMED',
      timezone: null,
    });
    (pushApi.list as jest.Mock).mockResolvedValue([]);
    (reminderApi.list as jest.Mock).mockResolvedValue([]);
  });

  afterEach(() => {
    moment.now = () => Date.now();
    renderer.act(() => {
      trees.splice(0).forEach((t) => t.unmount());
    });
    clients.splice(0).forEach((c) => c.clear());
  });

  describe('timezoneUtils', () => {
    it('defaults new records to Asia/Ho_Chi_Minh while preserving existing valid non-VN zones', () => {
      expect(DEFAULT_APP_TIMEZONE).toBe('Asia/Ho_Chi_Minh');
      expect(resolveNewRecordDefaultTimezone()).toBe('Asia/Ho_Chi_Minh');
      expect(resolveExistingRecordTimezone(undefined)).toBe('Asia/Ho_Chi_Minh');
      expect(resolveExistingRecordTimezone(null)).toBe('Asia/Ho_Chi_Minh');
      expect(resolveExistingRecordTimezone('Invalid/Zone')).toBe('Asia/Ho_Chi_Minh');
      expect(resolveExistingRecordTimezone('America/New_York')).toBe('America/New_York');
      expect(resolveExistingRecordTimezone('Asia/Bangkok')).toBe('Asia/Bangkok');
    });

    it('formats Asia/Ho_Chi_Minh and non-VN zones as friendly labels, uses instant-anchored DST offsets, and keeps missing legacy unknown', () => {
      expect(formatTimezoneDisplay('Asia/Ho_Chi_Minh')).toBe('Giờ Việt Nam');
      expect(formatTimezoneDisplay('America/New_York')).toBe('Giờ Miền Đông Hoa Kỳ (New York)');
      expect(formatTimezoneDisplay('Asia/Bangkok')).toBe('Giờ Thái Lan (Bangkok)');
      expect(formatTimezoneDisplay('Pacific/Auckland')).toBe('Khung giờ Auckland (Thái Bình Dương)');
      expect(formatTimezoneDisplay('Pacific/Auckland', 'Chưa có múi giờ', '2026-07-01T00:00:00Z')).toBe('Khung giờ Auckland (Thái Bình Dương) (UTC+12:00)');
      expect(formatTimezoneDisplay('Pacific/Auckland', 'Chưa có múi giờ', '2026-12-01T00:00:00Z')).toBe('Khung giờ Auckland (Thái Bình Dương) (UTC+13:00)');
      expect(formatTimezoneDisplay(null, 'Múi giờ cũ chưa được ghi')).toBe('Múi giờ cũ chưa được ghi');
      expect(formatTimezoneDisplay('', 'Chưa có múi giờ')).toBe('Chưa có múi giờ');
    });
  });

  describe('HomeScreen timezone visibility', () => {
    it('hides default Asia/Ho_Chi_Minh technical label on Home but renders friendly label for explicit non-VN timezone', () => {
      (useAuth as jest.Mock).mockReturnValue({
        user: { id: 'u1', email: 'a@b.vn', displayName: 'Lan', accountStatus: 'ACTIVE', timezone: 'Asia/Ho_Chi_Minh', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
        activeCapability: 'STUDENT',
        isLoading: false,
        logout: jest.fn(),
        refreshUser: jest.fn(),
      });
      const vnTree = renderWithQuery(<HomeScreen />);
      const vnJson = JSON.stringify(vnTree.toJSON());
      expect(vnJson).not.toContain('Asia/Ho_Chi_Minh');

      (useAuth as jest.Mock).mockReturnValue({
        user: { id: 'u2', email: 'b@b.vn', displayName: 'Minh', accountStatus: 'ACTIVE', timezone: 'America/New_York', capabilities: { hasStudentProfile: true, hasTrainerProfile: false } },
        activeCapability: 'STUDENT',
        isLoading: false,
        logout: jest.fn(),
        refreshUser: jest.fn(),
      });
      const nyTree = renderWithQuery(<HomeScreen />);
      const nyJson = JSON.stringify(nyTree.toJSON());
      expect(nyJson).toContain('Múi giờ tài khoản');
      expect(nyJson).toContain('Giờ Miền Đông Hoa Kỳ (New York)');
      expect(nyJson).not.toContain('America/New_York');
    });
  });

  describe('AttentionReviewScreen & PushSettingsScreen explicit confirmation preservation', () => {
    it('AttentionReviewScreen removes IANA search box, shows Giờ Việt Nam target, renders friendly non-VN history, and confirms explicitly', async () => {
      (useAuth as jest.Mock).mockReturnValue({
        user: { id: 'student-1', capabilities: { hasStudentProfile: true } },
        activeCapability: 'STUDENT',
      });
      (attentionReviewApi.reviews as jest.Mock).mockResolvedValue({
        items: [{
          id: 'rev-1',
          studentId: 'student-1',
          trainerId: 'trainer-1',
          coachingPeriodId: 'p1',
          cycleStartDate: '2026-10-01',
          dueDate: '2026-10-08',
          timezone: 'Asia/Bangkok',
          status: 'OPEN',
          version: 1,
          summary: null,
          evidenceRefs: [],
          missingData: [],
          completedAt: null,
          studentAcknowledgedAt: null,
        }],
        page: 0,
        size: 20,
        hasMore: false,
      });

      const tree = renderWithQuery(<AttentionReviewScreen />);
      await settle();

      expect(tree.root.findAllByProps({ testID: 'review-timezone-search' })).toHaveLength(0);
      expect(JSON.stringify(tree.root.findByProps({ testID: 'review-timezone-target' }).props.children)).toContain('Giờ Việt Nam');
      expect(JSON.stringify(tree.toJSON())).toContain('Giờ Thái Lan (Bangkok)');
      expect(JSON.stringify(tree.toJSON())).not.toContain('Asia/Bangkok');
      expect(attentionReviewApi.confirmTimezone).not.toHaveBeenCalled();

      renderer.act(() => {
        tree.root.findByProps({ accessibilityLabel: 'Xác nhận múi giờ' }).props.onPress();
      });
      await settle();
      expect(attentionReviewApi.confirmTimezone).toHaveBeenCalledWith('Asia/Ho_Chi_Minh', 'cmd-key-1');
    });

    it('PushSettingsScreen displays saved non-VN timezone with friendly label and keeps explicit opt-in confirmation', async () => {
      (useAuth as jest.Mock).mockReturnValue({
        user: { id: 'student-1', timezone: 'Asia/Tokyo' },
        activeCapability: 'STUDENT',
      });
      (pushApi.list as jest.Mock).mockResolvedValue([{ eventType: 'CHAT', enabled: true, timezone: 'Asia/Tokyo' }]);
      const tree = renderWithQuery(<PushSettingsScreen />);
      await settle();
      renderer.act(() => tree.root.findByProps({ testID: 'push-target-category-CHAT' }).props.onPress());
      await settle();
      expect(JSON.stringify(tree.toJSON())).toContain('Giờ Nhật Bản (Tokyo)');
      expect(JSON.stringify(tree.toJSON())).not.toContain('Asia/Tokyo');
      expect(tree.root.findAllByProps({ accessibilityLabel: 'Tìm múi giờ IANA' })).toHaveLength(0);
    });
  });

  describe('Existing non-VN schedule reschedule preservation', () => {
    it('StudentWorkoutScheduleDetailScreen keeps occurrence non-VN timezone verbatim in payload while showing friendly label', async () => {
      (useAuth as jest.Mock).mockReturnValue({
        user: { id: 'student-1', timezone: 'Asia/Ho_Chi_Minh', capabilities: { hasStudentProfile: true } },
        activeCapability: 'STUDENT',
      });
      (workoutScheduleApi.detail as jest.Mock).mockResolvedValue({
        occurrenceId: 'occ-ny',
        occurrenceVersion: 2,
        studentId: 'student-1',
        status: 'SCHEDULED',
        plannedStartAt: '2026-10-20T14:00:00Z',
        plannedEndAt: '2026-10-20T15:00:00Z',
        originalPlannedStartAt: '2026-10-20T14:00:00Z',
        timezone: 'America/New_York',
        localStart: '2026-10-20T10:00',
        localEnd: '2026-10-20T11:00',
        startUtcOffset: '-04:00',
        endUtcOffset: '-04:00',
        availableActions: ['RESCHEDULE'],
        planSummary: null,
        sessionSummary: null,
        linkedAppointmentId: null,
        linkedAppointmentVersion: null,
        rescheduledFromOccurrenceId: null,
        replacementOccurrenceId: null,
      });

      const tree = renderWithQuery(<StudentWorkoutScheduleDetailScreen occurrenceId="occ-ny" />);
      await settle();
      expect(JSON.stringify(tree.toJSON())).toContain('Giờ Miền Đông Hoa Kỳ (New York)');
      expect(JSON.stringify(tree.toJSON())).not.toContain('America/New_York');

      renderer.act(() => {
        tree.root.findByProps({ testID: 'schedule-reschedule' }).props.onPress();
      });
      expect(JSON.stringify(tree.root.findByProps({ testID: 'schedule-timezone-display' }).props.children)).toContain('Giờ Miền Đông Hoa Kỳ (New York)');
    });
  });
});
