import { Text } from 'react-native';
import { DatePickerModal } from '@/components/ui/DatePickerModal';
import { ScheduleTime } from '@/features/workout-schedule-proposals/ScheduleTime';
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
jest.mock('expo-router', () => ({
  useFocusEffect: (effect:()=>()=>void) => jest.requireActual('react').useEffect(effect,[effect]),
  useRouter: () => ({ replace: mockReplace, back: jest.fn() }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/coaching/coachingQueries', () => ({ useRelationshipDetail: jest.fn(), useSharingSummary: jest.fn() }));
jest.mock('@/features/workout-plan/workoutPlanQueries', () => ({
  useWorkoutPlans: jest.fn(() => ({data:{pages:[{items:[]}]}})), useCurrentWorkoutPlan: jest.fn(), useWorkoutPlanVersion: jest.fn(),
  workoutPlanQueryKeys: { student: (id: string) => ['workout-plans', 'student', id] },
}));
jest.mock('@/services/workoutScheduleProposalApi', () => ({ workoutScheduleProposalApi: { detail: jest.fn(), revise: jest.fn(), fromTemplate: jest.fn(), create: jest.fn() } }));
jest.mock('@/services/appointmentApi', () => ({ appointmentApi: { appointments: jest.fn() } }));

const plan = { id: 'plan-1', studentId: 'student-1', name: 'Sức mạnh', status: 'ACTIVE', aggregateVersion: 7,
  currentVersionId: 'version-1', currentVersionLockedAt: '2026-10-01T00:00:00Z' };
const version = { id: 'version-1', versionNumber: 2, current: true, lockedAt: '2026-10-01T00:00:00Z', effectiveUntil: null };
const session = { id: 'session-1', name: 'Upper body', weekNumber: 1, dayNumber: 1, sequenceNumber: 1,
  focus: 'Strength', supervisionRequirement: 'SELF_ALLOWED' };

function setup(level = 'CONTRIBUTE', requirement = 'SELF_ALLOWED') {
  (useAuth as jest.Mock).mockReturnValue({ user: { id: 'trainer-1' }, activeCapability: 'TRAINER' });
  (useRelationshipDetail as jest.Mock).mockReturnValue({ data: { relationship: { id:'relationship-1',studentId: 'student-1', trainerId: 'trainer-1', status: 'ACTIVE', counterparty: { displayName: 'An' } }, currentPeriod: { id: 'period-1', relationshipId:'relationship-1', trainerId:'trainer-1',mode:'HUMAN_COACH' } }, isPending: false, isError: false, refetch: jest.fn() });
  (appointmentApi.appointments as jest.Mock).mockResolvedValue({ page: 0, size: 20, totalItems: 0, items: [] });
  (useSharingSummary as jest.Mock).mockReturnValue({ data: { relationshipId:'relationship-1',relationshipStatus:'ACTIVE',items: [{ dataScope: 'WORKOUT_PLAN', state: 'ALLOWED', accessLevel: level }] }, isPending: false, isError: false, refetch: jest.fn() });
  for (const hook of [useRelationshipDetail,useSharingSummary]) {
    const result=(hook as jest.Mock)();
    result.refetch.mockResolvedValue(result);
  }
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

  function openRevision() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    clients.push(client);
    const date = moment.utc().add(2,'weeks').startOf('isoWeek').format('YYYY-MM-DD');
    const item = { clientItemId: 'row-1', planSessionId: session.id, weekNumber: 1, dayNumber: 1,
      sequenceNumber: 1, localStart: date + 'T09:15', localEnd: date + 'T10:05',
      startUtcOffset: '+07:00', endUtcOffset: '+07:00', sourceSessionName: session.name };
    const original = {
      proposalId: 'old', coachingPeriodId:'period-1', status: 'PENDING', proposalVersion: 4, planId: plan.id, sourcePlanVersionId: version.id,
      sourcePlanVersionNumber: 2, observedPlanAggregateVersion: 7, trainerId: 'trainer-1', studentId: 'student-1',
      timezone: 'Asia/Ho_Chi_Minh', items: [item],
    };
    client.setQueryData(['edit-proposal','trainer-1','student-1','relationship-1','old'], original);
    (workoutScheduleProposalApi.detail as jest.Mock).mockResolvedValue(original);
    (workoutScheduleProposalApi.revise as jest.Mock).mockResolvedValue({proposal: {proposalId: 'updated'}});
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {tree = renderer.create(<QueryClientProvider client={client}>
      <LibraryProposal date={moment.utc(date).add(1, 'month').format('YYYY-MM-DD')} revisionId="old" relationshipId="relationship-1" />
    </QueryClientProvider>);});
    return {tree, original, item, date};
  }

  function hiddenHistory(status = 404, errorCode = 'WORKOUT_PLAN_NOT_FOUND', state = 'NOT_CONFIGURED') {
    (useSharingSummary as jest.Mock)().data.items.push({dataScope:'WORKOUT_PLAN_HISTORY', state});
    (useWorkoutPlanVersion as jest.Mock).mockReturnValue({
      isPending: false, isError: true,
      error: new ApiError(status,'hidden',{errorCode, message:'hidden', timestamp:'',requestId:'',fieldErrors:[]}),
      data: {version, sessions:[{...session, prescriptions:[{id:'private',exercise:{exerciseName:'Private exercise'}}]}]},
    });
  }

  it('revises the exact pending schedule without reading cached exercises when plan history is private', async () => {
    hiddenHistory();
    const {tree, date} = openRevision();
    await press(tree,'edit-session-row-1');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Private exercise');
    const next = moment.utc(date).add(1,'day').format('YYYY-MM-DD');
    renderer.act(()=>tree.root.findByType(DateInputField).props.onChange(next));
    await press(tree,'save-session');
    expect(JSON.stringify(tree.toJSON())).toContain('Chi tiết bài tập chưa được chia sẻ.');
    expect(workoutScheduleProposalApi.revise).not.toHaveBeenCalled();
    await press(tree,'library-proposal-submit');
    expect(workoutScheduleProposalApi.detail).toHaveBeenCalledWith('old');
    expect(workoutScheduleProposalApi.revise).toHaveBeenCalledTimes(1);
    expect(workoutScheduleProposalApi.revise).toHaveBeenCalledWith('student-1','old',4,
      expect.objectContaining({planId:plan.id,sourcePlanVersionId:version.id,expectedPlanAggregateVersion:7,
        items:[expect.objectContaining({localStart:expect.stringContaining(next),clientItemId:'row-1',planSessionId:session.id})]}));
    renderer.act(()=>tree.unmount());
  });

  it.each([{supersededByProposalId:'updated'}, {proposalVersion:5}, {studentId:'other'},
    {coachingPeriodId:'expired'}, {sourcePlanVersionId:'another'}, {status:'ACCEPTED'}])(
    'blocks a revision if the server changes the pending schedule before write %p', async change => {
      hiddenHistory();
      const {tree, original} = openRevision();
      (workoutScheduleProposalApi.detail as jest.Mock).mockResolvedValueOnce({...original,...change});
      await press(tree,'library-proposal-submit');
      expect(workoutScheduleProposalApi.detail).toHaveBeenCalledWith('old');
      expect(workoutScheduleProposalApi.revise).not.toHaveBeenCalled();
      renderer.act(()=>tree.unmount());
    });

  it('replays the same revision after losing the response without re-reading a superseded proposal', async () => {
    hiddenHistory();
    const {tree} = openRevision();
    const revise = workoutScheduleProposalApi.revise as jest.Mock;
    revise.mockRejectedValueOnce(new ApiError(0,'offline'));
    await press(tree,'library-proposal-submit');
    await press(tree,'library-proposal-submit');
    expect(revise).toHaveBeenCalledTimes(2);
    expect(revise.mock.calls[1]).toEqual(revise.mock.calls[0]);
    expect(workoutScheduleProposalApi.detail).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledTimes(1);
    renderer.act(()=>tree.unmount());
  });

  it('refetches without resubmitting if the locked source changed at write time', async () => {
    hiddenHistory();
    const {tree} = openRevision();
    (workoutScheduleProposalApi.revise as jest.Mock).mockRejectedValueOnce(new ApiError(409,'conflict'));
    await press(tree,'library-proposal-submit');
    expect(workoutScheduleProposalApi.detail).toHaveBeenCalledTimes(2);
    expect(workoutScheduleProposalApi.revise).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
    renderer.act(()=>tree.unmount());
  });

  it('never treats a missing proposal itself as private exercise history', async () => {
    hiddenHistory();
    const {tree} = openRevision();
    (workoutScheduleProposalApi.detail as jest.Mock).mockRejectedValueOnce(new ApiError(404,'hidden'));
    await press(tree,'library-proposal-submit');
    expect(workoutScheduleProposalApi.revise).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).not.toContain(session.name);
    renderer.act(()=>tree.unmount());
  });

  it.each([{lockedAt:null},{effectiveUntil:'2026-01-01'}, {id:'other'}])(
    'keeps the locked-source check when a version is returned %p', change => {
      (useWorkoutPlanVersion as jest.Mock).mockReturnValue({data:{version:{...version,...change},sessions:[session]}});
      const {tree} = openRevision();
      expect(tree.root.findAllByProps({testID:'library-proposal-submit'})).toHaveLength(0);
      renderer.act(()=>tree.unmount());
    });

  it.each([[403,'WORKOUT_PLAN_NOT_FOUND','DENIED'],[404,'WORKOUT_PLAN_VERSION_NOT_FOUND','DENIED'],
    [404,'WORKOUT_PLAN_NOT_FOUND','ALLOWED'],[500,'WORKOUT_PLAN_NOT_FOUND','REVOKED']] as const)(
    'does not ignore a source error %s %s %s', (status,code,state) => {
      hiddenHistory(status,code,state);
      const {tree} = openRevision();
      expect(JSON.stringify(tree.toJSON())).toContain('Không thể chỉnh sửa');
      expect(tree.root.findAllByProps({testID:'library-proposal-submit'})).toHaveLength(0);
      renderer.act(()=>tree.unmount());
    });

  it('edits the locked session in place, previews before sending and replaces the editor', async () => {
    const {tree, date, item} = openRevision();
    await press(tree,'edit-session-row-1');
    expect(tree.root.findByType(DateInputField).props.minDate).toBeUndefined();
    expect(JSON.stringify(tree.toJSON())).toContain('10:05');
    await press(tree,'gymstar-sheet-close');
    expect(workoutScheduleProposalApi.revise).not.toHaveBeenCalled();
    await press(tree,'library-proposal-submit');
    expect(workoutScheduleProposalApi.revise).toHaveBeenCalledWith('student-1', 'old', 4,
      expect.objectContaining({weekAnchorDate: date, expectedPlanAggregateVersion: 7,
        items: [expect.objectContaining({clientItemId: 'row-1', localEnd: item.localEnd})]}));
    expect(mockReplace).toHaveBeenCalledWith('/coaching/relationship-1/schedule-proposals/updated');
    renderer.act(() => tree.unmount());
  });

  describe('LibraryProposal · Ngày bắt đầu',()=>{
    const today='2026-12-19', tomorrow='2026-12-20';
    const api=workoutScheduleProposalApi.fromTemplate as jest.Mock;
    const day=(workoutTime:string)=>({workoutTime,exercises:[{id:'bird',name:'Bird-dog'}]});
    const template={id:'basic',version:2,name:'Tăng cơ',days:{1:day('18:00'),3:day('17:00'),5:day('19:00')}};
    const key=['proposal-library','trainer-1','TRAINER','relationship-1'];
    let tree:renderer.ReactTestRenderer;
    const tap=(id:string)=>press(tree,id);
    const option=(id:string)=>tree.root.findByProps({testID:'proposal-start-'+id}).props;
    const text=()=>tree.root.findAllByType(Text).map(n=>React.Children.toArray(n.props.children).join('')).join(' ');
    const custom=async (date:string)=>{
      await tap('proposal-start-custom');
      renderer.act(()=>tree.root.findByType(DatePickerModal).props.onConfirm(date));
    };
    function mount(date?:string, extra:unknown[]=[]){
      const client=new QueryClient({defaultOptions:{queries:{staleTime:Infinity}}});
      clients.push(client);
      client.setQueryData(key,[template,...extra]);
      renderer.act(()=>{tree=renderer.create(<QueryClientProvider client={client}>
        <LibraryProposal date={date} relationshipId="relationship-1"/>
      </QueryClientProvider>);});
      return client;
    }
    beforeEach(()=>{
      jest.useFakeTimers({now:Date.parse(today+'T17:59:00+07:00')});
      api.mockResolvedValue({proposal:{proposalId:'sent'}});
    });
    afterEach(()=>{renderer.act(()=>tree.unmount());jest.useRealTimers();});
    it.each([undefined,'2026-12-18','19/12/2026','2026-02-30'])('defaults %s to tomorrow and sends without extra steps',async date=>{
      mount(date);
      await tap('template-basic');
      expect(option('tomorrow').accessibilityState.selected).toBe(true);
      expect(text()).toContain('20/12/2026 – 24/12/2026');
      expect(api).not.toHaveBeenCalled();
      await tap('library-proposal-submit');
      expect(api).toHaveBeenCalledTimes(1);
      expect(api).toHaveBeenCalledWith('student-1',{
        templateId:'basic',templateVersion:2,timezone:'Asia/Ho_Chi_Minh',commandKey:expect.any(String),
        slots:['20T18','22T17','24T19'].map((s,i)=>expect.objectContaining({day:String(1+i*2),localStart:'2026-12-'+s+':00'})),
      });
    });
    it('applies today and tomorrow from either control and keeps current rows across New Year',async()=>{
      mount('2026-12-23');
      await tap('template-basic');
      expect(option('custom').accessibilityState.selected).toBe(true);
      await custom(tomorrow);
      expect(option('tomorrow').accessibilityState.selected).toBe(true);
      await custom(today);
      expect(option('today').accessibilityState.selected).toBe(true);
      await tap('proposal-start-tomorrow');
      await tap('proposal-start-today');
      await tap('proposal-day-2026-12-21');
      await tap('edit-session-3');
      renderer.act(()=>tree.root.findAllByType(ScheduleTime)[0].props.onChangeText('23:30'));
      renderer.act(()=>tree.root.findByType(DateInputField).props.onChange('2026-12-22'));
      await tap('save-session');
      await tap('edit-session-3');
      await tap('gymstar-sheet-close');
      await custom('2026-12-30');
      await tap('proposal-list');
      expect(text()).toContain('02/01/2027');
      await tap('proposal-start-today');
      await custom('2026-12-30');
      expect(api).not.toHaveBeenCalled();
      await tap('library-proposal-submit');
      expect(api.mock.calls[0][1].slots).toEqual([
        expect.objectContaining({day:'1',localStart:'2026-12-30T18:00'}),
        expect.objectContaining({day:'3',localStart:'2027-01-02T23:30',localEnd:'2027-01-03T00:30'}),
        expect.objectContaining({day:'5',localStart:'2027-01-03T19:00'}),
      ]);
    });
    it.each([0,1])('recomputes at selection when the first session has begun for %i minutes',async offset=>{
      mount(today);
      jest.setSystemTime(Date.parse(today+'T18:00:00+07:00')+offset*60000);
      await tap('template-basic');
      expect(option('tomorrow').accessibilityState.selected).toBe(true);
      expect(option('today').disabled).toBe(true);
      expect(text()).toContain('Đã qua giờ tập');
      expect(tree.root.findAllByType(DateInputField)).toHaveLength(0);
      await tap('proposal-start-custom');
      expect(tree.root.findByType(DatePickerModal).props.minDate).toBe(tomorrow);
      renderer.act(()=>tree.root.findByType(DatePickerModal).props.onCancel());
      await tap('library-proposal-submit');
      expect(api.mock.calls[0][1].slots[0].localStart).toBe(tomorrow+'T18:00');
    });
    it.each(['minute','submit','refetch'])('preserves the draft at expiry during %s until explicitly moved and sent',async when=>{
      mount(today);
      await tap('template-basic');
      expect(option('today').accessibilityState.selected).toBe(true);
      const elapse=()=>jest.setSystemTime(Date.parse(today+'T18:00:00+07:00'));
      if (when==='minute') renderer.act(()=>{jest.advanceTimersByTime(60000);});
      else if (when==='refetch') {
        const auth=(useSharingSummary as jest.Mock)();
        auth.refetch.mockImplementationOnce(async()=>{elapse();return auth;});
      } else elapse();
      await tap('library-proposal-submit');
      expect(text()).toContain('19/12/2026 – 23/12/2026');
      expect(text()).not.toContain('Chọn giờ bắt đầu trong tương lai');
      expect(tree.root.findAllByType(DateInputField)).toHaveLength(0);
      await tap('proposal-shift-tomorrow');
      expect(option('tomorrow').accessibilityState.selected).toBe(true);
      expect(api).not.toHaveBeenCalled();
      await tap('library-proposal-submit');
      expect(api).toHaveBeenCalledTimes(1);
      expect(api.mock.calls[0][1].slots.map((s:{localStart:string})=>s.localStart))
        .toEqual(['2026-12-20T18:00','2026-12-22T17:00','2026-12-24T19:00']);
    });
    it('replays the original command after expiry when the response was lost',async()=>{
      mount(today);
      await tap('template-basic');
      api.mockRejectedValueOnce(new ApiError(0,'offline'));
      await tap('library-proposal-submit');
      renderer.act(()=>{jest.advanceTimersByTime(60000);});
      expect(tree.root.findAllByProps({testID:'proposal-shift-tomorrow'})).toHaveLength(0);
      await tap('library-proposal-submit');
      expect(api.mock.calls[1]).toEqual(api.mock.calls[0]);
    });
    it('uses a separate first week for each template before opening the selected schedule',async()=>{
      mount(today,[{...template,id:'early',days:{...template.days,1:day('07:00')}}]);
      const firstDay=(id:string)=>tree.root.findByProps({testID:'template-'+id})
        .findAllByType(Text).find(el=>el.props.accessibilityLabel)?.props.accessibilityLabel;
      expect(firstDay('basic')).toBe('T7, có buổi tập');
      expect(firstDay('early')).toBe('CN, có buổi tập');
      await tap('template-early');
      expect(option('tomorrow').accessibilityState.selected).toBe(true);
      expect(text()).toContain('20/12/2026 – 24/12/2026');
      expect(api).not.toHaveBeenCalled();
    });
    it('moves both same-day sessions when only the second source row has elapsed',async()=>{
      mount(today);
      await tap('template-basic');
      await tap('proposal-day-2026-12-21');
      await tap('edit-session-3');
      renderer.act(()=>tree.root.findByType(DateInputField).props.onChange(today));
      await tap('save-session');
      expect(text()).toContain('Đã qua giờ tập');
      expect(option('today').disabled).toBe(true);
      await tap('proposal-shift-tomorrow');
      expect(api).not.toHaveBeenCalled();
      await tap('library-proposal-submit');
      expect(api.mock.calls[0][1].slots).toMatchObject([
        {day:'1',localStart:tomorrow+'T18:00'}, {day:'3',localStart:tomorrow+'T17:00'},
        {day:'5',localStart:'2026-12-24T19:00'},
      ]);
    });
    it('reports the 90-day limit immediately if the quick move cannot produce a valid schedule',async()=>{
      mount(today,[{...template,id:'long',days:{1:day('18:00'),91:day('16:00')}}]);
      await tap('template-long');
      renderer.act(()=>{jest.advanceTimersByTime(60000);});
      await tap('proposal-shift-tomorrow');
      expect(text()).toContain('90 ngày tới');
      expect(tree.root.findAllByType(DateInputField)).toHaveLength(0);
      expect(api).not.toHaveBeenCalled();
    });
    it('keeps the source origin separate from an earlier edit and a trailing rest day for one dated workout',async()=>{
      mount('2026-12-23',[{...template,id:'single',templateKind:'DATED_RANGE',startDate:'2026-12-01',
        endExclusive:'2026-12-08',days:{'2026-12-02':day('07:00')}}]);
      await tap('template-single');
      expect(tree.root.findAllByProps({testID:'proposal-grid'})).toHaveLength(0);
      await tap('edit-session-2026-12-02');
      renderer.act(()=>tree.root.findByType(DateInputField).props.onChange('2026-12-22'));
      await tap('save-session');
      await custom('2027-01-02');
      expect(text()).toContain('01–08/01/2027');
      expect(option('today').disabled).toBe(true);
      await tap('library-proposal-submit');
      expect(api.mock.calls[0][1]).toMatchObject({rangeOrigin:'2027-01-02',startDate:'2027-01-01',endExclusive:'2027-01-09',
        slots:[{day:'2026-12-02',localStart:'2027-01-01T07:00'}]});
    });
    it('blocks a changed template version without recreating the draft',async()=>{
      const client=mount(today);
      await tap('template-basic');
      client.setQueryData(key,[{...template,version:3}]);
      await tap('library-proposal-submit');
      expect(text()).toContain('Nguồn đã thay đổi');
      expect(api).not.toHaveBeenCalled();
    });
    it('respects a resting first day and preserves both DATED_RANGE edges after extending the last workout',async()=>{
      mount(today,[{...template,id:'dated',templateKind:'DATED_RANGE',startDate:'2026-12-01',endExclusive:'2026-12-08',
        days:{'2026-12-02':day('07:00'),'2026-12-05':day('12:00')}}]);
      await tap('template-dated');
      expect(option('today').accessibilityState.selected).toBe(true);
      expect(text()).toContain('19–25/12/2026');
      await tap('edit-session-2026-12-02');
      renderer.act(()=>tree.root.findByType(DateInputField).props.onChange('2026-12-27'));
      await tap('save-session');
      await custom('2026-12-30');
      await tap('library-proposal-submit');
      expect(api.mock.calls[0][1]).toMatchObject({rangeOrigin:'2026-12-30',startDate:'2026-12-30',endExclusive:'2027-01-08',
        slots:[{day:'2026-12-02',localStart:'2027-01-07T07:00'},{day:'2026-12-05',localStart:'2027-01-03T12:00'}]});
    });
  });

  describe('F44 · dated library proposal', () => {
    let tree: renderer.ReactTestRenderer;
    const fields = () => tree.root.findAllByType(DateInputField);
    const picker=()=>tree.root.findByType(DatePickerModal);
    const chooseDate=(date:string)=>{
      tap('proposal-start-custom');
      renderer.act(()=>picker().props.onConfirm(date));
    };
    const tap=(testID:string)=>renderer.act(()=>tree.root.findByProps({testID}).props.onPress());
    const open=(i:number)=>{
      const testID='edit-session-2026-12-'+(i?'19':'10');
      if(!tree.root.findAllByProps({testID}).length) tap('proposal-day-2027-01-'+(i?'16':'07'));
      tap(testID);
    };
    const changeDate = (i:number,iso:string)=>{
      if(!fields().length) open(i);
      renderer.act(()=>fields()[0].props.onChange(iso));
      tap('save-session');
    };
    const remove=(i:number)=>{
      open(i);
      tap('drop-session');
      expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
      tap('confirm-drop');
    };
    const summary = () => tree.root.findAllByType(Text).map(n => React.Children.toArray(n.props.children).join('')).join(' ');
    const submit = () => press(tree, 'library-proposal-submit');
    beforeEach(async () => {
      jest.useFakeTimers({now:Date.parse('2026-12-18T00:00:00Z')});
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
    afterEach(() => { renderer.act(() => tree.unmount()); jest.useRealTimers(); jest.restoreAllMocks(); });

    it('recomputes the earliest day across New Year without moving source slots on preview or edit', async () => {
      expect(summary()).toContain('9 ngày trống');
      changeDate(0, '2027-01-17');
      expect(summary()).toContain('29/12/2026 – 17/01/2027');
      expect(summary()).toContain('18 ngày trống');
      expect(summary()).toContain('Bird-dog');
      expect(tree.root.findByProps({testID:'proposal-day-2027-01-17'}).props.accessibilityState.selected).toBe(true);
      expect(summary()).toContain('Buổi đầu vào 16/01');
      open(1);
      expect(fields()[0].props.value).toBe('2027-01-16');
      tap('gymstar-sheet-close');
      expect(summary()).toContain('Chống đẩy quỳ gối');
      expect(summary()).not.toContain('Bird-dog');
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
      remove(1);
      expect(summary()).toContain('19 ngày trống');
      changeDate(0, '2026-12-29');
      await submit();
      expect(summary()).not.toContain('ngày trống');
      expect(workoutScheduleProposalApi.fromTemplate).toHaveBeenCalledTimes(1);
    });
    it('bounds each picker to the selected start', async () => {
      expect(fields()).toHaveLength(0);
      open(1);
      expect(fields()[0].props.minDate).toBe('2026-12-29');
      tap('gymstar-sheet-close');
      open(0);
      expect(fields()[0].props.minDate).toBe('2026-12-29');
      renderer.act(() => { fields()[0].findByProps({accessibilityLabel: 'Ngày tập'}).props.onPress(); });
      await press(tree, 'date-picker-prev-month');
      expect(tree.root.findByProps({testID: 'date-picker-day-2026-12-28'}).props.disabled).toBe(true);
      expect(tree.root.findByProps({testID: 'date-picker-day-2026-12-29'}).props.disabled).toBe(false);
      await press(tree, 'date-picker-day-2026-12-29');
      await press(tree, 'date-picker-confirm-button');
      expect(fields()[0].props.value).toBe('2026-12-29');
    });
    it.each([1, 2])('rejects a stale date before start with %i sessions and allows correction', async count => {
      if (count === 1) remove(1);
      changeDate(count - 1, '2026-12-28');
      await submit();
      expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
      expect(fields()[0].props.error).toContain('29/12/2026');
      expect(fields()[0].props.value).toBe('2026-12-28');
      changeDate(count - 1, '2026-12-29');
      expect(fields()).toHaveLength(0);
      expect(summary()).not.toContain('Chọn ngày tập từ');
      await submit();
      expect(workoutScheduleProposalApi.fromTemplate).toHaveBeenCalledTimes(1);
    });
    it('reuses exactly the same intent after a lost reply and creates a new one after editing',async()=>{
      const api=workoutScheduleProposalApi.fromTemplate as jest.Mock;
      api.mockRejectedValueOnce(new ApiError(0,'offline')).mockRejectedValueOnce(new Error('timeout'));
      await submit();
      await submit();
      expect(api.mock.calls[1]).toEqual(api.mock.calls[0]);
      changeDate(0,'2027-01-12');
      await submit();
      expect(api.mock.calls[2][1].commandKey).not.toBe(api.mock.calls[0][1].commandKey);
      expect(api.mock.calls[2][1].slots[0].localStart).toBe('2027-01-12T07:00');
    });
    it('cancels editing, removal and a dirty template change without losing the selection',()=>{
      open(1);
      renderer.act(()=>fields()[0].props.onChange('2027-01-15'));
      tap('drop-session');
      tap('gymstar-sheet-close');
      expect(fields()[0].props.value).toBe('2027-01-15');
      tap('gymstar-sheet-close');
      expect(summary()).toContain('Chống đẩy quỳ gối');
      expect(summary()).toContain('16/01/2027');
      changeDate(1,'2027-01-14');
      renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Đổi giáo án'}).props.onPress());
      tap('gymstar-sheet-close');
      expect(summary()).toContain('14/01/2027');
      expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
    });
    it('shifts the edited schedule by civil days and sends the original keys in original order',async()=>{
      changeDate(0,'2027-01-17');
      tap('proposal-start-custom');
      tap('date-picker-next-month');
      tap('date-picker-day-2027-01-01');
      renderer.act(()=>picker().props.onCancel());
      expect(summary()).toContain('29/12/2026 – 17/01/2027');
      tap('proposal-start-custom');
      tap('date-picker-next-month');
      tap('date-picker-day-2027-01-01');
      tap('date-picker-confirm-button');
      expect(summary()).toContain('01/01/2027 – 20/01/2027');
      expect(tree.root.findByProps({testID:'proposal-day-2027-01-20'}).props.accessibilityState.selected).toBe(true);
      expect(summary()).toContain('Bird-dog');
      expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
      await submit();
      expect((workoutScheduleProposalApi.fromTemplate as jest.Mock).mock.calls[0][1].slots).toEqual([
        expect.objectContaining({day:'2026-12-10',localStart:'2027-01-20T07:00'}),
        expect.objectContaining({day:'2026-12-19',localStart:'2027-01-19T07:00'}),
      ]);
    });
    it('shows both sessions and corrects the offending row when the other week is selected',async()=>{
      changeDate(0,'2027-01-16');
      expect(summary()).toContain('2 buổi');
      expect(summary()).toContain('Bird-dog');
      expect(summary()).toContain('Chống đẩy quỳ gối');
      tap('proposal-list');
      tap('proposal-previous');
      await submit();
      expect(fields()[0].props.value).toBe('2027-01-16');
      expect(summary()).toContain('trùng giờ');
      expect(tree.root.findByProps({testID:'proposal-entry-2026-12-10'}).props.accessibilityState.selected).toBe(true);
      expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
    });
    it('keeps a removed day out of the payload after moving the remaining edited session',async()=>{
      changeDate(0,'2027-01-17');
      remove(1);
      expect(summary()).toContain('Bird-dog');
      expect(tree.root.findAllByProps({testID:'proposal-grid'})).toHaveLength(0);
      chooseDate('2027-01-01');
      tap('proposal-start-tomorrow');
      chooseDate('2027-01-01');
      open(0);
      expect(fields()[0].props.value).toBe('2027-01-20');
      expect(tree.root.findAllByProps({testID:'drop-session'})).toHaveLength(0);
      tap('gymstar-sheet-close');
      await submit();
      expect((workoutScheduleProposalApi.fromTemplate as jest.Mock).mock.calls[0][1].slots).toEqual([
        expect.objectContaining({day:'2026-12-10',localStart:'2027-01-20T07:00'}),
      ]);
    });

    it('keeps a clean draft after cancelling or choosing the same origin',()=>{
      tap('proposal-start-custom');
      renderer.act(()=>picker().props.onCancel());
      chooseDate('2026-12-29');
      renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Đổi giáo án'}).props.onPress());
      expect(tree.root.findAllByProps({testID:'template-hhh'}).length).toBeGreaterThan(0);
      expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
    });

    it('returns to a session outside the first three weeks after a failed send',async()=>{
      changeDate(1,'2027-04-20');
      tap('proposal-previous');
      expect(tree.root.findAllByProps({testID:'proposal-day-2027-04-20'})).toHaveLength(0);
      await submit();
      expect(summary()).toContain('90 ngày tới');
      expect(tree.root.findByProps({testID:'proposal-day-2027-04-20'}).props.accessibilityState.selected).toBe(true);
      expect(fields()[0].props.value).toBe('2027-04-20');
      expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
      changeDate(1,'2027-01-20');
      await submit();
      expect(workoutScheduleProposalApi.fromTemplate).toHaveBeenCalledTimes(1);
    });

    it('still rejects overlapping times', async () => {
      changeDate(0, '2027-01-16');
      await submit();
      expect(summary()).toContain('trùng giờ');
      expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
    });
  });

  it('blocks submission when the coaching grant is revoked after preview', async () => {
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
    expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
    const permissions=(useSharingSummary as jest.Mock)();
    permissions.refetch.mockResolvedValueOnce({data:{...permissions.data,items:[]}});
    await press(tree,'library-proposal-submit');
    expect(permissions.refetch).toHaveBeenCalled();
    expect(workoutScheduleProposalApi.fromTemplate).not.toHaveBeenCalled();
    renderer.act(()=>tree.unmount());
  });

  it('drops one of two same-day sessions and sends only the remaining group without meals',async()=>{
    const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
    clients.push(client);
    client.setQueryData(['proposal-library','trainer-1','TRAINER','relationship-1'],[{
      id:'pair',version:5,name:'Hai buổi',days:{'1':{title:'Chân',workoutTime:'',
        exercises:[{id:'x',name:'A',sessionId:'am'},{id:'y',name:'B',sessionId:'pm'}],
        meals:[{name:'Bữa riêng tư',food:'Khoai'}],
        workoutSessions:[{id:'am',start:'07:00',durationMinutes:45},{id:'pm',start:'17:00',durationMinutes:30}]}}
    }]);
    client.setQueryDefaults(['proposal-library'],{staleTime:Infinity});
    (workoutScheduleProposalApi.fromTemplate as jest.Mock).mockResolvedValue({proposal:{proposalId:'new-id'}});
    const date=moment.utc().add(7,'days').format('YYYY-MM-DD');
    let tree!:renderer.ReactTestRenderer;
    renderer.act(()=>{tree=renderer.create(<QueryClientProvider client={client}>
      <LibraryProposal date={date} relationshipId="relationship-1"/>
    </QueryClientProvider>);});
    expect(JSON.stringify(tree.toJSON())).toContain('Chỉ gửi lịch tập');
    await press(tree,'template-pair');
    await press(tree,'edit-session-1#am');
    await press(tree,'drop-session');
    await press(tree,'confirm-drop');
    expect(tree.root.findAllByProps({testID:'edit-session-1#am'})).toHaveLength(0);
    expect(tree.root.findByProps({testID:'edit-session-1#pm'})).toBeTruthy();
    await press(tree,'library-proposal-submit');
    const body=(workoutScheduleProposalApi.fromTemplate as jest.Mock).mock.calls[0][1];
    expect(body.slots).toEqual([expect.objectContaining({day:'1',sessionId:'pm',localStart:date+'T17:00',localEnd:date+'T17:30'})]);
    expect(JSON.stringify(body)).not.toMatch(/food|meal|Khoai/);
    renderer.act(()=>tree.unmount());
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
