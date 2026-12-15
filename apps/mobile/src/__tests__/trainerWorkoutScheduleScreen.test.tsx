import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/types/auth';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { useTrainerWorkoutSchedule, workoutScheduleQueryKeys } from '@/features/workout-schedule/workoutScheduleQueries';
import { TrainerWorkoutScheduleScreen, trainerMonth } from '@/features/workout-schedule/TrainerWorkoutScheduleScreen';

const mockMonth = jest.fn();
jest.mock('@/features/daily-diary/monthlyPlannerQueries', () => ({
  useStudentWorkoutMonth: (...args: unknown[]) => mockMonth(...args),
}));
const mockBack = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ canGoBack: () => true, back: mockBack, push: mockPush }),
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual<typeof import('react')>('react').useEffect(callback, [callback]),
}));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/coaching/coachingQueries', () => ({ useRelationshipDetail: jest.fn(), useSharingSummary: jest.fn() }));
jest.mock('@/features/workout-schedule/workoutScheduleQueries', () => {
  const actual = jest.requireActual('@/features/workout-schedule/workoutScheduleQueries');
  return { ...actual, useTrainerWorkoutSchedule: jest.fn() };
});

const legacy = {
  occurrenceId: 'occurrence-legacy', occurrenceVersion: 4, studentId: 'student-1', status: 'SCHEDULED',
  plannedStartAt: '2026-10-12T03:00:00Z', originalPlannedStartAt: '2026-10-12T03:00:00Z', plannedEndAt: null,
  timezone: null, localStart: null, localEnd: null, startUtcOffset: null, endUtcOffset: null,
  planSummary: null, sessionSummary: null, availableActions: ['START', 'SKIP'],
};
const detailed = {
  ...legacy, occurrenceId: 'occurrence-new', plannedStartAt: '2026-10-13T03:00:00Z',
  plannedEndAt: '2026-10-13T04:00:00Z', timezone: 'Asia/Ho_Chi_Minh',
  localStart: '2026-10-13T10:00', localEnd: '2026-10-13T11:00', startUtcOffset: '+07:00', endUtcOffset: '+07:00',
  planSummary: { planId: 'plan-1', planVersionId: 'version-1', planVersionNumber: 2, planName: 'Sức mạnh' },
  sessionSummary: { planSessionId: 'session-1', weekNumber: 1, dayNumber: 2, sequenceNumber: 1,
    name: 'Upper body', focus: 'Strength', estimatedDurationMinutes: null, supervisionRequirement: 'SELF_PERFORMABLE' },
};

let relationshipResult: any;
let sharingResult: any;
let calendarResult: any;
const clients: QueryClient[] = [];

function setup(level = 'VIEW') {
  (useAuth as jest.Mock).mockReturnValue({ user: { id: 'trainer-1' }, activeCapability: 'TRAINER' });
  relationshipResult = { data: { relationship: { id: 'relationship-1', studentId: 'student-1', trainerId: 'trainer-1', status: 'ACTIVE', counterparty: { displayName: 'An' } }, currentPeriod: { id: 'period', relationshipId: 'relationship-1', trainerId:'trainer-1', mode: 'HUMAN_COACH' } },
    isPending: false, isError: false, refetch: jest.fn() };
  relationshipResult.refetch.mockResolvedValue(relationshipResult);
  sharingResult = { data: { relationshipId: 'relationship-1', relationshipStatus: 'ACTIVE', items: [{ dataScope: 'WORKOUT_PLAN', state: 'ALLOWED', accessLevel: level }] },
    isPending: false, isError: false, refetch: jest.fn() };
  sharingResult.refetch.mockResolvedValue(sharingResult);
  calendarResult = { data: { pages: [{ items: [legacy, detailed], page: 0, size: 20, totalItems: 2, totalPages: 1 }] },
    isPending: false, isFetching: false, isFetchingNextPage: false, isError: false, error: null,
    hasNextPage: false, fetchNextPage: jest.fn(), refetch: jest.fn() };
  (useRelationshipDetail as jest.Mock).mockImplementation(() => relationshipResult);
  (useSharingSummary as jest.Mock).mockImplementation(() => sharingResult);
  (useTrainerWorkoutSchedule as jest.Mock).mockImplementation(() => calendarResult);
}

async function render(pickChange = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  clients.push(client);
  const remove = jest.spyOn(client, 'removeQueries');
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => {
    tree = renderer.create(<QueryClientProvider client={client}><TrainerWorkoutScheduleScreen pickChange={pickChange} relationshipId="relationship-1" /></QueryClientProvider>);
    await Promise.resolve();
  });
  return { tree, remove };
}

describe('Trainer read-only Planned Workout calendar', () => {
  beforeEach(() => { jest.clearAllMocks(); setup(); mockMonth.mockReturnValue({data:{days:{}}}); });
  afterEach(() => clients.splice(0).forEach((client) => client.clear()));

  it('shows a civil workout day once alongside history and carries it into proposals', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-15T08:00Z'));
    const exercise = { name: 'Bird-dog', time: '07:00', sets: '2', count: '10', load: '', restSeconds: 45 };
    mockMonth.mockReturnValue({ data: { days: { 29: { title: 'PRIVATE', exercises: [exercise, {...exercise, name:'Second'}], meals: [] } } } });
    calendarResult.data.pages[0].items = [{...legacy,status:'CANCELLED',plannedStartAt:'2026-12-30T03:00Z'}];
    const {tree} = await render();
    clock.mockRestore();
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('Lịch tập học viên');
    expect(output).toContain('Bird-dog');
    expect(output).toContain('2 hiệp × 10 lần · Nghỉ 45 giây');
    expect(output).not.toContain('PRIVATE');
    expect(output).toContain('1 ngày tập cá nhân');
    expect(output).toContain('Đã hủy');
    expect(output).not.toContain('30/12/2026, có lịch');
    renderer.act(() => tree.root.findByProps({accessibilityLabel:'29/12/2026, có lịch'}).props.onPress());
    renderer.act(() => tree.root.findByProps({testID:'open-trainer-change-proposals'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/coaching/relationship-1/schedule-proposals?date=2026-12-29');
    renderer.act(() => tree.unmount());
  });

  it('marks the local start of an overnight session and retains the next date in the summary', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-15T08:00Z'));
    calendarResult.data.pages[0].items = [{...detailed, plannedStartAt:'2026-12-31T16:30Z',plannedEndAt:'2026-12-31T17:30Z'}];
    const {tree} = await render();
    clock.mockRestore();
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('31/12/2026, có lịch');
    expect(output).toContain('31/12/2026 · 23:30 – 01/01/2027 00:30');
    renderer.act(() => tree.root.findByProps({testID:'open-trainer-change-proposals'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/coaching/relationship-1/schedule-proposals');
    renderer.act(() => tree.unmount());
  });

  it('fails closed on a denied second source', async () => {
    mockMonth.mockReturnValue({isError:true, error:new ApiError(403,'revoked')});
    const {tree} = await render();
    expect(JSON.stringify(tree.toJSON())).not.toContain('occurrence-new');
    renderer.act(() => tree.unmount());
  });

  it('does not report empty until both sources resolve and offers retry', async () => {
    calendarResult.data.pages = [{items: [], totalItems: 0}];
    mockMonth.mockReturnValue({isPending:true});
    const {tree} = await render();
    expect(JSON.stringify(tree.toJSON())).toContain('Đang tải lịch tập');
    expect(tree.root.findAllByProps({testID:'trainer-calendar-empty'})).toHaveLength(0);
    const refetch = jest.fn();
    mockMonth.mockReturnValue({isError:true, refetch});
    await renderer.act(async () => { tree.update(<QueryClientProvider client={clients.at(-1)!}><TrainerWorkoutScheduleScreen relationshipId="relationship-1" /></QueryClientProvider>); });
    renderer.act(() => tree.root.findByProps({testID:'trainer-calendar-error'}).props.onRetry());
    expect(refetch).toHaveBeenCalledTimes(1);
    renderer.act(() => tree.unmount());
  });

  it('preserves the selected day on the direct proposal link from an empty change picker', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-15T08:00Z'));
    setup('CONTRIBUTE');
    Object.assign(calendarResult, { isSuccess: true, data: { pages: [{ items: [], totalItems: 0 }] } });
    const { tree } = await render(true);
    try {
      renderer.act(() => tree.root.findByProps({ accessibilityLabel: '29/12/2026' }).props.onPress());
      renderer.act(() => tree.root.findByProps({ label: 'Đề xuất lịch tập' }).props.onPress());
      expect(mockPush).toHaveBeenCalledWith('/coaching/relationship-1/schedule-proposals/new?date=2026-12-29');
    } finally {
      clock.mockRestore();
      renderer.act(() => tree.unmount());
    }
  });

  it('keeps an empty change picker out of the proposal list loop', async () => {
    setup('CONTRIBUTE');
    Object.assign(calendarResult, { isSuccess: true, data: { pages: [{ items: [], totalItems: 0 }] } });
    const { tree } = await render(true);
    expect(mockMonth.mock.calls.at(-1)[4]).toBe(false);
    expect(tree.root.findAllByProps({ testID: 'open-trainer-change-proposals' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'trainer-calendar-empty' })).toBeTruthy();
    expect(tree.root.findByProps({ label: 'Xem tháng sau' })).toBeTruthy();
    expect(tree.root.findByProps({ label: 'Đề xuất lịch tập' })).toBeTruthy();
    await renderer.act(async () => tree.unmount());
  });

  it('VIEW shows sorted API occurrences, legacy nulls and explicit timezone but never execution actions', async () => {
    const { tree } = await render();
    const output = JSON.stringify(tree.toJSON());
    expect(output.indexOf('occurrence-legacy')).toBeLessThan(output.indexOf('occurrence-new'));
    expect(output).toContain('12/10/2026 03:00 UTC');
    expect(output).toContain('Chưa xác định múi giờ');
    expect(output).toContain('13/10/2026 · 10:00 – 11:00 · 60 phút');
    expect(output).toContain('10:00');
    expect(output).toContain('11:00');
    expect(output).not.toContain('2026-10-13 10:00');
    expect(output).toContain('Upper body');
    expect(output).not.toContain('Bắt đầu tập');
    expect(output).not.toContain('Bỏ qua buổi này');
    expect(tree.root.findAllByProps({ testID: 'schedule-start-occurrence-legacy' })).toHaveLength(0);
    expect(useTrainerWorkoutSchedule).toHaveBeenLastCalledWith('trainer-1', 'student-1', expect.any(String), expect.any(String), true, expect.any(String));
    renderer.act(() => tree.unmount());
  });

  it.each([403, 404])('conceals cached count and occurrences when grant is revoked or backend returns %i', async (status) => {
    const { tree, remove } = await render();
    expect(JSON.stringify(tree.toJSON())).toContain('occurrence-legacy');
    sharingResult.data.items[0].state = 'DENIED';
    await renderer.act(async () => { tree.update(<QueryClientProvider client={clients.at(-1)!}><TrainerWorkoutScheduleScreen relationshipId="relationship-1" /></QueryClientProvider>); });
    expect(JSON.stringify(tree.toJSON())).not.toContain('occurrence-legacy');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Có 2 buổi');
    expect(remove).toHaveBeenCalledWith({ queryKey: workoutScheduleQueryKeys.trainer('trainer-1', 'student-1') });
    sharingResult.data.items[0].state = 'ALLOWED';
    calendarResult.isError = true; calendarResult.error = new ApiError(status, 'concealed');
    await renderer.act(async () => { tree.update(<QueryClientProvider client={clients.at(-1)!}><TrainerWorkoutScheduleScreen relationshipId="relationship-1" /></QueryClientProvider>); });
    expect(JSON.stringify(tree.toJSON())).not.toContain('occurrence-legacy');
    renderer.act(() => tree.unmount());
  });

  it('changes a calendar month and loads the next backend page without client-side action sorting', async () => {
    calendarResult.hasNextPage = true;
    const { tree } = await render();
    const first = (useTrainerWorkoutSchedule as jest.Mock).mock.calls.at(-1)!;
    expect(Date.parse(first[3]) - Date.parse(first[2])).toBeGreaterThanOrEqual(27 * 24 * 60 * 60 * 1000);
    expect(Date.parse(first[3]) - Date.parse(first[2])).toBeLessThan(93 * 24 * 60 * 60 * 1000);
    await renderer.act(async () => { tree.root.findByProps({ testID: 'trainer-calendar-next' }).props.onPress(); });
    const next = (useTrainerWorkoutSchedule as jest.Mock).mock.calls.at(-1)!;
    expect(next[2]).toBe(first[3]);
    renderer.act(() => tree.root.findByProps({ testID: 'trainer-calendar-load-more' }).props.onPress());
    expect(calendarResult.fetchNextPage).toHaveBeenCalledTimes(1);
    expect(trainerMonth(Date.parse('2024-02-14'), 0, 'Asia/Ho_Chi_Minh')).toEqual({
      from: '2024-01-31T17:00:00.000Z', until: '2024-02-29T17:00:00.000Z',
    });
    expect(trainerMonth(Date.parse('2026-12-14'), 1, 'Asia/Ho_Chi_Minh').from).toBe('2026-12-31T17:00:00.000Z');
    renderer.act(() => tree.unmount());
  });

  it('does not query for a non-Trainer capability', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'trainer-1' }, activeCapability: 'STUDENT' });
    const { tree } = await render();
    expect(JSON.stringify(tree.toJSON())).toContain('Chỉ dành cho huấn luyện viên');
    expect((useTrainerWorkoutSchedule as jest.Mock).mock.calls.at(-1)![4]).toBe(false);
    renderer.act(() => tree.unmount());
  });

  it('opens a real occurrence in proposal creation only with current CONTRIBUTE, not calendar availableActions', async () => {
    setup('CONTRIBUTE');
    const { tree } = await render();
    renderer.act(() => tree.root.findByProps({ testID: 'trainer-propose-change-occurrence-new' }).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/coaching/relationship-1/change-proposals/new?occurrenceId=occurrence-new');
    renderer.act(() => tree.unmount());
    setup('VIEW');
    const view = await render();
    expect(view.tree.root.findAllByProps({ testID: 'trainer-propose-change-occurrence-new' })).toHaveLength(0);
    renderer.act(() => view.tree.unmount());
  });

  it('keeps manual permissions and routes AI scheduling through chat only', async () => {
    // 1. MANAGE level: manual changes only
    setup('MANAGE');
    const manageView = await render();
    expect(manageView.tree.root.findByProps({ testID: 'trainer-propose-change-occurrence-new' })).toBeTruthy();
    expect(manageView.tree.root.findAllByProps({ testID: 'trainer-ai-reschedule-occurrence-new' })).toHaveLength(0);
    renderer.act(() => manageView.tree.unmount());

    // 2. CONTRIBUTE level: Manual proposal button present, but AI reschedule button MUST NOT be present
    setup('CONTRIBUTE');
    const contributeView = await render();
    expect(contributeView.tree.root.findByProps({ testID: 'trainer-propose-change-occurrence-new' })).toBeTruthy();
    expect(contributeView.tree.root.findAllByProps({ testID: 'trainer-ai-reschedule-occurrence-new' })).toHaveLength(0);
    renderer.act(() => contributeView.tree.unmount());

    // 3. VIEW level: Neither button present
    setup('VIEW');
    const view = await render();
    expect(view.tree.root.findAllByProps({ testID: 'trainer-propose-change-occurrence-new' })).toHaveLength(0);
    expect(view.tree.root.findAllByProps({ testID: 'trainer-ai-reschedule-occurrence-new' })).toHaveLength(0);
    renderer.act(() => view.tree.unmount());
  });
});
