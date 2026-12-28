import {workoutExecutionApi} from '@/services/workoutExecutionApi';
import {useCurrentWorkoutExecution} from '@/features/workout-execution/workoutExecutionQueries';
import { ReadOnlyScheduleCalendar } from '@/features/daily-diary/components/ReadOnlyScheduleCalendar';
import React from 'react';
import { Modal } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { StudentDailyDiaryHome, homeDateLabel } from '@/features/daily-diary/StudentDailyDiaryHome';
import { StudentBottomNav, STUDENT_NAV_ITEMS } from '@/design-system/components/StudentBottomNav';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryMonthSchedule, useSevenDayWeight } from '@/features/daily-diary/dailyDiaryQueries';
import { HomeScheduleTimeline, markerIndex } from '@/features/daily-diary/components/HomeScheduleTimeline';
import { useMonthlyPlannerMonth } from '@/features/daily-diary/monthlyPlannerQueries';
import { buildMonthDayBuckets, getTodayInTimezone } from '@/features/daily-diary/dailyDiaryCalendar';

jest.mock('@/services/workoutExecutionApi',()=>({workoutExecutionApi:{start:jest.fn()}}));
jest.mock('@/features/workout-execution/workoutExecutionQueries',()=>({
  useCurrentWorkoutExecution:jest.fn(()=>({isError:false,isPending:false})),workoutExecutionQueryKeys:{current:()=>['current'],detail:()=>['detail'],history:()=>['history']},
}));
jest.mock('@/features/appointments/accountAgenda', () => ({ useAccountAgenda: () => ({ confirmed: [], names: new Map() }) }));
const mockPush = jest.fn();
const mockFocus = jest.fn();
const mockInvalidate = jest.fn();
const mockVersionQueries = jest.fn((_options?: unknown) => [] as any[]);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }), useFocusEffect: (fn:()=>void) => mockFocus(fn) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ isPending: false, isError: false, refetch: jest.fn() }),
  useMutation: () => ({ isPending: false, mutate: jest.fn() }),
  useQueryClient: () => ({ setQueryData:jest.fn(),invalidateQueries: mockInvalidate }), useQueries: (options: unknown) => mockVersionQueries(options) }));
jest.mock('@/features/daily-diary/useChartIntro', () => ({ useChartIntro: () => 1 }));
jest.mock('@/features/daily-diary/monthlyPlannerQueries', () => ({ useMonthlyPlannerMonth: jest.fn(() => ({ data: undefined, isPending: false, isError: false, refetch: jest.fn() })) }));
jest.mock('@/features/daily-diary/dailyDiaryQueries', () => ({
  dailyDiaryQueryKeys: { all: ['diary'],monthSchedule:()=>['month'] }, useDiaryMonthSchedule: jest.fn(), useSevenDayWeight: jest.fn(),
}));
const empty = () => ({ isPending: false, isError: false, refetch: jest.fn(), data: undefined });
const text = (tree: renderer.ReactTestRenderer) => JSON.stringify(tree.toJSON());

describe('GymStar V310-01 read-only Home and shared capability shell', () => {
  let tree: renderer.ReactTestRenderer;
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({ status: 'AUTHENTICATED', activeCapability: 'STUDENT', user: { id: 'student', timezone: 'Asia/Ho_Chi_Minh', capabilities: { hasStudentProfile: true } } });
    (useDiaryMonthSchedule as jest.Mock).mockReturnValue({ ...empty(), data: [] });
    (useSevenDayWeight as jest.Mock).mockReturnValue({ ...empty(), data: { latestValue: null, latestUnitSymbol: 'kg', latestObservedDate: null, deltaValue: null, points: [] } });
    mockVersionQueries.mockReturnValue([]);
    (useMonthlyPlannerMonth as jest.Mock).mockReturnValue({ data: undefined, isPending: false, isError: false, refetch: jest.fn() });
  });
  afterEach(() => { if (tree) act(() => tree.unmount()); });
  it('refreshes only own workout and weight keys on Home focus with a mounted planner', () => {
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    // Run focus callbacks through the refresh, including cleanup of the planner clock.
    act(() => {
      for (const [focus] of mockFocus.mock.calls) {
        const cleanup = focus();
        cleanup?.();
        if (mockInvalidate.mock.calls.length) break;
      }
    });
    const keys = mockInvalidate.mock.calls.map(([filter]) => filter.queryKey).filter(key=>key[0]==='diary');
    expect(keys).toEqual([['diary','month-schedule','student'],['diary','weight-7d','student']]);
  });
  it('distinguishes confirmed appointments from planned workouts in the month picker', () => {
    const day = '2026-12-23';
    act(() => {
      tree = renderer.create(<ReadOnlyScheduleCalendar year={2026} monthIndex={11} today="2026-12-13"
        selected={day} buckets={{}} meetingDays={new Set([day])} loading={false} error={false}
        onRetry={jest.fn()} onMonth={jest.fn()} onSelect={jest.fn()} />);
    });
    expect(tree.root.findByProps({ testID: 'schedule-day-' + day }).props.accessibilityLabel)
      .toBe('Ngày 23 tháng 12 năm 2026, có lịch hẹn');
  });

  it('offers the bell and leaves self measurements disabled for a legacy coach', () => {
    (useAuth as jest.Mock).mockReturnValue({ activeCapability: 'TRAINER',
      user: { id: 'coach', capabilities: { hasTrainerProfile: true, canCoach: true, hasStudentProfile: false } } });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    const entries = tree.root.findAllByProps({ accessibilityLabel: 'Học viên của tôi' }).filter(node => typeof node.props.onPress === 'function');
    expect(entries).toHaveLength(0);
    act(() => tree.root.findByProps({testID: 'home-notifications'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/notifications');
    expect((useSevenDayWeight as jest.Mock).mock.calls.at(-1)[3]).toBe(false);
    expect(tree.root.findAllByProps({testID:'home-weight-value'})).toHaveLength(0);
    expect(tree.root.findAllByProps({testID:'home-workout-value'})).toHaveLength(0);
  });
  it('uses viewer date and clock across midnight with a missing meal clock', () => {
    const event = { occurrenceId: 'utc', status: 'SCHEDULED', plannedStartAt: '2026-12-31T17:30:00Z', localStart: '2026-12-31T17:30', timezone: 'UTC' };
    const zone = 'Asia/Ho_Chi_Minh';
    const rows = buildMonthDayBuckets(2027, 0, [event] as never, [], zone, true)['2027-01-01'].plannedOccurrences;
    expect(rows).toHaveLength(1);
    const render = (now: string) => <HomeScheduleTimeline occurrences={rows} actor="student" enabled timezone={zone}
      date="2027-01-01" now={new Date(now)} loading={false} error={false} onRetry={jest.fn()}
      plannedDay={{ title: '', workoutTime: '', exercises: [], meals: [{ name: 'Snack', food: 'Apple', kcal: '', time: '' }] }} />;
    act(() => { tree = renderer.create(render('2026-12-31T16:59:00Z')); });
    expect(text(tree)).not.toContain('Hiện tại');
    act(() => tree.update(render('2026-12-31T17:00:00Z')));
    expect(text(tree)).toContain('00:30');
    expect(text(tree)).toContain('Hiện tại');
    expect(text(tree).indexOf('Hiện tại')).toBeLessThan(text(tree).indexOf('00:30'));
    act(() => tree.update(render('2026-12-31T18:00:00Z')));
    expect(text(tree).indexOf('Hiện tại')).toBeGreaterThan(text(tree).indexOf('00:30'));
    expect(text(tree).indexOf('Hiện tại')).toBeLessThan(text(tree).indexOf('Chưa đặt giờ'));
    act(() => tree.update(render('2027-01-01T17:00:00Z')));
    expect(text(tree)).not.toContain('Hiện tại');
  });
  it('reads applied CUSTOM meals from the backend month with original portion, unknown kcal and allergy evidence', () => {
    const plannedDay = { title: '', workoutTime: '', exercises: [],
      meals: [{ name: 'Bữa trưa', food: 'Cá hấp', time: '', kcal: '', itemId: 'meal-0' }],
      nutritionDay: { date: '2027-01-15', validationStatus: 'UNVERIFIED', meals: [{ mealSlot: 'LUNCH', title: 'Bữa trưa', totalsComplete: false, totals: null,
        items: [{ itemId: 'fish', foodNameQuery: 'Cá hấp', quantity: 1, basis: 'SERVING', portionLabel: 'đĩa nhỏ', resolutionStatus: 'CUSTOM_REFERENCE', computedNutrients: null,
          allergenEvidence: 'Có cá: kiểm tra dị ứng cá' }] }] } };
    act(() => { tree = renderer.create(<HomeScheduleTimeline plannedDay={plannedDay as never} occurrences={[]} actor="student" timezone="Asia/Ho_Chi_Minh" date="2027-01-15"
      now={new Date('2027-01-15T02:00:00Z')} loading={false} error={false} enabled onRetry={jest.fn()} />); });
    expect(tree.root.findAllByType(Modal)).toHaveLength(0);
    expect(text(tree)).toContain('Cá hấp (1 đĩa nhỏ)');
    expect(text(tree)).toContain('Có cá: kiểm tra dị ứng cá');
    expect(text(tree)).toContain('Dinh dưỡng chưa xác minh');
    expect(text(tree)).toContain('Chưa đặt giờ');
    expect(text(tree)).not.toContain('0 kcal');
    expect(text(tree)).not.toContain('12:00');
  });

  it('does not hide an existing scheduled workout when the backend replaces meals only', () => {
    const today = getTodayInTimezone('Asia/Ho_Chi_Minh');
    const occurrence = { studentId:'student',occurrenceId: 'kept-workout', status: 'SCHEDULED', plannedStartAt: `${today}T01:00:00Z`, plannedEndAt: `${today}T02:00:00Z`, timezone: 'Asia/Ho_Chi_Minh', planSummary: null, sessionSummary: { name: 'Existing workout' } };
    (useDiaryMonthSchedule as jest.Mock).mockReturnValue({ ...empty(), data: [occurrence] });
    (useMonthlyPlannerMonth as jest.Mock).mockReturnValue({ data: { version: 1, replacesMonth: false, replacedDays: [String(Number(today.slice(-2)))], replacedWorkoutDays: [],
      days: { [String(Number(today.slice(-2)))]: { title: '', workoutTime: '', exercises: [], meals: [{ name: 'Lunch', food: 'Rice', time: '', kcal: '' }] } } }, isPending: false, isError: false, refetch: jest.fn() });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect(tree.root.findByType(HomeScheduleTimeline).props.occurrences).toEqual([occurrence]);
  });
  it('keeps first workout available and retries weight without showing stale data', () => {
    const retry = jest.fn();
    (useSevenDayWeight as jest.Mock).mockReturnValue({ ...empty(), isError:true, refetch:retry, data:{ latestValue:88.8, points:[] } });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect(text(tree)).toContain('Chọn buổi tập đầu tiên');
    expect(tree.root.findAllByProps({ testID:'home-weight-card' })).toHaveLength(0);
    act(() => tree.root.findByProps({ testID:'home-retry-weight', accessibilityRole:'button' }).props.onPress());
    expect(retry).toHaveBeenCalledTimes(1);
  });
  it('offers the first measurement and keeps calendar navigation independent', () => {
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect(text(tree)).toContain('GymStar');
    expect(text(tree)).toContain('Chọn buổi tập đầu tiên');
    expect(text(tree)).not.toContain('Nhịp độ của bạn');
    expect(tree.root.findAllByProps({ testID: 'home-monthly-calendar' })).toHaveLength(0);
    act(() => tree.root.findByProps({ testID: 'home-add-weight', accessibilityRole: 'button' }).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/measurements?metricCode=WEIGHT');
    mockPush.mockClear();
    expect(mockPush).not.toHaveBeenCalled();
    expect(tree.root.findAllByType(Modal)).toHaveLength(0);
    act(() => tree.root.findByProps({ testID: 'home-date-picker', accessibilityRole: 'button' }).props.onPress());
    const first = tree.root.findAll(n => n.props.accessibilityRole === 'button' && String(n.props.testID).startsWith('schedule-day-'))[0];
    expect(first.props.onTouchStart).toBeUndefined();
    expect(first.props.onPointerDown).toBeUndefined();
    act(() => first.props.onPress());
    expect(tree.root.findAllByType(Modal)).toHaveLength(0);
    expect(mockPush).not.toHaveBeenCalled();
    expect(text(tree)).not.toContain('day-diary-modal');
  });
  it('shows one weekly bar and opens exactly the selected session without starting it',()=>{
    const today=getTodayInTimezone('Asia/Ho_Chi_Minh');
    (useDiaryMonthSchedule as jest.Mock).mockReturnValue({...empty(),data:['A','B'].map((id,i)=>({
      studentId:'student',occurrenceId:id,occurrenceVersion:1,status:i?'MISSED':'COMPLETED',sessionSummary:{name:id},
      plannedStartAt:today+'T0'+i+':00:00Z',availableActions:[],
    }))});
    act(()=>{tree=renderer.create(<StudentDailyDiaryHome/>);});
    expect(tree.root.findByProps({testID:'home-workout-card'}).props.accessibilityState.selected).toBe(true);
    expect(text(tree)).not.toContain('Đã nạp');
    expect(text(tree)).not.toContain('kcal');
    expect(text(tree)).toContain('50%');
    act(()=>tree.root.findByProps({testID:'home-week-progress'}).props.onPress());
    act(()=>tree.root.findByProps({testID:'week-session-B'}).props.onPress());
    expect(tree.root.findByType(HomeScheduleTimeline).props.detail).toBe('B');
    expect(text(tree)).toContain('Bỏ lỡ');
    expect(mockPush).not.toHaveBeenCalled();
  });
  it('locks a double START, retries with the original key and resumes the matching execution',async()=>{
    const today=getTodayInTimezone('Asia/Ho_Chi_Minh');
    const row={studentId:'student',occurrenceId:'one',occurrenceVersion:7,status:'SCHEDULED',
      plannedStartAt:today+'T05:00:00Z',availableActions:['START'],sessionSummary:{name:'Press'}};
    (useDiaryMonthSchedule as jest.Mock).mockReturnValue({...empty(),data:[row]});
    const start=workoutExecutionApi.start as jest.Mock;
    const execution={plannedWorkoutId:'one',executionId:'active',studentId:'student',status:'IN_PROGRESS'};
    start.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({execution});
    await act(async()=>{tree=renderer.create(<StudentDailyDiaryHome/>);});
    const openSession = () => {
      act(() => tree.root.findByProps({testID:'home-week-progress'}).props.onPress());
      act(() => tree.root.findByProps({testID:'week-session-one'}).props.onPress());
    };
    expect(tree.root.findAllByProps({testID:'home-start-one'})).toHaveLength(0);
    openSession();
    const press=()=>tree.root.findByProps({testID:'home-start-one'}).props.onPress();
    await act(async()=>{press();press();});
    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith('one',7,expect.any(String));
    await act(async()=>{press();});
    expect(start.mock.calls[1]).toEqual(start.mock.calls[0]);
    expect(mockPush).toHaveBeenCalledWith('/workouts/current');
    (useCurrentWorkoutExecution as jest.Mock).mockReturnValue({...empty(),data:{execution}});
    await act(async()=>{tree.update(<StudentDailyDiaryHome/>);});
    openSession();
    expect(text(tree)).toContain('Tiếp tục tập');
    await act(async()=>{press();});
    expect(start).toHaveBeenCalledTimes(2);
  });
  it('keeps the centered date picker below onboarding without a duplicate empty state',()=>{
    act(()=>{tree=renderer.create(<StudentDailyDiaryHome/>);});
    const json = text(tree);
    expect(json).not.toContain('home-week-progress');
    expect(json.indexOf('Chọn buổi tập đầu tiên')).toBeLessThan(json.indexOf('home-prev-day'));
    expect(json.indexOf('home-prev-day')).toBeLessThan(json.indexOf('home-date-picker'));
    expect(json.indexOf('home-date-picker')).toBeLessThan(json.indexOf('home-next-day'));
    expect(json).not.toContain('home-schedule-timeline');
    expect(tree.root.findByProps({testID:'home-date-picker'}).props.style.justifyContent).toBe('center');
    expect(json).not.toContain('Chưa có lịch ăn & tập');
    expect(json).not.toContain('home-personalize');
    expect(json).not.toContain('home-now');
    expect(mockPush).not.toHaveBeenCalled();
  });
  it('conceals cached numbers on a failed read and retries only the requested section', () => {
    const retryWeight = jest.fn(), retrySchedule = jest.fn();
    (useSevenDayWeight as jest.Mock).mockReturnValue({ ...empty(), isError: true, refetch: retryWeight, data: { latestValue: 88.8, points: [] } });
    (useDiaryMonthSchedule as jest.Mock).mockReturnValue({ ...empty(), isError: true, refetch: retrySchedule, data: [] });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect(tree.root.findByProps({ testID: 'home-weight-card', accessibilityRole: 'button' }).props.accessibilityLabel).not.toContain('88,8');
    expect(text(tree)).toContain('Chưa tải được lịch');
    act(()=>tree.root.findByProps({testID:'home-weight-card'}).props.onPress());
    const retry = tree.root.findAll(n => n.props.accessibilityLabel === 'Thử tải lại biểu đồ' && n.props.accessibilityRole === 'button')[0];
    act(() => retry.props.onPress({ stopPropagation: jest.fn() }));
    expect(retryWeight).toHaveBeenCalledTimes(1);
    expect(retrySchedule).not.toHaveBeenCalled();
  });
  it('renders the same 5 tabs for Trainer without enabling own-Student diary queries, even on a dual-profile account', () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'AUTHENTICATED', activeCapability: 'TRAINER', user: { id: 'trainer', capabilities: { hasTrainerProfile: true, hasStudentProfile: true } } });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect((useSevenDayWeight as jest.Mock).mock.calls.at(-1)[3]).toBe(false);
    expect(tree.root.findAllByProps({testID:'home-workout-card'})).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'home-estimate-meal' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'home-nutrition-targets' })).toHaveLength(0);
    expect((useDiaryMonthSchedule as jest.Mock).mock.calls.every(c => c[4] === false)).toBe(true);
    expect(text(tree)).not.toContain('Chưa có hồ sơ học viên');
    expect(tree.root.findAllByProps({testID:'home-personalize'})).toHaveLength(0);
    expect(text(tree)).not.toContain('Chưa có lịch hẹn');
    act(() => tree.unmount());
    act(() => { tree = renderer.create(<StudentBottomNav activeTab="home" />); });
    expect(STUDENT_NAV_ITEMS.map(i => i.key)).toEqual(['home', 'personalize', 'chatbot', 'messages', 'profile']);
    expect(STUDENT_NAV_ITEMS.map(i => i.label)).toEqual(['Trang chủ', 'Cá nhân hóa lịch tập và bữa ăn', 'ChatGiHiHi', 'Tin nhắn', 'Cá nhân']);
    expect(new Set(tree.root.findAll(n => n.props.accessibilityRole === 'tab').map(n => n.props.testID)).size).toBe(5);
  });
  it('uses the scheduled version/session prescriptions and omits cancelled/rescheduled rows', () => {
    const occurrence = { occurrenceId: 'active', status: 'SCHEDULED', plannedStartAt: '2026-12-01T09:30:00Z', timezone: 'Asia/Ho_Chi_Minh', planSummary: { planId: 'plan', planVersionId: 'old-version', planName: 'Kế hoạch' }, sessionSummary: { planSessionId: 'session', name: 'Tập luyện' } };
    mockVersionQueries.mockReturnValue([{ data: { sessions: [{ id: 'session', prescriptions: [{ id: 'exercise', sequenceNumber: 1, exercise: { exerciseName: 'Plank' }, targetSets: 3, durationSeconds: 30, targetRepsMin: null, targetLoad: null }] }] } }]);
    act(() => { tree = renderer.create(<HomeScheduleTimeline occurrences={[occurrence, { ...occurrence, occurrenceId: 'cancelled', status: 'CANCELLED' }, { ...occurrence, occurrenceId: 'moved', status: 'RESCHEDULED' }] as any} actor="student" enabled date="2026-12-01" timezone="Asia/Ho_Chi_Minh" now={new Date('2026-12-01T10:00:00Z')} loading={false} error={false} onRetry={jest.fn()} />); });
    expect(tree.root.findByProps({testID:'home-time-track'})).toBeTruthy();
    expect(tree.root.findAllByType(Modal)).toHaveLength(0);
    expect(text(tree)).toContain('Plank'); expect(text(tree)).toContain('30 giây');
    expect(tree.root.findAllByProps({ testID: 'home-planned-cancelled' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'home-planned-moved' })).toHaveLength(0);
    expect((mockVersionQueries.mock.calls.at(-1) as any)[0].queries[0].queryKey).toContain('old-version');
    expect(tree.root.findAllByProps({testID:'home-start-active'})).toHaveLength(0);
  });
  it('uses the original date labels and inserts the clock before ties and untimed entries', () => {
    expect(homeDateLabel('2026-12-31', '2027-01-01')).toBe('Hôm qua · 31/12');
    expect(homeDateLabel('2027-01-01','2026-12-31')).toBe('01/01/2027');
    const times = [420, 720, 930, 1080, 1080, null];
    expect([300, 420, 836, 1080, 1380].map(value => markerIndex(times, value))).toEqual([0, 0, 2, 3, 5]);
    expect(markerIndex([null], 600)).toBe(0);
    expect(markerIndex([300], 600)).toBe(1);
    expect(markerIndex([], 600)).toBe(0);
  });
  it('shows meals and exercises from Cá nhân hóa inline in chronological order without counting planned calories as intake', () => {
    const today = getTodayInTimezone('Asia/Ho_Chi_Minh');
    (useMonthlyPlannerMonth as jest.Mock).mockReturnValue({ ...empty(), data: { month: today.slice(0, 7), version: 1, replacesMonth: false,
      days: { [Number(today.slice(-2))]: { title: '', workoutTime: '', exercises: [
        { id: '', itemId: 'plank', name: 'Plank tự nhập', source: 'CUSTOM', time: '08:00', sets: '', kind: 'seconds', count: '45', load: '' },
      ], meals: [{ name: 'Bữa phụ', food: 'Chuối và sữa', time: '07:00', kcal: '250.5', itemId: 'snack' }] } } } });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect(tree.root.findAllByType(HomeScheduleTimeline)).toHaveLength(1);
    const json = text(tree);
    expect(json).toContain('Chuối và sữa');
    expect(json.indexOf('Chuối và sữa')).toBeLessThan(json.indexOf('Plank tự nhập'));
    expect(json).toContain('250,5'); expect(json).toContain('kcal dự kiến');
    expect(json).toContain('Chưa có buổi được theo dõi');
    expect(mockPush).not.toHaveBeenCalled();
  });
  it('displays a single time for each session and all the exercises and food portions inline', () => {
    const first = { id: '', name: 'Squat', itemId: 'e1', sessionId: 'am', order: 1, time: '08:00',
      sets: '3', kind: 'reps' as const, count: '8', load: '' };
    const plannedDay = { title: '', workoutTime: '', workoutSessions: [
      { id: 'am', start: '08:00', durationMinutes: 45 }, { id: 'pm', start: '18:00', durationMinutes: 30 },
    ], exercises: [
      { ...first, itemId: 'e2', name: 'Plank', order: 2 }, first,
      { ...first, itemId: 'e3', name: 'Cardio', time: '18:00', sessionId: 'pm' },
    ], meals: [{ name: 'Bữa trưa', food: '', time: '12:00', kcal: '', items: [
      { id: 'm1', name: 'Ức gà', quantity: '120', unit: 'g' }, { id: 'm2', name: 'Táo', quantity: '1', unit: 'quả' },
    ] }] };
    act(() => { tree = renderer.create(<HomeScheduleTimeline plannedDay={plannedDay} occurrences={[]} actor="student" enabled
      date="2026-12-05" timezone="Asia/Ho_Chi_Minh" now={new Date('2026-12-05T05:00:00Z')} loading={false} error={false} onRetry={jest.fn()} />); });
    const json = text(tree);
    const positions = ['08:00','Squat','Plank','Hiện tại','Bữa trưa','Ức gà','120','Táo','quả','18:00','Cardio'].map(x => json.indexOf(x));
    expect(positions.every((x,i) => x >= 0 && (!i || x > positions[i - 1]))).toBe(true);
    expect(json.match(/08:00/g)).toHaveLength(1);
    expect(json.match(/home-now/g)).toHaveLength(1);
    expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  });
  it('merges scheduled workouts with meals and shows the current time only today', () => {
    const occurrence = { occurrenceId: 'workout', status: 'SCHEDULED', plannedStartAt: '2026-12-05T01:00:00Z', timezone: 'Asia/Ho_Chi_Minh', planSummary: null, sessionSummary: { name: 'Buổi tập đã lên lịch' } };
    const plannedDay = { title: '', workoutTime: '', exercises: [], meals: [{ name: 'Bữa trưa', food: 'Cơm gà', time: '12:00', kcal: '' }] };
    act(() => { tree = renderer.create(<HomeScheduleTimeline plannedDay={plannedDay} occurrences={[occurrence] as any} actor="student" enabled date="2026-12-05" timezone="Asia/Ho_Chi_Minh" now={new Date('2026-12-05T03:00:00Z')} loading={false} error={false} onRetry={jest.fn()} />); });
    expect(text(tree).indexOf('Buổi tập đã lên lịch')).toBeLessThan(text(tree).indexOf('Cơm gà'));
    expect(text(tree).indexOf('Hiện tại')).toBeGreaterThan(text(tree).indexOf('Buổi tập đã lên lịch'));
    expect(text(tree).indexOf('Hiện tại')).toBeLessThan(text(tree).indexOf('Cơm gà'));
    act(() => tree.update(<HomeScheduleTimeline plannedDay={plannedDay} occurrences={[occurrence] as any} actor="student" enabled date="2026-12-06" timezone="Asia/Ho_Chi_Minh" now={new Date('2026-12-05T03:00:00Z')} loading={false} error={false} onRetry={jest.fn()} />));
    expect(tree.root.findAll(node => typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith('Giờ hiện tại'))).toHaveLength(0);
  });
});
