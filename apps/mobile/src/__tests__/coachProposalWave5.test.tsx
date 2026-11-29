import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CoachProposalModal } from '@/features/daily-diary/coach/CoachProposalModal';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { workoutPlanApi } from '@/services/workoutPlanApi';
import { ApiError } from '@/types/auth';
const mockApplied = jest.fn(); const mockClose = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'student' } }) }));
jest.mock('@/services/workoutScheduleProposalApi', () => ({ workoutScheduleProposalApi: { detail: jest.fn(), decide: jest.fn() } }));
jest.mock('@/services/workoutPlanApi', () => ({ workoutPlanApi: { version: jest.fn() } }));
const proposal = { proposalId: 'proposal', proposalVersion: 2, status: 'PENDING', studentId: 'student', trainerId: 'trainer', coachingPeriodId: 'period', planId: 'plan', sourcePlanVersionId: 'version', sourcePlanName: 'Lịch có nguồn', timezone: 'Asia/Ho_Chi_Minh', weekAnchorDate: '2026-12-28', items: [{ clientItemId: 'one', planSessionId: 'session', localStart: '2026-12-31T09:00', localEnd: '2026-12-31T10:00', startUtcOffset: '+07:00', endUtcOffset: '+07:00', sourceSessionName: 'Buổi một' }, { clientItemId: 'two', planSessionId: 'session', localStart: '2027-01-01T09:00', localEnd: '2027-01-01T10:00', startUtcOffset: '+07:00', endUtcOffset: '+07:00', sourceSessionName: 'Buổi hai' }] };
const settle = () => renderer.act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
describe('Coach proposal source review and command ownership', () => {
  let tree: renderer.ReactTestRenderer; let client: QueryClient;
  beforeEach(async () => { jest.clearAllMocks();
    (workoutScheduleProposalApi.detail as jest.Mock).mockResolvedValue(proposal);
    (workoutPlanApi.version as jest.Mock).mockResolvedValue({ sessions: [{ id: 'session', prescriptions: [] }] });
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
    renderer.act(() => { tree = renderer.create(<QueryClientProvider client={client}><CoachProposalModal id="proposal" kind="WORKOUT" relationshipId="relationship" periodId="period" trainerId="trainer" onClose={mockClose} onApplied={mockApplied} /></QueryClientProvider>); }); await settle(); await settle();
  });
  afterEach(() => { renderer.act(() => tree.unmount()); client.clear(); });
  const accept = () => tree.root.findByProps({ testID: 'coach-proposal-accept' });
  it('keeps a frozen whole-proposal decision across network failure and source refetch; blocks double click', async () => {
    (workoutScheduleProposalApi.decide as jest.Mock).mockRejectedValueOnce(new ApiError(0, 'offline')).mockResolvedValueOnce({ proposal: { ...proposal, status: 'ACCEPTED' }, confirmedBatch: { batchId: 'batch' } });
    const action = accept().props.onPress; renderer.act(() => { action(); action(); }); await settle();
    expect(workoutScheduleProposalApi.decide).toHaveBeenCalledTimes(1);
    client.setQueryData(['coach-wave5','student','relationship','period','WORKOUT','proposal'], { ...proposal, proposalVersion: 99 }); await settle();
    renderer.act(() => accept().props.onPress()); await settle();
    expect((workoutScheduleProposalApi.decide as jest.Mock).mock.calls[1][1]).toEqual((workoutScheduleProposalApi.decide as jest.Mock).mock.calls[0][1]);
    expect((workoutScheduleProposalApi.decide as jest.Mock).mock.calls[1][1]).toEqual({ decision: 'ACCEPT', expectedProposalVersion: 2, commandKey: expect.any(String) });
    expect(mockApplied).toHaveBeenCalledTimes(1); expect(mockApplied).toHaveBeenCalledWith('WORKOUT', expect.objectContaining({ status: 'ACCEPTED' }), true);
  });
  it('requires a new review after stale version and never announces acceptance without a confirmed batch', async () => {
    (workoutScheduleProposalApi.decide as jest.Mock).mockRejectedValueOnce(new ApiError(409, 'stale'));
    renderer.act(() => accept().props.onPress()); await settle();
    expect(tree.root.findAllByProps({ testID: 'coach-proposal-accept' })).toHaveLength(0); expect(mockApplied).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain('Tải lại và xem đề xuất mới');
  });
  it('ignores a late success and invalidates retained command callbacks after unmount', async () => {
    let finish!: (value: unknown) => void; (workoutScheduleProposalApi.decide as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const action = accept().props.onPress; renderer.act(() => action()); await settle();
    const live = (workoutScheduleProposalApi.decide as jest.Mock).mock.calls[0][2]; expect(live()).toBe(true);
    renderer.act(() => tree.unmount()); expect(live()).toBe(false);
    finish({ proposal: { ...proposal, status: 'ACCEPTED' }, confirmedBatch: { batchId: 'batch' } }); await settle();
    renderer.act(() => action()); expect(workoutScheduleProposalApi.decide).toHaveBeenCalledTimes(1); expect(mockApplied).not.toHaveBeenCalled();
  });
  it('rejects the whole proposal with its observed version and reports a rejected canonical result', async () => {
    (workoutScheduleProposalApi.decide as jest.Mock).mockResolvedValue({ proposal: { ...proposal, status: 'REJECTED' }, confirmedBatch: null });
    renderer.act(() => tree.root.findByProps({ testID: 'coach-proposal-reject' }).props.onPress()); await settle();
    expect(workoutScheduleProposalApi.decide).toHaveBeenCalledWith('proposal', { decision: 'REJECT', expectedProposalVersion: 2, commandKey: expect.any(String) }, expect.any(Function));
    expect(mockApplied).toHaveBeenCalledWith('WORKOUT', expect.objectContaining({ status: 'REJECTED' }), false);
  });
  it('never shows accepted success when the server has not returned a confirmed schedule batch', async () => {
    (workoutScheduleProposalApi.decide as jest.Mock).mockResolvedValue({ proposal: { ...proposal, status: 'ACCEPTED' }, confirmedBatch: null });
    renderer.act(() => accept().props.onPress()); await settle(); expect(mockApplied).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ accessibilityRole: 'alert' }).props.children).toBe('Đã xảy ra lỗi. Vui lòng thử lại.');
    expect((workoutScheduleProposalApi.decide as jest.Mock).mock.calls[0][1].expectedProposalVersion).toBe(2);
  });

});
