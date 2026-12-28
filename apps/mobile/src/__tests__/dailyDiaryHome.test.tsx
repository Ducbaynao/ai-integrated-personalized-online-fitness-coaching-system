import React from 'react';
import renderer from 'react-test-renderer';
import {
  buildMonthDayBuckets,
  buildWeightSevenDaySummary,
  getMonthQueryBounds,
  getRecentSevenDayKeys,
} from '@/features/daily-diary/dailyDiaryCalendar';
import { StudentBottomNav, STUDENT_NAV_ITEMS } from '@/design-system/components/StudentBottomNav';
import { useAuth } from '@/features/auth/AuthContext';
const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/design-system/components/AppIcon', () => ({ AppIcon: () => null }));
describe('dailyDiaryCalendar helpers', () => {
  it('builds 7 recent days ending on todayKey in Asia/Ho_Chi_Minh', () => {
    expect(getRecentSevenDayKeys('2026-11-29')).toEqual([
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
    ]);
  });

  it('computes month query bounds without leaking into wrong month', () => {
    const bounds = getMonthQueryBounds(2026, 10, 'Asia/Ho_Chi_Minh');
    expect(bounds.fromDate).toBe('2026-11-01');
    expect(bounds.toDate).toBe('2026-11-30');
  });

  it('separates planned occurrences and actual executions without double-counting or marking cancelled/rescheduled red', () => {
    const buckets = buildMonthDayBuckets(
      2026,
      10,
      [
        {
          occurrenceId: 'occ-1',
          occurrenceVersion: 1,
          studentId: 'stu-1',
          status: 'SCHEDULED',
          plannedStartAt: '2026-11-29T02:00:00Z',
          originalPlannedStartAt: '2026-11-29T02:00:00Z',
          rescheduledFromOccurrenceId: null,
          replacementOccurrenceId: null,
          plannedEndAt: null,
          timezone: 'Asia/Ho_Chi_Minh',
          localStart: '2026-11-29T09:00:00',
          localEnd: null,
          startUtcOffset: '+07:00',
          endUtcOffset: null,
          planSummary: null,
          sessionSummary: null,
          availableActions: ['START'],
          linkedAppointmentId: null,
          linkedAppointmentVersion: null,
        },
        {
          occurrenceId: 'occ-2',
          occurrenceVersion: 2,
          studentId: 'stu-1',
          status: 'RESCHEDULED',
          plannedStartAt: '2026-11-28T02:00:00Z',
          originalPlannedStartAt: '2026-11-28T02:00:00Z',
          rescheduledFromOccurrenceId: null,
          replacementOccurrenceId: 'occ-1',
          plannedEndAt: null,
          timezone: 'Asia/Ho_Chi_Minh',
          localStart: '2026-11-28T09:00:00',
          localEnd: null,
          startUtcOffset: '+07:00',
          endUtcOffset: null,
          planSummary: null,
          sessionSummary: null,
          availableActions: [],
          linkedAppointmentId: null,
          linkedAppointmentVersion: null,
        },
      ],
      [
        {
          executionId: 'exec-1',
          studentId: 'stu-1',
          plannedWorkoutId: 'occ-1',
          planId: null,
          planVersionId: null,
          planSessionId: null,
          coachingPeriodId: null,
          snapshotMode: 'FROZEN',
          plannedStartAt: null,
          originalPlannedStartAt: null,
          plannedEndAt: null,
          supervisionRequirement: null,
          snapshotFrozenAt: null,
          sourceOccurrenceVersion: null,
          performedStartedAt: '2026-11-29T03:00:00Z',
          performedEndedAt: '2026-11-29T04:00:00Z',
          status: 'COMPLETED',
          overallRpe: null,
          sessionNote: null,
          version: 1,
        },
        {
          executionId: 'exec-aborted',
          studentId: 'stu-1',
          plannedWorkoutId: null,
          planId: null,
          planVersionId: null,
          planSessionId: null,
          coachingPeriodId: null,
          snapshotMode: 'LEGACY_REFERENCE_ONLY',
          plannedStartAt: null,
          originalPlannedStartAt: null,
          plannedEndAt: null,
          supervisionRequirement: null,
          snapshotFrozenAt: null,
          sourceOccurrenceVersion: null,
          performedStartedAt: '2026-11-27T03:00:00Z',
          performedEndedAt: '2026-11-27T03:05:00Z',
          status: 'ABORTED',
          overallRpe: null,
          sessionNote: null,
          version: 1,
        },
      ],
      'Asia/Ho_Chi_Minh'
    );

    expect(buckets['2026-11-29'].hasPlanned).toBe(true);
    expect(buckets['2026-11-29'].hasLoggedWorkout).toBe(true);
    expect(buckets['2026-11-28'].hasPlanned).toBe(false);
    expect(buckets['2026-11-27'].hasLoggedWorkout).toBe(false);
  });

  it('keeps missing weight measurements null rather than fabricating zero', () => {
    const emptySummary = buildWeightSevenDaySummary(
      ['2026-11-23', '2026-11-29'],
      [],
      'Asia/Ho_Chi_Minh'
    );
    expect(emptySummary.latestValue).toBeNull();
    expect(emptySummary.deltaValue).toBeNull();
    expect(emptySummary.points.every((p) => p.value === null)).toBe(true);
  });
});

describe('StudentBottomNav', () => {
  beforeEach(() => jest.clearAllMocks());

  it('renders the same 5 icon tabs for Student and Trainer', () => {
    (useAuth as jest.Mock).mockReturnValue({
      status: 'AUTHENTICATED',
      activeCapability: 'STUDENT',
      user: { id: 'u1', capabilities: { hasStudentProfile: true, hasTrainerProfile: true } },
    });

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<StudentBottomNav activeTab="home" />);
    });
    const tabs = STUDENT_NAV_ITEMS.map((item) =>
      tree.root.findByProps({ testID: item.testID }).findByProps({ accessibilityRole: 'tab' })
    );
    expect(tabs.map((t) => t.props.testID)).toEqual(STUDENT_NAV_ITEMS.map((i) => i.testID));
    expect(tabs[0].props.accessibilityState).toEqual({ selected: true });
    expect(tabs[2].props.accessibilityLabel).toBe('ChatGiHiHi');

    expect(tree.root.findAllByProps({ children: 'Trang chủ' })).toHaveLength(0);
    renderer.act(() => tabs[1].props.onLongPress());
    expect(tree.root.findAllByProps({ children: 'Lịch tập và bữa ăn' }).length).toBeGreaterThan(0);
    expect(mockReplace).not.toHaveBeenCalled();
    renderer.act(() => tabs[1].props.onPress());
    expect(tree.root.findAllByProps({ children: 'Lịch tập và bữa ăn' })).toHaveLength(0);
    expect(mockReplace).toHaveBeenCalledWith('/(app)/(tabs)/personalize');

    (useAuth as jest.Mock).mockReturnValue({
      status: 'AUTHENTICATED',
      activeCapability: 'TRAINER',
      user: { id: 'u1', capabilities: { hasStudentProfile: true, hasTrainerProfile: true } },
    });
    let trainerTree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      trainerTree = renderer.create(<StudentBottomNav activeTab="home" />);
    });
    expect(trainerTree.root.findByProps({ testID: 'student-bottom-nav' })).toBeTruthy();
    renderer.act(() => {
      tree.unmount();
      trainerTree.unmount();
    });
  });
});
