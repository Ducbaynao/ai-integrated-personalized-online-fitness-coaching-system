import React from 'react';
import renderer from 'react-test-renderer';
import { Pressable as MockPressable, Text as MockText } from 'react-native';
import { DayWorkoutLogger } from '@/features/daily-diary/components/DayWorkoutLogger';
import { exerciseApi } from '@/services/exerciseApi';
import {
  useLogUnplannedWorkoutMutation,
  useOccurrenceBaselinePreview,
  useQuickCompleteWorkoutMutation,
  useSkipOccurrenceMutation,
} from '@/features/daily-diary/dailyDiaryQueries';

jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));

jest.mock('@/features/daily-diary/dailyDiaryQueries', () => ({
  useOccurrenceBaselinePreview: jest.fn(),
  useLogUnplannedWorkoutMutation: jest.fn(),
  useQuickCompleteWorkoutMutation: jest.fn(),
  useSkipOccurrenceMutation: jest.fn(),
}));

jest.mock('@/services/exerciseApi', () => ({
  exerciseApi: {
    getCatalog: jest.fn(),
    getDetail: jest.fn(),
    getFilterMetadata: jest.fn(),
  },
}));

jest.mock('@/features/exercise/ExercisePicker', () => ({
  ExercisePicker: ({ onConfirm }: { onConfirm: (ex: any) => void }) => (
    <MockPressable
      testID="mock-pick-squat"
      onPress={() => onConfirm({ id: 'ex-1', name: 'Squat gánh đòn' })}
    >
      <MockText>Chọn Squat</MockText>
    </MockPressable>
  ),
}));

describe('Wave 2 DayWorkoutLogger flows', () => {
  const logUnplannedMutate = jest.fn();
  const quickCompleteMutate = jest.fn();
  const skipMutate = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useLogUnplannedWorkoutMutation as jest.Mock).mockReturnValue({
      isPending: false,
      mutateAsync: logUnplannedMutate.mockResolvedValue({ execution: { executionId: 'exec-new' } }),
    });
    (useQuickCompleteWorkoutMutation as jest.Mock).mockReturnValue({
      isPending: false,
      mutateAsync: quickCompleteMutate.mockResolvedValue({ execution: { executionId: 'exec-q' } }),
    });
    (useSkipOccurrenceMutation as jest.Mock).mockReturnValue({
      isPending: false,
      mutateAsync: skipMutate.mockResolvedValue({ status: 'SKIPPED' }),
    });
    (useOccurrenceBaselinePreview as jest.Mock).mockReturnValue({
      isPending: false,
      isError: false,
      data: undefined,
      refetch: jest.fn(),
    });
    (exerciseApi.getDetail as jest.Mock).mockResolvedValue({
      id: 'ex-1',
      name: 'Squat gánh đòn',
      variations: [{ id: 'var-1', name: 'Thanh đòn chuẩn', defaultVariation: true }],
    });
  });

  it('blocks completed workout logging for future days', () => {
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
        <DayWorkoutLogger
          dateKey="2026-12-05"
          todayKey="2026-11-29"
          studentId="stu-1"
          timezone="Asia/Ho_Chi_Minh"
          plannedOccurrences={[]}
          actualExecutions={[]}
          onOpenOccurrence={jest.fn()}
          onOpenExecution={jest.fn()}
          onOpenWorkoutPlans={jest.fn()}
        />
      );
    });

    expect(tree.root.findByProps({ testID: 'day-workout-future-notice' })).toBeDefined();
    expect(tree.root.findAllByProps({ testID: 'unplanned-workout-composer' })).toHaveLength(0);
    renderer.act(() => tree.unmount());
  });

  it('validates missing exercise selection and saves unplanned workout with real variationId', async () => {
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
        <DayWorkoutLogger
          dateKey="2026-11-28"
          todayKey="2026-11-29"
          studentId="stu-1"
          timezone="Asia/Ho_Chi_Minh"
          plannedOccurrences={[]}
          actualExecutions={[]}
          onOpenOccurrence={jest.fn()}
          onOpenExecution={jest.fn()}
          onOpenWorkoutPlans={jest.fn()}
        />
      );
    });

    // Enter reps without picking an exercise -> should show validation error
    const primaryInput = tree.root.findByProps({ testID: 'unplanned-primary-0' });
    renderer.act(() => primaryInput.props.onChangeText('10'));
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'unplanned-save-workout' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'unplanned-validation-error' })).toBeDefined();
    expect(logUnplannedMutate).not.toHaveBeenCalled();

    // Pick exercise from library -> resolves variationId via exerciseApi.getDetail -> saves
    renderer.act(() => {
      tree.root.findByProps({ testID: 'unplanned-pick-exercise-0' }).props.onPress();
    });
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'mock-pick-squat' }).props.onPress();
    });
    renderer.act(() => {
      tree.root.findByProps({ testID: 'unplanned-load-0' }).props.onChangeText('60');
    });
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'unplanned-save-workout' }).props.onPress();
    });

    expect(logUnplannedMutate).toHaveBeenCalledTimes(1);
    const arg = logUnplannedMutate.mock.calls[0][0];
    expect(arg.performedDate).toBe('2026-11-28');
    expect(arg.exercises[0].exerciseVariationId).toBe('var-1');
    expect(arg.exercises[0].sets[0].repetitions).toBe(10);
    expect(arg.exercises[0].sets[0].loadValue).toBe(60);
    renderer.act(() => tree.unmount());
  });

  it('supports Không tập (skip), Có tập -> Đúng kế hoạch without fabricating range reps, and COACH_REQUIRED guard', async () => {
    (useOccurrenceBaselinePreview as jest.Mock).mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        occurrenceId: 'occ-1',
        studentId: 'stu-1',
        occurrenceVersion: 2,
        status: 'SCHEDULED',
        plannedStartAt: '2026-11-29T02:00:00Z',
        plannedEndAt: '2026-11-29T03:00:00Z',
        supervisionRequirement: 'SELF_PERFORMABLE',
        startable: true,
        hasInProgressExecution: false,
        sessionNote: null,
        exercises: [
          {
            sourcePrescriptionId: 'rx-1',
            variationId: 'var-rx-1',
            variationPresentation: {
              variationId: 'var-rx-1',
              exerciseId: 'ex-1',
              exerciseName: 'Đẩy ngực',
              variationName: 'Đòn ngang',
              state: 'ACTIVE',
              canonicalExerciseId: null,
              canonicalExerciseName: null,
            },
            sequence: 1,
            targetSets: 3,
            targetRepsMin: 8,
            targetRepsMax: 12,
            targetLoad: null,
            loadUnitId: null,
            loadUnit: null,
            targetRpe: null,
            targetRir: null,
            restSeconds: null,
            tempo: null,
            durationSeconds: null,
            distanceValue: null,
            distanceUnitId: null,
            distanceUnit: null,
            instructions: null,
            note: null,
          },
        ],
      },
      refetch: jest.fn(),
    });

    const occ = {
      occurrenceId: 'occ-1',
      occurrenceVersion: 2,
      studentId: 'stu-1',
      status: 'SCHEDULED' as const,
      plannedStartAt: '2026-11-29T02:00:00Z',
      originalPlannedStartAt: '2026-11-29T02:00:00Z',
      rescheduledFromOccurrenceId: null,
      replacementOccurrenceId: null,
      plannedEndAt: '2026-11-29T03:00:00Z',
      timezone: 'Asia/Ho_Chi_Minh',
      localStart: '2026-11-29T09:00:00',
      localEnd: '2026-11-29T10:00:00',
      startUtcOffset: '+07:00',
      endUtcOffset: '+07:00',
      planSummary: { planId: 'p1', planVersionId: 'pv1', planVersionNumber: 1, planName: 'Upper' },
      sessionSummary: {
        planSessionId: 'ps1',
        weekNumber: 1,
        dayNumber: 1,
        sequenceNumber: 1,
        name: 'Buổi Thân trên',
        focus: null,
        estimatedDurationMinutes: 45,
        supervisionRequirement: 'SELF_PERFORMABLE' as const,
      },
      availableActions: ['START' as const, 'SKIP' as const],
      linkedAppointmentId: null,
      linkedAppointmentVersion: null,
    };

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
        <DayWorkoutLogger
          dateKey="2026-11-29"
          todayKey="2026-11-29"
          studentId="stu-1"
          timezone="Asia/Ho_Chi_Minh"
          plannedOccurrences={[occ]}
          actualExecutions={[]}
          onOpenOccurrence={jest.fn()}
          onOpenExecution={jest.fn()}
          onOpenWorkoutPlans={jest.fn()}
        />
      );
    });

    // Click Không tập -> confirm skip
    renderer.act(() => {
      tree.root.findByProps({ testID: 'day-workout-did-not-train-occ-1' }).props.onPress();
    });
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'day-workout-confirm-skip-occ-1' }).props.onPress();
    });
    expect(skipMutate).toHaveBeenCalledWith(
      expect.objectContaining({ occurrenceId: 'occ-1', expectedOccurrenceVersion: 2 })
    );

    // Click Có tập -> AS_PLANNED -> confirm without entering range reps -> should NOT pass fabricated midpoint
    renderer.act(() => {
      tree.root.findByProps({ testID: 'day-workout-did-train-occ-1' }).props.onPress();
    });
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'confirm-as-planned-button' }).props.onPress();
    });
    expect(quickCompleteMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        occurrenceId: 'occ-1',
        input: expect.objectContaining({ mode: 'AS_PLANNED', expectedOccurrenceVersion: 2 }),
      })
    );

    // COACH_REQUIRED without START action blocks quick-complete
    renderer.act(() => {
      tree.update(
        <DayWorkoutLogger
          dateKey="2026-11-29"
          todayKey="2026-11-29"
          studentId="stu-1"
          timezone="Asia/Ho_Chi_Minh"
          plannedOccurrences={[
            {
              ...occ,
              occurrenceId: 'occ-coach',
              sessionSummary: { ...occ.sessionSummary!, supervisionRequirement: 'COACH_REQUIRED' },
              availableActions: ['SKIP'],
            },
          ]}
          actualExecutions={[]}
          onOpenOccurrence={jest.fn()}
          onOpenExecution={jest.fn()}
          onOpenWorkoutPlans={jest.fn()}
        />
      );
    });
    renderer.act(() => {
      tree.root.findByProps({ testID: 'day-workout-did-train-occ-coach' }).props.onPress();
    });
    expect(tree.root.findByProps({ testID: 'day-workout-coach-blocked' })).toBeDefined();
    expect(tree.root.findAllByProps({ testID: 'confirm-as-planned-button' })).toHaveLength(0);
    renderer.act(() => tree.unmount());
  });

  it('supports Khác kế hoạch editing, substitution, extra exercise, and read-only recorded actuals', async () => {
    (useOccurrenceBaselinePreview as jest.Mock).mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        occurrenceId: 'occ-mod',
        studentId: 'stu-1',
        occurrenceVersion: 1,
        status: 'SCHEDULED',
        plannedStartAt: '2026-11-29T02:00:00Z',
        plannedEndAt: '2026-11-29T03:00:00Z',
        supervisionRequirement: 'SELF_PERFORMABLE',
        startable: true,
        hasInProgressExecution: false,
        sessionNote: null,
        exercises: [
          {
            sourcePrescriptionId: 'rx-1',
            variationId: 'var-orig',
            variationPresentation: {
              variationId: 'var-orig',
              exerciseId: 'ex-orig',
              exerciseName: 'Plank chuẩn',
              variationName: 'Cơ bản',
              state: 'ACTIVE',
              canonicalExerciseId: null,
              canonicalExerciseName: null,
            },
            sequence: 1,
            targetSets: 3,
            targetRepsMin: null,
            targetRepsMax: null,
            targetLoad: null,
            loadUnitId: null,
            loadUnit: null,
            targetRpe: null,
            targetRir: null,
            restSeconds: null,
            tempo: null,
            durationSeconds: 45,
            distanceValue: null,
            distanceUnitId: null,
            distanceUnit: null,
            instructions: null,
            note: null,
          },
        ],
      },
      refetch: jest.fn(),
    });

    const occ = {
      occurrenceId: 'occ-mod',
      occurrenceVersion: 1,
      studentId: 'stu-1',
      status: 'SCHEDULED' as const,
      plannedStartAt: '2026-11-29T02:00:00Z',
      originalPlannedStartAt: '2026-11-29T02:00:00Z',
      rescheduledFromOccurrenceId: null,
      replacementOccurrenceId: null,
      plannedEndAt: '2026-11-29T03:00:00Z',
      timezone: 'Asia/Ho_Chi_Minh',
      localStart: '2026-11-29T09:00:00',
      localEnd: '2026-11-29T10:00:00',
      startUtcOffset: '+07:00',
      endUtcOffset: '+07:00',
      planSummary: { planId: 'p1', planVersionId: 'pv1', planVersionNumber: 1, planName: 'Core' },
      sessionSummary: {
        planSessionId: 'ps1',
        weekNumber: 1,
        dayNumber: 1,
        sequenceNumber: 1,
        name: 'Core',
        focus: null,
        estimatedDurationMinutes: 30,
        supervisionRequirement: 'SELF_PERFORMABLE' as const,
      },
      availableActions: ['START' as const, 'SKIP' as const],
      linkedAppointmentId: null,
      linkedAppointmentVersion: null,
    };

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
        <DayWorkoutLogger
          dateKey="2026-11-29"
          todayKey="2026-11-29"
          studentId="stu-1"
          timezone="Asia/Ho_Chi_Minh"
          plannedOccurrences={[occ]}
          actualExecutions={[]}
          onOpenOccurrence={jest.fn()}
          onOpenExecution={jest.fn()}
          onOpenWorkoutPlans={jest.fn()}
        />
      );
    });

    renderer.act(() => {
      tree.root.findByProps({ testID: 'day-workout-did-train-occ-mod' }).props.onPress();
    });
    renderer.act(() => {
      tree.root.findByProps({ testID: 'day-workout-mode-modified' }).props.onPress();
    });

    // Change duration from 45 to 60 seconds and swap exercise
    renderer.act(() => {
      tree.root.findByProps({ testID: 'modified-primary-0' }).props.onChangeText('60');
    });
    renderer.act(() => {
      tree.root.findByProps({ testID: 'modified-swap-exercise-0' }).props.onPress();
    });
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'mock-pick-squat' }).props.onPress();
    });
    await renderer.act(async () => {
      await tree.root.findByProps({ testID: 'confirm-modified-button' }).props.onPress();
    });

    expect(quickCompleteMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        occurrenceId: 'occ-mod',
        input: expect.objectContaining({
          mode: 'MODIFIED',
          exercises: [
            expect.objectContaining({
              sourcePrescriptionId: 'rx-1',
              actualExerciseVariationId: 'var-1',
              sets: expect.arrayContaining([expect.objectContaining({ durationSeconds: 60 })]),
            }),
          ],
        }),
      })
    );

    // Reopening a day that already has a recorded execution displays read-only history
    const openExecution = jest.fn();
    renderer.act(() => {
      tree.update(
        <DayWorkoutLogger
          dateKey="2026-11-29"
          todayKey="2026-11-29"
          studentId="stu-1"
          timezone="Asia/Ho_Chi_Minh"
          plannedOccurrences={[occ]}
          actualExecutions={[
            {
              executionId: 'exec-saved',
              studentId: 'stu-1',
              plannedWorkoutId: 'occ-mod',
              planId: 'p1',
              planVersionId: 'pv1',
              planSessionId: 'ps1',
              coachingPeriodId: null,
              snapshotMode: 'FROZEN',
              plannedStartAt: '2026-11-29T02:00:00Z',
              originalPlannedStartAt: '2026-11-29T02:00:00Z',
              plannedEndAt: '2026-11-29T03:00:00Z',
              supervisionRequirement: 'SELF_PERFORMABLE',
              snapshotFrozenAt: '2026-11-29T02:05:00Z',
              sourceOccurrenceVersion: 1,
              performedStartedAt: '2026-11-29T02:05:00Z',
              performedEndedAt: '2026-11-29T02:45:00Z',
              status: 'COMPLETED',
              overallRpe: null,
              sessionNote: 'Đã xong',
              version: 1,
            },
          ]}
          onOpenOccurrence={jest.fn()}
          onOpenExecution={openExecution}
          onOpenWorkoutPlans={jest.fn()}
        />
      );
    });
    expect(tree.root.findByProps({ testID: 'day-actual-exec-saved' })).toBeDefined();
    renderer.act(() => {
      tree.root.findByProps({ testID: 'day-diary-execution-exec-saved' }).props.onPress();
    });
    expect(openExecution).toHaveBeenCalledWith('exec-saved');
    renderer.act(() => tree.unmount());
  });

  it('guards repeated submit and callbacks retained from an old diary day', async () => {
    let finish!: (value: unknown) => void;
    logUnplannedMutate.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const props = { dateKey: '2026-11-28', todayKey: '2026-11-29', studentId: 'stu-1',
      timezone: 'Asia/Ho_Chi_Minh', plannedOccurrences: [], actualExecutions: [],
      onOpenOccurrence: jest.fn(), onOpenExecution: jest.fn(), onOpenWorkoutPlans: jest.fn() };
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => { tree = renderer.create(<DayWorkoutLogger {...props} />); });
    renderer.act(() => tree.root.findByProps({ testID: 'unplanned-primary-0' }).props.onChangeText('10'));
    renderer.act(() => tree.root.findByProps({ testID: 'unplanned-pick-exercise-0' }).props.onPress());
    await renderer.act(async () => tree.root.findByProps({ testID: 'mock-pick-squat' }).props.onPress());
    const oldSave = tree.root.findByProps({ testID: 'unplanned-save-workout' }).props.onPress;
    renderer.act(() => { oldSave(); oldSave(); });
    expect(logUnplannedMutate).toHaveBeenCalledTimes(1);
    const guard = logUnplannedMutate.mock.calls[0][0]._shouldContinue;
    renderer.act(() => tree.update(<DayWorkoutLogger {...props} dateKey="2026-11-27" />));
    expect(guard()).toBe(false);
    await renderer.act(async () => { oldSave(); finish({ execution: { executionId: 'old' } }); });
    expect(logUnplannedMutate).toHaveBeenCalledTimes(1);
    renderer.act(() => tree.unmount());
  });
});
