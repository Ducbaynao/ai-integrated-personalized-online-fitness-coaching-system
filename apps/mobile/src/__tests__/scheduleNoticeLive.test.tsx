import React from 'react';
import { AppState } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChatBanner } from '@/features/chat/ChatBanner';
import { PlannerProposals } from '@/features/daily-diary/components/PlannerProposals';
import { chatApi } from '@/services/chatApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { useAuth } from '@/features/auth/AuthContext';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({useRouter:()=>({push:mockPush}), usePathname:()=>'/personalize'}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets:()=>({top:12}), SafeAreaView:jest.requireActual('react-native').View,
}));
jest.mock('@/features/auth/AuthContext', () => ({useAuth:jest.fn()}));
jest.mock('@/services/storage', () => ({tokenStorage:{getAccessToken:async()=>'qa'}}));
jest.mock('@/services/chatApi', () => ({chatApi:{notifications:jest.fn(), readNotification:jest.fn()}}));
jest.mock('@/services/socialChatApi', () => ({socialChatApi:{connections:async()=>[]}}));
jest.mock('@/services/coachingApi', () => ({coachingApi:{
  getPending:async()=>({items:[],page:0,size:20}),
  getCurrentContext:async()=>({
    relationship:{id:'r',studentId:'student',trainerId:'coach',status:'ACTIVE'},
    currentPeriod:{id:'period',trainerId:'coach',relationshipId:'r',mode:'HUMAN_COACH'},
  }),
}}));
jest.mock('@/services/workoutScheduleProposalApi',()=>({workoutScheduleProposalApi:{
  listMine:jest.fn(),detail:jest.fn(),decide:jest.fn(),
}}));
jest.mock('@/services/workoutScheduleChangeProposalApi',()=>({workoutScheduleChangeProposalApi:{listMine:async()=>({items:[],totalPages:0})}}));
jest.mock('@/services/workoutRecurrenceApi',()=>({workoutRecurrenceApi:{listMine:async()=>({items:[],totalPages:0})}}));

const proposal = {
  proposalId:'schedule',studentId:'student',trainerId:'coach',coachingPeriodId:'period',
  sourcePlanName:'Gehihi',trainerDisplayName:'Coach Alex Smoke',status:'PENDING',
  items:[{localStart:'2026-12-18T07:00',localEnd:'2026-12-18T08:00',startUtcOffset:'+07:00'}],
};
const notice = {
  id:'notice',eventType:'WORKOUT_SCHEDULE_PROPOSAL_PENDING',relatedEntityType:'WORKOUT_SCHEDULE_PROPOSAL',
  relatedEntityId:proposal.proposalId,coachingPeriodId:'period',readAt:null,createdAt:'2026-12-17T20:52:00Z',
};
const text = 'Coach Alex Smoke vừa đề xuất lịch tập Gehihi';
const originalSocket = global.WebSocket;
const originalState = AppState.currentState;
let socket: WebSocket;
let client: QueryClient;
let tree: renderer.ReactTestRenderer;
const markers = jest.fn();
const trigger = () => socket.onmessage?.({data:JSON.stringify({type:'INBOX_UPDATED'})} as MessageEvent);
const render = (planner = false) => <QueryClientProvider client={client}><ChatBanner>
  {planner && <PlannerProposals actor="student" enabled timezone="Asia/Ho_Chi_Minh" onPending={markers}/>}
</ChatBanner></QueryClientProvider>;
const flush = async (ms=20) => {
  for(let i=0;i<6;i++) await act(async()=>{await jest.advanceTimersByTimeAsync(ms);});
};
const show = () => {
  (chatApi.notifications as jest.Mock).mockResolvedValue({items:[notice],page:0,hasMore:false});
  (workoutScheduleProposalApi.listMine as jest.Mock).mockResolvedValue({items:[proposal],totalPages:1});
};
beforeEach(async()=>{
  jest.useFakeTimers();
  jest.clearAllMocks();
  AppState.currentState='active';
  global.WebSocket=jest.fn().mockImplementation(()=> {
    socket = {send:jest.fn(),close:jest.fn()} as unknown as WebSocket;
    return socket;
  }) as unknown as typeof WebSocket;
  client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  (useAuth as jest.Mock).mockReturnValue({user:{id:'student'},activeCapability:'STUDENT'});
  (chatApi.notifications as jest.Mock).mockResolvedValue({items:[],page:0,hasMore:false});
  (chatApi.readNotification as jest.Mock).mockResolvedValue({...notice,readAt:'now'});
  (workoutScheduleProposalApi.listMine as jest.Mock).mockResolvedValue({items:[],totalPages:0});
  (workoutScheduleProposalApi.detail as jest.Mock).mockResolvedValue(proposal);
  await act(async()=>{tree=renderer.create(render(true));});
  await flush();
});
afterEach(()=>{
  act(()=>tree.unmount()); client.clear();
  global.WebSocket=originalSocket; AppState.currentState=originalState; jest.useRealTimers();
});

it('updates the active calendar and opens the verified proposal once for duplicate socket hints',async()=>{
  expect(markers).toHaveBeenLastCalledWith({},true);
  show();
  act(()=>{trigger();trigger();});
  await flush();
  expect(markers).toHaveBeenLastCalledWith({'2026-12-18':['/workout-schedule-proposals/schedule']},true);
  expect(tree.root.findByProps({testID:'planner-proposals'}).props.accessibilityLabel).toContain('1 chờ');
  expect(JSON.stringify(tree.toJSON())).toContain(text);
  expect(chatApi.readNotification).not.toHaveBeenCalled();
  act(()=>tree.root.findByProps({testID:'proposal-banner'}).props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/workout-schedule-proposals/schedule');
  expect(chatApi.readNotification).toHaveBeenCalledWith('notice');
  expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
  act(trigger); await flush();
  expect(JSON.stringify(tree.toJSON())).not.toContain(text);
});

it('catches a send during reconnect as soon as the subscription is acknowledged',async()=>{
  show();
  act(()=>{socket.onmessage?.({data:JSON.stringify({type:'SUBSCRIBED'})} as MessageEvent);});
  await flush();
  expect(JSON.stringify(tree.toJSON())).toContain(text);
  expect(markers).toHaveBeenLastCalledWith({'2026-12-18':['/workout-schedule-proposals/schedule']},true);
});

it('moves a single banner into the open proposal sheet and updates its list without closing it',async()=>{
  act(()=>tree.root.findByProps({testID:'planner-proposals'}).props.onPress());
  show(); act(trigger); await flush();
  const dialog=tree.root.findByProps({testID:'gymstar-sheet-close'});
  expect(dialog).toBeTruthy();
  expect(tree.root.findByProps({testID:'planner-proposal-schedule'})).toBeTruthy();
  expect(tree.root.findAllByProps({testID:'proposal-banner'}).filter(n=>typeof n.type==='string')).toHaveLength(1);
  act(()=>tree.root.findByProps({testID:'proposal-banner'}).props.onPress());
  await flush();
  expect(tree.root.findAllByProps({testID:'gymstar-sheet-close'})).toHaveLength(0);
  expect(mockPush).toHaveBeenCalledWith('/workout-schedule-proposals/schedule');
});

it('removes a withdrawn proposal while its banner is visible', async()=>{
  show(); act(trigger); await flush();
  expect(JSON.stringify(tree.toJSON())).toContain(text);
  const withdrawn = {...proposal,status:'WITHDRAWN'};
  (workoutScheduleProposalApi.detail as jest.Mock).mockResolvedValue(withdrawn);
  (workoutScheduleProposalApi.listMine as jest.Mock).mockResolvedValue({items:[withdrawn],totalPages:1});
  act(trigger); await flush();
  expect(JSON.stringify(tree.toJSON())).not.toContain(text);
  expect(markers).toHaveBeenLastCalledWith({},true);
  expect(chatApi.readNotification).not.toHaveBeenCalled();
});

it('recovers a missed hint on inbox polling and times out without consuming the proposal',async()=>{
  show();
  await act(async()=>{await jest.advanceTimersByTimeAsync(5000);});
  await flush();
  expect(JSON.stringify(tree.toJSON())).toContain(text);
  expect(markers).toHaveBeenLastCalledWith({'2026-12-18':['/workout-schedule-proposals/schedule']},true);
  await act(async()=>{await jest.advanceTimersByTimeAsync(6000);});
  expect(JSON.stringify(tree.toJSON())).not.toContain(text);
  expect(chatApi.readNotification).not.toHaveBeenCalled();
  expect(workoutScheduleProposalApi.decide).not.toHaveBeenCalled();
});

it('does not consume a proposal on close, repeat a dismissed banner or replay it in a trainer session',async()=>{
  show(); act(trigger); await flush();
  act(()=>tree.root.findByProps({accessibilityLabel:'Đóng thông báo'}).props.onPress());
  act(trigger); await flush();
  expect(JSON.stringify(tree.toJSON())).not.toContain(text);
  expect(chatApi.readNotification).not.toHaveBeenCalled();
  (useAuth as jest.Mock).mockReturnValue({user:{id:'student'},activeCapability:'STUDENT',sessionCapability:'TRAINER'});
  (chatApi.notifications as jest.Mock).mockResolvedValue({items:[],page:0,hasMore:false});
  act(()=>tree.update(render())); await flush();
  show(); act(trigger); await flush();
  expect(JSON.stringify(tree.toJSON())).not.toContain(text);
  expect(workoutScheduleProposalApi.detail).toHaveBeenCalledTimes(1);
});

it('keeps a late proposal response out of the next account', async()=>{
  let resolve!: (value: typeof proposal)=>void;
  (workoutScheduleProposalApi.detail as jest.Mock).mockReturnValueOnce(new Promise(done=>{resolve=done;}));
  show(); act(trigger); await flush();
  expect(workoutScheduleProposalApi.detail).toHaveBeenCalledTimes(1);
  (useAuth as jest.Mock).mockReturnValue({user:{id:'other'},activeCapability:'STUDENT'});
  act(()=>tree.update(render())); await flush();
  act(()=>resolve(proposal)); await flush();
  expect(JSON.stringify(tree.toJSON())).not.toContain(text);
});

it.each([{status:'WITHDRAWN'},{status:'ACCEPTED'},{supersededByProposalId:'replacement'},
  {studentId:'someone'},{trainerId:'other'},{coachingPeriodId:'other'},{proposalId:'other'}])(
  'does not pop up a stale or unrelated schedule %p',async mismatch=>{
    show();
    (workoutScheduleProposalApi.detail as jest.Mock).mockResolvedValue({...proposal,...mismatch});
    act(trigger); await flush();
    expect(workoutScheduleProposalApi.detail).toHaveBeenCalled();
    expect(tree.root.findAllByProps({testID:'proposal-banner'})).toHaveLength(0);
  });
