import React from 'react';
import { Text } from 'react-native';
import { queryClient } from '@/services/queryClient';
import renderer, { act } from 'react-test-renderer';
import { WorkflowDraftPreviewSheet } from '@/features/chatbot/WorkflowDraftPreviewSheet';
import { InlineWorkflowCard } from '@/features/chatbot/InlineWorkflowCard';
import { aiAgentApi } from '@/services/aiAgentApi';
import type { WorkflowCapabilitiesView, WorkflowDraftView } from '@/types/aiAgent';

const mockPush = jest.fn();
const mockReact = React;
const mockAuthState = {
  user: { id: 'student-1', timezone: 'Asia/Ho_Chi_Minh' },
  activeCapability: 'STUDENT',
};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({}),
  usePreventRemove: jest.fn(),
  useFocusEffect: (callback: () => void) => mockReact.useEffect(callback, [callback]),
}));

jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

jest.mock('@/services/apiClient', () => {
  const actual = jest.requireActual('@/services/apiClient');
  return {
    ...actual,
    getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }),
  };
});

let mockCmdSeq = 0;
jest.mock('@/services/coachingApi', () => ({
  createCommandKey: () => `cmd-meal-${++mockCmdSeq}`,
}));

jest.mock('@/services/aiAgentApi', () => ({
  aiAgentApi: {
    getWorkflowDraft: jest.fn(),
    getWorkflowCapabilities: jest.fn(),
    patchWorkflowDraft: jest.fn(),
    clarifyWorkflowDraft: jest.fn(),
    decideWorkflowDraft: jest.fn(),
    listNutritionMealPlanReferences: jest.fn(),
    getNutritionMealPlanReference: jest.fn(),
  },
}));

const mockedAiApi = aiAgentApi as jest.Mocked<typeof aiAgentApi>;

const capsMealPlanEnabled: WorkflowCapabilitiesView = {
  datedPlannerEnabled: true,
  planDayPatchSaveEnabled: true,
  planRangeCreateEnabled: true,
  planRangeSaveEnabled: true,
  inbodyExtractEnabled: true,
  inbodyConfirmSaveEnabled: true,
  nutritionMealPlanEnabled: true,
  nutritionMealPlanSaveEnabled: false,
  datedPlannerApplyEnabled: false,
  datedPlannerMaxDays: 90,
};

function extractText(node: renderer.ReactTestInstance): string {
  return node
    .findAllByType(Text)
    .map((t) => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')))
    .join(' ');
}

function makeMealPlanDraft(overrides: Partial<WorkflowDraftView> = {}): WorkflowDraftView {
  return {
    draftId: 'draft-meal-1',
    workflowType: 'NUTRITION_MEAL_PLAN',
    conversationId: 'conv-1',
    actorId: 'student-1',
    actorRole: 'STUDENT',
    subjectId: 'student-1',
    coachingPeriodId: null,
    coachingMode: 'SELF_DIRECTED',
    revision: 1,
    latestRevision: 1,
    status: 'NEEDS_INPUT',
    timeContext: {
      serverNow: '2026-12-30T03:00:00Z',
      timezone: 'Asia/Ho_Chi_Minh',
      localToday: '2026-12-30',
      weekStartsOn: 'MONDAY',
      frozenAt: '2026-12-30T03:00:00Z',
    },
    resolvedPeriod: {
      status: 'RESOLVED',
      startDate: '2026-12-30',
      endExclusive: '2027-01-02',
      inclusiveEndDate: '2027-01-01',
      totalDays: 3,
      rawExpression: '3 ngày qua năm',
      resolutionRule: 'EXPLICIT_RANGE',
      clarificationReason: null,
      clarificationOptions: [],
    },
    sourceVersions: { nutritionGoalVersion: 1, nutritionTargetVersion: 2 },
    payload: {
      calculationAuthority: 'CODE_FOOD_DB',
      calculationRounding: 'HALF_UP_SCALE_2',
      nutritionGoalVersion: 1,
      nutritionTargetVersion: 2,
      totalsComplete: true,
      validationStatus: 'UNVERIFIED',
      fullyValidated: false,
      genericUserConfirmationCannotVerify: true,
      dietaryProfile: {
        allergyStatus: 'DECLARED',
        allergies: ['Shellfish'],
        foodRestrictions: [],
        dietaryPreferences: [],
      },
      usedData: ['NUTRITION_TARGET', 'FOOD_DB'],
      missingData: [],
      limitations: ['Food DB chưa có bảng allergen có cấu trúc.'],
      findings: [
        {
          severity: 'UNVERIFIED',
          reasonCode: 'ALLERGEN_INGREDIENT_EVIDENCE_LIMITED',
          date: '2026-12-30',
          message: 'Tên món không chứa từ khóa không chứng minh không có allergen.',
        },
      ],
      days: {
        '2026-12-30': {
          date: '2026-12-30',
          dayType: 'TRAINING_DAY',
          dayTypeSource: 'WORKOUT_SCHEDULE_SIGNAL',
          dayTypeVerificationStatus: 'VERIFIED_MATCH',
          totalsComplete: true,
          validationStatus: 'UNVERIFIED',
          fullyValidated: false,
          totals: { energyKcal: 600, proteinG: 112.5, carbohydrateG: 0, fatG: 13 },
          targetComparison: {
            totalsComplete: true,
            targetEffectiveOnDate: true,
            targetVersionNumber: 2,
            effectiveFrom: '2026-12-01',
            effectiveUntil: null,
            toleranceRuleStatus: 'NO_APPROVED_TOLERANCE',
            targetMet: null,
            overallStatus: 'PARTIAL_TARGETS_DELTA_COMPUTED_UNRATED',
            nutrients: {
              CALORIES: {
                nutrientCode: 'CALORIES',
                measuredTotal: 600,
                measuredUnit: 'B07_KCAL',
                targetPresent: true,
                targetAmount: 2400,
                targetUnit: 'B07_KCAL',
                unitCompatible: true,
                delta: -1800,
                targetMet: null,
                status: 'DELTA_COMPUTED_UNRATED',
              },
            },
          },
          meals: [
            {
              mealSlot: 'LUNCH',
              title: 'LUNCH',
              totalsComplete: true,
              totals: { energyKcal: 600, proteinG: 112.5, carbohydrateG: 0, fatG: 13 },
              items: [
                {
                  itemId: 'item-1',
                  foodNameQuery: 'Chicken breast',
                  catalogFoodId: 'food-uuid-1',
                  catalogFoodName: 'Chicken breast, raw',
                  quantity: 500,
                  basis: 'GRAM',
                  preparationState: 'RAW',
                  resolutionStatus: 'COMPUTED',
                  allergenVerificationStatus: 'UNVERIFIED',
                  restrictionVerificationStatus: 'NOT_APPLICABLE_NONE_DECLARED',
                  computedGrams: 500,
                  computedNutrients: { energyKcal: 600, proteinG: 112.5, carbohydrateG: 0, fatG: 13 },
                },
              ],
            },
          ],
        },
        '2026-12-31': {
          date: '2026-12-31',
          totalsComplete: false,
          validationStatus: 'ACTION_REQUIRED',
          fullyValidated: false,
          totals: null,
          targetComparison: null,
          meals: [
            {
              mealSlot: 'BREAKFAST',
              title: 'BREAKFAST',
              totalsComplete: false,
              totals: null,
              items: [
                {
                  itemId: 'item-ambig-1',
                  foodNameQuery: 'Chicken',
                  quantity: 200,
                  basis: 'GRAM',
                  preparationState: 'UNSPECIFIED',
                  resolutionStatus: 'AMBIGUOUS_FOOD_MATCH',
                  computedNutrients: null,
                  candidateOptions: [
                    { catalogFoodId: 'food-uuid-1', name: 'Chicken breast, raw', portions: [] },
                    { catalogFoodId: 'food-uuid-2', name: 'Chicken thigh, raw', portions: [] },
                  ],
                },
              ],
            },
          ],
        },
        '2027-01-01': {
          date: '2027-01-01',
          totalsComplete: true,
          validationStatus: 'UNVERIFIED',
          fullyValidated: false,
          totals: { energyKcal: 600, proteinG: 112.5, carbohydrateG: 0, fatG: 13 },
          targetComparison: null,
          meals: [
            {
              mealSlot: 'DINNER',
              title: 'DINNER',
              totalsComplete: true,
              totals: { energyKcal: 600, proteinG: 112.5, carbohydrateG: 0, fatG: 13 },
              items: [
                {
                  itemId: 'item-3',
                  foodNameQuery: 'Chicken breast',
                  catalogFoodId: 'food-uuid-1',
                  catalogFoodName: 'Chicken breast, raw',
                  quantity: 500,
                  basis: 'GRAM',
                  preparationState: 'RAW',
                  resolutionStatus: 'COMPUTED',
                  computedNutrients: { energyKcal: 600, proteinG: 112.5, carbohydrateG: 0, fatG: 13 },
                },
              ],
            },
          ],
        },
      },
    },
    explanation: 'Thực đơn 3 ngày qua năm.',
    missingData: [],
    clarification: {
      clarificationType: 'INSUFFICIENT_VERIFICATION_EVIDENCE',
      validationStatus: 'UNVERIFIED',
    },
    warnings: [],
    references: {},
    sourceTurnId: 'turn-1',
    sourceAiRunId: null,
    expiresAt: null,
    createdAt: '2026-12-30T03:00:00Z',
    updatedAt: '2026-12-30T03:00:00Z',
    ...overrides,
  };
}

describe('WF-27 Nutrition Meal Plan Preview, Editor & Revalidation', () => {
  beforeEach(() => {
    queryClient.clear();
    jest.clearAllMocks();
    mockCmdSeq = 0;
  });

  it('inline: saves an eligible UNVERIFIED reference only after explicit acceptance', async () => {
    const draft = makeMealPlanDraft({
      revision: 2, latestRevision: 2,
      payload: { ...makeMealPlanDraft().payload, validatedRevision: 2, mealPlanValidationPending: false },
    });
    mockedAiApi.decideWorkflowDraft.mockResolvedValue({
      draftId: draft.draftId, workflowType: draft.workflowType, revision: 3,
      status: 'MEAL_PLAN_SAVED', operationType: 'ACCEPT', operationStatus: 'APPLIED',
      payload: draft.payload, references: { mealPlanId: 'ref-1' },
      timeContext: draft.timeContext, resolvedPeriod: draft.resolvedPeriod,
      sourceVersions: draft.sourceVersions, explanation: draft.explanation,
      missingData: [], clarification: null, warnings: [], domainResult: { mealPlanId: 'ref-1' },
      aiRunId: null, message: 'Đã lưu bản tham khảo.',
    });
    const onDraftUpdated = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<InlineWorkflowCard draft={draft}
        summary={{ draftId: draft.draftId, draftType: draft.workflowType, revision: 2, status: draft.status }}
        capabilities={{ ...capsMealPlanEnabled, nutritionMealPlanSaveEnabled: true }}
        onDraftUpdated={onDraftUpdated} onOpenDetails={jest.fn()} />);
    });
    expect(mockedAiApi.decideWorkflowDraft).not.toHaveBeenCalled();
    await act(async()=>tree.root.findByProps({testID:'open-workflow-draft-draft-meal-1'}).props.onPress());
    const save = tree.root.findByProps({ testID: 'inline-save-draft-draft-meal-1' });
    expect(save.props.disabled).toBe(false);
    expect(extractText(tree.root)).toContain('Lưu thực đơn');
    await act(async () => { save.props.onPress(); });
    expect(mockedAiApi.decideWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(mockedAiApi.decideWorkflowDraft).toHaveBeenCalledWith(draft.draftId,
      expect.objectContaining({ action: 'ACCEPT', expectedRevision: 2 }));
    expect(onDraftUpdated).toHaveBeenCalledWith(expect.objectContaining({ status: 'MEAL_PLAN_SAVED' }));
    const saved = onDraftUpdated.mock.calls[0][0];
    await act(async () => { tree.update(<InlineWorkflowCard draft={saved}
      summary={{ draftId: saved.draftId, draftType: saved.workflowType, revision: saved.revision, status: saved.status }}
      capabilities={{ ...capsMealPlanEnabled, nutritionMealPlanSaveEnabled: true }}
      onDraftUpdated={onDraftUpdated} onOpenDetails={jest.fn()} />); });
    expect(extractText(tree.root)).toContain('Đã lưu');
    expect(tree.root.findAllByProps({ testID: `open-saved-meal-plan-${saved.draftId}` })).toHaveLength(0);
    expect(mockPush).not.toHaveBeenCalled();
    await act(async () => { tree.unmount(); });
  });

  it('inline: locks repeated taps and retains the ACCEPT command key on a network retry', async () => {
    const draft = makeMealPlanDraft({ revision: 2, latestRevision: 2,
      payload: { ...makeMealPlanDraft().payload, validatedRevision: 2, mealPlanValidationPending: false } });
    const onDraftUpdated = jest.fn();
    mockedAiApi.decideWorkflowDraft.mockRejectedValue(new Error('Network interrupted'));
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<InlineWorkflowCard draft={draft}
      summary={{ draftId: draft.draftId, draftType: draft.workflowType, revision: 2, status: draft.status }}
      capabilities={{ ...capsMealPlanEnabled, nutritionMealPlanSaveEnabled: true }}
      onDraftUpdated={onDraftUpdated} onOpenDetails={jest.fn()} />); });
    await act(async()=>tree.root.findByProps({testID:'open-workflow-draft-draft-meal-1'}).props.onPress());
    await act(async () => {
      const save = tree.root.findByProps({ testID: 'inline-save-draft-draft-meal-1' });
      save.props.onPress(); save.props.onPress();
    });
    expect(mockedAiApi.decideWorkflowDraft).toHaveBeenCalledTimes(1);
    expect(onDraftUpdated).not.toHaveBeenCalled();
    await act(async () => { tree.root.findByProps({ testID: 'inline-save-draft-draft-meal-1' }).props.onPress(); });
    expect(mockedAiApi.decideWorkflowDraft).toHaveBeenCalledTimes(2);
    expect(mockedAiApi.decideWorkflowDraft.mock.calls[1][1]).toEqual(mockedAiApi.decideWorkflowDraft.mock.calls[0][1]);
    await act(async () => { tree.unmount(); });
  });

  it.each(['stale', 'pending', 'conflict', 'flag-off'])('inline: does not accept %s references', async reason => {
    const draft = makeMealPlanDraft({ status: 'DRAFT_READY', revision: 2, latestRevision: 2,
      payload: { ...makeMealPlanDraft().payload,
        validatedRevision: reason === 'stale' ? 1 : 2,
        mealPlanValidationPending: reason === 'pending',
        validationStatus: reason === 'conflict' ? 'CONFLICT_DETECTED' : 'UNVERIFIED',
      },
    });
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<InlineWorkflowCard draft={draft}
        summary={{ draftId: draft.draftId, draftType: draft.workflowType, revision: 2, status: draft.status }}
        capabilities={{ ...capsMealPlanEnabled, nutritionMealPlanSaveEnabled: reason !== 'flag-off' }}
        onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />);
    });
    await act(async()=>tree.root.findByProps({testID:'open-workflow-draft-draft-meal-1'}).props.onPress());
    const save = tree.root.findByProps({ testID: 'inline-save-draft-draft-meal-1' });
    expect(save.props.disabled).toBe(true);
    await act(async () => { save.props.onPress(); });
    expect(mockedAiApi.decideWorkflowDraft).not.toHaveBeenCalled();
  });

  it('inline: never opens a dietary form or preview before meals exist', async () => {
    const draft = makeMealPlanDraft({ payload: { days: {} },
      clarification: { clarificationType: 'PROVIDE_DIETARY_PREFERENCES' } });
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<InlineWorkflowCard draft={draft}
        summary={{ draftId: draft.draftId, draftType: draft.workflowType, revision: 1, status: draft.status }}
        capabilities={capsMealPlanEnabled} onDraftUpdated={jest.fn()} onOpenDetails={jest.fn()} />);
    });
    expect(tree.toJSON()).toBeNull();
  });

  it('opens the shared calendar popup, switches months and displays only the selected day meals', async () => {
    const base = makeMealPlanDraft();
    const makeDay = (name: string, amount: number) => ({ date: '', dayType: 'DEFAULT',
      meals: [{ mealSlot: 'LUNCH', title: 'Bữa trưa', totalsComplete: false, totals: null,
        items: [{ itemId: name, foodNameQuery: name, quantity: amount, basis: 'GRAM' }] }] });
    mockedAiApi.getWorkflowDraft.mockResolvedValue(makeMealPlanDraft({ payload: { ...base.payload,
      days: { '2026-12-30': makeDay('Cá hấp', 150), '2026-12-31': makeDay('Cơm gạo lứt', 180),
        '2027-01-01': makeDay('Rau luộc', 200) } } }));
    mockedAiApi.getWorkflowCapabilities.mockResolvedValue(capsMealPlanEnabled);
    const onClose = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<WorkflowDraftPreviewSheet visible draftId="draft-meal-1" onClose={onClose} />); });
    expect(tree.root.findByProps({ testID: 'wf-meal-popup' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'wf-dated-calendar' })).toBeTruthy();
    expect(tree.root.findAllByProps({ testID: 'wf-meal-day-detail' })).toHaveLength(0);
    expect(extractText(tree.root)).toContain('Lịch thực đơn');
    expect(extractText(tree.root)).not.toContain('CODE_FOOD_DB');
    expect(extractText(tree.root)).not.toContain('UNVERIFIED');
    expect(tree.root.findAllByProps({ testID: 'wf-dietary-prefs-form' })).toHaveLength(0);
    await act(async () => { tree.root.findByProps({ testID: 'wf-dated-day-2026-12-30' }).props.onPress(); });
    expect(extractText(tree.root)).toContain('Cá hấp');
    expect(extractText(tree.root)).not.toContain('Cơm gạo lứt');
    expect(extractText(tree.root)).not.toContain('0 kcal');
    await act(async () => { tree.root.findByProps({ testID: 'wf-dated-day-2026-12-31' }).props.onPress(); });
    expect(extractText(tree.root)).toContain('Cơm gạo lứt');
    expect(extractText(tree.root)).not.toContain('Cá hấp');
    await act(async () => { tree.root.findByProps({ testID: 'wf-dated-next-month' }).props.onPress(); });
    await act(async () => { tree.root.findByProps({ testID: 'wf-dated-day-2027-01-01' }).props.onPress(); });
    expect(extractText(tree.root)).toContain('Rau luộc');
    expect(mockedAiApi.decideWorkflowDraft).not.toHaveBeenCalled();
    expect(mockedAiApi.patchWorkflowDraft).not.toHaveBeenCalled();
    await act(async () => { tree.root.findByProps({ testID: 'wf-close-preview' }).props.onPress(); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a concise load error and allows retry in the popup', async () => {
    mockedAiApi.getWorkflowDraft.mockRejectedValueOnce(new Error('Không tải được thực đơn'))
      .mockResolvedValueOnce(makeMealPlanDraft());
    mockedAiApi.getWorkflowCapabilities.mockResolvedValue(capsMealPlanEnabled);
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<WorkflowDraftPreviewSheet visible workflowType="NUTRITION_MEAL_PLAN" draftId="draft-meal-1" onClose={jest.fn()} />); });
    expect(tree.root.findByProps({ testID: 'wf-error-banner' })).toBeTruthy();
    await act(async () => { tree.root.findByProps({ testID: 'wf-reload-conflict' }).props.onPress(); });
    expect(tree.root.findByProps({ testID: 'wf-dated-calendar' })).toBeTruthy();
  });

});
