import React from 'react';
import renderer from 'react-test-renderer';
import {
  buildMonthDayBuckets,
  buildWeightSevenDaySummary,
  getMonthQueryBounds,
  getRecentSevenDayKeys,
} from '@/features/daily-diary/dailyDiaryCalendar';
import { LegacyDailyDiaryScreen as StudentDailyDiaryHome } from '@/features/daily-diary/LegacyDailyDiaryScreen';
import { StudentBottomNav, STUDENT_NAV_ITEMS } from '@/design-system/components/StudentBottomNav';
import { useAuth } from '@/features/auth/AuthContext';
import {
  useDayNutrition,
  useDiaryExecutions,
  useDiaryMonthSchedule,
  useSevenDayEnergy,
  useSevenDayWeight,
} from '@/features/daily-diary/dailyDiaryQueries';

jest.mock('@/features/daily-diary/components/DayNutritionLogger', () => ({ DayNutritionLogger: () => null }));
jest.mock('@tanstack/react-query', () => ({ ...jest.requireActual('@tanstack/react-query'), useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));

jest.mock('@/features/daily-diary/useChartIntro', () => ({ useChartIntro: () => 1 }));

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/design-system/components/AppIcon', () => ({ AppIcon: () => null }));
jest.mock('@/features/daily-diary/dailyDiaryQueries', () => ({
  useDiaryMonthSchedule: jest.fn(),
  useDiaryMonthNutrition: jest.fn(() => ({ data: [], isPending: false, isError: false, refetch: jest.fn() })),
  useDiaryExecutions: jest.fn(),
  useSevenDayWeight: jest.fn(),
  useSevenDayEnergy: jest.fn(),
  useDayNutrition: jest.fn(),
  useOccurrenceBaselinePreview: jest.fn(() => ({ isPending: false, isError: false, data: undefined, refetch: jest.fn() })),
  useLogUnplannedWorkoutMutation: jest.fn(() => ({ isPending: false, mutateAsync: jest.fn() })),
  useQuickCompleteWorkoutMutation: jest.fn(() => ({ isPending: false, mutateAsync: jest.fn() })),
  useSkipOccurrenceMutation: jest.fn(() => ({ isPending: false, mutateAsync: jest.fn() })),
}));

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

    renderer.act(() => tabs[1].props.onPress());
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
  });
});

describe('StudentDailyDiaryHome', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({
      status: 'AUTHENTICATED',
      activeCapability: 'STUDENT',
      user: {
        id: 'stu-1',
        displayName: 'Ngọc Anh',
        timezone: 'Asia/Ho_Chi_Minh',
        capabilities: { hasStudentProfile: true, hasTrainerProfile: false },
      },
    });
    (useSevenDayWeight as jest.Mock).mockReturnValue({
      isPending: false,
      isError: false,
      isRefetching: false,
      data: {
        latestValue: null,
        latestUnitSymbol: 'kg',
        latestObservedDate: null,
        deltaValue: null,
        points: [],
      },
      refetch: jest.fn(),
    });
    (useSevenDayEnergy as jest.Mock).mockReturnValue({
      isPending: false,
      isError: false,
      isRefetching: false,
      data: {
        todayIntakeKcal: null,
        todayIntakePartial: false,
        todayIntakeState: 'NOT_LOGGED',
        todayExerciseKcal: null,
        days: [],
      },
      refetch: jest.fn(),
    });
    (useDiaryMonthSchedule as jest.Mock).mockReturnValue({
      isPending: false,
      isError: false,
      isRefetching: false,
      data: [],
      refetch: jest.fn(),
    });
    (useDiaryExecutions as jest.Mock).mockReturnValue({
      isPending: false,
      isError: false,
      isRefetching: false,
      data: [],
      refetch: jest.fn(),
    });
    (useDayNutrition as jest.Mock).mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        status: 'OK',
        day: {
          studentId: 'stu-1',
          date: '2026-11-29',
          timezone: 'Asia/Ho_Chi_Minh',
          completeness: 'NOT_LOGGED',
          version: 0,
          noIntakeConfirmed: false,
          nutrients: [{ code: 'B07_ENERGY_KCAL', total: null, knownSubtotal: null, knownItems: 0, unknownItems: 0 }],
          items: [],
        },
      },
      refetch: jest.fn(),
    });
  });

  it('renders unknown/empty states cleanly without fabricating zero and opens day popup on day press', () => {
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<StudentDailyDiaryHome />);
    });

    expect(tree.root.findByProps({ testID: 'home-weight-empty' }).props.children).toBe('Chưa có số đo');
    expect(tree.root.findByProps({ testID: 'home-calorie-in-value' }).props.children).toBe('Chưa ghi');
    expect(tree.root.findByProps({ testID: 'home-calorie-out-value' }).props.children).toBe('Chưa có dữ liệu');
    expect(tree.root.findByProps({ testID: 'home-monthly-calendar' })).toBeDefined();

    const firstDayButton = tree.root.findAll((node) =>
      typeof node.props.testID === 'string' && node.props.testID.startsWith('calendar-day-')
    )[0];
    renderer.act(() => firstDayButton.props.onPress());
    expect(tree.root.findByProps({ testID: 'day-diary-modal' })).toBeDefined();
    renderer.act(() => tree.unmount());
  });
});
