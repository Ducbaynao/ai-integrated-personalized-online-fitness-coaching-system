import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PlannerLibraryScreen } from '@/features/daily-diary/PlannerLibraryScreen';
import { PlannerDayEditor } from '@/features/daily-diary/components/PlannerDayEditor';
import { aiAgentApi } from '@/services/aiAgentApi';
import { monthlyPlannerApi } from '@/services/monthlyPlannerApi';
import { queryClient } from '@/services/queryClient';
import { InlineWorkflowCard } from '@/features/chatbot/InlineWorkflowCard';
import type { WorkflowDraftView, WorkflowCapabilitiesView } from '@/types/aiAgent';

let mockActor = 'student-a';
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true }), usePreventRemove: jest.fn() }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: mockActor }, activeCapability: 'STUDENT' }) }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
jest.mock('@/features/daily-diary/PlannerSession', () => ({ usePlannerSession: () => null }));
jest.mock('@/services/aiAgentApi', () => ({ aiAgentApi: { listNutritionMealPlanReferences: jest.fn(), getNutritionMealPlanReference: jest.fn(), decideWorkflowDraft: jest.fn() } }));
jest.mock('@/services/monthlyPlannerApi', () => ({ monthlyPlannerApi: { templates: jest.fn(), activeSelection: jest.fn(), apply: jest.fn(), saveTemplate: jest.fn() } }));
const api = aiAgentApi as jest.Mocked<typeof aiAgentApi>;
const planner = monthlyPlannerApi as jest.Mocked<typeof monthlyPlannerApi>;
const summary = { id: 'saved-1', title: 'Accepted meals', version: 1, sourceDraftId: 'draft-1', startDate: '2026-12-31', endExclusive: '2027-01-02', timezone: 'Asia/Ho_Chi_Minh', validationStatus: 'UNVERIFIED' };
const detail = { ...summary, unverifiedChecks: [{ message: 'Check allergies' }], findings: [], days: {
  '2026-12-31': { meals: [{ mealSlot: 'LUNCH', title: 'Saved lunch', totalsComplete: false, totals: null, items: [{ foodNameQuery: 'Steamed fish', quantity: 150, basis: 'GRAM' }] }] },
  '2027-01-01': { meals: [{ mealSlot: 'DINNER', title: 'Saved dinner', totalsComplete: true, totals: { energyKcal: 420 }, items: [{ foodName: 'Rice', quantity: 1, basis: 'SERVING', portionLabel: 'bowl' }] }] },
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
  api.listNutritionMealPlanReferences.mockResolvedValue([summary] as never);
  api.getNutritionMealPlanReference.mockResolvedValue(detail as never);
  planner.templates.mockResolvedValue([workout, mixed] as never);
  planner.activeSelection.mockResolvedValue({ active: false } as never);
});
afterEach(async () => { if (tree) await act(async () => { tree.unmount(); }); client?.clear(); });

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
    expect(text(tree)).toContain('UNVERIFIED');
    expect(text(tree)).not.toContain('0 kcal');
    expect(tree.root.findByProps({ testID: 'template-detail-apply-' + id }).props.disabled).toBe(true);
    await act(async () => { tree.root.findByProps({ testID: 'planner-dated-next-month' }).props.onPress(); });
    await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2027-01-01' }).props.onPress(); });
    expect(text(tree)).toContain('Rice (1 bowl)'); expect(text(tree)).toContain('420 kcal');
  }
  expect(planner.apply).not.toHaveBeenCalled(); expect(planner.saveTemplate).not.toHaveBeenCalled();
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
  expect(openDetails).toHaveBeenCalledWith(draft.draftId, 'NUTRITION_MEAL_PLAN');
  await act(async () => { tree.root.findByProps({ testID: 'template-open-saved-1' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ testID: 'planner-dated-day-2026-12-31' }).props.onPress(); });
  expect(text(tree)).toContain('Steamed fish (150 g)');
  expect(planner.saveTemplate).not.toHaveBeenCalled(); expect(planner.apply).not.toHaveBeenCalled();
});
