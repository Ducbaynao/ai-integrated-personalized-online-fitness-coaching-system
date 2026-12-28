import { AppearanceContext } from '@/design-system/appearance';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import AppHomeRoute from '@/app/(app)/(tabs)/index';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryMonthSchedule, useSevenDayWeight } from '@/features/daily-diary/dailyDiaryQueries';
import { useMonthlyPlannerMonth } from '@/features/daily-diary/monthlyPlannerQueries';

jest.mock('@/features/workout-execution/workoutExecutionQueries',()=>({
  useCurrentWorkoutExecution:jest.fn(()=>({isError:false,isPending:false})),workoutExecutionQueryKeys:{current:()=>['current']},
}));
jest.mock('@/features/appointments/accountAgenda', () => ({ useAccountAgenda: () => ({ confirmed: [], names: new Map() }) }));
const mockPush = jest.fn();
const mockVersionQueries = jest.fn((_options?: unknown) => [] as any[]);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }), useFocusEffect: () => {} }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
jest.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ isPending: false, isError: false, refetch: jest.fn() }),
  useMutation: () => ({ isPending: false, mutate: jest.fn() }),
  useQueryClient: () => ({ invalidateQueries: jest.fn() }), useQueries: (options: unknown) => mockVersionQueries(options) }));
jest.mock('@/features/daily-diary/useChartIntro', () => ({ useChartIntro: () => 1 }));
jest.mock('@/features/daily-diary/monthlyPlannerQueries', () => ({ useMonthlyPlannerMonth: jest.fn(() => ({ data: undefined, isPending: false, isError: false, refetch: jest.fn() })) }));
jest.mock('@/features/daily-diary/dailyDiaryQueries', () => ({
  dailyDiaryQueryKeys: { all: ['diary'] }, useDiaryMonthSchedule: jest.fn(), useSevenDayWeight: jest.fn(),
}));
const empty = () => ({ isPending: false, isError: false, refetch: jest.fn(), data: undefined });
const text = (tree: renderer.ReactTestRenderer) => JSON.stringify(tree.toJSON());

describe('Mounted GymStar home route', () => {
  let tree: renderer.ReactTestRenderer;
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({ status: 'AUTHENTICATED', activeCapability: 'STUDENT', user: { id: 'student', timezone: 'Asia/Ho_Chi_Minh', capabilities: { hasStudentProfile: true } } });
    (useDiaryMonthSchedule as jest.Mock).mockReturnValue({ ...empty(), data: [] });
    (useSevenDayWeight as jest.Mock).mockReturnValue({ ...empty(), data: { latestValue: null, latestUnitSymbol: 'kg', latestObservedDate: null, deltaValue: null, points: [] } });
    mockVersionQueries.mockReturnValue([]);
    (useMonthlyPlannerMonth as jest.Mock).mockReturnValue({ data: undefined, isPending: false, isError: false, refetch: jest.fn() });
  });
  it.each(['STUDENT','TRAINER'])('applies Midnight Purple on the %s dashboard', capability => {
    (useAuth as jest.Mock).mockReturnValue({
      status:'AUTHENTICATED',activeCapability:capability,
      user:{id:'dual',timezone:'Asia/Ho_Chi_Minh',capabilities:{hasStudentProfile:true,hasTrainerProfile:true,canCoach:true}},
    });
    act(()=>{tree=renderer.create(<AppearanceContext.Provider value={{mode:'dark',dark:true,choose:jest.fn(),error:false}}>
      <AppHomeRoute/>
    </AppearanceContext.Provider>)});
    expect(text(tree)).toContain('#0E0F19');
    expect(text(tree)).toContain('#191B2A');
    expect(text(tree)).toContain('#271957');
  });
  afterEach(() => { if (tree) act(() => tree.unmount()); });
  const management = () => tree.root.findAllByProps({ accessibilityLabel: 'Học viên của tôi' })
    .filter(node => typeof node.props.onPress === 'function');
  const dateLabel = () => tree.root.findByProps({ testID: 'home-date-picker' }).props.accessibilityLabel;

  it.each(['STUDENT', 'TRAINER'])('resets personal state and routes both profiles to the inbox in %s', capability => {
    act(() => { tree = renderer.create(<AppHomeRoute />); });
    expect(management()).toHaveLength(0);
    act(() => tree.root.findByProps({ testID: 'home-notifications' }).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/notifications');
    const today = dateLabel();
    act(() => tree.root.findByProps({ testID: 'home-prev-day' }).props.onPress());
    expect(dateLabel()).not.toBe(today);
    const dual = (canCoach: boolean) => ({
      status: 'AUTHENTICATED', activeCapability: capability,
      user: { id: 'dual', timezone: 'Asia/Ho_Chi_Minh', capabilities: { hasStudentProfile: true, hasTrainerProfile: true, canCoach } },
    });
    (useAuth as jest.Mock).mockReturnValue(dual(true));
    act(() => tree.update(<AppHomeRoute />));
    if(capability==='STUDENT')expect(dateLabel()).toBe(today);
    else expect(tree.root.findAllByProps({testID:'home-date-picker'})).toHaveLength(0);
    expect((useDiaryMonthSchedule as jest.Mock).mock.calls.some(args=>args[0]==='dual' && args[4])).toBe(capability==='STUDENT');
    expect(management()).toHaveLength(0);
    act(() => tree.root.findByProps({ testID: 'home-notifications' }).props.onPress());
    expect(mockPush).toHaveBeenCalledTimes(2);
    expect(mockPush).toHaveBeenLastCalledWith('/notifications');
    (useAuth as jest.Mock).mockReturnValue(dual(false));
    act(() => tree.update(<AppHomeRoute />));
    expect(management()).toHaveLength(0);
    expect(text(tree)).not.toContain('Học viên của tôi');
  });
});
