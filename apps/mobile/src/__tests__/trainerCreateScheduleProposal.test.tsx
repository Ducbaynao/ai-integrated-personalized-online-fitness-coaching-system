import { Text } from 'react-native';
import { DateInputField } from '@/components/ui/DateInputField';
import { LibraryProposal } from '@/features/workout-schedule-proposals/LibraryProposal';
import { calendarSession, moveSessionDate } from '@/features/workout-schedule/directBatchValidation';
import React from 'react';
import renderer from 'react-test-renderer';
import moment from 'moment-timezone';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/types/auth';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { useCurrentWorkoutPlan, useWorkoutPlanVersion } from '@/features/workout-plan/workoutPlanQueries';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { appointmentApi } from '@/services/appointmentApi';
import { TrainerCreateScheduleProposalScreen } from '@/features/workout-schedule-proposals/TrainerCreateScheduleProposalScreen';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace, back: jest.fn() }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/coaching/coachingQueries', () => ({ useRelationshipDetail: jest.fn(), useSharingSummary: jest.fn() }));
jest.mock('@/features/workout-plan/workoutPlanQueries', () => ({
  useWorkoutPlans: jest.fn(() => ({data:{pages:[{items:[]}]}})), useCurrentWorkoutPlan: jest.fn(), useWorkoutPlanVersion: jest.fn(),
  workoutPlanQueryKeys: { student: (id: string) => ['workout-plans', 'student', id] },
}));
jest.mock('@/services/workoutScheduleProposalApi', () => ({ workoutScheduleProposalApi: { revise: jest.fn(), fromTemplate: jest.fn(), create: jest.fn() } }));
jest.mock('@/services/appointmentApi', () => ({ appointmentApi: { appointments: jest.fn() } }));

const plan = { id: 'plan-1', studentId: 'student-1', name: 'Sức mạnh', status: 'ACTIVE', aggregateVersion: 7,
  currentVersionId: 'version-1', currentVersionLockedAt: '2026-10-01T00:00:00Z' };
const version = { id: 'version-1', versionNumber: 2, current: true, lockedAt: '2026-10-01T00:00:00Z', effectiveUntil: null };
const session = { id: 'session-1', name: 'Upper body', weekNumber: 1, dayNumber: 1, sequenceNumber: 1,
  focus: 'Strength', supervisionRequirement: 'SELF_ALLOWED' };

function setup(level = 'CONTRIBUTE', requirement = 'SELF_ALLOWED') {
  (useAuth as jest.Mock).mockReturnValue({ user: { id: 'trainer-1' }, activeCapability: 'TRAINER' });
  (useRelationshipDetail as jest.Mock).mockReturnValue({ data: { relationship: { studentId: 'student-1', trainerId: 'trainer-1', status: 'ACTIVE', counterparty: { displayName: 'An' } }, currentPeriod: { id: 'period-1' } }, isPending: false, isError: false, refetch: jest.fn() });
  (appointmentApi.appointments as jest.Mock).mockResolvedValue({ page: 0, size: 20, totalItems: 0, items: [] });
  (useSharingSummary as jest.Mock).mockReturnValue({ data: { items: [{ dataScope: 'WORKOUT_PLAN', state: 'ALLOWED', accessLevel: level }] }, isPending: false, isError: false, refetch: jest.fn() });
  (useCurrentWorkoutPlan as jest.Mock).mockReturnValue({ data: { plan }, isPending: false, isError: false, refetch: jest.fn() });
  (useWorkoutPlanVersion as jest.Mock).mockReturnValue({ data: { version, sessions: [{ ...session, supervisionRequirement: requirement }] }, isPending: false, isError: false, refetch: jest.fn() });
}

const clients: QueryClient[] = [];
function render(selectedDate?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  clients.push(client);
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<QueryClientProvider client={client}><TrainerCreateScheduleProposalScreen selectedDate={selectedDate} relationshipId="relationship-1" /></QueryClientProvider>); });
  return tree;
}

async function press(tree: renderer.ReactTestRenderer, testID: string) {
  await renderer.act(async () => { tree.root.findByProps({ testID }).props.onPress(); });
}
function input(tree: renderer.ReactTestRenderer, testID: string, value: string) {
  renderer.act(() => { tree.root.findByProps({ testID }).props.onChangeText(value); });
}
function pickDate(tree: renderer.ReactTestRenderer, testID: string, isoDate: string) {
  const [yStr, mStr] = isoDate.split('-');
  renderer.act(() => { tree.root.findByProps({ testID }).props.onPress(); });
  renderer.act(() => { tree.root.findByProps({ testID: 'date-picker-year-toggle' }).props.onPress(); });
  renderer.act(() => { tree.root.findByProps({ testID: `date-picker-year-${Number(yStr)}` }).props.onPress(); });
  renderer.act(() => { tree.root.findByProps({ testID: 'date-picker-month-toggle' }).props.onPress(); });
  renderer.act(() => { tree.root.findByProps({ testID: `date-picker-month-${Number(mStr)}` }).props.onPress(); });
  renderer.act(() => { tree.root.findByProps({ testID: `date-picker-day-${isoDate}` }).props.onPress(); });
  renderer.act(() => { tree.root.findByProps({ testID: 'date-picker-confirm-button' }).props.onPress(); });
}
async function fillValid(tree: renderer.ReactTestRenderer) {
  const monday = moment.utc().add(7, 'days').startOf('isoWeek').format('YYYY-MM-DD');
  const localStart = `${monday}T18:30`;
  const localEnd = `${monday}T19:30`;
  expect(JSON.stringify(tree.root.findByProps({ testID: 'proposal-timezone-display' }).props.children)).toContain('Giờ Việt Nam');
  await press(tree, 'select-session-session-1');
  pickDate(tree, 'week-anchor-trigger', monday);
  expect(tree.root.findByProps({ dateTestID: 'start-session-1-date' }).props.value).toBe(monday);
  input(tree, 'start-session-1-time', '18:30');
  expect(tree.root.findAllByProps({ accessibilityLabel: 'UTC+07:00' })).toHaveLength(0);
  pickDate(tree, 'end-session-1-date-trigger', monday);
  input(tree, 'end-session-1-time', '19:30');
  expect(tree.root.findAllByProps({ accessibilityLabel: 'UTC+07:00' })).toHaveLength(0);
  await press(tree, 'review-proposal');
  return { monday, localStart, localEnd };
}

describe('Trainer proposal create', () => {
  it('inherits the selected civil date from the coach calendar before choosing a session', async () => {
    const tree = render('2026-12-14');
    await press(tree, 'select-session-session-1');
    expect(tree.root.findByProps({ dateTestID: 'start-session-1-date' }).props.value).toBe('2026-12-14');
    expect(tree.root.findByProps({ dateTestID: 'end-session-1-date' }).props.value).toBe('');
    renderer.act(() => tree.unmount());
  });
  it('derives week one across years and suggests a different weekday explicitly', () => {
    expect(calendarSession('2027-01-03', { weekNumber: 2, dayNumber: 7 })).toEqual({ anchor: '2026-12-21', suggested: '2027-01-03' });
    expect(calendarSession('2027-01-01', { weekNumber: 1, dayNumber: 1 })?.suggested).toBe('2026-12-28');
    expect(calendarSession('2027-02-29')).toBeNull();
    expect(calendarSession('2026-12-14T00:00Z')).toBeNull();
  });
  it.each(['MANAGE', 'CONTRIBUTE'])('distinguishes an absent current plan from denied access for %s', level => {
    setup(level);
    const error = new ApiError(404, 'missing', {
      errorCode: 'WORKOUT_PLAN_NOT_FOUND', message: 'missing', timestamp: '', requestId: '', fieldErrors: [],
    });
    (useCurrentWorkoutPlan as jest.Mock).mockReturnValue({ isError: true, error, isPending: false });
    const tree = render();
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('Chưa có kế hoạch tập luyện');
    expect(text).not.toContain('Cần quyền đóng góp');
    expect(text).not.toContain('＋ Tạo kế hoạch');
    expect(text).toContain('Kho giáo án');
    renderer.act(() => tree.unmount());
  });

  beforeEach(() => { jest.clearAllMocks(); setup(); });

  it('edits the locked session in place, previews before sending and replaces the editor', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    clients.push(client);
    const date = moment.utc().add(2,'weeks').startOf('isoWeek').format('YYYY-MM-DD');
    const item = { clientItemId: 'row-1', planSessionId: session.id, weekNumber: 1, dayNumber: 1,
      sequenceNumber: 1, localStart: date + 'T09:15', localEnd: date + 'T10:05',
      startUtcOffset: '+07:00', endUtcOffset: '+07:00', sourceSessionName: session.name };
    client.setQueryData(['edit-proposal','trainer-1','student-1','relationship-1','old'], {
      proposalId: 'old', status: 'PENDING', proposalVersion: 4, planId: plan.id, sourcePlanVersionId: version.id,
      observedPlanAggregateVersion: 7, trainerId: 'trainer-1', studentId: 'student-1',
      timezone: 'Asia/Ho_Chi_Minh', items: [item],
    });
    (workoutScheduleProposalApi.revise as jest.Mock).mockResolvedValue({proposal: {proposalId: 'updated'}});
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {tree = renderer.create(<QueryClientProvider client={client}>
      <LibraryProposal date={moment.utc(date).add(1, 'month').format('YYYY-MM-DD')} revisionId="old" relationshipId="relationship-1" />
    </QueryClientProvider>);});
    expect(tree.root.findByType(DateInputField).props.minDate).toBeUndefined();
    expect(JSON.stringify(tree.toJSON())).toContain('10:05');
    await press(tree, 'library-proposal-submit');
    expect(workoutScheduleProposalApi.revise).not.toHaveBeenCalled();
    await press(tree, 'library-proposal-submit');
    expect(workoutScheduleProposalApi.revise).toHaveBeenCalledWith('student-1', 'old', 4,
      expect.objectContaining({weekAnchorDate: date, expectedPlanAggregateVersion: 7,
        items: [expect.objectContaining({clientItemId: 'row-1', localEnd: item.localEnd})]}));
    expect(mockReplace).toHaveBeenCalledWith('/coaching/relationship-1/schedule-proposals/updated');
    renderer.act(() => tree.unmount());
  });

  describe('F44 · dated library proposal', () => {
    let tree: renderer.ReactTestRenderer;
    const fields = () => tree.root.findAllByType(DateInputField);
    const changeDate = (i: number, iso: string) => renderer.act(() => { fields()[i].props.onChange(iso); });
    const action = (label: string) => renderer.act(() => {
      tree.root.findByProps({label}).props.onPress();
    });
    const remove = (i: number) => renderer.act(() => {
      tree.root.findByProps({accessibilityLabel: 'Bỏ buổi ' + i}).props.onPress();
    });
    const summary = () => tree.root.findAllByType(Text).map(n => React.Children.toArray(n.props.children).join('')).join(' ');
    const submit = () => press(tree, 'library-proposal-submit');
    beforeEach(async () => {
      jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-14T00:00:00Z'));
      const client = new QueryClient({defaultOptions: {queries: {staleTime: Infinity}}});
      clients.push(client);
      client.setQueryData(['proposal-library', 'trainer-1', 'TRAINER', 'relationship-1'], [{
        id: 'hhh', version: 3, name: 'hhh', templateKind: 'DATED_RANGE', startDate: '2026-12-01',
        days: {
          '2026-12-10': {workoutTime: '07:00', exercises: [{id: 'bird', name: 'Bird-dog'}]},
          '2026-12-19': {workoutTime: '07:00', exercises: [{id: 'push', name: 'Chống đẩy quỳ gối'}]},
        },
      }]);
      (workoutScheduleProposalApi.fromTemplate as jest.Mock).mockResolvedValue({proposal: {proposalId: 'new-id'}});
      renderer.act(() => { tree = renderer.create(<QueryClientProvider client={client}>
        <LibraryProposal date="2026-12-29" relationshipId="relationship-1" />
      </QueryClientProvider>); });
      await press(tree, 'template-hhh');
    });
    afterEach(() => { renderer.act(() => tree.unmount()); jest.restoreAllMocks(); });

    it('recomputes the earliest day across New Year without moving source slots on preview or edit', async () => {
      expect(summary()).toContain('9 ngày đầu');
      changeDate(0, '2027-01-17');
      expect(summary()).toContain('Buổi đầu tiên: 16/01/2027');
      await submit();
      expect(summary()).toContain('18 ngày đầu');
      expect(summary()).toContain('Buổi đầu tiên: 16/01/2027');
      action('Chỉnh sửa');
      expect(fields().map(f => f.props.value)).toEqual(['2027-01-17', '2027-01-16']);
      await submit();
      expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
      await submit();
      expect(workoutScheduleProposalApi.fromTemplate).toHaveBeenCalledWith('student-1', {
        templateId: 'hhh', templateVersion: 3, timezone: 'Asia/Ho_Chi_Minh', commandKey: expect.any(String),
        slots: [
          {day: '2026-12-10', localStart: '2027-01-17T07:00', localEnd: '2027-01-17T08:00', startUtcOffset: '+07:00', endUtcOffset: '+07:00'},
          {day: '2026-12-19', localStart: '2027-01-16T07:00', localEnd: '2027-01-16T08:00', startUtcOffset: '+07:00', endUtcOffset: '+07:00'},
        ],
      });
    });
    it('removes the earliest row and accepts the exact start date', async () => {
      changeDate(0, '2027-01-17');
      remove(2);
      expect(summary()).toContain('19 ngày đầu');
      changeDate(0, '2026-12-29');
      await submit();
      expect(summary()).not.toContain('ngày đầu');
      expect(summary()).toContain('Gửi đề xuất');
    });
    it('bounds each picker to the selected start', async () => {
      expect(fields().map(f => f.props.minDate)).toEqual(['2026-12-29', '2026-12-29']);
      renderer.act(() => { fields()[0].findByProps({accessibilityLabel: 'Ngày tập'}).props.onPress(); });
      await press(tree, 'date-picker-prev-month');
      expect(tree.root.findByProps({testID: 'date-picker-day-2026-12-28'}).props.disabled).toBe(true);
      expect(tree.root.findByProps({testID: 'date-picker-day-2026-12-29'}).props.disabled).toBe(false);
      await press(tree, 'date-picker-day-2026-12-29');
      await press(tree, 'date-picker-confirm-button');
      expect(fields()[0].props.value).toBe('2026-12-29');
    });
    it.each([1, 2])('rejects a stale date before start with %i sessions and allows correction', async count => {
      if (count === 1) remove(2);
      changeDate(count - 1, '2026-12-28');
      await submit();
      expect(summary()).not.toContain('Gửi đề xuất');
      expect(fields()[count - 1].props.error).toContain('29/12/2026');
      expect(fields()[count - 1].props.value).toBe('2026-12-28');
      changeDate(count - 1, '2026-12-29');
      expect(fields()[count - 1].props.error).toBeFalsy();
      await submit();
      expect(summary()).toContain('Gửi đề xuất');
    });
    it('still rejects overlapping times', async () => {
      changeDate(0, '2027-01-16');
      await submit();
      expect(summary()).toContain('trùng giờ');
      expect(summary()).not.toContain('Gửi đề xuất');
    });
  });

  it('uses the trainer library without requiring an active plan and sends only one request', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    clients.push(client);
    client.setQueryData(['proposal-library', 'trainer-1', 'TRAINER', 'relationship-1'], [{
      id: 'tpl', version: 3, name: 'Giáo án A', days: {'1': {title: 'Buổi A', workoutTime: '18:00',
        exercises: [{ id: 'ex', name: 'Press', source: 'CATALOG' }]}},
    }]);
    client.setQueryDefaults(['proposal-library'], {staleTime: Infinity});
    (workoutScheduleProposalApi.fromTemplate as jest.Mock).mockResolvedValue({proposal: {proposalId: 'new-id'}});
    let tree!: renderer.ReactTestRenderer;
    const date = moment.utc().add(7, 'days').format('YYYY-MM-DD');
    renderer.act(() => {tree = renderer.create(<QueryClientProvider client={client}>
      <LibraryProposal date={date} relationshipId="relationship-1" />
    </QueryClientProvider>);});
    await press(tree, 'template-tpl');
    await press(tree, 'library-proposal-submit');
    expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
    const submit = tree.root.findByProps({testID: 'library-proposal-submit'}).props.onPress;
    await renderer.act(async () => {submit(); submit();});
    expect(useCurrentWorkoutPlan).not.toHaveBeenCalled();
    expect(workoutScheduleProposalApi.fromTemplate).toHaveBeenCalledTimes(1);
    expect(workoutScheduleProposalApi.fromTemplate).toHaveBeenCalledWith('student-1', expect.objectContaining({
      templateId: 'tpl', templateVersion: 3, slots: [expect.objectContaining({day: '1', localStart: date + 'T18:00'})],
    }));
    expect(mockReplace).toHaveBeenCalledWith('/coaching/relationship-1/schedule-proposals/new-id');
    renderer.act(() => tree.unmount());
  });
  afterEach(() => clients.splice(0).forEach((client) => client.clear()));

  it('does not expose submit to VIEW-only Trainer and allows selecting supervised sessions for contributors', async () => {
    setup('VIEW');
    const denied = render();
    expect(JSON.stringify(denied.toJSON())).toContain('Không thể tạo đề xuất');
    renderer.act(() => denied.unmount());
    setup('CONTRIBUTE', 'COACH_REQUIRED');
    const restricted = render();
    expect(restricted.root.findByProps({ testID: 'select-session-session-1' }).props.disabled).toBe(false);
    await press(restricted, 'select-session-session-1');
    expect(restricted.root.findByProps({ testID: 'review-proposal' }).props.disabled).toBe(true);
    renderer.act(() => restricted.unmount());
  });

  it('sends supervised sessions without a separate appointment', async () => {
    setup('CONTRIBUTE', 'COACH_REQUIRED');
    (workoutScheduleProposalApi.create as jest.Mock).mockResolvedValue({ proposal: { proposalId: 'proposal-2' } });
    const tree = render();
    await fillValid(tree);
    await renderer.act(async () => { await Promise.resolve(); });
    expect(appointmentApi.appointments).not.toHaveBeenCalled();
    await press(tree, 'review-proposal');
    await press(tree, 'confirm-create-proposal');
    expect((workoutScheduleProposalApi.create as jest.Mock).mock.calls[0][1].items[0].appointmentId).toBeUndefined();
    renderer.act(() => tree.unmount());
  });

  it('shows supervision confirmation without a booking lookup', async () => {
    setup('CONTRIBUTE', 'COACH_REQUIRED');
    const tree = render();
    await press(tree, 'select-session-session-1');
    await renderer.act(async () => { await Promise.resolve(); });
    expect(appointmentApi.appointments).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain('Bạn sẽ giám sát');
    renderer.act(() => tree.unmount());
  });

  it('uses real plan/session identities, explicit timezone and offsets, then keeps one payload/key on network retry', async () => {
    (workoutScheduleProposalApi.create as jest.Mock).mockRejectedValueOnce(new ApiError(0, 'network'))
      .mockResolvedValueOnce({ proposal: { proposalId: 'proposal-1' } });
    const tree = render();
    const { monday, localStart, localEnd } = await fillValid(tree);
    expect(JSON.stringify(tree.toJSON())).toContain('Khung giờ đề xuất');
    await press(tree, 'confirm-create-proposal');
    expect(workoutScheduleProposalApi.create).toHaveBeenCalledTimes(1);
    const [studentId, body] = (workoutScheduleProposalApi.create as jest.Mock).mock.calls[0];
    expect(studentId).toBe('student-1');
    expect(body).toMatchObject({ planId: 'plan-1', sourcePlanVersionId: 'version-1', expectedPlanAggregateVersion: 7,
      weekAnchorDate: monday, timezone: 'Asia/Ho_Chi_Minh', items: [{ planSessionId: 'session-1', weekNumber: 1,
        dayNumber: 1, sequenceNumber: 1, localStart, localEnd, startUtcOffset: '+07:00', endUtcOffset: '+07:00' }] });
    expect(body.commandKey).toBeTruthy();
    expect(body.items[0].clientItemId).toBeTruthy();
    await renderer.act(async () => { tree.root.findByProps({ testID: 'create-proposal-error' }).findByProps({ accessibilityLabel: 'Thử lại' }).props.onPress(); });
    expect((workoutScheduleProposalApi.create as jest.Mock).mock.calls[1][1]).toBe(body);
    expect(mockReplace).toHaveBeenCalledWith('/coaching/relationship-1/schedule-proposals/proposal-1');
    renderer.act(() => tree.unmount());
  });

  it('P7-016: shows item errors by code, never the server message, and keeps the 409 stale handling', async () => {
    (workoutScheduleProposalApi.create as jest.Mock).mockImplementationOnce((_studentId, body) => Promise.reject(new ApiError(409, 'stale', {
      errorCode: 'WORKOUT_SCHEDULE_OVERLAP', message: 'Workout schedule proposal could not be processed', timestamp: '', requestId: '',
      fieldErrors: [],
      // Backend sends a fixed English message; a Vietnamese one here proves diacritics no longer unlock display.
      itemErrors: [{ clientItemId: body.items[0].clientItemId, field: null, code: 'WORKOUT_SCHEDULE_OVERLAP', message: 'Trùng lịch với buổi riêng tư của học viên B' }],
    })));
    const tree = render();
    await fillValid(tree);
    await press(tree, 'confirm-create-proposal');
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain('Upper body: Trùng thời gian với một buổi tập khác.');
    expect(text).not.toContain('học viên B');
    expect(tree.root.findAllByProps({ testID: 'confirm-create-proposal' })).toHaveLength(0);
    expect((useCurrentWorkoutPlan as jest.Mock).mock.results.some((result) => result.value.refetch.mock.calls.length > 0)).toBe(true);
    renderer.act(() => tree.unmount());
  });

  it('drops the retry command on 409 and requires a fresh preview', async () => {
    (workoutScheduleProposalApi.create as jest.Mock).mockRejectedValueOnce(new ApiError(409, 'stale'));
    const tree = render();
    await fillValid(tree);
    await press(tree, 'confirm-create-proposal');
    expect(JSON.stringify(tree.toJSON())).toContain('Dữ liệu đã thay đổi');
    expect(tree.root.findAllByProps({ testID: 'confirm-create-proposal' })).toHaveLength(0);
    expect((useCurrentWorkoutPlan as jest.Mock).mock.results.some((result) => result.value.refetch.mock.calls.length > 0)).toBe(true);
    renderer.act(() => tree.unmount());
  });
});

it('preserves partial time and only moves a same-day finish with the session', () => {
  const day = '2027-01-11';
  expect(moveSessionDate(day, 'T18:30', '')).toEqual({ start: day + 'T18:30', end: '' });
  expect(moveSessionDate(day, '2027-01-04T18:30', '2027-01-04T19:00').end).toBe(day + 'T19:00');
  expect(moveSessionDate(day, '2027-01-04T23:30', '2027-01-05T00:30').end).toBe('2027-01-05T00:30');
});
