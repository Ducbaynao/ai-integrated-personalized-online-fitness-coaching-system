import { coachingApi } from '@/services/coachingApi';
import { workoutRecurrenceApi } from '@/services/workoutRecurrenceApi';
import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PlannerProposals, readPlannerProposals, markerDates } from '@/features/daily-diary/components/PlannerProposals';
import { compactRange, sentInstant } from '@/features/daily-diary/components/SentProposalList';
import { TrainerProposalButton } from '@/features/daily-diary/components/TrainerProposalButton';
import type { PlannerPerson } from '@/features/daily-diary/plannerRoster';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
jest.mock('@/services/coachingApi', () => ({ coachingApi: { getSharingSummary: jest.fn(async () => { throw new Error('Trainer access is not required to read'); }), getCurrentContext: async () => ({
 relationship:{studentId:'owner',trainerId:'coach',status:'ACTIVE',id:'r'},currentPeriod:{mode:'HUMAN_COACH',id:'p',relationshipId:'r',trainerId:'coach'}
}) } }));
jest.mock('@/services/workoutScheduleChangeProposalApi', () => ({ workoutScheduleChangeProposalApi: { listTrainer: async()=>({items:[],totalPages:0}),listMine: async () => ({items:[],totalPages:0}) } }));
jest.mock('@/services/workoutRecurrenceApi', () => ({ workoutRecurrenceApi: { listTrainer:async()=>({items:[],totalPages:0}), listMine: jest.fn(async () => ({items:[],totalPages:0})) } }));
const mockPush = jest.fn();
const mockBinding = { authEpoch: 1, capabilityEpoch: 2 };
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ ...mockBinding }) }));
jest.mock('@/services/workoutScheduleProposalApi', () => ({ workoutScheduleProposalApi: { listTrainer:jest.fn(),listMine: jest.fn(), decide: jest.fn() } }));
const proposal = (id: string, studentId: string, status = 'PENDING') => ({ proposalId: id, coachingPeriodId:"p", trainerId:"coach", studentId, status, trainerDisplayName: 'HLV QA', sourcePlanName: 'Giáo án QA', sourcePlanVersionNumber: 2, timezone: 'Asia/Ho_Chi_Minh', items: [{ localEnd:'2026-12-03T09:00', localStart: '2026-12-03T08:00', startUtcOffset: '+07:00' }] });
// React Query notifies the verified context and its three dependent queries separately.
async function waitForProposal(tree: renderer.ReactTestRenderer, id: string) {
  return waitForControl(tree,'planner-proposal-'+id);
}
async function waitForControl(tree: renderer.ReactTestRenderer, testID:string) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (tree.root.findAllByProps({ testID }).length) return;
    await renderer.act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
  throw new Error('Proposal did not render: ' + testID);
}
beforeEach(() => { jest.clearAllMocks(); mockBinding.authEpoch = 1; mockBinding.capabilityEpoch = 2; });
it('shows only the current Student proposals, filters history and opens the real decision detail without applying', async () => {
  (workoutScheduleProposalApi.listMine as jest.Mock).mockResolvedValue({ items: [proposal('pending', 'owner'), proposal('history', 'owner', 'ACCEPTED'), proposal('foreign', 'other')], totalPages: 1 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(<QueryClientProvider client={client}><PlannerProposals actor="owner" enabled /></QueryClientProvider>); });
  await waitForControl(tree,'planner-proposals-more');
  expect(JSON.stringify(tree.toJSON())).toContain('HLV QA');
  expect(coachingApi.getSharingSummary).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({label:'Lịch tập đã xác nhận'})).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'planner-proposal-foreign' })).toHaveLength(0);
  renderer.act(() => tree.root.findByProps({testID:'planner-proposals'}).props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/workout-schedule-proposals/pending');
  expect(tree.root.findAllByProps({testID:'gymstar-sheet-close'})).toHaveLength(0);
  renderer.act(()=>tree.root.findByProps({testID:'planner-proposals-more'}).props.onPress());
  expect(tree.root.findByProps({ testID: 'planner-proposal-history' })).toBeTruthy();
  expect(tree.root.findAllByProps({ testID: 'planner-proposal-pending' })).toHaveLength(0);
  expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
  renderer.act(() => tree.unmount()); client.clear();
});
it('compacts only shared date parts and rejects invalid send times',()=>{
  expect(compactRange('26/01/2027','30/01/2027')).toBe('26–30/01/2027');
  expect(compactRange('30/01/2027','02/02/2027')).toBe('30/01–02/02/2027');
  expect(compactRange('31/12/2026','02/01/2027')).toBe('31/12/2026 – 02/01/2027');
  expect(sentInstant('badZ')).toBeUndefined();
});

it('features by sent instant, keeps cross-year markers and opens all pending schedules',async()=>{
  const items=['2026-12-30','2026-12-28','2027-01-01'].map(day=>({
    clientItemId:day,localStart:day+'T18:00:00',localEnd:day+'T19:00:00',startUtcOffset:'+07:00',endUtcOffset:'+07:00',
  }));
  (workoutScheduleProposalApi.listMine as jest.Mock).mockResolvedValue({items:[
    {...proposal('old','owner'),proposedAt:'2026-12-18T09:00:00+07:00',sourcePlanName:'Cũ'},
    {...proposal('new','owner'),proposedAt:'2026-12-18T03:00:00Z',sourcePlanName:'Mới',items},
    {...proposal('replaced','owner'),supersededByProposalId:'new'},
  ],totalPages:1});
  const client=new QueryClient();
  const markers=jest.fn();
  let tree!:renderer.ReactTestRenderer;
  await renderer.act(async()=>{tree=renderer.create(<QueryClientProvider client={client}>
    <PlannerProposals enabled actor="owner" timezone="Asia/Ho_Chi_Minh" onPending={markers}/>
  </QueryClientProvider>);});
  await waitForControl(tree,'planner-proposals-more');
  expect(JSON.stringify(tree.toJSON())).toContain('3 buổi · 28/12/2026 – 01/01/2027');
  expect(markers).toHaveBeenCalledWith(expect.objectContaining(Object.fromEntries(items.map(i=>[i.clientItemId,['/workout-schedule-proposals/new']]))),true);
  renderer.act(()=>tree.root.findByProps({testID:'planner-proposals'}).props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/workout-schedule-proposals/new');
  renderer.act(()=>tree.root.findByProps({testID:'planner-proposals-more'}).props.onPress());
  expect(tree.root.findByProps({testID:'planner-proposal-old'})).toBeTruthy();
  expect(tree.root.findAllByProps({testID:'planner-proposal-replaced'})).toHaveLength(0);
  renderer.act(()=>tree.unmount());client.clear();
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
  renderer.act(()=>tree.root.findByProps({testID:'planner-proposals'}).props.onPress());
  await waitForProposal(tree, 'next');
  expect(tree.root.findByProps({testID:'planner-proposal-next'})).toBeTruthy();
  expect(tree.root.findAllByProps({accessibilityLabel:'Số đề xuất lịch tập chờ duyệt'})).toHaveLength(0);
  expect(tree.root.findByProps({label:'Thử lại lịch lặp'})).toBeTruthy();
  expect(tree.root.findAllByProps({testID:'planner-proposal-prior'})).toHaveLength(0);
  renderer.act(()=>tree.unmount());client.clear();
});

it('reads all sent pages, deduplicates by proposal, ignores foreign periods and marks the local session day',async()=>{
  const client=new QueryClient();
  const list=workoutScheduleProposalApi.listTrainer as jest.Mock;
  const rel={id:'r',trainerId:'coach',studentId:'owner',periodId:'p',counterparty:{displayName:'An'}};
  list.mockResolvedValueOnce({totalPages:2,items:[proposal('first','owner'),proposal('wrong','other')]})
    .mockResolvedValueOnce({totalPages:2,items:[proposal('first','owner'),proposal('second','owner'),
      {...proposal('old','owner'),supersededByProposalId:'second'},{...proposal('foreign','owner'),coachingPeriodId:'previous'}]});
  const markers=jest.fn();
  let tree!:renderer.ReactTestRenderer;
  await renderer.act(async()=>{tree=renderer.create(<QueryClientProvider client={client}>
    <PlannerProposals actor="coach" trainer people={[rel as never]} enabled timezone="America/Los_Angeles" onPending={markers}/>
  </QueryClientProvider>);});
  renderer.act(()=>tree.root.findByProps({testID:'planner-proposals'}).props.onPress());
  await waitForProposal(tree,'second');
  expect(list).toHaveBeenCalledWith('owner',1);
  expect(tree.root.findByProps({testID:'planner-proposals'}).props.accessibilityLabel).toBe('Đề xuất đã gửi, 2 chờ');
  expect(markers).toHaveBeenLastCalledWith({'2026-12-02':['/coaching/r/schedule-proposals/first','/coaching/r/schedule-proposals/second']},true);
  renderer.act(()=>tree.root.findByProps({testID:'planner-proposal-first'}).props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/coaching/r/schedule-proposals/first');
  renderer.act(()=>tree.unmount());client.clear();
});

it('repeats blocks in the originating timezone including a week crossing the year',()=>{
  expect(markerDates({dates:[],repeat:{starts:['2026-12-19T00:30'],weeks:2,zone:'Asia/Ho_Chi_Minh'}},
    '2026-12','America/Los_Angeles')).toEqual(['2026-12-18','2027-01-01']);
});

it('limits the day sheet to unique pending routes and restores the day after navigation', async()=>{
  const another={...proposal('later','owner'),items:[{localStart:'2026-12-04T09:00',localEnd:'2026-12-04T10:00',startUtcOffset:'+07:00'}]};
  const rows=[proposal('a','owner'),proposal('b','owner'),proposal('b','owner'),proposal('old','owner','REJECTED'),another];
  (workoutScheduleProposalApi.listMine as jest.Mock).mockResolvedValue({items:rows,totalPages:1});
  const client=new QueryClient();
  const close=jest.fn();
  let tree!:renderer.ReactTestRenderer;
  await renderer.act(async()=>{tree=renderer.create(<QueryClientProvider client={client}>
    <PlannerProposals actor="owner" enabled timezone="Asia/Ho_Chi_Minh" dayFilter="2026-12-03" closeDayFilter={close}/>
  </QueryClientProvider>);});
  await waitForProposal(tree,'b');
  expect(tree.root.findByProps({testID:'planner-proposal-a'})).toBeTruthy();
  for(const key of ['later','old'])expect(tree.root.findAllByProps({testID:'planner-proposal-'+key})).toHaveLength(0);
  renderer.act(()=>tree.root.findByProps({testID:'planner-proposal-b'}).props.onPress());
  expect(close).toHaveBeenCalledWith(true);
  expect(mockPush).toHaveBeenCalledWith('/workout-schedule-proposals/b');
  renderer.act(()=>tree.unmount());client.clear();
});

it('only reads the selected student and has no recipient switcher',async()=>{
  const people=['a','b'].map(id=>({id,studentId:id,periodId:'p',trainerId:'coach',counterparty:{displayName:id}}));
  (workoutScheduleProposalApi.listTrainer as jest.Mock).mockImplementation(async id=>({
    items:[proposal(id,id,id==='a'?'ACCEPTED':'PENDING')],totalPages:1,
  }));
  const client=new QueryClient();
  const markers=jest.fn();
  let tree!:renderer.ReactTestRenderer;
  await renderer.act(async()=>{tree=renderer.create(<QueryClientProvider client={client}>
    <PlannerProposals selected={people[0] as never} actor="coach" trainer people={people as never}
      enabled timezone="Asia/Ho_Chi_Minh" onPending={markers}/>
  </QueryClientProvider>);});
  renderer.act(()=>tree.root.findByProps({testID:'planner-proposals'}).props.onPress());
  await waitForProposal(tree,'a');
  expect(tree.root.findAllByProps({accessibilityLabel:'Tất cả học viên'})).toHaveLength(0);
  expect(workoutScheduleProposalApi.listTrainer).not.toHaveBeenCalledWith('b',expect.anything());
  expect(tree.root.findAllByProps({testID:'planner-proposal-b'})).toHaveLength(0);
  expect(markers).toHaveBeenLastCalledWith({},true);
  expect(tree.root.findAllByProps({testID:'trainer-pending-proposals'})).toHaveLength(0);
  expect(tree.root.findByProps({testID:'planner-proposals'}).props.accessibilityLabel).toBe('Đề xuất đã gửi');
  renderer.act(()=>tree.unmount());client.clear();
});

describe('trainer actions for one selected student',()=>{
  const student={id:'r',studentId:'owner',periodId:'p',trainerId:'coach',writable:true,
    counterparty:{displayName:'An'}} as PlannerPerson;
  const opened=jest.fn();
  const verify=jest.fn();
  let client:QueryClient;
  let tree:renderer.ReactTestRenderer;
  const button=(testID:string)=>tree.root.findByProps({testID}).props;
  const render=(recipient=student,date?:string)=> <QueryClientProvider client={client}>
    <PlannerProposals key={recipient.id} selected={recipient} trainer actor="coach" enabled month="2026-12"
      timezone="Asia/Ho_Chi_Minh" trainerAction={<TrainerProposalButton recipient={recipient}
        date={date} blocked={false} verify={verify} onOpen={opened}/>}/>
  </QueryClientProvider>;
  const mount=async(rows:ReturnType<typeof proposal>[],date?:string,recipient=student)=>{
    (workoutScheduleProposalApi.listTrainer as jest.Mock).mockResolvedValue({items:rows,totalPages:1});
    await renderer.act(async()=>{tree=renderer.create(render(recipient,date));});
  };
  beforeEach(()=>{
    client=new QueryClient({defaultOptions:{queries:{retry:false}}});
    verify.mockResolvedValue({isSuccess:true,data:student});
  });
  afterEach(()=>{renderer.act(()=>tree.unmount());client.clear();});

  it('shows newest first in local day groups and filters without mixing replacements and received plans',async()=>{
    const row=(id:string,status:string,at:string)=>({...proposal(id,'owner',status),proposedAt:at});
    const accepted={...row('accepted','ACCEPTED','2024-01-01T18:00:00Z'),libraryProgram:{},applied:true};
    const replaced={...accepted,proposalId:'replaced',supersededByProposalId:'yes'};
    await mount([row('old','WITHDRAWN',''),row('no','REJECTED','2024-01-01T16:59:00Z'),
      accepted, replaced,
      row('yes','PENDING','2024-01-02T02:00:00Z')]);
    renderer.act(()=>button('planner-proposals').onPress());
    await waitForProposal(tree,'yes');
    const view=()=>JSON.stringify(tree.toJSON());
    const select=(key:string)=>renderer.act(()=>button('sent-filter-'+key).onPress());
    const has=(id:string)=>tree.root.findAllByProps({testID:'planner-proposal-'+id}).length>0;
    expect(button('sent-filter-ALL').accessibilityState.selected).toBe(true);
    expect(view()).toContain('Gửi lúc 09:00');
    expect(view()).toContain('Gửi lúc 01:00 · Đã áp dụng');
    expect(view()).toContain('Đã từ chối');
    expect(view()).toContain('Đã cập nhật');
    expect(view()).not.toContain('Lịch tập mới');
    expect(view().indexOf('02/01/2024')).toBeLessThan(view().indexOf('01/01/2024'));
    expect(view().indexOf('Gửi lúc 09:00')).toBeLessThan(view().indexOf('Gửi lúc 01:00'));
    expect(view().indexOf('Chưa rõ ngày gửi')).toBeGreaterThan(view().indexOf('01/01/2024'));
    for(const [filter,id] of [['ACCEPTED','accepted'],['PENDING','yes'],['REJECTED','no']]){
      select(filter);
      expect(['yes','accepted','replaced','no','old'].filter(has)).toEqual([id]);
    }
    select('ALL');
    expect(has('old')).toBe(true);
    renderer.act(()=>button('planner-proposal-accepted').onPress());
    expect(mockPush).toHaveBeenCalledWith('/coaching/r/schedule-proposals/accepted');
  });

  it('keeps creation independent from the matching pending proposal, counting a multi-day proposal once',async()=>{
    const row=proposal('first','owner');
    row.items.push({...row.items[0],localStart:'2026-12-05T08:00',localEnd:'2026-12-05T09:00'});
    await mount([row,row,proposal('past','owner','ACCEPTED'),proposal('other','other')],'2026-12-03');
    await waitForControl(tree,'trainer-pending-proposals');
    expect(button('trainer-pending-proposals').accessibilityLabel).toBe('Đang chờ phản hồi (1)');
    expect(button('planner-create-proposal').label).toBe('Đề xuất giáo án');
    await renderer.act(async()=>{button('planner-create-proposal').onPress();button('planner-create-proposal').onPress();});
    expect(verify).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/coaching/r/schedule-proposals/new?date=2026-12-03');
    renderer.act(()=>button('trainer-pending-proposals').onPress());
    expect(mockPush).toHaveBeenLastCalledWith('/coaching/r/schedule-proposals/first');
  });

  it('opens only pending items even after opening history and keeps all dates independent of the calendar',async()=>{
    await mount([proposal('a','owner'),proposal('b','owner'),proposal('old','owner','WITHDRAWN')],'2026-12-10');
    await waitForControl(tree,'trainer-pending-proposals');
    expect(button('trainer-pending-proposals').accessibilityLabel).toBe('Đang chờ phản hồi (2)');
    renderer.act(()=>button('planner-proposals').onPress());
    await waitForProposal(tree,'old');
    renderer.act(()=>button('gymstar-sheet-close').onPress());
    renderer.act(()=>button('trainer-pending-proposals').onPress());
    await waitForProposal(tree,'b');
    expect(tree.root.findAllByProps({testID:'planner-proposal-old'})).toHaveLength(0);
    renderer.act(()=>button('planner-proposal-a').onPress());
    expect(mockPush).toHaveBeenCalledWith('/coaching/r/schedule-proposals/a');
  });

  it('hides the pending entry after the last reply without changing the create button',async()=>{
    await mount([proposal('first','owner')]);
    await waitForControl(tree,'trainer-pending-proposals');
    (workoutScheduleProposalApi.listTrainer as jest.Mock).mockResolvedValue({items:[proposal('first','owner','REJECTED')],totalPages:1});
    await renderer.act(async()=>{await client.invalidateQueries({queryKey:['planner-proposals']});
      await new Promise(resolve=>setTimeout(resolve,10));});
    expect(tree.root.findAllByProps({testID:'trainer-pending-proposals'})).toHaveLength(0);
    await renderer.act(async()=>button('planner-create-proposal').onPress());
    expect(mockPush).toHaveBeenCalledWith('/coaching/r/schedule-proposals/new');
  });

  it('keeps the composer available when pending items fail to load',async()=>{
    (workoutScheduleProposalApi.listTrainer as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await mount([]);
    await renderer.act(async()=>button('planner-create-proposal').onPress());
    expect(mockPush).toHaveBeenCalledWith('/coaching/r/schedule-proposals/new');
    expect(tree.root.findAllByProps({testID:'trainer-pending-proposals'})).toHaveLength(0);
  });

  it('keeps the label and respects read-only access',async()=>{
    await mount([],undefined,{...student,writable:false});
    expect(button('planner-create-proposal').disabled).toBe(true);
    await renderer.act(async()=>button('planner-create-proposal').onPress());
    expect(verify).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it.each([{writable:false},{periodId:'changed'},{studentId:'other'},{trainerId:'other'},{id:'other'}])(
    'rejects a changed relationship after revalidation %p',async change=>{
      await mount([]);
      verify.mockResolvedValueOnce({isSuccess:true,data:{...student,...change}});
      await renderer.act(async()=>button('planner-create-proposal').onPress());
      expect(mockPush).not.toHaveBeenCalled();
      expect(opened).not.toHaveBeenCalled();
    });

  it('does not open a previous student when selection changes during validation',async()=>{
    await mount([proposal('a','owner')]);
    await waitForControl(tree,'trainer-pending-proposals');
    let finish!:(result:unknown)=>void;
    verify.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    renderer.act(()=>button('planner-create-proposal').onPress());
    await renderer.act(async()=>tree.update(render({...student,id:'another',studentId:'b'})));
    await renderer.act(async()=>finish({isSuccess:true,data:student}));
    expect(mockPush).not.toHaveBeenCalled();
    expect(tree.root.findAllByProps({testID:'trainer-pending-proposals'})).toHaveLength(0);
  });
});
