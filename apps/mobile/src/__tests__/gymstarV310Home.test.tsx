import { ReadOnlyScheduleCalendar } from '@/features/daily-diary/components/ReadOnlyScheduleCalendar';
import React from 'react';
import { Modal } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { StudentDailyDiaryHome, homeDateLabel } from '@/features/daily-diary/StudentDailyDiaryHome';
import { StudentBottomNav, STUDENT_NAV_ITEMS } from '@/design-system/components/StudentBottomNav';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryMonthSchedule, useSevenDayEnergy, useSevenDayWeight } from '@/features/daily-diary/dailyDiaryQueries';
import { HomeScheduleTimeline, markerIndex } from '@/features/daily-diary/components/HomeScheduleTimeline';
import { useMonthlyPlannerMonth } from '@/features/daily-diary/monthlyPlannerQueries';
import { buildMonthDayBuckets, getTodayInTimezone } from '@/features/daily-diary/dailyDiaryCalendar';

jest.mock('@/features/appointments/accountAgenda', () => ({ useAccountAgenda: () => ({ confirmed: [], names: new Map() }) }));
const mockPush = jest.fn();
const mockVersionQueries = jest.fn((_options?: unknown) => [] as any[]);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }), useFocusEffect: () => {} }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
jest.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }), useQueries: (options: unknown) => mockVersionQueries(options) }));
jest.mock('@/features/daily-diary/useChartIntro', () => ({ useChartIntro: () => 1 }));
jest.mock('@/features/daily-diary/monthlyPlannerQueries', () => ({ useMonthlyPlannerMonth: jest.fn(() => ({ data: undefined, isPending: false, isError: false, refetch: jest.fn() })) }));
jest.mock('@/features/daily-diary/dailyDiaryQueries', () => ({
  dailyDiaryQueryKeys: { all: ['diary'] }, useDiaryMonthSchedule: jest.fn(), useSevenDayWeight: jest.fn(), useSevenDayEnergy: jest.fn(),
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
    (useSevenDayEnergy as jest.Mock).mockReturnValue({ ...empty(), data: { todayIntakeKcal: null, todayIntakePartial: false, todayIntakeState: 'NOT_LOGGED', days: [] } });
    mockVersionQueries.mockReturnValue([]);
    (useMonthlyPlannerMonth as jest.Mock).mockReturnValue({ data: undefined, isPending: false, isError: false, refetch: jest.fn() });
  });
  afterEach(() => { if (tree) act(() => tree.unmount()); });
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
    expect(tree.root.findByProps({ testID: 'home-weight-value' }).props.children[0]).toBe('—');
    expect(tree.root.findByProps({ testID: 'home-calorie-in-value' }).props.children[0]).toBe('—');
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
    expect(text(tree)).toContain('Cá hấp (1 đĩa nhỏ)');
    expect(text(tree)).toContain('Có cá: kiểm tra dị ứng cá');
    expect(text(tree)).toContain('Dinh dưỡng chưa xác minh');
    expect(text(tree)).toContain('Chưa đặt giờ');
    expect(text(tree)).not.toContain('0 kcal');
    expect(text(tree)).not.toContain('12:00');
  });

  it('does not hide an existing scheduled workout when the backend replaces meals only', () => {
    const today = getTodayInTimezone('Asia/Ho_Chi_Minh');
    const occurrence = { occurrenceId: 'kept-workout', status: 'SCHEDULED', plannedStartAt: `${today}T01:00:00Z`, plannedEndAt: `${today}T02:00:00Z`, timezone: 'Asia/Ho_Chi_Minh', planSummary: null, sessionSummary: { name: 'Existing workout' } };
    (useDiaryMonthSchedule as jest.Mock).mockReturnValue({ ...empty(), data: [occurrence] });
    (useMonthlyPlannerMonth as jest.Mock).mockReturnValue({ data: { version: 1, replacesMonth: false, replacedDays: [String(Number(today.slice(-2)))], replacedWorkoutDays: [],
      days: { [String(Number(today.slice(-2)))]: { title: '', workoutTime: '', exercises: [], meals: [{ name: 'Lunch', food: 'Rice', time: '', kcal: '' }] } } }, isPending: false, isError: false, refetch: jest.fn() });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect(tree.root.findByType(HomeScheduleTimeline).props.occurrences).toEqual([occurrence]);
  });
  it('opens charts in place, leaves missing values unknown, and never enters actual logging from the calendar', () => {
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect(text(tree)).toContain('GymStar');
    expect(text(tree)).toContain('Chưa có lịch ăn & tập');
    expect(text(tree)).not.toContain('Nhịp độ của bạn');
    expect(tree.root.findAllByProps({ testID: 'home-monthly-calendar' })).toHaveLength(0);
    act(() => tree.root.findByProps({ testID: 'home-weight-card', accessibilityRole: 'button' }).props.onPress());
    expect(text(tree)).toContain('Chưa ghi nhận');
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
  it('keeps actual kcal partialness explicit inline without manufacturing planned meals', () => {
    (useSevenDayEnergy as jest.Mock).mockReturnValue({ ...empty(), data: { todayIntakeKcal: 450, todayIntakePartial: true, todayIntakeState: 'PARTIAL', days: [{ dateKey: '2026-12-01', intakeKcal: 450, intakePartial: true }] } });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect(tree.root.findByProps({ testID: 'home-energy-card', accessibilityRole: 'button' }).props.accessibilityLabel).toContain('thực tế đã ghi 450 trở lên');
    act(() => tree.root.findByProps({ testID: 'home-energy-card', accessibilityRole: 'button' }).props.onPress());
    expect(text(tree)).toContain('không phải kcal của kế hoạch');
    expect(text(tree)).toContain('Chưa đầy đủ');
    expect(text(tree)).toContain('Chưa có lịch ăn & tập');
  });
  it('conceals cached numbers on a failed read and retries only the requested section', () => {
    const retryWeight = jest.fn(), retrySchedule = jest.fn();
    (useSevenDayWeight as jest.Mock).mockReturnValue({ ...empty(), isError: true, refetch: retryWeight, data: { latestValue: 88.8, points: [] } });
    (useDiaryMonthSchedule as jest.Mock).mockReturnValue({ ...empty(), isError: true, refetch: retrySchedule, data: [] });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect(tree.root.findByProps({ testID: 'home-weight-card', accessibilityRole: 'button' }).props.accessibilityLabel).not.toContain('88,8');
    expect(text(tree)).toContain('Không thể tải lịch dự kiến');
    const retry = tree.root.findAll(n => n.props.accessibilityLabel === 'Thử tải lại biểu đồ' && n.props.accessibilityRole === 'button')[0];
    act(() => retry.props.onPress({ stopPropagation: jest.fn() }));
    expect(retryWeight).toHaveBeenCalledTimes(1);
    expect(retrySchedule).not.toHaveBeenCalled();
  });
  it('renders the same 5 tabs for Trainer without enabling own-Student diary queries, even on a dual-profile account', () => {
    (useAuth as jest.Mock).mockReturnValue({ status: 'AUTHENTICATED', activeCapability: 'TRAINER', user: { id: 'trainer', capabilities: { hasTrainerProfile: true, hasStudentProfile: true } } });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect((useSevenDayWeight as jest.Mock).mock.calls.at(-1)[3]).toBe(false);
    expect((useSevenDayEnergy as jest.Mock).mock.calls.at(-1)[3]).toBe(false);
    expect((useDiaryMonthSchedule as jest.Mock).mock.calls.every(c => c[4] === false)).toBe(true);
    expect(text(tree)).not.toContain('Chưa có hồ sơ học viên');
    expect(text(tree)).toContain('Chưa có lịch tập');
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
    expect(text(tree)).toContain('Plank'); expect(text(tree)).toContain('30 giây');
    expect(tree.root.findAllByProps({ testID: 'home-planned-cancelled' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'home-planned-moved' })).toHaveLength(0);
    expect((mockVersionQueries.mock.calls.at(-1) as any)[0].queries[0].queryKey).toContain('old-version');
    expect(tree.root.findAll(n => typeof n.props.onPress === 'function')).toHaveLength(0);
  });
  it('labels yesterday across year boundaries and inserts the clock before ties and untimed events', () => {
    expect(homeDateLabel('2026-12-31', '2027-01-01')).toBe('Hôm qua · 31/12');
    const times = [420, 720, 930, 1080, 1080, null];
    expect([300, 420, 836, 1080, 1380].map(value => markerIndex(times, value))).toEqual([0, 0, 2, 3, 5]);
    expect(markerIndex([null], 600)).toBe(0);
    expect(markerIndex([300], 600)).toBe(1);
    expect(markerIndex([], 600)).toBe(0);
  });
  it('shows meals and exercises from Cá nhân hóa in one chronological agenda without counting planned calories as intake', () => {
    const today = getTodayInTimezone('Asia/Ho_Chi_Minh');
    (useMonthlyPlannerMonth as jest.Mock).mockReturnValue({ ...empty(), data: { month: today.slice(0, 7), version: 1, replacesMonth: false,
      days: { [Number(today.slice(-2))]: { title: '', workoutTime: '', exercises: [
        { id: '', itemId: 'plank', name: 'Plank tự nhập', source: 'CUSTOM', time: '08:00', sets: '', kind: 'seconds', count: '45', load: '' },
      ], meals: [{ name: 'Bữa phụ', food: 'Chuối và sữa', time: '07:00', kcal: '250.5', itemId: 'snack' }] } } } });
    act(() => { tree = renderer.create(<StudentDailyDiaryHome />); });
    expect(tree.root.findAllByType(HomeScheduleTimeline)).toHaveLength(1);
    const json = text(tree);
    expect(json.indexOf('Chuối và sữa')).toBeLessThan(json.indexOf('Plank tự nhập'));
    expect(json).toContain('250,5'); expect(json).toContain('kcal dự kiến');
    expect(tree.root.findByProps({ testID: 'home-calorie-in-value' }).props.children[0]).toBe('—');
    expect(mockPush).not.toHaveBeenCalled();
  });
  it('merges planned activities and versioned workouts by time and shows the current-time track only for today', () => {
    const occurrence = { occurrenceId: 'workout', status: 'SCHEDULED', plannedStartAt: '2026-12-05T01:00:00Z', timezone: 'Asia/Ho_Chi_Minh', planSummary: null, sessionSummary: { name: 'Buổi tập đã lên lịch' } };
    const plannedDay = { title: '', workoutTime: '', exercises: [], meals: [{ name: 'Bữa trưa', food: 'Cơm gà', time: '12:00', kcal: '' }] };
    act(() => { tree = renderer.create(<HomeScheduleTimeline plannedDay={plannedDay} occurrences={[occurrence] as any} actor="student" enabled date="2026-12-05" timezone="Asia/Ho_Chi_Minh" now={new Date('2026-12-05T03:00:00Z')} loading={false} error={false} onRetry={jest.fn()} />); });
    expect(text(tree).indexOf('Buổi tập đã lên lịch')).toBeLessThan(text(tree).indexOf('Cơm gà'));
    expect(text(tree).indexOf('Hiện tại')).toBeGreaterThan(text(tree).indexOf('Buổi tập đã lên lịch'));
    expect(text(tree).indexOf('Hiện tại')).toBeLessThan(text(tree).indexOf('Cơm gà'));
    expect(tree.root.findByProps({ testID: 'home-time-track' })).toBeTruthy();
    expect(text(tree)).toContain('không phải trạng thái hoàn thành');
    act(() => tree.update(<HomeScheduleTimeline plannedDay={plannedDay} occurrences={[occurrence] as any} actor="student" enabled date="2026-12-06" timezone="Asia/Ho_Chi_Minh" now={new Date('2026-12-05T03:00:00Z')} loading={false} error={false} onRetry={jest.fn()} />));
    expect(tree.root.findAll(node => typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.startsWith('Giờ hiện tại'))).toHaveLength(0);
  });
});
