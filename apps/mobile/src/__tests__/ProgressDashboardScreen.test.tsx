import StudentProgressRoute from '@/app/(app)/progress';
import React from 'react';
import renderer from 'react-test-renderer';
import { Text } from 'react-native';
import { ProgressDashboardScreen } from '@/features/progress/ProgressDashboardScreen';
import { request, downloadAuthenticated } from '@/services/apiClient';
import { TrainerStudentProgressScreen } from '@/features/coaching/TrainerStudentProgressScreen';
import { progressDashboardApi } from '@/services/progressDashboardApi';
import { ProgressDashboardSummary } from '@/types/measurement';

jest.mock('@/services/apiClient', () => ({
  ...jest.requireActual('@/services/apiClient'), request: jest.fn(), downloadAuthenticated: jest.fn(),
}));
jest.mock('@/features/coaching/coachingQueries', () => ({
  useRelationshipDetail: () => ({ data: { relationship: {
    id: 'relation', studentId: 'student-1', trainerId: 'viewer', status: 'ACTIVE',
    counterparty: { displayName: 'Học viên' },
  } } }),
}));
let mockTrainer = false;

jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'viewer', capabilities: { canCoach: true }, timezone: 'Asia/Ho_Chi_Minh' }, activeCapability: mockTrainer ? 'TRAINER' : 'STUDENT' }),
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ section: 'photos' }),
  useFocusEffect: jest.fn(),
  router: {
    push: jest.fn(),
  },
}));


jest.mock('@/services/progressDashboardApi', () => ({
  progressDashboardApi: {
    getSummary: jest.fn(),
  },
}));

describe('ProgressDashboardScreen', () => {
  const sampleSummaryCurrentGoal: ProgressDashboardSummary = {
    studentId: 'student-1',
    scope: 'CURRENT_GOAL',
    windowStart: '2026-10-01',
    windowEnd: '2026-11-08',
    goal: {
      id: 'g-1',
      title: 'Giảm mỡ tăng cơ quý 4',
      status: 'ACTIVE',
      startDate: '2026-10-01',
      targetDate: '2026-12-31',
      durationDays: 91,
      targets: [
        { metricCode: 'WEIGHT', targetValue: 68.0, unitCode: 'KG' },
        { metricCode: 'BODY_FAT_PERCENTAGE', targetMinValue: 14.5, targetMaxValue: 15.0, unitCode: 'PERCENT' },
      ],
    },
    measurement: {
      availability: 'AVAILABLE',
      metricDeltas: [
        {
          metricCode: 'WEIGHT',
          baselineValue: 74.0,
          latestValue: 71.5,
          deltaValue: -2.5,
          unitCode: 'KG',
          trendDirection: 'DECREASED',
        },
      ],
    },
    workout: {
      availability: 'AVAILABLE',
      adherence: {
        scheduledDueCount: 16,
        completedDueCount: 15,
        completedOnTimeCount: 14,
        completedOffScheduleCount: 1,
        missedCount: 1,
        rawCompletionRate: 0.9375,
        onTimeAdherenceRate: 0.95,
      },
      volumeAndIntensity: {
        knownVolumeKg: 24500,
        workingSetsCompleted: 120,
        totalSetsCompleted: 140,
        totalRepsCompleted: 1200,
      },
    },
    continuity: {
      state: 'RECENT_ACTIVITY_OBSERVED',
      daysSinceLastWorkout: 1,
      rationale: 'Buổi tập gần nhất diễn ra hôm qua.',
    },
    referenceTime: '2026-11-08T08:00:00Z',
    asOf: '2026-11-08T08:00:00Z',
    compositeWatermark: 'wm-1234',
    historicalLimits: {
      hasHistoricalLimits: false,
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const settle = async () => {
    await renderer.act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
  };

  it.each(['legacy URL', 'trainer'])('loads the general summary alone for %s', async entry => {
    jest.clearAllMocks();
    mockTrainer = entry === 'trainer';
    (progressDashboardApi.getSummary as jest.Mock).mockResolvedValue(sampleSummaryCurrentGoal);
    let tree!: renderer.ReactTestRenderer;
    await renderer.act(async () => {
      tree = renderer.create(entry === 'trainer'
        ? <TrainerStudentProgressScreen relationshipId="relation" />
        : <StudentProgressRoute />);
    });
    mockTrainer = false;
    expect(progressDashboardApi.getSummary).toHaveBeenCalledTimes(1);
    expect(progressDashboardApi.getSummary).toHaveBeenCalledWith({
      scope: 'CURRENT_GOAL', studentId: entry === 'trainer' ? 'student-1' : undefined,
    });
    expect(request).not.toHaveBeenCalled();
    expect(downloadAuthenticated).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ testID: 'scope-tab-current-goal' })).toBeTruthy();
    expect(tree.root.findAllByType(Text).map(node => node.props.children).flat().join(' ')).not.toContain('Ảnh tiến độ');
    renderer.act(() => tree.unmount());
  });

  it('renders loading state initially and then shows current goal dashboard', async () => {
    (progressDashboardApi.getSummary as jest.Mock).mockResolvedValueOnce(sampleSummaryCurrentGoal);

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<ProgressDashboardScreen studentId="student-1" />);
    });

    expect(tree.root.findByProps({ testID: 'progress-loading' })).toBeDefined();

    await settle();

    // Goal card
    const goalCard = tree.root.findByProps({ testID: 'current-goal-card' });
    expect(goalCard).toBeDefined();

    // Measurements card with delta row
    const deltaRow = tree.root.findByProps({ testID: 'delta-row-WEIGHT' });
    expect(deltaRow).toBeDefined();

    // Workout progress card
    const workoutCard = tree.root.findByProps({ testID: 'workout-progress-card' });
    expect(workoutCard).toBeDefined();

    // Continuity card
    const continuityCard = tree.root.findByProps({ testID: 'continuity-card' });
    expect(continuityCard).toBeDefined();
  });

  it('switches between CURRENT_GOAL and LIFETIME scopes', async () => {
    (progressDashboardApi.getSummary as jest.Mock).mockResolvedValue(sampleSummaryCurrentGoal);

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<ProgressDashboardScreen studentId="student-1" />);
    });

    await settle();

    const lifetimeTab = tree.root.findByProps({ testID: 'scope-tab-lifetime' });
    await renderer.act(async () => {
      lifetimeTab.props.onPress();
    });

    await settle();

    expect(progressDashboardApi.getSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        studentId: 'student-1',
        scope: 'LIFETIME',
      })
    );
  });

  it('renders error state and retries successfully', async () => {
    (progressDashboardApi.getSummary as jest.Mock).mockRejectedValueOnce(new Error('500 Internal Error'));

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<ProgressDashboardScreen studentId="student-1" />);
    });

    await settle();

    expect(tree.root.findByProps({ testID: 'progress-error' })).toBeDefined();

    // Mock success for retry
    (progressDashboardApi.getSummary as jest.Mock).mockResolvedValueOnce(sampleSummaryCurrentGoal);
    const retryBtn = tree.root.findByProps({ testID: 'progress-retry-btn' });
    await renderer.act(async () => {
      retryBtn.props.onPress();
    });

    await settle();

    expect(tree.root.findByProps({ testID: 'current-goal-card' })).toBeDefined();
  });

  describe('P7-016 Vietnamese copy and semantics', () => {
    const renderWith = async (summary: ProgressDashboardSummary) => {
      (progressDashboardApi.getSummary as jest.Mock).mockResolvedValue(summary);
      let tree!: renderer.ReactTestRenderer;
      renderer.act(() => {
        tree = renderer.create(<ProgressDashboardScreen studentId="student-1" />);
      });
      await settle();
      return tree;
    };
    const flat = (c: any): string =>
      Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : '';
    const textIn = (node: renderer.ReactTestInstance) => node.findAllByType(Text).map((n) => flat(n.props.children)).join(' | ');
    const textOf = (tree: renderer.ReactTestRenderer) => textIn(tree.root);

    it('shows Vietnamese labels instead of raw goal status, metric, unit, continuity', async () => {
      const tree = await renderWith({
        ...sampleSummaryCurrentGoal,
        continuity: {
          state: 'RECENT_ACTIVITY_OBSERVED',
          daysSinceLastWorkout: 1,
          rationale: 'Recent completed workout recorded in system on 2026-11-07; consistency unclassified',
        },
      });
      const text = textOf(tree);
      expect(text).toContain('Đang hoạt động');
      expect(text).toContain('Cân nặng');
      expect(text).toContain('68 kg');
      expect(text).toContain('14,5 – 15');
      expect(text).toContain('01/10/2026');
      expect(text).toContain('Tình trạng lịch sử tập luyện');
      for (const raw of ['ACTIVE', 'WEIGHT', 'BODY_FAT_PERCENTAGE', 'PERCENT', 'RECENT_ACTIVITY_OBSERVED',
        'consistency unclassified', 'Lifetime', 'Progress Engine', '(F04)', '(Sets)', 'Tần suất']) {
        expect(text).not.toContain(raw);
      }
      // testIDs still carry the stable code for automation
      expect(tree.root.findByProps({ testID: 'delta-row-WEIGHT' })).toBeDefined();
    });

    it('shows one observation once even when the server echoes it as baseline', async () => {
      const tree = await renderWith({...sampleSummaryCurrentGoal, measurement: {
        availability:'AVAILABLE', metricDeltas:[{metricCode:'HEIGHT', baselineValue:175,latestValue:175,
          unitCode:'CM', deltaValue:null, trendDirection:'INSUFFICIENT_DATA'}],
      }});
      const row = textIn(tree.root.findByProps({testID:'delta-row-HEIGHT'}));
      expect(row.match(/175/g)).toHaveLength(1);
      expect(row).not.toContain('Ban đầu');
      expect(row).toContain('Chưa đủ dữ liệu');
    });

    it('does not show an unknown or missing trend as stable', async () => {
      const tree = await renderWith({
        ...sampleSummaryCurrentGoal,
        measurement: {
          availability: 'AVAILABLE',
          metricDeltas: [
            { metricCode: 'WEIGHT', baselineValue: 70, latestValue: 70, deltaValue: 0, unitCode: 'KG', trendDirection: 'STABLE' },
            { metricCode: 'WAIST_CIRCUMFERENCE', baselineValue: 80, latestValue: null, deltaValue: null, unitCode: 'CM' },
          ],
        },
      });
      const stableRow = textIn(tree.root.findByProps({ testID: 'delta-row-WEIGHT' }));
      const unknownRow = textIn(tree.root.findByProps({ testID: 'delta-row-WAIST_CIRCUMFERENCE' }));
      expect(stableRow).toContain('Không đổi');
      expect(stableRow).toMatch(/\| 0 kg/); // zero delta is a real value, not a dash
      expect(unknownRow).toContain('Chưa xác định xu hướng');
      expect(unknownRow).not.toMatch(/Không đổi|Ổn định/);
    });

    it('labels units by metric: bare BMI, "điểm" for other SCORE, neutral COUNT', async () => {
      const tree = await renderWith({
        ...sampleSummaryCurrentGoal,
        measurement: {
          availability: 'AVAILABLE',
          metricDeltas: [
            { metricCode: 'BMI', baselineValue: 25, latestValue: 24.5, deltaValue: -0.5, unitCode: 'SCORE', trendDirection: 'DECREASED' },
            { metricCode: 'VISCERAL_FAT', baselineValue: 10, latestValue: 9, deltaValue: -1, unitCode: 'SCORE', trendDirection: 'DECREASED' },
            { metricCode: 'RESTING_HEART_RATE', baselineValue: 70, latestValue: 62, deltaValue: -8, unitCode: 'COUNT', trendDirection: 'DECREASED' },
            { metricCode: 'CUSTOM_STEPS', baselineValue: 5, latestValue: 7, deltaValue: 2, unitCode: 'COUNT', trendDirection: 'INCREASED' },
          ],
        },
      });
      const bmi = textIn(tree.root.findByProps({ testID: 'delta-row-BMI' }));
      const visceral = textIn(tree.root.findByProps({ testID: 'delta-row-VISCERAL_FAT' }));
      const heart = textIn(tree.root.findByProps({ testID: 'delta-row-RESTING_HEART_RATE' }));
      const custom = textIn(tree.root.findByProps({ testID: 'delta-row-CUSTOM_STEPS' }));
      expect(bmi).toContain('Hiện tại: 24,5');
      expect(bmi).not.toMatch(/điểm|score|SCORE/);
      expect(visceral).toContain('Hiện tại: 9 điểm');
      expect(visceral).toContain('-1 điểm');
      for (const row of [heart, custom]) {
        expect(row).not.toMatch(/nhịp|phút|lần|count|COUNT/);
      }
      expect(heart).toContain('| -8 |');
      expect(custom).toContain('| +2 |');
    });

    it('distinguishes RESTRICTED from NO_DATA in measurement and workout sections', async () => {
      const restricted = await renderWith({
        ...sampleSummaryCurrentGoal,
        measurement: { availability: 'RESTRICTED' },
        workout: { availability: 'RESTRICTED' },
      });
      const restrictedText = textOf(restricted);
      expect(restrictedText).toContain('phạm vi quyền xem');
      expect(restrictedText).not.toContain('Chưa có dữ liệu số đo');
      expect(restricted.root.findAllByProps({ testID: 'workout-section-notice' }).length).toBeGreaterThan(0);

      const noData = await renderWith({
        ...sampleSummaryCurrentGoal,
        measurement: { availability: 'NO_DATA' },
        workout: { availability: 'NO_DATA' },
      });
      const noDataText = textOf(noData);
      expect(noDataText).toContain('Chưa có dữ liệu số đo');
      expect(noDataText).not.toContain('phạm vi quyền xem');
    });

    it('keeps zero, missing and partial workout values distinct', async () => {
      const tree = await renderWith({
        ...sampleSummaryCurrentGoal,
        workout: {
          availability: 'AVAILABLE',
          adherence: { ...sampleSummaryCurrentGoal.workout.adherence!, rawCompletionRate: 0 },
          volumeAndIntensity: {
            knownVolumeKg: null,
            workingSetsCompleted: 0,
            totalSetsCompleted: 0,
            totalRepsCompleted: 0,
          },
        },
      });
      const card = textIn(tree.root.findByProps({ testID: 'workout-progress-card' }));
      expect(card).toContain('0% | Tỷ lệ hoàn thành');
      expect(card).toContain('0 | Số hiệp chính');
      expect(card).toContain('— | Tổng khối lượng');
    });

    it('explains restricted continuity neutrally and handles an unknown state without the raw code', async () => {
      const restricted = await renderWith({
        ...sampleSummaryCurrentGoal,
        continuity: { state: 'RESTRICTED_HISTORY', rationale: 'Actor lacks WORKOUT_HISTORY permission' },
      });
      const explanation = restricted.root.findByProps({ testID: 'continuity-explanation' }).props.children;
      expect(explanation).toContain('chưa đủ để đánh giá');
      expect(textOf(restricted)).not.toContain('WORKOUT_HISTORY');

      const unknown = await renderWith({
        ...sampleSummaryCurrentGoal,
        continuity: { state: 'FUTURE_STATE' as any },
      });
      expect(unknown.root.findByProps({ testID: 'continuity-state-label' }).props.children).toBe('Chưa xác định trạng thái');
      expect(textOf(unknown)).not.toContain('FUTURE_STATE');
    });

    it('does not render a raw error message on load failure', async () => {
      (progressDashboardApi.getSummary as jest.Mock).mockRejectedValueOnce(new Error('500 Internal Error at ProgressEngineService'));
      let tree!: renderer.ReactTestRenderer;
      renderer.act(() => {
        tree = renderer.create(<ProgressDashboardScreen studentId="student-1" />);
      });
      await settle();
      const text = textOf(tree);
      expect(text).toContain('Không thể tải bảng tiến độ');
      expect(text).not.toContain('ProgressEngineService');
    });
  });
});
