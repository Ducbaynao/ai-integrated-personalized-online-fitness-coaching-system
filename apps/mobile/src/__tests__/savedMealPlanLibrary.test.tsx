import { nutritionLibraryPlan } from '@/services/plannerLibraryApi';
import React from 'react';
import { ApiError } from '@/types/auth';
import { DatePickerModal } from '@/components/ui/DatePickerModal';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PlannerLibraryScreen } from '@/features/daily-diary/PlannerLibraryScreen';
import { PlannerDayEditor } from '@/features/daily-diary/components/PlannerDayEditor';
import { PlannerTimeSelector } from '@/features/daily-diary/components/PlannerTimePicker';
import { aiAgentApi } from '@/services/aiAgentApi';
import { monthlyPlannerApi } from '@/services/monthlyPlannerApi';
import { queryClient } from '@/services/queryClient';
import { InlineWorkflowCard } from '@/features/chatbot/InlineWorkflowCard';
import type { WorkflowDraftView, WorkflowCapabilitiesView } from '@/types/aiAgent';

let mockActor = 'student-a';
jest.mock('@/services/workoutScheduleApi', () => ({ workoutScheduleApi: { list: async () => ({items: [], totalPages: 0}) } }));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({}), useRouter: () => ({ back: jest.fn(), canGoBack: () => true }), usePreventRemove: jest.fn() }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: mockActor }, activeCapability: 'STUDENT' }) }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
jest.mock('@/features/daily-diary/PlannerSession', () => ({ usePlannerSession: () => null }));
jest.mock('@/services/aiAgentApi', () => ({ aiAgentApi: { getWorkflowCapabilities: jest.fn(), listNutritionMealPlanReferences: jest.fn(), getNutritionMealPlanReference: jest.fn(), editNutritionMealTimes: jest.fn(), decideWorkflowDraft: jest.fn() } }));
jest.mock('@/services/monthlyPlannerApi', () => ({ monthlyPlannerApi: { templates: jest.fn(), activeSelection: jest.fn(), apply: jest.fn(), applyNutrition: jest.fn(), month: jest.fn(), saveTemplate: jest.fn() } }));
const api = aiAgentApi as jest.Mocked<typeof aiAgentApi>;
const planner = monthlyPlannerApi as jest.Mocked<typeof monthlyPlannerApi>;
const mealCapabilities: WorkflowCapabilitiesView = {
  datedPlannerEnabled: true,
  datedPlannerApplyEnabled: true,
  datedPlannerMaxDays: 90,
  planDayPatchSaveEnabled: false,
  planRangeCreateEnabled: false,
  inbodyExtractEnabled: false,
  inbodyConfirmSaveEnabled: false,
  nutritionMealPlanEnabled: true,
  nutritionMealPlanSaveEnabled: true,
};
const summary = { id: 'saved-1', title: 'Accepted meals', version: 1, sourceDraftId: 'draft-1', startDate: '2026-12-31', endExclusive: '2027-01-02', timezone: 'Asia/Ho_Chi_Minh', validationStatus: 'UNVERIFIED' };
const detail = { ...summary, unverifiedChecks: [{ message: 'Check allergies' }], findings: [], days: {
  '2026-12-31': { meals: [{ mealSlot: 'LUNCH', suggestedTime: '12:45', title: 'Saved lunch', totalsComplete: false, totals: null, items: [{ foodNameQuery: 'Steamed fish', quantity: 150, basis: 'GRAM' }] }] },
  '2027-01-01': { meals: [{ mealSlot: 'DINNER', suggestedTime: '20:20', title: 'Saved dinner', totalsComplete: true, totals: { energyKcal: 420 }, items: [{ foodName: 'Rice', quantity: 1, basis: 'SERVING', portionLabel: 'bowl' }] }] },
} };
const workout = { id: 'workout', name: 'Workout only', version: 1, templateKind: 'DATED_RANGE', startDate: summary.startDate, endExclusive: summary.endExclusive, timezone: summary.timezone,
  days: { '2026-12-31': { title: 'Training', workoutTime: '18:00', exercises: [{ id: '', name: 'Squat', sets: '3', kind: 'reps', count: '10', load: '', source: 'CUSTOM' }], meals: [] } } };
const mixed = { ...workout, id: 'mixed', name: 'Training and meals', days: { '2026-12-31': { ...workout.days['2026-12-31'], meals: [{ name: 'Lunch', food: 'Rice 1 bowl', time: '12:00', kcal: '420' }] } } };
const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); }); };
const text = (tree: renderer.ReactTestRenderer) => tree.root.findAllByType(Text).map(t => t.props.children).flat().join(' ');
let tree: renderer.ReactTestRenderer;
let client: QueryClient;
async function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => { tree = renderer.create(<QueryClientProvider client={client}><PlannerLibraryScreen /></QueryClientProvider>); }); await settle();
}
beforeEach(() => {
  jest.resetAllMocks(); mockActor = 'student-a';
  api.getWorkflowCapabilities.mockResolvedValue(mealCapabilities);
  api.listNutritionMealPlanReferences.mockResolvedValue([summary] as never);
  api.getNutritionMealPlanReference.mockResolvedValue(detail as never);
  planner.templates.mockResolvedValue([workout, mixed] as never);
  planner.activeSelection.mockResolvedValue({ active: false } as never);
  planner.month.mockImplementation(async month => ({ month, version: 7, days: {}, replacesMonth: false }));
  planner.applyNutrition.mockResolvedValue({ month: '2027-01', version: 8, days: {}, replacesMonth: false } as never);
});
afterEach(async () => { if (tree) await act(async () => { tree.unmount(); }); client?.clear(); });

it.each(['disabled', 'unavailable'])('keeps saved meals readable and blocks apply when capabilities are %s', async state => {
  if (state === 'disabled') {
    api.getWorkflowCapabilities.mockResolvedValue({ ...mealCapabilities, datedPlannerApplyEnabled: false });
  } else {
    api.getWorkflowCapabilities.mockRejectedValue(new Error('Capabilities unavailable'));
  }
  await mount();
  expect(api.getWorkflowCapabilities).toHaveBeenCalled();
  // The list only opens the plan. Applying is restricted to the detail screen.
  expect(tree.root.findAllByProps({ testID: 'template-apply-saved-1' })).toHaveLength(0);
  await act(async () => { await tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); });
  expect(tree.root.findByProps({ testID: 'planner-dated-calendar' })).toBeTruthy();
  expect(tree.root.findByProps({ testID: 'template-detail-apply-saved-1' }).props.disabled).toBe(true);
  expect(tree.root.findByProps({ testID: 'template-detail-apply-reason-saved-1' }).props.children)
    .toContain('Chưa thể áp dụng giáo án theo khoảng ngày');
  expect(planner.applyNutrition).not.toHaveBeenCalled();
  expect(planner.apply).not.toHaveBeenCalled();
});

it('explicitly chooses and saves a meal time with version/command then reloads authoritative detail', async () => {
  const saved = { ...detail, version: 2, days: { ...detail.days, '2026-12-31': { meals: detail.days['2026-12-31'].meals.map(m => ({ ...m, mealId: 'meal-0', time: '08:15' })) } } };
  const promoted = { ...nutritionLibraryPlan(saved as never), librarySource: undefined, nutritionReference: null };
  planner.saveTemplate.mockResolvedValue(promoted);
  await mount();
  await act(async () => { await tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2026-12-31' }).props.onPress(); });
  await editLunchTime();
  expect(api.editNutritionMealTimes).not.toHaveBeenCalled();
  expect(planner.applyNutrition).not.toHaveBeenCalled();
  await act(async () => { await tree.root.findAllByProps({ label: 'Lưu giáo án' })[0].props.onPress(); });
  expect(planner.saveTemplate).toHaveBeenCalledWith('saved-1', expect.objectContaining({
    expectedVersion: 1, commandKey: expect.any(String), days: expect.objectContaining({
      '2026-12-31': expect.objectContaining({ meals: [expect.objectContaining({ itemId: 'meal-0', time: '08:15' })] }),
    }),
  }));
  expect(api.editNutritionMealTimes).not.toHaveBeenCalled();
  expect(tree.root.findByProps({ testID: 'planner-library-day-view' })).toBeTruthy();
  expect(text(tree)).toContain('08:15');
  expect(planner.applyNutrition).not.toHaveBeenCalled();
  planner.templates.mockResolvedValue([promoted, workout, mixed] as never);
  await act(async () => { tree.unmount(); }); client.clear(); await mount();
  await act(async () => { await tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2026-12-31' }).props.onPress(); });
  expect(text(tree)).toContain('08:15');
  expect(planner.saveTemplate).toHaveBeenCalledTimes(1);
});

it.each(['saved-1', 'workout', 'mixed'])('uses the same list, calendar and read-only day view for %s', async id => {
  await mount();
  for (const plan of ['saved-1', 'workout', 'mixed']) expect(tree.root.findByProps({ testID: 'template-row-' + plan })).toBeTruthy();
  expect(tree.root.findAllByProps({ testID: 'meal-plan-library-section' })).toHaveLength(0);
  await act(async () => { await tree.root.findByProps({ testID: 'template-open-' + id }).props.onPress(); });
  expect(tree.root.findByProps({ testID: 'planner-dated-calendar' })).toBeTruthy();
  await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2026-12-31' }).props.onPress(); });
  expect(tree.root.findByProps({ testID: 'planner-library-day-view' })).toBeTruthy();
  expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);
  if (id !== 'workout') expect(tree.root.findByProps({ testID: 'wf-meal-day-timeline' })).toBeTruthy();
  if (id !== 'saved-1') expect(text(tree)).toContain('Squat');
  if (id === 'saved-1') {
    expect(text(tree)).toContain('Steamed fish (150 g)');
    expect(text(tree)).toContain('Dinh dưỡng chưa xác minh');
    expect(text(tree)).not.toContain('UNVERIFIED');
    expect(text(tree)).not.toContain('0 kcal');
    expect(tree.root.findByProps({ testID: 'template-detail-apply-' + id }).props.disabled).toBe(false);
    await act(async () => { tree.root.findByProps({ testID: 'planner-dated-next-month' }).props.onPress(); });
    await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2027-01-01' }).props.onPress(); });
    expect(text(tree)).toContain('Rice (1 bowl)'); expect(text(tree)).toContain('420 kcal');
  }
  expect(planner.apply).not.toHaveBeenCalled(); expect(planner.saveTemplate).not.toHaveBeenCalled();
});

async function editLunchTime() {
  const press = async (testID: string) => { await act(async () => tree.root.findByProps({ testID }).props.onPress()); };
  await press('timeline-card-meal-0');
  await press('form-time-trigger');
  await act(async () => tree.root.findByType(PlannerTimeSelector).props.onCommit('08:15'));
  await act(async () => tree.root.findByType(PlannerTimeSelector).props.onDone('08:15'));
  await press('confirm-item-form');
  await press('planner-library-back');
}

async function chooseReferenceTime() {
  await mount();
  await act(async () => { await tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2026-12-31' }).props.onPress(); });
  await editLunchTime();
}

it('blocks double-save and retries uncertain meal-time save with the exact same command', async () => {
  let reject!: (error: Error) => void;
  planner.saveTemplate.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  await chooseReferenceTime();
  await act(async () => { const save = tree.root.findAllByProps({ label: 'Lưu giáo án' })[0].props.onPress; save(); save(); });
  expect(planner.saveTemplate).toHaveBeenCalledTimes(1);
  expect(text(tree)).toContain('Đang lưu…');
  const originalBody = planner.saveTemplate.mock.calls[0][1];
  await act(async () => { reject(new Error('network')); });
  expect(text(tree)).toContain('Chưa xác định thao tác đã hoàn tất');
  expect(planner.saveTemplate.mock.calls[0][1].days['2026-12-31'].meals[0].time).toBe('08:15');
  planner.saveTemplate.mockResolvedValue(nutritionLibraryPlan({ ...detail, version: 2 } as never));
  await act(async () => { await tree.root.findAllByProps({ label: 'Thử lại' })[0].props.onPress(); });
  expect(planner.saveTemplate.mock.calls[1][1]).toEqual(originalBody);
  expect(tree.root.findByProps({ testID: 'planner-save-toast' })).toBeTruthy();
  expect(tree.root.findByProps({ testID: 'planner-library-day-view' })).toBeTruthy();
  expect(planner.applyNutrition).not.toHaveBeenCalled();
});

it('keeps chosen times visible and does not show saved after a meal-time version conflict', async () => {
  planner.saveTemplate.mockRejectedValue(new ApiError(409, 'conflict'));
  await chooseReferenceTime();
  await act(async () => { await tree.root.findAllByProps({ label: 'Lưu giáo án' })[0].props.onPress(); });
  expect(tree.root.findByProps({ testID: 'planner-save-error' })).toBeTruthy();
  expect(text(tree)).toContain('Bản đang sửa được giữ lại');
  expect(planner.saveTemplate.mock.calls[0][1].days['2026-12-31'].meals[0].time).toBe('08:15');
  expect(text(tree)).not.toContain('Đã lưu giáo án.');
  await act(async () => tree.root.findByProps({ testID: 'planner-dated-day-2026-12-31' }).props.onPress());
  expect(text(tree)).toContain('08:15');
});

it('refetches the one library after acceptance and reads the same persisted snapshot after remount', async () => {
  api.listNutritionMealPlanReferences.mockResolvedValueOnce([]).mockResolvedValue([summary] as never);
  await mount(); expect(tree.root.findAllByProps({ testID: 'template-row-saved-1' })).toHaveLength(0);
  await act(async () => { await client.invalidateQueries({ queryKey: ['monthly-planner-templates', 'student-a'] }); }); await settle();
  expect(tree.root.findByProps({ testID: 'template-row-saved-1' })).toBeTruthy();
  await act(async () => { tree.unmount(); }); client.clear(); await mount();
  await act(async () => { await tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); });
  expect(api.getNutritionMealPlanReference).toHaveBeenLastCalledWith('saved-1', { scope: { authEpoch: 1, capabilityEpoch: 1 } });
  expect(api.getNutritionMealPlanReference.mock.results.at(-1)?.value).resolves.toEqual(detail);
});

it('ignores the pending detail of the previous owner after account switch', async () => {
  let resolveDetail!: (value: never) => void;
  api.getNutritionMealPlanReference.mockImplementation(() => new Promise(resolve => { resolveDetail = resolve; }));
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); });
  mockActor = 'student-b'; api.listNutritionMealPlanReferences.mockResolvedValue([]); planner.templates.mockResolvedValue([]);
  await act(async () => { tree.update(<QueryClientProvider client={client}><PlannerLibraryScreen /></QueryClientProvider>); resolveDetail(detail as never); }); await settle();
  expect(tree.root.findAllByProps({ testID: 'template-row-saved-1' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'planner-dated-calendar' })).toHaveLength(0);
});

it('ACCEPT refetches the actual shared library cache once, leaves the chat in place and opens the saved day through the common calendar', async () => {
  client = queryClient; client.clear();
  api.listNutritionMealPlanReferences.mockResolvedValue([]);
  const draft = { draftId: 'draft-accept', workflowType: 'NUTRITION_MEAL_PLAN', actorId: mockActor, subjectId: mockActor,
    revision: 2, latestRevision: 2, status: 'DRAFT_READY', payload: { days: detail.days, validationStatus: 'UNVERIFIED', validatedRevision: 2, mealPlanValidationPending: false },
  } as unknown as WorkflowDraftView;
  api.decideWorkflowDraft.mockImplementation(async () => {
    api.listNutritionMealPlanReferences.mockResolvedValue([summary] as never);
    return { ...draft, revision: 3, status: 'MEAL_PLAN_SAVED', operationStatus: 'COMPLETED', domainResult: { mealPlanId: summary.id } } as never;
  });
  const openDetails = jest.fn();
  function Harness() {
    const [current, setCurrent] = React.useState(draft);
    return <><InlineWorkflowCard draft={current} summary={{ draftId: current.draftId, draftType: current.workflowType, revision: current.revision, status: current.status }}
      capabilities={{ nutritionMealPlanSaveEnabled: true, nutritionMealPlanEnabled: true } as WorkflowCapabilitiesView}
      onDraftUpdated={setCurrent} onOpenDetails={openDetails} /><PlannerLibraryScreen /></>;
  }
  await act(async () => { tree = renderer.create(<QueryClientProvider client={client}><Harness /></QueryClientProvider>); }); await settle();
  expect(api.decideWorkflowDraft).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ testID: 'template-row-saved-1' })).toHaveLength(0);
  await act(async()=>tree.root.findByProps({testID:'open-workflow-draft-draft-accept'}).props.onPress());
  await act(async () => {
    const save = tree.root.findByProps({ testID: 'inline-save-draft-draft-accept' });
    save.props.onPress(); save.props.onPress();
  }); await settle();
  expect(api.decideWorkflowDraft).toHaveBeenCalledTimes(1);
  expect(api.decideWorkflowDraft).toHaveBeenCalledWith(draft.draftId, expect.objectContaining({ action: 'ACCEPT', expectedRevision: 2 }));
  expect(tree.root.findByProps({ testID: 'inline-workflow-saved-draft-accept' })).toBeTruthy();
  expect(tree.root.findAllByProps({ testID: 'open-saved-meal-plan-draft-accept' })).toHaveLength(0);
  expect(tree.root.findByProps({ testID: 'template-row-saved-1' })).toBeTruthy();
  await act(async () => { tree.root.findByProps({ testID: 'open-workflow-draft-draft-accept' }).props.onPress(); });
  expect(tree.root.findByProps({testID:'plan-timeline'})).toBeTruthy();
  await act(async()=>tree.root.findByProps({testID:'plan-close'}).props.onPress());
  await act(async () => { tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2026-12-31' }).props.onPress(); });
  expect(text(tree)).toContain('Steamed fish (150 g)');
  expect(text(tree)).toContain('12:45');
  expect(text(tree)).toContain('Gợi ý');
  expect(planner.saveTemplate).not.toHaveBeenCalled(); expect(planner.apply).not.toHaveBeenCalled();
});


it('prevents confirming untimed meals against a server without suggestion support', async () => {
  api.getNutritionMealPlanReference.mockResolvedValue({ ...detail, days: {
    '2026-12-31': { meals: [{ ...detail.days['2026-12-31'].meals[0], suggestedTime: undefined }] },
  } } as never);
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); }); await settle();
  await act(async () => tree.root.findByProps({ testID: 'template-detail-apply-saved-1' }).props.onPress());
  await settle();
  expect(text(tree)).toContain('Chưa có giờ gợi ý');
  const confirm = tree.root.findByProps({ testID: 'planner-confirm-apply-btn' });
  expect(confirm.props.disabled).toBe(true);
  await act(async () => confirm.props.onPress());
  expect(planner.applyNutrition).not.toHaveBeenCalled();
});

it('shows the overlap warning only for the affected dates and lanes', async () => {
  planner.month.mockImplementation(async month => ({ month, version: 7, replacesMonth: false, days: {
    '15': { title: '', exercises: [], workoutTime: '', meals: [{ name: 'A', food: 'Rice', time: '11:20', kcal: '' }] },
  } }));
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); }); await settle();
  await act(async () => tree.root.findByProps({ testID: 'template-detail-apply-saved-1' }).props.onPress());
  await settle();
  expect(text(tree)).not.toContain('Thay lịch hiện có');
  await act(async () => tree.root.findByProps({ testID: 'apply-next-month' }).props.onPress());
  await act(async () => tree.root.findByProps({ testID: 'apply-date-2027-01-15' }).props.onPress());
  await settle();
  expect(tree.root.findAllByType(DatePickerModal)).toHaveLength(0);
  expect(text(tree)).not.toContain('Giữ lịch trước ngày bắt đầu');
  expect(text(tree)).toContain('Thay lịch hiện có trong 1 ngày.');
  expect(text(tree)).not.toContain('Xác nhận áp dụng');
  expect(planner.applyNutrition).not.toHaveBeenCalled();
});

it('applies meals only after date/scope confirmation, blocks double tap and invalidates backend calendar cache', async () => {
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); }); await settle();
  await act(async () => { tree.root.findByProps({ testID: 'template-detail-apply-saved-1' }).props.onPress(); }); await settle();
  expect(planner.applyNutrition).not.toHaveBeenCalled();
  await act(async () => tree.root.findByProps({ testID: 'apply-next-month' }).props.onPress());
  await act(async () => tree.root.findByProps({ testID: 'apply-date-2027-01-15' }).props.onPress());
  await settle();
  expect(tree.root.findAllByType(DatePickerModal)).toHaveLength(0);
  expect(text(tree)).not.toContain('Giữ lịch trước ngày bắt đầu');
  let finish!: (value: never) => void;
  expect(tree.root.findByProps({ testID: 'planner-confirm-apply-btn' }).props.disabled).toBe(true);
  await act(async () => tree.root.findByProps({ testID: 'planner-use-suggestions' }).props.onPress());
  planner.applyNutrition.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => {
    const confirm = tree.root.findByProps({ testID: 'planner-confirm-apply-btn' });
    confirm.props.onPress(); confirm.props.onPress();
  });
  expect(planner.applyNutrition).toHaveBeenCalledTimes(1);
  expect(planner.applyNutrition).toHaveBeenCalledWith('saved-1', expect.objectContaining({
    startDate: '2027-01-15', useSuggestedTimes: true, replaceConfirmed: true, templateVersion: 1, expectedMonthVersions: { '2027-01': 7 },
  }));
  expect(planner.apply).not.toHaveBeenCalled();
  await act(async () => { finish({ month: '2027-01', version: 8, days: {}, replacesMonth: false,
    activeSelection: { active: true, templateId: 'saved-1', templateVersion: 1, currentTemplateVersion: 1, selectionVersion: 1, syncStatus: 'IN_SYNC' } } as never); });
  expect(client.getQueryData(['monthly-planner-month', mockActor, 1, 1, '2027-01'])).toMatchObject({ version: 8 });
});

it('retries an uncertain nutrition apply with the identical command and does not report success on 409', async () => {
  planner.applyNutrition.mockRejectedValueOnce(new Error('connection lost'));
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); }); await settle();
  await act(async () => { tree.root.findByProps({ testID: 'template-detail-apply-saved-1' }).props.onPress(); }); await settle();
  await act(async () => tree.root.findByProps({ testID: 'planner-use-suggestions' }).props.onPress());
  await act(async () => { tree.root.findByProps({ testID: 'planner-confirm-apply-btn' }).props.onPress(); });
  const body = planner.applyNutrition.mock.calls[0][1];
  planner.applyNutrition.mockRejectedValueOnce(new ApiError(409, 'stale calendar'));
  await act(async () => { tree.root.findByProps({ label: 'Thử lại' }).props.onPress(); });
  expect(planner.applyNutrition.mock.calls[1][1]).toEqual(body);
  expect(client.getQueryData(['monthly-planner-month', mockActor, 1, 1, body.month])).toBeUndefined();
});

it('renders an old verbose AI title and repeated findings as a compact calendar with one quality label', async () => {
  const long = 'Đây là thực đơn tôi đã chuẩn bị theo yêu cầu của bạn với nhiều thông tin và giải thích. '.repeat(4);
  api.listNutritionMealPlanReferences.mockResolvedValue([{ ...summary, title: long }] as never);
  api.getNutritionMealPlanReference.mockResolvedValue({ ...detail, title: long,
    findings: Array.from({ length: 25 }, () => ({ message: 'Món ngoài danh mục tham khảo; chưa có dữ liệu dinh dưỡng đã đối chiếu' })) } as never);
  await mount();
  expect(text(tree)).toContain('Thực đơn 2 ngày'); expect(text(tree)).not.toContain(long);
  await act(async () => { tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); });
  expect(text(tree)).not.toContain('Món ngoài danh mục tham khảo');
  expect(text(tree).match(/Dinh dưỡng chưa xác minh/g)).toHaveLength(1);
  expect(text(tree)).not.toContain('Khoảng ngày:');
});

it('keeps a missing-backend-route error visible inside the confirmation opened from detail', async () => {
  planner.applyNutrition.mockRejectedValueOnce(new ApiError(404, 'Not found', { errorCode: 'NOT_FOUND', message: 'Not found', timestamp: '', requestId: 'test', fieldErrors: [] }));
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ testID: 'template-detail-apply-saved-1' }).props.onPress(); }); await settle();
  await act(async () => tree.root.findByProps({ testID: 'planner-use-suggestions' }).props.onPress());
  await act(async () => { tree.root.findByProps({ testID: 'planner-confirm-apply-btn' }).props.onPress(); });
  const sheet = tree.root.findByProps({ testID: 'planner-apply-confirm-sheet' });
  expect(sheet.findByProps({ testID: 'planner-apply-error' }).props.children).toContain('Máy chủ chưa hỗ trợ');
  expect(client.getQueryData(['monthly-planner-month', mockActor, 1, 1, '2026-12'])).toBeUndefined();
});

it.each(['saved-1', 'workout', 'mixed'])('returns from edit to the same selected day in %s', async id => {
  await mount();
  const press = async (testID: string) => { await act(async () => { await tree.root.findByProps({ testID }).props.onPress(); }); };
  await press('template-open-' + id);
  const name = id === 'saved-1' ? summary.title : id === 'mixed' ? mixed.name : workout.name;
  expect(tree.root.findAllByType(Text).filter(node => node.props.children === name)).toHaveLength(1);
  await press('planner-dated-day-2026-12-31');
  await press('planner-library-edit');
  if (id === 'saved-1') {
    await press('planner-dated-day-2026-12-31');
    await press('timeline-card-meal-0');
    await press('form-time-trigger');
    await press('template-time-close');
    expect(tree.root.findAllByType(PlannerTimeSelector)).toHaveLength(0);
    await press('template-item-modal-close');
    await editLunchTime();
    await press('planner-library-back');
    await act(async () => tree.root.findByProps({ label: 'Tiếp tục sửa' }).props.onPress());
    await press('planner-dated-day-2026-12-31');
    expect(text(tree)).toContain('08:15');
    await press('planner-library-back');
    await press('planner-library-back');
    await act(async () => tree.root.findByProps({ label: 'Bỏ thay đổi' }).props.onPress());
    expect(text(tree)).not.toContain('08:15');
    expect(text(tree)).toContain('12:45');
  } else await press('planner-library-back');
  expect(tree.root.findByProps({ testID: 'planner-library-day-view' })).toBeTruthy();
  expect(tree.root.findByProps({ testID: 'template-detail-apply-' + id })).toBeTruthy();
  expect(api.editNutritionMealTimes).not.toHaveBeenCalled();
  expect(planner.saveTemplate).not.toHaveBeenCalled();
  await press('gymstar-sheet-close');
  expect(tree.root.findByProps({ testID: 'template-row-' + id })).toBeTruthy();
});

it.each([400, 404, 500])('keeps the edited draft and renders save error %i beside the save action', async status => {
  planner.saveTemplate.mockRejectedValueOnce(new ApiError(status, 'Không thể lưu giáo án.'));
  await chooseReferenceTime();
  await act(async () => { tree.root.findByProps({ label: 'Lưu giáo án' }).props.onPress(); });
  expect(tree.root.findByProps({ testID: 'planner-save-error' }).props.children).toBeTruthy();
  expect(tree.root.findAllByProps({ testID: 'planner-save-toast' })).toHaveLength(0);
  expect(tree.root.findByProps({ label: 'Lưu giáo án' }).props.loading).toBe(false);
  expect(planner.saveTemplate.mock.calls[0][1].days['2026-12-31'].meals[0].time).toBe('08:15');
  if (status === 500) expect(tree.root.findByProps({ label: 'Thử lại' })).toBeTruthy();
});

it('rejects a stale receipt instead of leaving the editor', async () => {
  planner.saveTemplate.mockResolvedValueOnce(nutritionLibraryPlan(detail as never));
  await chooseReferenceTime();
  await act(async () => { tree.root.findByProps({ label: 'Lưu giáo án' }).props.onPress(); });
  expect(tree.root.findAllByProps({ testID: 'planner-save-toast' })).toHaveLength(0);
  expect(tree.root.findByProps({ label: 'Thử lại' })).toBeTruthy();
});
