import { coachingApi } from '@/services/coachingApi';
import { workoutRecurrenceApi } from '@/services/workoutRecurrenceApi';
import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PlannerProposals, readPlannerProposals } from '@/features/daily-diary/components/PlannerProposals';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
jest.mock('@/services/coachingApi', () => ({ coachingApi: { getSharingSummary: jest.fn(async () => { throw new Error('Trainer access is not required to read'); }), getCurrentContext: async () => ({
 relationship:{studentId:'owner',trainerId:'coach',status:'ACTIVE',id:'r'},currentPeriod:{mode:'HUMAN_COACH',id:'p',relationshipId:'r',trainerId:'coach'}
}) } }));
jest.mock('@/services/workoutScheduleChangeProposalApi', () => ({ workoutScheduleChangeProposalApi: { listMine: async () => ({items:[],totalPages:0}) } }));
jest.mock('@/services/workoutRecurrenceApi', () => ({ workoutRecurrenceApi: { listMine: jest.fn(async () => ({items:[],totalPages:0})) } }));
const mockPush = jest.fn();
const mockBinding = { authEpoch: 1, capabilityEpoch: 2 };
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ ...mockBinding }) }));
jest.mock('@/services/workoutScheduleProposalApi', () => ({ workoutScheduleProposalApi: { listMine: jest.fn(), decide: jest.fn() } }));
const proposal = (id: string, studentId: string, status = 'PENDING') => ({ proposalId: id, coachingPeriodId:"p", trainerId:"coach", studentId, status, trainerDisplayName: 'HLV QA', sourcePlanName: 'Giáo án QA', sourcePlanVersionNumber: 2, timezone: 'Asia/Ho_Chi_Minh', items: [{ localEnd:'2026-12-03T09:00', localStart: '2026-12-03T08:00', startUtcOffset: '+07:00' }] });
// React Query notifies the verified context and its three dependent queries separately.
async function waitForProposal(tree: renderer.ReactTestRenderer, id: string) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (tree.root.findAllByProps({ testID: 'planner-proposal-' + id }).length) return;
    await renderer.act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
  throw new Error('Proposal did not render: ' + id);
}
beforeEach(() => { jest.clearAllMocks(); mockBinding.authEpoch = 1; mockBinding.capabilityEpoch = 2; });
it('shows only the current Student proposals, filters history and opens the real decision detail without applying', async () => {
  (workoutScheduleProposalApi.listMine as jest.Mock).mockResolvedValue({ items: [proposal('pending', 'owner'), proposal('history', 'owner', 'ACCEPTED'), proposal('foreign', 'other')], totalPages: 1 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(<QueryClientProvider client={client}><PlannerProposals actor="owner" enabled /></QueryClientProvider>); });
  await waitForProposal(tree, 'pending');
  expect(coachingApi.getSharingSummary).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({label:'Lịch tập đã xác nhận'})).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'planner-proposal-foreign' })).toHaveLength(0);
  renderer.act(() => tree.root.findByProps({ testID: 'planner-proposal-pending' }).props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/workout-schedule-proposals/pending');
  renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Đã xử lý', accessibilityRole: 'button' }).props.onPress());
  expect(tree.root.findByProps({ testID: 'planner-proposal-history' })).toBeTruthy();
  expect(tree.root.findAllByProps({ testID: 'planner-proposal-pending' })).toHaveLength(0);
  expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
  renderer.act(() => tree.unmount()); client.clear();
});
it('cannot fetch another page with a new capability/session after a late first-page response', async () => {
  let resolve!: (value: unknown) => void;
  (workoutScheduleProposalApi.listMine as jest.Mock).mockReturnValue(new Promise(done => { resolve = done; }));
  const reading = readPlannerProposals('owner', { ...mockBinding }); const rejected = expect(reading).rejects.toMatchObject({ name: 'AbortError' });
  mockBinding.capabilityEpoch += 1; resolve({ items: [proposal('pending', 'owner')], totalPages: 2 }); await rejected;
  expect(workoutScheduleProposalApi.listMine).toHaveBeenCalledTimes(1);
});
it('does not query Student proposal data when disabled for another capability', async () => {
  const client = new QueryClient(); let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(<QueryClientProvider client={client}><PlannerProposals actor="trainer" enabled={false} /></QueryClientProvider>); });
  expect(workoutScheduleProposalApi.listMine).not.toHaveBeenCalled(); renderer.act(() => tree.unmount()); client.clear();
});

it('retains page two of the authorized inbox when recurrence fails independently',async()=>{
  (workoutRecurrenceApi.listMine as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  (workoutScheduleProposalApi.listMine as jest.Mock)
    .mockResolvedValueOnce({items:[{...proposal('prior','owner'),coachingPeriodId:'old'}],totalPages:2})
    .mockResolvedValueOnce({items:[proposal('next','owner'),{...proposal('wrong','owner'),trainerId:'other'}],totalPages:2});
  const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  let tree!:renderer.ReactTestRenderer;
  await renderer.act(async()=>{tree=renderer.create(<QueryClientProvider client={client}><PlannerProposals actor="owner" enabled /></QueryClientProvider>);});
  await waitForProposal(tree, 'next');
  expect(tree.root.findByProps({testID:'planner-proposal-next'})).toBeTruthy();
  expect(tree.root.findByProps({label:'Thử lại lịch lặp'})).toBeTruthy();
  expect(tree.root.findAllByProps({testID:'planner-proposal-prior'})).toHaveLength(0);
  renderer.act(()=>tree.unmount());client.clear();
});
