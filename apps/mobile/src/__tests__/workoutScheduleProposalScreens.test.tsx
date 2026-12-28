import { useProposalAcceptance } from '@/features/workout-schedule-proposals/useProposalAcceptance';
import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/types/auth';
import { useAuth } from '@/features/auth/AuthContext';
import { createCommandKey } from '@/services/coachingApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import {
  useAcceptancePreview, useWorkoutScheduleProposalDetail, useWorkoutScheduleProposals,
} from '@/features/workout-schedule-proposals/workoutScheduleProposalQueries';
import { StudentScheduleProposalsScreen } from '@/features/workout-schedule-proposals/StudentScheduleProposalsScreen';
import { StudentScheduleProposalDetailScreen } from '@/features/workout-schedule-proposals/StudentScheduleProposalDetailScreen';
import type { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';

const mockPush = jest.fn();
jest.mock('@/features/workout-schedule-proposals/useProposalAcceptance', () => ({ useProposalAcceptance: jest.fn(() => null) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/coachingApi', () => ({ createCommandKey: jest.fn() }));
jest.mock('@/services/workoutScheduleProposalApi', () => ({ workoutScheduleProposalApi: {
  listMine: jest.fn(), detail: jest.fn(), decide: jest.fn(),
} }));
jest.mock('@/features/workout-schedule-proposals/workoutScheduleProposalQueries', () => {
  const actual = jest.requireActual('@/features/workout-schedule-proposals/workoutScheduleProposalQueries');
  return { ...actual, useAcceptancePreview:jest.fn(), useWorkoutScheduleProposals: jest.fn(), useWorkoutScheduleProposalDetail: jest.fn() };
});

const proposal: WorkoutScheduleProposal = {
  proposalId: 'proposal-1', proposalVersion: 4, status: 'PENDING', studentId: 'student-1',
  trainerId: 'trainer-1', trainerDisplayName: 'Huấn luyện viên An', coachingPeriodId: 'period-1', planId: 'plan-1', sourcePlanName: 'Sức mạnh',
  sourcePlanVersionId: 'version-1', sourcePlanVersionNumber: 3, observedPlanAggregateVersion: 8,
  weekAnchorDate: '2026-10-12', timezone: 'Asia/Ho_Chi_Minh', proposedAt: '2026-10-11T01:00:00Z',
  items: [{ clientItemId: 'item-1', planSessionId: 'session-1', weekNumber: 1, dayNumber: 1,
    sequenceNumber: 1, localStart: '2026-10-12T08:00:00', localEnd: '2026-10-12T09:00:00',
    startUtcOffset: '+07:00', endUtcOffset: '+07:00', sourceSessionName: 'Ngày thân trên', sourceSessionFocus: 'Vai', appointmentId: null, observedAppointmentVersion: null }],
  decidedAt: null, decidedBy: null, decisionNote: null, withdrawnAt: null, withdrawnBy: null,
};

const clients: QueryClient[] = [];
function render(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  clients.push(client);
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<QueryClientProvider client={client}>{node}</QueryClientProvider>); });
  return { tree, invalidate };
}
function detail(value: WorkoutScheduleProposal = proposal, extras: Record<string, unknown> = {}) {
  const dates=value.items.map(item=>item.localStart.slice(0,10)).sort();
  (useAcceptancePreview as jest.Mock).mockReturnValue({data:{
    proposalId:value.proposalId,proposalVersion:value.proposalVersion,timezone:value.timezone,
    startDate:dates[0],endExclusive:value.endExclusive,sessionCount:value.items.length,replacedDays:0,
    previewToken:'preview-1',days:[],
  },refetch:jest.fn()});
  (useWorkoutScheduleProposalDetail as jest.Mock).mockReturnValue({
    data: value, isPending: false, isError: false, isFetching: false, error: null, refetch: jest.fn(), ...extras,
  });
}
function list(items: WorkoutScheduleProposal[] = [proposal], extras: Record<string, unknown> = {}) {
  (useWorkoutScheduleProposals as jest.Mock).mockReturnValue({
    data: { pages: [{ items, page: 0, size: 20, totalItems: items.length, totalPages: 1 }] },
    isPending: false, isError: false, error: null, refetch: jest.fn(), hasNextPage: false,
    isFetchingNextPage: false, fetchNextPage: jest.fn(), ...extras,
  });
}

describe('Student schedule proposal screens', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'student-1', capabilities: { hasStudentProfile: true } }, activeCapability: 'STUDENT' });
    (createCommandKey as jest.Mock).mockReturnValue('stable-command-key');
    detail(); list();
  });
  afterEach(() => clients.splice(0).forEach((client) => client.clear()));


  it('explains an invalid source without reporting a server outage or applying the plan',async()=>{
    detail({...proposal,libraryProgram:true});
    (workoutScheduleProposalApi.decide as jest.Mock).mockRejectedValueOnce(new ApiError(409,'invalid',{
      errorCode:'WORKOUT_SCHEDULE_SOURCE_MISMATCH',message:'Invalid source',timestamp:'',requestId:'',fieldErrors:[],
    }));
    const {tree}=render(<StudentScheduleProposalDetailScreen proposalId="proposal-1"/>);
    await renderer.act(async()=>tree.root.findByProps({testID:'proposal-accept'}).props.onPress());
    const page=JSON.stringify(tree.toJSON());
    expect(page).toContain('Hãy nhờ HLV kiểm tra và gửi lại.');
    expect(page).not.toContain('Máy chủ đang gặp sự cố');
    expect(tree.root.findAllByProps({testID:'program-apply-now'})).toHaveLength(0);
    expect(mockPush).not.toHaveBeenCalled();
    renderer.act(()=>tree.unmount());
  });

  it('receives a program despite overlap without applying or sending a replacement command',async()=>{
    detail({...proposal,libraryProgram:true});
    (useAcceptancePreview as jest.Mock).mockReturnValue({isError:true,data:{blocker:{code:'OVERLAP'}}});
    (workoutScheduleProposalApi.decide as jest.Mock).mockResolvedValueOnce({
      proposal:{...proposal,status:'ACCEPTED',libraryProgram:true},savedTemplateId:'library-1',confirmedBatch:null,
    });
    const {tree}=render(<StudentScheduleProposalDetailScreen proposalId="proposal-1"/>);
    expect(JSON.stringify(tree.toJSON())).toContain('Nhận vào kho');
    expect((useAcceptancePreview as jest.Mock).mock.calls[0][3]).toBe(false);
    await renderer.act(async()=>tree.root.findByProps({testID:'proposal-accept'}).props.onPress());
    expect(workoutScheduleProposalApi.decide).toHaveBeenCalledWith('proposal-1',{
      decision:'ACCEPT',expectedProposalVersion:4,commandKey:'stable-command-key',
    });
    expect(mockPush).not.toHaveBeenCalled();
    renderer.act(()=>tree.unmount());
    detail({...proposal,libraryProgram:true,status:'ACCEPTED'});
    const success=render(<StudentScheduleProposalDetailScreen proposalId="proposal-1"/>);
    expect(JSON.stringify(success.tree.toJSON())).toContain('Đã lưu vào Kho giáo án');
    renderer.act(()=>success.tree.root.findByProps({testID:'program-apply-now'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/planner-library?applyProposal=proposal-1');
    renderer.act(()=>success.tree.unmount());
  });

  it('orders the range and preserves the selected day through list, confirmation and cancel across years', () => {
    const value = { ...proposal, items: ['2026-12-30','2026-12-28','2027-01-01'].map(day => ({
      ...proposal.items[0], clientItemId: day, localStart: day+'T18:00:00', localEnd: day+'T19:00:00',
      sourceSessionName: 'Tập '+day,
    })) };
    list([value]); detail(value);
    const overview = render(<StudentScheduleProposalsScreen />);
    expect(JSON.stringify(overview.tree.toJSON())).toContain('28/12/2026 – 01/01/2027');
    renderer.act(() => overview.tree.unmount());
    const { tree } = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    const tap=(testID:string)=>renderer.act(()=>tree.root.findByProps({testID}).props.onPress());
    const selected=(day:string)=>tree.root.findByProps({testID:'proposal-day-'+day}).props.accessibilityState.selected;
    expect(selected('2026-12-28')).toBe(true);
    expect(tree.root.findByProps({testID:'proposal-day-2027-01-02'}).props.disabled).toBe(true);
    tap('proposal-day-2026-12-29');
    expect(JSON.stringify(tree.toJSON())).toContain('☾ Nghỉ');
    tap('proposal-day-2026-12-30');
    tap('proposal-list');
    expect(JSON.stringify(tree.toJSON())).toMatch(/Tập 2026-12-28.*Tập 2026-12-30.*Tập 2027-01-01/);
    expect(tree.root.findByProps({testID:'proposal-entry-2026-12-30'}).props.accessibilityState.selected).toBe(true);
    tap('proposal-entry-2027-01-01');
    tap('proposal-grid');
    expect(selected('2027-01-01')).toBe(true);
    expect(tree.root.findAllByProps({testID:'proposal-item-2026-12-28'})).toHaveLength(0);
    expect(tree.root.findByProps({testID:'proposal-item-2027-01-01'})).toBeTruthy();
    expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
    tap('proposal-accept');
    const sheet=tree.root.findByProps({testID:'proposal-confirmation'});
    expect(sheet.findAllByProps({testID:'proposal-item-2027-01-01'})).toHaveLength(0);
    tap('proposal-cancel');
    expect(selected('2027-01-01')).toBe(true);
    tap('proposal-reject');
    tap('gymstar-sheet-close');
    expect(selected('2027-01-01')).toBe(true);
    expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
    expect(value.items[0].clientItemId).toBe('2026-12-30');
    renderer.act(() => tree.unmount());
  });

  it('opens the earliest calendar day in the viewer zone only after acceptance', () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id:'student-1', timezone:'America/Los_Angeles', capabilities:{hasStudentProfile:true} }, activeCapability:'STUDENT' });
    detail({...proposal,status:'ACCEPTED'});
    const {tree}=render(<StudentScheduleProposalDetailScreen proposalId="proposal-1"/>);
    expect(JSON.stringify(tree.toJSON())).toContain('Đã nhận 1 buổi');
    renderer.act(()=>tree.root.findByProps({testID:'proposal-open-calendar'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/personalize?focusDate=2026-10-11');
    expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
    renderer.act(()=>tree.unmount());
  });

  it('closes a stale confirmation and prevents writes after replacement',()=>{
    const {tree}=render(<StudentScheduleProposalDetailScreen proposalId="proposal-1"/>);
    renderer.act(()=>tree.root.findByProps({testID:'proposal-accept'}).props.onPress());
    detail({...proposal,proposalVersion:5,supersededByProposalId:'replacement'});
    renderer.act(()=>tree.update(<QueryClientProvider client={clients[0]}>
      <StudentScheduleProposalDetailScreen proposalId="proposal-1"/>
    </QueryClientProvider>));
    expect(tree.root.findAllByProps({testID:'proposal-confirm-decision'})).toHaveLength(0);
    expect(tree.root.findAllByProps({testID:'proposal-accept'})).toHaveLength(0);
    expect(tree.root.findByProps({label:'Xem đề xuất mới'})).toBeTruthy();
    expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
    renderer.act(()=>tree.unmount());
  });

  it('rechecks access while the acceptance sheet is open', () => {
    const access = useProposalAcceptance as jest.Mock;
    const { tree } = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    renderer.act(() => tree.root.findByProps({testID:'proposal-accept'}).props.onPress());
    try {
      access.mockReturnValue('Quyền đã thay đổi');
      renderer.act(() => tree.update(
        <QueryClientProvider client={clients[0]}><StudentScheduleProposalDetailScreen proposalId="proposal-1" /></QueryClientProvider>
      ));
      const confirm = tree.root.findAllByProps({testID:'proposal-confirm-decision'})[0];
      expect(confirm.props.disabled).toBe(true);
      renderer.act(() => confirm.props.onPress());
      expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
    } finally {
      access.mockReturnValue(null);
      renderer.act(() => tree.unmount());
    }
  });

  it('blocks acceptance but keeps rejection available when the Trainer loses write access', () => {
    const access = useProposalAcceptance as jest.Mock;
    access.mockReturnValue('HLV hiện không có quyền cập nhật lịch tập của bạn.');
    try {
      const { tree } = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
      const accept = tree.root.findAllByProps({testID:'proposal-accept'})[0];
      expect(accept.props.disabled).toBe(true);
      renderer.act(() => accept.props.onPress());
      expect(tree.root.findAllByProps({testID:'proposal-confirmation'})).toHaveLength(0);
      renderer.act(() => tree.root.findAllByProps({testID:'proposal-reject'})[0].props.onPress());
      expect(tree.root.findAllByProps({testID:'proposal-confirmation'}).length).toBeGreaterThan(0);
      renderer.act(() => tree.unmount());
    } finally { access.mockReturnValue(null); }
  });
  it('lists server proposal names without raw identifiers and opens detail; handles empty and paging', () => {
    let view = render(<StudentScheduleProposalsScreen />);
    expect(JSON.stringify(view.tree.toJSON())).toContain('Huấn luyện viên An');
    expect(JSON.stringify(view.tree.toJSON())).toContain('Sức mạnh');
    expect(JSON.stringify(view.tree.toJSON())).not.toContain('trainer-1');
    renderer.act(() => view.tree.root.findByProps({ testID: 'open-proposal-proposal-1' }).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/workout-schedule-proposals/proposal-1');
    renderer.act(() => view.tree.unmount());
    const fetchNextPage = jest.fn();
    list([proposal], { hasNextPage: true, fetchNextPage });
    view = render(<StudentScheduleProposalsScreen />);
    renderer.act(() => view.tree.root.findByProps({ testID: 'proposals-load-more' }).props.onPress());
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
    renderer.act(() => view.tree.unmount());
    list([]);
    view = render(<StudentScheduleProposalsScreen />);
    expect(view.tree.root.findByProps({ testID: 'proposals-empty' })).toBeTruthy();
    renderer.act(() => view.tree.unmount());
  });

  it('renders exact local intent and nullable history without inventing names; terminal has no decisions', () => {
    detail({ ...proposal, status: 'WITHDRAWN', withdrawnAt: '2026-10-11T02:00:00Z' });
    const { tree } = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('12/10/2026');
    expect(output).toContain('08:00 – 09:00');
    expect(output).not.toContain('UTC+07:00');
    expect(output).toContain('Ngày thân trên');
    expect(output).not.toContain('session-1');
    expect(tree.root.findAllByProps({ testID: 'proposal-accept' })).toHaveLength(0);
    renderer.act(() => tree.unmount());
  });

  it('keeps legacy nullable names explicit without exposing raw IDs after coaching ends', () => {
    const legacy = { ...proposal, trainerDisplayName: null, sourcePlanName: null,
      items: [{ ...proposal.items[0], sourceSessionName: null, sourceSessionFocus: null }] };
    detail(legacy);
    const { tree } = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    const output = JSON.stringify(tree.toJSON());
    expect(output).toContain('Chưa có tên huấn luyện viên');
    expect(output).toContain('Chưa có tên kế hoạch');
    expect(output).not.toContain('trainer-1');
    expect(output).not.toContain('session-1');
    renderer.act(() => tree.unmount());
  });

  it('confirms ACCEPT once using the actual version and invalidates proposal/calendar state', async () => {
    let finish!: (value: unknown) => void;
    (workoutScheduleProposalApi.decide as jest.Mock).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { tree, invalidate } = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    renderer.act(() => tree.root.findByProps({ testID: 'proposal-accept' }).props.onPress());
    expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain('Giờ Việt Nam');
    expect(JSON.stringify(tree.toJSON())).not.toContain('UTC+07:00');
    expect(JSON.stringify(tree.toJSON())).not.toContain('không buổi nào được thêm');
    expect(tree.root.findAllByProps({testID:'save-personal-copy'})).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).toContain('Thêm 1 buổi vào lịch?');
    await renderer.act(async () => {
      const confirm = tree.root.findByProps({ testID: 'proposal-confirm-decision' });
      confirm.props.onPress(); confirm.props.onPress(); await Promise.resolve();
    });
    expect(workoutScheduleProposalApi.decide).toHaveBeenCalledTimes(1);
    expect(workoutScheduleProposalApi.decide).toHaveBeenCalledWith('proposal-1', {
      expectedProposalVersion: 4, decision: 'ACCEPT', previewToken:'preview-1', commandKey: 'stable-command-key',
    });
    await renderer.act(async () => {
      finish({ proposal: { ...proposal, status: 'ACCEPTED', proposalVersion: 5 }, confirmedBatch: { batchId: 'batch-1' }, replayed: false });
      await Promise.resolve();
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['workout-schedule-proposals', 'student', 'student-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['planned-workouts', 'student', 'student-1'] });
    renderer.act(() => tree.unmount());
  });

  it('opens a rest-day comparison, preserves opt-out and uses the reviewed impact only',async()=>{
    const data=(useAcceptancePreview as jest.Mock)().data;
    (useAcceptancePreview as jest.Mock).mockReturnValue({data:{...data,replacedDays:1,restDays:1,canSaveCopy:true,
      endExclusive:'2026-10-15',days:[{date:'2026-10-13',current:[{name:'Yoga',start:'17:00'}],incoming:[],retained:[]}]}});
    (workoutScheduleProposalApi.decide as jest.Mock).mockResolvedValue({proposal:{...proposal,status:'ACCEPTED'}});
    const {tree}=render(<StudentScheduleProposalDetailScreen proposalId="proposal-1"/>);
    const tap=(testID:string)=>renderer.act(()=>tree.root.findByProps({testID}).props.onPress());
    tap('calendar-impact');
    tap('impact-2026-10-13');
    expect(JSON.stringify(tree.toJSON())).toContain('Yoga');
    expect(tree.root.findAllByProps({testID:'proposal-item-item-1'})).toHaveLength(0);
    tap('proposal-accept');
    const checked=()=>tree.root.findByProps({testID:'save-personal-copy'}).props.accessibilityState.checked;
    expect(checked()).toBe(true);
    tap('sheet-impact');
    tap('save-personal-copy');
    expect(JSON.stringify(tree.toJSON())).toContain('Lịch cũ sẽ không được lưu.');
    tap('proposal-cancel');
    tap('proposal-accept');
    expect(checked()).toBe(false);
    expect(tree.root.findAllByProps({testID:'sheet-comparison'})).toHaveLength(0);
    await renderer.act(async()=>{tree.root.findByProps({testID:'proposal-confirm-decision'}).props.onPress();});
    expect(workoutScheduleProposalApi.decide).toHaveBeenCalledWith('proposal-1',expect.objectContaining({
      replacementMode:'REPLACE_PERSONAL_RANGE',savePersonalCopy:false,previewToken:'preview-1',
    }));
    renderer.act(()=>tree.unmount());
  });

  it('never assumes zero changes on preview error or version mismatch',()=>{
    for (const response of [{isError:true,error:new ApiError(0,'offline')},{data:{proposalId:'proposal-1',proposalVersion:3}}]) {
      (useAcceptancePreview as jest.Mock).mockReturnValue(response);
      const {tree}=render(<StudentScheduleProposalDetailScreen proposalId="proposal-1"/>);
      renderer.act(()=>tree.root.findByProps({testID:'proposal-accept'}).props.onPress());
      expect(tree.root.findAllByProps({testID:'proposal-confirmation'})).toHaveLength(0);
      expect(tree.root.findByProps({testID:'proposal-reject'}).props.disabled).toBeFalsy();
      renderer.act(()=>tree.unmount());
    }
  });

  it('keeps save on after a known copy failure and sends a new opt-out command', async()=>{
    (useAcceptancePreview as jest.Mock).mockReturnValue({data:{
      ...(useAcceptancePreview as jest.Mock)().data,endExclusive:'2026-10-13',canSaveCopy:true,replacedDays:1,
      days:[{date:'2026-10-12',current:[{name:'Yoga',start:'07:00'}],incoming:[],retained:[]}],
    }});
    (createCommandKey as jest.Mock).mockReturnValueOnce('save-key').mockReturnValueOnce('skip-key');
    (workoutScheduleProposalApi.decide as jest.Mock).mockRejectedValueOnce(new ApiError(409,'copy',{
      errorCode:'WORKOUT_SCHEDULE_COPY_FAILED',message:'copy',timestamp:'',requestId:'',fieldErrors:[],
    })).mockResolvedValueOnce({proposal:{...proposal,status:'ACCEPTED'}});
    const {tree}=render(<StudentScheduleProposalDetailScreen proposalId="proposal-1"/>);
    const tap=async(testID:string)=>renderer.act(async()=>{tree.root.findByProps({testID}).props.onPress();});
    await tap('proposal-accept');
    await tap('proposal-confirm-decision');
    expect(JSON.stringify(tree.toJSON())).toContain('Chưa thể lưu lịch cũ');
    expect(tree.root.findByProps({testID:'save-personal-copy'}).props.accessibilityState.checked).toBe(true);
    await tap('save-personal-copy');
    await tap('proposal-confirm-decision');
    expect(workoutScheduleProposalApi.decide).toHaveBeenNthCalledWith(1,'proposal-1',expect.objectContaining({
      commandKey:'save-key',savePersonalCopy:true,
    }));
    expect(workoutScheduleProposalApi.decide).toHaveBeenNthCalledWith(2,'proposal-1',expect.objectContaining({
      commandKey:'skip-key',savePersonalCopy:false,
    }));
    renderer.act(()=>tree.unmount());
  });

  it('discards the open confirmation and private impact on account change',()=>{
    const {tree}=render(<StudentScheduleProposalDetailScreen proposalId="proposal-1"/>);
    renderer.act(()=>tree.root.findByProps({testID:'proposal-accept'}).props.onPress());
    (useAuth as jest.Mock).mockReturnValue({user:{id:'second',capabilities:{hasStudentProfile:true}},activeCapability:'STUDENT'});
    renderer.act(()=>tree.update(<QueryClientProvider client={clients[0]}><StudentScheduleProposalDetailScreen proposalId="proposal-1"/></QueryClientProvider>));
    expect(tree.root.findAllByProps({testID:'proposal-confirmation'})).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Sức mạnh');
    expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
    renderer.act(()=>tree.unmount());
  });

  it('REJECT sends a separate explicit decision without creating a local occurrence', async () => {
    (workoutScheduleProposalApi.decide as jest.Mock).mockResolvedValue({
      proposal: { ...proposal, status: 'REJECTED' }, confirmedBatch: null, replayed: false,
    });
    const { tree } = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    renderer.act(() => tree.root.findByProps({ testID: 'proposal-reject' }).props.onPress());
    await renderer.act(async () => { tree.root.findByProps({ testID: 'proposal-confirm-decision' }).props.onPress(); await Promise.resolve(); });
    expect(workoutScheduleProposalApi.decide).toHaveBeenCalledWith('proposal-1', {
      expectedProposalVersion: 4, decision: 'REJECT', commandKey: 'stable-command-key',
    });
    renderer.act(() => tree.unmount());
  });

  it('retries network uncertainty with identical key and version', async () => {
    (workoutScheduleProposalApi.decide as jest.Mock)
      .mockRejectedValueOnce(new ApiError(0, 'offline'))
      .mockResolvedValueOnce({ proposal: { ...proposal, status: 'ACCEPTED' }, confirmedBatch: {}, replayed: true });
    const { tree } = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    renderer.act(() => tree.root.findByProps({ testID: 'proposal-accept' }).props.onPress());
    await renderer.act(async () => { tree.root.findByProps({ testID: 'proposal-confirm-decision' }).props.onPress(); await Promise.resolve(); });
    expect(tree.root.findByProps({ testID: 'proposal-decision-error' })).toBeTruthy();
    await renderer.act(async () => { tree.root.findByProps({ accessibilityLabel: 'Thử lại' }).props.onPress(); await Promise.resolve(); });
    expect(workoutScheduleProposalApi.decide).toHaveBeenNthCalledWith(1, 'proposal-1', {
      expectedProposalVersion: 4, decision: 'ACCEPT', previewToken:'preview-1', commandKey: 'stable-command-key',
    });
    expect(workoutScheduleProposalApi.decide).toHaveBeenNthCalledWith(2, 'proposal-1', {
      expectedProposalVersion: 4, decision: 'ACCEPT', previewToken:'preview-1', commandKey: 'stable-command-key',
    });
    expect(createCommandKey).toHaveBeenCalledTimes(1);
    renderer.act(() => tree.unmount());
  });

  it('stale 409 refreshes and requires a new explicit decision without automatic replay', async () => {
    (workoutScheduleProposalApi.decide as jest.Mock).mockRejectedValue(new ApiError(409, 'stale', {
      errorCode: 'WORKOUT_SCHEDULE_PROPOSAL_VERSION_CONFLICT', message: 'stale', timestamp: '', requestId: '', fieldErrors: [],
    }));
    const { tree, invalidate } = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    renderer.act(() => tree.root.findByProps({ testID: 'proposal-accept' }).props.onPress());
    await renderer.act(async () => { tree.root.findByProps({ testID: 'proposal-confirm-decision' }).props.onPress(); await Promise.resolve(); });
    expect(workoutScheduleProposalApi.decide).toHaveBeenCalledTimes(1);
    expect(tree.root.findAllByProps({ testID: 'proposal-confirmation' })).toHaveLength(0);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['workout-schedule-proposals', 'student', 'student-1'] });
    expect(tree.root.findByProps({ testID: 'proposal-decision-error' })).toBeTruthy();
    renderer.act(() => tree.unmount());
  });

  it('conceals cached detail immediately when decision loses authority', async () => {
    (workoutScheduleProposalApi.decide as jest.Mock).mockRejectedValue(new ApiError(403, 'denied'));
    const { tree } = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    renderer.act(() => tree.root.findByProps({ testID: 'proposal-accept' }).props.onPress());
    await renderer.act(async () => { tree.root.findByProps({ testID: 'proposal-confirm-decision' }).props.onPress(); await Promise.resolve(); });
    expect(tree.root.findByProps({ testID: 'proposal-permission-lost' })).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).not.toContain('Huấn luyện viên An');
    expect(tree.root.findAllByProps({ testID: 'proposal-accept' })).toHaveLength(0);
    renderer.act(() => tree.unmount());
  });

  it('handles loading, concealment and capability guard without leaking proposal content', () => {
    detail(proposal, { data: undefined, isPending: true });
    let view = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    expect(JSON.stringify(view.tree.toJSON())).toContain('Đang tải đề xuất');
    renderer.act(() => view.tree.unmount());
    detail(proposal, { isError: true, error: new ApiError(404, 'hidden') });
    view = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    expect(view.tree.root.findByProps({ testID: 'proposal-detail-error' })).toBeTruthy();
    expect(JSON.stringify(view.tree.toJSON())).not.toContain('Huấn luyện viên An');
    renderer.act(() => view.tree.unmount());
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'trainer-1', capabilities: { hasStudentProfile: false } }, activeCapability: 'TRAINER' });
    view = render(<StudentScheduleProposalDetailScreen proposalId="proposal-1" />);
    expect(JSON.stringify(view.tree.toJSON())).not.toContain('Sức mạnh');
    renderer.act(() => view.tree.unmount());
  });
});
