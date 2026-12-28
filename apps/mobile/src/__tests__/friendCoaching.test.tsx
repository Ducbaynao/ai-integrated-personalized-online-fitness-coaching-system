import React from 'react';
import renderer,{act} from 'react-test-renderer';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {FriendCoaching} from '@/features/chat/FriendCoaching';
import {coachingApi} from '@/services/coachingApi';

jest.mock('@/features/auth/AuthContext',()=>({useAuth:()=>({user:{id:'me'},activeCapability:mockRole})}));
let mockRole='STUDENT';
const mockPush=jest.fn();
jest.mock('expo-router',()=>({useRouter:()=>({push:mockPush})}));
jest.mock('@/services/apiClient',()=>({getAuthSessionBinding:()=>({authEpoch:1,capabilityEpoch:2})}));
jest.mock('@/features/chat/connectionData',()=>({reconcileConnections:jest.fn()}));
jest.mock('@/services/coachingApi',()=>({createCommandKey:()=>'key',coachingApi:{
  friendOptions:jest.fn(),getRelationship:jest.fn(),inviteStudent:jest.fn(),requestTrainer:jest.fn(),relationshipAction:jest.fn()
}}));
const api=coachingApi as jest.Mocked<typeof coachingApi>;
let tree:renderer.ReactTestRenderer,client:QueryClient;
const live=()=>true;
const has=(label:string)=>JSON.stringify(tree.toJSON()).includes(label);
const wait=async(label:string)=>{
  for(let n=0;n<80 && !has(label);n++) await act(async()=>{await new Promise(r=>setTimeout(r,10));});
  expect(has(label)).toBe(true);
};
const press=async(label:string)=>{await act(async()=>{tree.root.findByProps({label}).props.onPress();});};
function mount(trainer:boolean,state:string,direction='INCOMING',canAccept=true,compact=false){
  mockRole=trainer?'TRAINER':'STUDENT';
  client=new QueryClient();
  (api.friendOptions as jest.Mock).mockResolvedValue({state,userId:'peer',direction,relationshipId:'link'});
  (api.getRelationship as jest.Mock).mockResolvedValue({relationship:{id:'link',version:3,direction,status:state,counterparty:{displayName:'Peer'},
    trainerId:trainer?'me':'peer',studentId:trainer?'peer':'me',canAccept}});
  act(()=>{tree=renderer.create(<QueryClientProvider client={client}>
    <FriendCoaching peer="peer" actor="me" trainer={trainer} live={live} close={compact?undefined:jest.fn()}/>
  </QueryClientProvider>);});
}
afterEach(()=>{act(()=>tree.unmount());client.clear();jest.resetAllMocks();});
describe.each([true,false])('friend coaching trainer=%s',trainer=>{
  it('requires confirmation and sends only the matching command',async()=>{
    mount(trainer,'READY');
    const label=trainer?'Mời làm học viên':'Yêu cầu huấn luyện';
    await wait(label);await press(label);
    const send=trainer?api.inviteStudent:api.requestTrainer;
    expect(send).not.toHaveBeenCalled();
    (api.friendOptions as jest.Mock).mockResolvedValue({state:'PENDING',userId:'peer',direction:'OUTGOING',relationshipId:'link'});
    (api.getRelationship as jest.Mock).mockResolvedValue({relationship:{id:'link',version:1,direction:'OUTGOING',status:'PENDING',
      trainerId:trainer?'me':'peer',studentId:trainer?'peer':'me'}});
    await press('Xác nhận');
    expect(send).toHaveBeenCalledWith('peer','key',expect.objectContaining({fromFriend:true}));
    expect(trainer?api.requestTrainer:api.inviteStudent).not.toHaveBeenCalled();
    await wait('Đang chờ xác nhận');
  });
  it.each([['Chấp nhận','accept'],['Từ chối','reject'],['Hủy lời mời','cancel']])('handles %s',async(label,choice)=>{
    mount(trainer,'PENDING',choice==='cancel'?'OUTGOING':'INCOMING');
    await wait(label);await press(label);await press('Xác nhận');
    expect(api.relationshipAction).toHaveBeenCalledWith('link',choice,3,undefined,'key',expect.anything());
  });
  it('disables acceptance if no longer eligible',async()=>{
    mount(trainer,'PENDING','INCOMING',false);await wait('Từ chối');expect(has('Chấp nhận')).toBe(false);
  });
  it('protects an existing assignment',async()=>{
    mount(trainer,'ASSIGNED');await wait('đã có HLV chính thức');expect(has('Xác nhận')).toBe(false);
  });
  it.each(['ACTIVE','PAUSED'])('offers inline controls for %s',async state=>{
    mount(trainer,state);const label='Kết thúc huấn luyện';
    await wait(label);expect(has('Tùy chọn huấn luyện')).toBe(false);expect(has('Tạm dừng')).toBe(false);expect(mockPush).not.toHaveBeenCalled();
  });
  it('shows a notice inside the conversation',async()=>{
    mount(trainer,'ACTIVE','INCOMING',true,true);await wait('Đã kết nối huấn luyện');
  });
});
