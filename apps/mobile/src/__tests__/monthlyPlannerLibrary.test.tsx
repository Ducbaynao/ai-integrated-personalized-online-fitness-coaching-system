import { aiAgentApi } from '@/services/aiAgentApi';
import { Text } from 'react-native';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PlannerLibrary } from '@/features/daily-diary/components/PlannerLibrary';
import { PlannerDayEditor } from '@/features/daily-diary/components/PlannerDayEditor';
import { monthlyPlannerApi } from '@/services/monthlyPlannerApi';
import { emptyPlannerDay } from '@/features/daily-diary/plannerDraft';
import { getTodayInTimezone } from '@/features/daily-diary/dailyDiaryCalendar';
import { plannerDaysFromDates, plannerCalendarBuckets } from '@/features/daily-diary/monthlyPlanner';
import { ApiError } from '@/types/auth';
jest.mock('@/services/workoutScheduleApi', () => ({ workoutScheduleApi: { list: jest.fn(async () => ({items: [], totalPages: 0})) } }));
jest.mock('@/services/aiAgentApi', () => ({ aiAgentApi: {
  getWorkflowCapabilities: jest.fn(async () => ({ datedPlannerApplyEnabled: true })),
  listNutritionMealPlanReferences: jest.fn(async () => []),
} }));

const mockBinding = { authEpoch: 1, capabilityEpoch: 1 };
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ ...mockBinding }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ activeCapability: 'STUDENT', user: { id: 'owner', timezone: 'Asia/Ho_Chi_Minh' } }) }));
jest.mock('@/services/monthlyPlannerApi', () => ({ monthlyPlannerApi: { templates: jest.fn(), month: jest.fn(), activeSelection: jest.fn(), apply: jest.fn(), saveTemplate: jest.fn() } }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const template = { id: 'template-one', name: 'Giáo án mẫu', version: 3, days: { '1': { ...emptyPlannerDay(), title: 'Ngày đầu' }, '30': { ...emptyPlannerDay(), title: 'Ngày cuối' } } };
const month = getTodayInTimezone('Asia/Ho_Chi_Minh').slice(0, 7);
let tree: renderer.ReactTestRenderer;
let client: QueryClient;
let applied: jest.Mock;
async function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); applied = jest.fn();
  await act(async () => { tree = renderer.create(<QueryClientProvider client={client}><PlannerLibrary date={`${month}-04`} days={{}} onClose={jest.fn()} onApplied={applied} /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
}
beforeEach(() => {
  jest.clearAllMocks(); mockBinding.authEpoch = 1;
  (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([JSON.parse(JSON.stringify(template))]);
  (monthlyPlannerApi.month as jest.Mock).mockResolvedValue({ month, version: 5, days: {}, replacesMonth: false });
  (monthlyPlannerApi.activeSelection as jest.Mock).mockResolvedValue({
    active: false,
    selectionId: null,
    selectionVersion: 0,
    templateId: null,
    templateName: null,
    templateVersion: 0,
    currentTemplateVersion: null,
    templateKind: null,
    appliedStartDate: null,
    appliedEndExclusive: null,
    appliedTimezone: null,
    appliedAt: null,
    templateModifiedAfterApply: false,
    calendarModifiedAfterApply: false,
    syncStatus: 'NONE',
  });
  (monthlyPlannerApi.apply as jest.Mock).mockResolvedValue({ month, version: 6, days: template.days, replacesMonth: true });
});
afterEach(() => { if (tree) act(() => tree.unmount()); client?.clear(); });
it('opens a saved row as a 30-day calendar, edits a day, and saves the template version', async () => {
  await mount();
  act(() => tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Giáo án mẫu', accessibilityRole: 'button' }).props.onPress());
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
  expect(new Set(tree.root.findAll(node => typeof node.props.testID === 'string' && node.props.testID.startsWith('template-day-')).map(node => node.props.testID)).size).toBe(30);
  act(() => tree.root.findByProps({ testID: 'template-day-30', accessibilityRole: 'button' }).props.onPress());
  const editor = tree.root.findByType(PlannerDayEditor);
  act(() => editor.props.onChange({ ...editor.props.draft, title: 'Đã sửa ngày 30' }));
  act(() => tree.root.findByType(PlannerDayEditor).props.onSave());
  (monthlyPlannerApi.saveTemplate as jest.Mock).mockImplementation(async (_id, body) => ({ ...template, days: body.days, version: 4 }));
  await act(async () => { await tree.root.findByProps({ label: 'Lưu giáo án' }).props.onPress(); });
  expect(monthlyPlannerApi.saveTemplate).toHaveBeenCalledWith('template-one', expect.objectContaining({ expectedVersion: 3, days: expect.objectContaining({ '30': expect.objectContaining({ title: 'Đã sửa ngày 30' }) }) }));
  expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
});
it('applies to the current month with observed versions and only reports success after the server responds', async () => {
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-template-one' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ label: 'Áp dụng' }).props.onPress(); });
  expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
  await act(async () => tree.root.findByProps({ testID: 'planner-confirm-apply-btn' }).props.onPress());
  expect(tree.root.findAllByProps({label:'Thay lịch'})).toHaveLength(0);
  expect(monthlyPlannerApi.apply).toHaveBeenCalledWith('template-one', expect.objectContaining({ month, expectedVersion: 5, templateVersion: 3, timezone: 'Asia/Ho_Chi_Minh' }));
  expect(applied).toHaveBeenCalledWith(month, [month]);
});
it('applies a workout on the date selected across a year boundary', async () => {
  const source = { ...template, templateKind: 'DATED_RANGE', startDate: '2090-12-31', endExclusive: '2091-01-01',
    days: { '2090-12-31': { ...emptyPlannerDay(), exercises: [
      { name: 'Press', sets: '2', count: '10', load: '', time: '09:00' },
    ] } } };
  (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([source]);
  (monthlyPlannerApi.month as jest.Mock).mockImplementation(async month => ({ month, version: 7, days: {} }));
  await mount();
  const press = async (testID: string) => act(async () => tree.root.findByProps({ testID }).props.onPress());
  await press('template-open-template-one');
  await press('template-detail-apply-template-one');
  await press('apply-next-month');
  await press('apply-date-2091-01-02');
  expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
  expect(tree.root.findByProps({ testID: 'planner-confirm-apply-btn' }).props.disabled).toBeFalsy();
  await press('planner-confirm-apply-btn');
  expect(monthlyPlannerApi.apply).toHaveBeenCalledWith(template.id, expect.objectContaining({
    startDate: '2091-01-02', scopeMode: 'REPLACE_ALL', expectedMonthVersions: { '2091-01': 7 },
  }));
});

it('keeps the same command and observed version when retrying an uncertain network result', async () => {
  (monthlyPlannerApi.apply as jest.Mock).mockRejectedValueOnce(new Error('connection lost'));
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-template-one' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ label: 'Áp dụng' }).props.onPress(); });
  expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
  await act(async () => tree.root.findByProps({ testID: 'planner-confirm-apply-btn' }).props.onPress());
  expect(tree.root.findAllByProps({label:'Thay lịch'})).toHaveLength(0);
  expect(applied).not.toHaveBeenCalled();
  const first = (monthlyPlannerApi.apply as jest.Mock).mock.calls[0][1];
  const monthCallsBeforeRetry = (monthlyPlannerApi.month as jest.Mock).mock.calls.length;
  await act(async () => { await tree.root.findByProps({ label: 'Thử lại' }).props.onPress(); });
  expect((monthlyPlannerApi.apply as jest.Mock).mock.calls[1][1]).toEqual(first);
  const retryApplyOrder = (monthlyPlannerApi.apply as jest.Mock).mock.invocationCallOrder[1];
  const postRetryMonthOrder = (monthlyPlannerApi.month as jest.Mock).mock.invocationCallOrder[monthCallsBeforeRetry];
  if (postRetryMonthOrder !== undefined) {
    expect(retryApplyOrder).toBeLessThan(postRetryMonthOrder);
  }
});
it('does not claim success or silently replay when the month version conflicts', async () => {
  (monthlyPlannerApi.apply as jest.Mock).mockRejectedValueOnce(new ApiError(409, 'stale'));
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-template-one' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ label: 'Áp dụng' }).props.onPress(); });
  expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
  await act(async () => tree.root.findByProps({ testID: 'planner-confirm-apply-btn' }).props.onPress());
  expect(tree.root.findAllByProps({label:'Thay lịch'})).toHaveLength(0);
  expect(applied).not.toHaveBeenCalled();
  expect(monthlyPlannerApi.apply).toHaveBeenCalledTimes(1);
  expect(tree.root.findByProps({ testID: 'planner-apply-error' }).props.children).toContain('Kiểm tra lại phạm vi');
});
it('preserves the edited template and displays the server validation reason when saving is rejected', async () => {
  const message = 'Ngày 3: Chọn giờ cho bài tập "Plank".';
  (monthlyPlannerApi.saveTemplate as jest.Mock).mockRejectedValueOnce(new ApiError(400, 'Thông tin chưa hợp lệ.', {
    errorCode: 'MONTHLY_PLANNER_400', message, timestamp: '', requestId: 'test', fieldErrors: [],
  }));
  await mount();
  act(() => tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Giáo án mẫu', accessibilityRole: 'button' }).props.onPress());
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ label: 'Lưu giáo án' }).props.onPress(); });
  expect(tree.root.findByProps({ accessibilityRole: 'alert' }).props.children).toBe(message);
  expect(tree.root.findByProps({ label: 'Tên giáo án' }).props.value).toBe('Giáo án mẫu');
  expect(applied).not.toHaveBeenCalled();
});
it('ignores an apply completion after the authentication session changes', async () => {
  let finish!: (value: unknown) => void;
  (monthlyPlannerApi.apply as jest.Mock).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-template-one' }).props.onPress(); });
  await act(async () => { tree.root.findByProps({ label: 'Áp dụng' }).props.onPress(); });
  expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
  await act(async () => tree.root.findByProps({ testID: 'planner-confirm-apply-btn' }).props.onPress());
  expect(tree.root.findAllByProps({label:'Thay lịch'})).toHaveLength(0);
  mockBinding.authEpoch += 1;
  await act(async () => { finish({ month, version: 6, days: template.days, replacesMonth: true }); });
  expect(applied).not.toHaveBeenCalled();
});
it('converts calendar dates to day numbers without including day 31 and marks meal-only dates', () => {
  const meal = { ...emptyPlannerDay(), meals: [{ name: 'Bữa sáng', food: 'Cơm', time: '', kcal: '' }] };
  const days = plannerDaysFromDates({ '2026-12-01': meal, '2026-12-31': meal });
  expect(Object.keys(days)).toEqual(['1']);
  expect(plannerCalendarBuckets(days, 2026, 11)['2026-12-01'].hasPlanned).toBe(true);
});

it('shows the selected start without repeating the timeline or rewriting the template', async () => {
  const date = '2090-01-01';
  const day = {...emptyPlannerDay(), exercises:[
    {name:'Midday',sets:'2',count:'10',load:'',time:'12:00',order:1},
    {name:'Untimed',sets:'',count:'',load:'',time:''},
    {name:'Same time',sets:'',count:'',load:'',time:'12:00',order:2}],
    meals: ['18:00','07:09','15:00'].map(time => ({name:'Meal',food:'QA',time:time === '07:09' ? '' : time,suggestedTime:time,kcal:''}))};
  const source = {...template, templateKind:'DATED_RANGE', schemaVersion:2, startDate:date, endExclusive:'2090-01-03', days:{[date]:day}};
  const before = JSON.stringify(source);
  (monthlyPlannerApi.templates as jest.Mock).mockResolvedValue([source]);
  await mount();
  await act(async () => { tree.root.findByProps({testID:'template-open-template-one'}).props.onPress(); });
  await act(async () => { tree.root.findByProps({label:'Áp dụng'}).props.onPress(); });
  const sheet = tree.root.findByProps({testID:'planner-apply-confirm-sheet'});
  expect(sheet.findByProps({testID:'apply-date-' + date}).props.accessibilityState.selected).toBe(true);
  expect(sheet.findAllByType(Text).map(node => node.props.children).join(' ')).not.toMatch(/Midday|Untimed|07:09/);
  expect(JSON.stringify(source)).toBe(before);
});

it('also checks the range capability for a relative plan shifted to today', async () => {
  (aiAgentApi.getWorkflowCapabilities as jest.Mock).mockResolvedValueOnce({ datedPlannerApplyEnabled: false });
  await mount();
  await act(async () => { tree.root.findByProps({ testID: 'template-open-template-one' }).props.onPress(); });
  const apply = tree.root.findByProps({ testID: 'template-detail-apply-template-one' });
  expect(apply.props.disabled).toBe(true);
  await act(async () => { apply.props.onPress(); });
  expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
});
