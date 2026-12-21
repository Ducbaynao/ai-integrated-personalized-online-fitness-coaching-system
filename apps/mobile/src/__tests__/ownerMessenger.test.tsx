import { inboxTime } from '@/features/chat/chatMessageTime';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { coachingApi } from '@/services/coachingApi';
import { ApiError } from '@/types/auth';
import React from 'react';
import { useFocusEffect } from 'expo-router';
import renderer from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';
import { MessengerScreen, RestrictedConversationScreen, SocialConversationScreen } from '@/features/chat/MessengerScreen';
import { socialChatApi } from '@/services/socialChatApi';
import { Camera } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
let mockRoute: {qr?: string; code?: string} = {};
const mockPush=jest.fn(); const mockReplace=jest.fn();
const mockSaveImage = jest.fn();
let mockQrUri: string | undefined;
jest.mock('@/features/coaching/useCoachingQrImageExport', () => ({
 useCoachingQrImageExport: () => ({saveImage: mockSaveImage}),
}));
const mockCache={ resetQueries:jest.fn(), setQueryData:jest.fn(), invalidateQueries:jest.fn(async()=>{}), removeQueries:jest.fn() };
const mockFriends=[{id:'ab',person:{id:'b',displayName:'Friend B'},status:'ACCEPTED',incoming:false,blockedByMe:false,version:1},{id:'ac',person:{id:'c',displayName:'Friend C'},status:'ACCEPTED',incoming:false,blockedByMe:false,version:1}];
let mockOnline: string[] = [];
let mockMoreThreads = false;
let mockDialogues:unknown[]=[];
let mockCanCoach = false;
let mockPersonalScope = false;
jest.mock('@/services/coachingApi',()=>({
 ...jest.requireActual('@/services/coachingApi'),
 coachingApi:{...jest.requireActual('@/services/coachingApi').coachingApi,getRelationships:jest.fn(async()=>({items:[]})),requestTrainer:jest.fn(),inviteStudent:jest.fn()}
}));
let mockContacts: object[] = [];
let mockInvites: object[] = [];
let mockRows: object[] = [];
let mockConnectionsPending = false;
let mockCoachingPages: object[][] | undefined;
let mockPeriods: object[] = [];
let mockPermission = { granted: true, canAskAgain: true };
const mockRequestPermission = jest.fn(async () => ({ granted: false }));
const mockCameraView = (props: object) => <View {...props} />;
let mockThread: {error?:unknown;data:object|undefined;isSuccess:boolean;isError:boolean;isPending:boolean;refetch:jest.Mock};
jest.mock('expo-router',()=>({useLocalSearchParams:()=>mockRoute,useRouter:()=>({setParams:jest.fn(),push:mockPush,replace:mockReplace,canGoBack:()=>false}),useFocusEffect:jest.fn()}));
jest.mock('@/features/auth/AuthContext',()=>({useAuth:()=>({user:{id:'a',capabilities:{canCoach:mockCanCoach}},activeCapability:mockCanCoach&&!mockPersonalScope?'TRAINER':'STUDENT',sessionCapability:mockPersonalScope?'TRAINER':undefined})}));
jest.mock('@/features/chat/useChatUpdates',()=>({useChatUpdates:()=>mockOnline}));
jest.mock('expo-camera',()=>({Camera:{scanFromURLAsync:jest.fn()},CameraView:(props:object)=>mockCameraView(props),useCameraPermissions:()=>[mockPermission,mockRequestPermission]}));
jest.mock('expo-image-picker',()=>({launchImageLibraryAsync:jest.fn()}));
jest.mock('@tanstack/react-query',()=>({
 useQueryClient:()=>mockCache,
 useQuery:({queryKey}:{queryKey:string[]})=>queryKey.at(-1)==='dialogues'?{data:mockDialogues,isSuccess:true}:mockConnectionsPending && queryKey.at(-1)==='connections'?{isPending:true}:queryKey.includes('inbox-periods')?{data:mockPeriods,isError:false}:queryKey.at(-1)==='my-qr'?{data:mockQrUri?{qrUri:mockQrUri}:undefined,isError:false}:queryKey.includes('details')||queryKey.at(-1)==='connections'?{data:mockFriends,refetch:jest.fn()}:queryKey.at(-1)==='detail'?mockThread:{data:undefined,refetch:jest.fn()},
 useInfiniteQuery:({queryKey}:{queryKey:string[]})=>({data:{pages:queryKey[0]==='connection-list'?[{items:queryKey.includes('contacts')?mockContacts:queryKey.includes('INCOMING')?mockInvites:[]}]:queryKey[0]==='chat' && mockCoachingPages ? mockCoachingPages.map(items=>({items})) : [{items:queryKey[0]==='social'?mockRows:mockCanCoach?[{id:'coaching-b',trainerId:'a',studentId:'b',counterpartyName:'Friend B',sendAllowed:false}]:[],hasMore:false,page:0}]},isSuccess:true,isPending:false,isError:false,hasNextPage:queryKey[0]==='social' && mockMoreThreads,refetch:jest.fn()})
}));
jest.mock('@/services/socialChatApi',()=>({socialChatApi:{open:jest.fn(),send:jest.fn(),identify:jest.fn(),request:jest.fn(),decide:jest.fn(),markRead:jest.fn(async()=>{}),leave:jest.fn()}}));
let tree:renderer.ReactTestRenderer;
beforeEach(()=>{jest.clearAllMocks(); mockRoute={}; mockMoreThreads=false;
 (socialChatApi.identify as jest.Mock).mockReset();
 (ImagePicker.launchImageLibraryAsync as jest.Mock).mockReset();
 (Camera.scanFromURLAsync as jest.Mock).mockReset();
 mockCoachingPages=undefined;mockPeriods=[];mockRows=[];mockOnline=[];mockPermission={granted:true,canAskAgain:true};mockThread={data:{id:'thread',title:'Friend B',kind:'DIRECT',members:[],sendAllowed:true},isSuccess:true,isError:false,isPending:false,refetch:jest.fn()};});
afterEach(()=>renderer.act(()=>tree?.unmount()));
function expectNoTextInViews() {
  // React Native Web checks the original children, including empty strings omitted by toJSON().
  const children=tree.root.findAllByType(View).flatMap(view=>React.Children.toArray(view.props.children));
  expect(children.filter(child=>typeof child==='string')).toEqual([]);
}
it('keeps empty feedback and message previews out of inbox View children',()=>{
  mockCoachingPages=[[{id:'coach',coachingPeriodId:'period',studentId:'a',trainerId:'b',
    counterpartyName:'Friend B',sendAllowed:true,lastMessage:'',lastMessageAt:''}]];
  mockRows=[{id:'friend',kind:'DIRECT',title:'Friend B',members:[mockFriends[0].person],sendAllowed:true,lastMessageAt:''}];
  renderer.act(()=>{tree=renderer.create(<MessengerScreen/>);});
  expect(tree.root.findByProps({accessibilityLabel:'Mở trò chuyện huấn luyện hiện tại với Friend B'})).toBeTruthy();
  expectNoTextInViews();
});
it('shows each contact once without a duplicate avatar strip',()=>{
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 for(const testID of ['messenger-qr','messenger-friends'])expect(tree.root.findByProps({testID}).props.accessibilityRole).toBe('button');
 expect(tree.root.findAllByProps({testID:'messenger-choose-contact'})).toHaveLength(0);
 for(const id of ['b','c']) expect(tree.root.findByProps({testID:`messenger-contact-${id}`}).props.accessibilityRole).toBe('button');
 expect(tree.root.findAllByProps({testID:'messenger-avatar-strip'})).toHaveLength(0);
 const verticalAvatar = tree.root.findByProps({testID:'messenger-contact-b'}).findAll(node => node.props.style && StyleSheet.flatten(node.props.style).borderRadius === 23);
 expect(verticalAvatar.length).toBeGreaterThan(0);
 expect(StyleSheet.flatten(verticalAvatar[0].props.style).width).toBe(46);
 expect(mockPush).not.toHaveBeenCalled();
});
it('searches unmessaged contacts without accents and hides nonmatching cards',()=>{
 const old=mockFriends[0].person.displayName;mockFriends[0].person.displayName='Nguyễn Đức Minh';
 try {
  renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
  renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Tìm người trò chuyện'}).props.onChangeText('  duc   minh '));
  expect(tree.root.findByProps({testID:'messenger-contact-b'})).toBeTruthy();
  expect(tree.root.findAllByProps({testID:'messenger-contact-c'})).toHaveLength(0);
  expect(tree.root.findAllByProps({testID:'messenger-avatar-c'})).toHaveLength(0);
  expect(tree.root.findAllByProps({testID:'messenger-avatar-b'})).toHaveLength(0);
 } finally {mockFriends[0].person.displayName=old;}
});
it('renders existing direct conversations once and searches their participant names',()=>{
 mockRows=[{id:'existing',kind:'DIRECT',title:'Tên hội thoại',members:[{id:'a',displayName:'Me'},mockFriends[0].person],lastMessage:'Hello',unread:0,sendAllowed:true}];
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 expect(tree.root.findAllByProps({testID:'messenger-contact-b'})).toHaveLength(0);
 expect(tree.root.findAllByProps({testID:'messenger-avatar-b'})).toHaveLength(0);
 renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Tìm người trò chuyện'}).props.onChangeText('friend b'));
 expect(tree.root.findByProps({accessibilityLabel:'Mở trò chuyện bạn bè với Tên hội thoại'})).toBeTruthy();
});
it('shows online dots only for peers reported by the server',()=>{
 mockOnline=['b'];renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 expect(tree.root.findByProps({testID:'messenger-contact-b'}).findAllByProps({accessibilityLabel:'Đang hoạt động'}).length).toBeGreaterThan(0);
 expect(tree.root.findByProps({testID:'messenger-contact-c'}).findAllByProps({accessibilityLabel:'Đang hoạt động'})).toHaveLength(0);
});
it('exports only the displayed personal QR and allows retry after denied permission',async()=>{
 mockQrUri = 'gymstar://social/test-personal';
 mockSaveImage.mockResolvedValueOnce('permission-denied').mockResolvedValueOnce('saved');
 try {
  renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
  renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
  expect(tree.root.findAllByProps({label:'Lưu QR'})).toHaveLength(0);
  renderer.act(()=>tree.root.findByProps({label:'QR của tôi'}).props.onPress());
  const save=()=>tree.root.findByProps({label:'Lưu QR'}).props.onPress();
  await renderer.act(async()=>{await Promise.all([save(),save()]);});
  expect(mockSaveImage).toHaveBeenCalledTimes(1);
  expect(mockSaveImage).toHaveBeenCalledWith(expect.any(Uint8Array),expect.stringMatching(/^gymstar-qr-\d+\.png$/),expect.any(Function));
  expect(Array.from(mockSaveImage.mock.calls[0][0].slice(0,4))).toEqual([137,80,78,71]);
  expect(JSON.stringify(tree.toJSON())).toContain('Hãy cấp quyền lưu ảnh');
  await renderer.act(async()=>{await save();});
  expect(mockSaveImage).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(tree.toJSON())).not.toContain('Hãy cấp quyền lưu ảnh');
 } finally { mockQrUri=undefined; }
});
it('disables save until the personal QR is available',()=>{
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 renderer.act(()=>tree.root.findByProps({label:'QR của tôi'}).props.onPress());
 expect(tree.root.findByProps({label:'Lưu QR'}).props.disabled).toBe(true);
});
it('opens QR with the camera and only the requested scanner actions',()=>{
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 expect(tree.root.findAllByProps({testID:'social-qr-camera'}).length).toBeGreaterThan(0);
 for(const label of ['QR của tôi','Chọn ảnh QR'])expect(tree.root.findByProps({label})).toBeTruthy();
 for(const label of ['Quay lại kết nối','Xem người dùng','Dừng camera'])expect(tree.root.findAllByProps({label})).toHaveLength(0);
 expect(tree.root.findAllByProps({accessibilityLabel:'Nội dung mã QR kết bạn'})).toHaveLength(0);
 expect(tree.root.findAllByProps({testID:'gymstar-sheet-close'}).length).toBeGreaterThan(0);
});
it('requests camera permission on opening and keeps image QR available when denied',async()=>{
 mockPermission={granted:false,canAskAgain:true};renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 await renderer.act(async()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 expect(mockRequestPermission).toHaveBeenCalledTimes(1);
 expect(tree.root.findByProps({label:'Chọn ảnh QR'}).props.disabled).toBe(false);
});
it.each([true,false])('shows incoming requests first and separates sent ones (coach %s)',async coach=>{
 mockCanCoach=coach;
 mockFriends.push(
  {...mockFriends[0],id:'out',person:{id:'outgoing',displayName:'Người nhận'},status:'PENDING'},
  {...mockFriends[0],id:'in',person:{id:'incoming',displayName:'Người gửi'},status:'PENDING',incoming:true,version:3},
 );
 try {
  renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});

  expect(tree.root.findByProps({accessibilityLabel:'Lời mời (1)'})).toBeTruthy();
  renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Lời mời (1)'}).props.onPress());
  const labels=tree.root.findAll(node=>!!node.props.label).map(node=>node.props.label);
  expect(labels).toContain('Từ chối');
  expect(labels).toContain('Chấp nhận');
  expect(labels).not.toContain('Hủy lời mời');
  renderer.act(()=>tree.root.findByProps({label:'Đã gửi'}).props.onPress());
  expect(tree.root.findByProps({label:'Hủy lời mời'})).toBeTruthy();
  expect(tree.root.findAllByProps({label:'Chấp nhận'})).toHaveLength(0);
  renderer.act(()=>tree.root.findByProps({label:'Đã nhận'}).props.onPress());
  renderer.act(()=>tree.root.findByProps({label:'Chấp nhận'}).props.onPress());
  expect(socialChatApi.decide).not.toHaveBeenCalled();
  await renderer.act(async()=>tree.root.findByProps({label:'Xác nhận'}).props.onPress());
  expect(socialChatApi.decide).toHaveBeenCalledWith('in',expect.objectContaining({action:'ACCEPT',expectedVersion:3}),expect.any(Function));
 } finally {mockFriends.splice(-2);mockCanCoach=false;}
});
const sample='gymstar://social?v=1&code='+'b'.repeat(48);
function openScanner(){
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
}
const cameraCallback=()=>tree.root.findAllByProps({testID:'social-qr-camera'})[0].props.onBarcodeScanned;
const pressQr=(label:string)=>tree.root.findByProps({label}).props.onPress();
it('round trips the exported social PNG with an independent decoder',async()=>{
 mockQrUri=sample;
 mockSaveImage.mockResolvedValueOnce('saved');
 try {
  openScanner();
  renderer.act(()=>pressQr('QR của tôi'));
  await renderer.act(async()=>pressQr('Lưu QR'));
  const png=PNG.sync.read(Buffer.from(mockSaveImage.mock.calls[0][0]));
  expect(jsQR(new Uint8ClampedArray(png.data),png.width,png.height)?.data).toBe(sample);
 } finally { mockQrUri=undefined; }
});
it.each(['QR của tôi','Quét lại'])('retries the same code after offline via %s only on a fresh scan',async(label)=>{
 (socialChatApi.identify as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({person:{id:'peer',displayName:'Peer'},action:'FRIEND'});
 openScanner();
 const first=cameraCallback();
 await renderer.act(async()=>{first({data:sample})});
 await renderer.act(async()=>{first({data:sample})});
 expect(socialChatApi.identify).toHaveBeenCalledTimes(1);
 renderer.act(()=>pressQr(label));
 if(label==='QR của tôi') renderer.act(()=>pressQr('Quét QR'));
 await renderer.act(async()=>{cameraCallback()({data:sample})});
 expect(socialChatApi.identify).toHaveBeenCalledTimes(2);
 expect(tree.root.findAllByProps({children:'Peer'}).length).toBeGreaterThan(0);
 expect(socialChatApi.request).not.toHaveBeenCalled();
});
it('retries from an image after offline and ignores camera events during the picker',async()=>{
 (socialChatApi.identify as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({person:{id:'peer',displayName:'Peer'},action:'FRIEND'});
 (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({canceled:true}).mockResolvedValueOnce({canceled:false,assets:[{uri:'file:///retry.png'}]});
 (Camera.scanFromURLAsync as jest.Mock).mockResolvedValueOnce([{data:sample}]);
 openScanner();
 const scan=cameraCallback();
 await renderer.act(async()=>{scan({data:sample})});
 await renderer.act(async()=>{pressQr('Chọn ảnh QR'); scan({data:sample.replace(/b/g,'a')})});
 expect(socialChatApi.identify).toHaveBeenCalledTimes(1);
 expect(cameraCallback()).toBeDefined();
 await renderer.act(async()=>pressQr('Chọn ảnh QR'));
 expect(socialChatApi.identify).toHaveBeenCalledTimes(2);
 expect(tree.root.findAllByProps({children:'Peer'}).length).toBeGreaterThan(0);
 expect(socialChatApi.request).not.toHaveBeenCalled();
});
it('drops pending results and old frames after closing and reopening the scanner',async()=>{
 let finish!: (person:object)=>void;
 (socialChatApi.identify as jest.Mock).mockReturnValueOnce(new Promise(done=>{finish=done}));
 openScanner();
 const old=cameraCallback();
 renderer.act(()=>old({data:sample}));
 renderer.act(()=>tree.root.findByProps({title:'Quét mã QR'}).props.onClose());
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 await renderer.act(async()=>{finish({id:'old',displayName:'Old'})});
 await renderer.act(async()=>{old({data:sample})});
 expect(socialChatApi.identify).toHaveBeenCalledTimes(1);
 expect(tree.root.findAllByProps({label:'Gửi lời mời kết bạn'})).toHaveLength(0);
 expect(cameraCallback()).toBeDefined();
});
it('resolves a scanned QR once and waits for an explicit friend request',async()=>{
 (socialChatApi.identify as jest.Mock).mockResolvedValue({person:{id:'new-peer',displayName:'Bạn mới'},action:'FRIEND'});
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 const scan=tree.root.findAllByProps({testID:'social-qr-camera'})[0].props.onBarcodeScanned;
 await renderer.act(async()=>{scan({data:'gymstar://social?v=1&code='+'a'.repeat(48)});scan({data:'gymstar://social?v=1&code='+'a'.repeat(48)});});
 expect(socialChatApi.identify).toHaveBeenCalledTimes(1);
 expect(socialChatApi.request).not.toHaveBeenCalled();
 expect(tree.root.findByProps({label:'Gửi lời mời kết bạn'})).toBeTruthy();
 await renderer.act(async()=>tree.root.findByProps({label:'Gửi lời mời kết bạn'}).props.onPress());
 expect(socialChatApi.request).toHaveBeenCalledWith(expect.objectContaining({userId:'new-peer'}),expect.any(Function));
 expect(tree.root.findAllByProps({accessibilityLabel:'Lời mời'}).length).toBeGreaterThan(1);
});
it('reads a single friend QR from an image through the real resolver contract',async()=>{
 const raw='gymstar://social?v=1&code='+'b'.repeat(48);
 (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({canceled:false,assets:[{uri:'file:///qr.png'}]});
 (Camera.scanFromURLAsync as jest.Mock).mockResolvedValue([{data:raw}]);
 (socialChatApi.identify as jest.Mock).mockResolvedValue({person:{id:'image-peer',displayName:'Bạn từ QR'},action:'FRIEND'});
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 await renderer.act(async()=>tree.root.findByProps({label:'Chọn ảnh QR'}).props.onPress());
 expect(Camera.scanFromURLAsync).toHaveBeenCalledWith('file:///qr.png',['qr']);
 expect(socialChatApi.identify).toHaveBeenCalledWith(raw,expect.any(Function));
 expect(tree.root.findByProps({label:'Gửi lời mời kết bạn'})).toBeTruthy();
 expect(socialChatApi.request).not.toHaveBeenCalled();
});
it('returns to scanning after cancelling image selection',async()=>{
 (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({canceled:true,assets:[]});
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 await renderer.act(async()=>tree.root.findByProps({label:'Chọn ảnh QR'}).props.onPress());
 expect(socialChatApi.identify).not.toHaveBeenCalled();
 expect(tree.root.findAllByProps({testID:'social-qr-camera'}).length).toBeGreaterThan(0);
});
it('removes creation and emphasizes unread previews',()=>{
 mockRows=[{id:'existing',kind:'DIRECT',title:'Bạn tập',members:[{id:'a'},mockFriends[0].person],lastMessage:'Hello',unread:2,sendAllowed:true}];
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 expect(tree.root.findAllByProps({testID:'messenger-create-group'})).toHaveLength(0);
 const row=tree.root.findByProps({accessibilityLabel:'Mở trò chuyện bạn bè với Bạn tập · 2 tin chưa đọc'});
 for(const children of ['Bạn tập','Hello']) expect(JSON.stringify(row.findByProps({children}).props.style)).toContain('700');
});
it('retries an uncertain send with the identical command while locking the composer',async()=>{
 (socialChatApi.send as jest.Mock).mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce({id:'saved'});
 renderer.act(()=>{tree=renderer.create(<SocialConversationScreen id="thread"/>)});
 renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Nội dung tin nhắn'}).props.onChangeText('Xin chào'));
 await renderer.act(async()=>tree.root.findByProps({accessibilityLabel:'Gửi tin nhắn',accessibilityRole:'button'}).props.onPress());
 expect(tree.root.findByProps({accessibilityLabel:'Nội dung tin nhắn'}).props.editable).toBe(false);
 const command=(socialChatApi.send as jest.Mock).mock.calls[0][1];
 await renderer.act(async()=>tree.root.findByProps({accessibilityLabel:'Thử gửi lại',accessibilityRole:'button'}).props.onPress());
 expect((socialChatApi.send as jest.Mock).mock.calls[1][1]).toBe(command);
 expect(tree.root.findByProps({accessibilityLabel:'Nội dung tin nhắn'}).props.value).toBe('');
});
it('hides the composer when membership can no longer be verified',()=>{
 mockThread={...mockThread,isSuccess:false,isError:true};renderer.act(()=>{tree=renderer.create(<SocialConversationScreen id="thread"/>)});
 expect(tree.root.findAllByProps({accessibilityLabel:'Nội dung tin nhắn'})).toHaveLength(0);
 expect(socialChatApi.send).not.toHaveBeenCalled();expect(socialChatApi.markRead).not.toHaveBeenCalled();
});

it('empty composer can send a real like with one durable text command',async()=>{
 (socialChatApi.send as jest.Mock).mockResolvedValue({id:'like'});renderer.act(()=>{tree=renderer.create(<SocialConversationScreen id="thread"/>)});
 await renderer.act(async()=>tree.root.findByProps({accessibilityLabel:'Gửi lượt thích',accessibilityRole:'button'}).props.onPress());
 expect(socialChatApi.send).toHaveBeenCalledWith('thread',expect.objectContaining({body:'👍',commandKey:expect.any(String)}),expect.any(Function));
});

it('uses backend canCoach for a SOCIAL header and contact ring, never a coach-looking name',()=>{
 const person=mockFriends[0].person as typeof mockFriends[0]['person'] & {canCoach?:boolean};
 person.canCoach=true;
 try {
  renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
  expect(tree.root.findByProps({testID:'messenger-contact-b'}).findAllByProps({testID:'chat-coach-ring'}).length).toBeGreaterThan(0);
  expect(tree.root.findByProps({testID:'messenger-contact-c'}).findAllByProps({testID:'chat-coach-ring'})).toHaveLength(0);
  renderer.act(()=>tree.unmount());
  mockThread={...mockThread,data:{...mockThread.data,members:[{...person,canCoach:true}]}};
  renderer.act(()=>{tree=renderer.create(<SocialConversationScreen id="thread"/>)});
  expect(tree.root.findAllByProps({testID:'chat-coach-ring'}).length).toBeGreaterThan(0);
  expect(JSON.stringify(tree.toJSON())).toContain('Bạn bè');
 } finally {delete person.canCoach;}
});
it('retains SOCIAL draft, sheet and selected time across eight polls and transient failure; denial conceals',()=>{
 mockRows=[{id:'selected',body:'Tin giữ',senderId:'a',sentAt:'2026-12-10T08:52:00Z',readCount:0,recipientCount:1}];
 renderer.act(()=>{tree=renderer.create(<SocialConversationScreen id="thread"/>)});
 renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Nội dung tin nhắn'}).props.onChangeText('Bản nháp'));
 renderer.act(()=>tree.root.findByProps({testID:'message-bubble-selected'}).props.onPress());
 renderer.act(()=>tree.root.findByProps({testID:'chat-plus-button'}).props.onPress());
 renderer.act(()=>tree.root.findByProps({testID:'plus-tile-plan'}).props.onPress());
 for(let i=0;i<8;i++){
  mockThread={...mockThread,isError:i%2===0,error:i%2===0?new ApiError(503,'temporary'):null};
  renderer.act(()=>tree.update(<SocialConversationScreen id="thread"/>));
  expect(tree.root.findByProps({accessibilityLabel:'Nội dung tin nhắn'}).props.value).toBe('Bản nháp');
  expect(tree.root.findAllByProps({title:'Chia sẻ giáo án'}).length).toBeGreaterThan(0);
  expect(tree.root.findByProps({testID:'message-time-selected'}).props.children).toBe('15:52');
 }
 mockThread={...mockThread,isError:true,error:new ApiError(403,'denied')};
 renderer.act(()=>tree.update(<SocialConversationScreen id="thread"/>));
 expect(mockReplace).toHaveBeenCalledWith('/messages');
 expect(mockCache.resetQueries).toHaveBeenCalled();
 expect(tree.root.findAllByProps({accessibilityLabel:'Nội dung tin nhắn'})).toHaveLength(0);
 expect(tree.root.findAllByProps({title:'Chia sẻ giáo án'})).toHaveLength(0);
});

it('filters a friend who is also a student without merging threads', () => {
  mockCanCoach = true;
  mockRows = [{ id: 'social-b', title: 'Friend B', kind: 'DIRECT', members: [mockFriends[0].person], sendAllowed: true }];
  try {
    renderer.act(() => { tree = renderer.create(<MessengerScreen />); });
    const filter = (name: string) => renderer.act(() => tree.root.findByProps({ accessibilityLabel: name }).props.onPress());
    const visible = (label: string) => tree.root.findAllByProps({ accessibilityLabel: label }).length > 0;
    expect(visible('Xem lịch sử huấn luyện với Friend B · Hội thoại 1 · Chỉ đọc')).toBe(true);
    filter('Học viên');
    expect(visible('Mở trò chuyện bạn bè với Friend B')).toBe(false);
    expect(visible('Xem lịch sử huấn luyện với Friend B · Hội thoại 1 · Chỉ đọc')).toBe(true);
    filter('Bạn bè');
    expect(visible('Mở trò chuyện bạn bè với Friend B')).toBe(true);
    expect(visible('Xem lịch sử huấn luyện với Friend B · Hội thoại 1 · Chỉ đọc')).toBe(false);
  } finally { mockCanCoach = false; }
});

it.each([['DIRECT',true,true],['DIRECT',false,true],['GROUP',true,false]] as const)(
 'limits friend details to a connected social direct thread (%s, %s)', (kind,sendAllowed,visible)=>{
  mockThread={...mockThread,data:{...mockThread.data,kind,sendAllowed,members:[{id:'a',displayName:'Me'},mockFriends[0].person]}};
  renderer.act(()=>{tree=renderer.create(<SocialConversationScreen id="thread"/>);});
  renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Chi tiết cuộc trò chuyện'}).props.onPress());
  const rows=tree.root.findAllByProps({accessibilityLabel:'Thông tin bạn bè'});
  expect(rows.length>0).toBe(visible);
  if(visible){
   renderer.act(()=>rows[0].props.onPress());
   expect(tree.root.findAllByProps({label:'Yêu cầu huấn luyện'})).toHaveLength(0);
   expect(socialChatApi.open).not.toHaveBeenCalled();
  }
 });
it('keeps the friend entry aligned with search and separates multi-digit counts from filters',()=>{
 mockCanCoach=false;
 const original=mockFriends.length;
 try {
  for(let i=0;i<12;i++)mockFriends.push({...mockFriends[0],id:'pending-'+i,status:'PENDING',incoming:true});
  renderer.act(()=>{tree=renderer.create(<MessengerScreen/>);});
  const entry=tree.root.findByProps({accessibilityLabel:'Lời mời (12)'});
  expect(StyleSheet.flatten(entry.props.style)).toMatchObject({width:44,height:44});
 } finally {mockCanCoach=false;mockFriends.splice(original);}
});

it('uses the signed-in trainer role inside a personal student tab without switching roles',()=>{
 mockPersonalScope=true;mockCanCoach=true;
 try {
  openScanner();
  expect(tree.root.findByProps({accessibilityLabel:'Tất cả'})).toBeTruthy();
  expect(tree.root.findByProps({accessibilityLabel:'Học viên'})).toBeTruthy();
  expect(tree.root.findAllByProps({label:'Yêu cầu huấn luyện'})).toHaveLength(0);
 } finally {mockPersonalScope=false;mockCanCoach=false;}
});

it.each(['REQUEST','INVITE'] as const)('routes %s once, reconciles timeout and retries the same command without friendship',async action=>{
  const command = (action === 'REQUEST' ? coachingApi.requestTrainer : coachingApi.inviteStudent) as jest.Mock;
  command.mockReset().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({relationship:{id:'rel',requestedBy:'a',status:'PENDING'}});
  (socialChatApi.identify as jest.Mock).mockResolvedValue({action, person:{id:'peer',displayName:'Bạn mới'}});
  openScanner();
  const callback = cameraCallback();
  await renderer.act(async()=>{await Promise.all([callback({data:sample}),callback({data:sample})]);});
  expect(command).not.toHaveBeenCalled();
  const confirm = () => pressQr(action === 'REQUEST' ? 'Gửi yêu cầu huấn luyện' : 'Mời làm học viên');
  await renderer.act(async()=>confirm());
  expect(command).toHaveBeenCalledTimes(1);
  renderer.act(()=>tree.root.findByProps({label:'Quét lại'}).props.onPress());
  await renderer.act(async()=>cameraCallback()({data:sample}));
  await renderer.act(async()=>confirm());
  expect(command).toHaveBeenCalledTimes(2);
  expect(command.mock.calls[0][1]).toEqual(command.mock.calls[1][1]);
  expect(command.mock.calls[0][2].fromFriend).toBeUndefined();
  expect(tree.root.findByProps({label:'Xem hoặc hủy yêu cầu'})).toBeTruthy();
  expect(socialChatApi.request).not.toHaveBeenCalled();
});

it.each(['REQUEST','INVITE','UNSUPPORTED'] as const)('selecting a coaching PNG resolves %s once', async action => {
  mockCanCoach = action !== 'REQUEST';
  try {
    const code = 'A'.repeat(32);
    const raw = 'ai-fitness-coaching://coaching/qr?v=1&c=' + code;
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({canceled:false,assets:[{uri:'file:///qr.png'}]});
    (Camera.scanFromURLAsync as jest.Mock).mockResolvedValue([{data:raw}]);
    if (action === 'UNSUPPORTED') (socialChatApi.identify as jest.Mock).mockRejectedValueOnce(new Error('unsupported'));
    else (socialChatApi.identify as jest.Mock).mockResolvedValue({action,person:{id:'peer',displayName:'Peer'}});
    for (const command of [coachingApi.requestTrainer,coachingApi.inviteStudent]) {
      (command as jest.Mock).mockReset().mockResolvedValue({relationship:{id:'rel',status:'PENDING',requestedBy:'a'}});
    }
    openScanner();
    await renderer.act(async()=>tree.root.findByProps({label:'Chọn ảnh QR'}).props.onPress());
    expect(socialChatApi.identify).toHaveBeenCalledWith(code,expect.any(Function));
    expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
    expect(coachingApi.inviteStudent).not.toHaveBeenCalled();
    if(action!=='UNSUPPORTED') await renderer.act(async()=>pressQr(action==='REQUEST'?'Gửi yêu cầu huấn luyện':'Mời làm học viên'));
    expect(coachingApi.requestTrainer).toHaveBeenCalledTimes(action === 'REQUEST' ? 1 : 0);
    expect(coachingApi.inviteStudent).toHaveBeenCalledTimes(action === 'INVITE' ? 1 : 0);
    expect(socialChatApi.request).not.toHaveBeenCalled();
  } finally { mockCanCoach = false; }
});

const linkCode = 'q'.repeat(32);
const coachingUri = 'ai-fitness-coaching://coaching/qr?v=1&c=' + linkCode;
it.each([linkCode, 'b'.repeat(48), 'https://example.org/private', sample.replace('v=1','v=2'),
  coachingUri + '&v=2', coachingUri + '#x', coachingUri.replace('v=1','v=2')])(
  'rejects invalid camera and image payload locally %#', async data => {
    openScanner();
    await renderer.act(async () => cameraCallback()({data}));
    expect(socialChatApi.identify).not.toHaveBeenCalled();
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({canceled:false, assets:[{uri:'file:///test.png'}]});
    (Camera.scanFromURLAsync as jest.Mock).mockResolvedValueOnce([{data}]);
    await renderer.act(async () => pressQr('Chọn ảnh QR'));
    expect(socialChatApi.identify).not.toHaveBeenCalled();
    expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
    expect(coachingApi.inviteStudent).not.toHaveBeenCalled();
    expect(socialChatApi.request).not.toHaveBeenCalled();
  });
it.each(['SOCIAL_QR_INVALID','SOCIAL_QR_NOT_FOUND'])('does not blame network for %s', async errorCode => {
  openScanner();
  (socialChatApi.identify as jest.Mock).mockRejectedValueOnce(new ApiError(404,'', {errorCode} as never));
  await renderer.act(async () => cameraCallback()({data:sample}));
  expect(tree.root.findByProps({accessibilityRole:'alert'}).props.children).toBe('Mã QR không còn khả dụng. Hãy yêu cầu mã mới.');
});
it('replaces a mounted preview, discards late results and reopens after camera', async () => {
  let finish!: (result: unknown) => void;
  const next = {action:'REQUEST',person:{id:'new',displayName:'New peer'}};
  (socialChatApi.identify as jest.Mock).mockReturnValueOnce(new Promise(done=>{finish=done})).mockResolvedValue(next);
  mockRoute = {qr:'1',code:linkCode};
  await renderer.act(async () => {tree=renderer.create(<MessengerScreen/>);});
  const visit = async (route: typeof mockRoute) => {
    mockRoute=route;
    await renderer.act(async () => tree.update(<MessengerScreen/>));
  };
  await visit({qr:'1',code:'x'.repeat(32)});
  await renderer.act(async () => finish({action:'REQUEST',person:{id:'old',displayName:'Old peer'}}));
  expect(tree.root.findAllByProps({children:'New peer'}).length).toBeGreaterThan(0);
  expect(tree.root.findAllByProps({children:'Old peer'})).toHaveLength(0);
  expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
  renderer.act(()=>pressQr('Quét lại'));
  expect(cameraCallback()).toBeDefined();
  renderer.act(()=>tree.root.findByProps({title:'Quét mã QR'}).props.onClose());
  await visit({});
  await visit({qr:'1',code:linkCode});
  expect(tree.root.findByProps({label:'Gửi yêu cầu huấn luyện'})).toBeTruthy();
  expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
});

it.each([false,true])('uses the current QR pair after self scan, ignoring stale camera and history (coach=%s)', async coach => {
  mockCanCoach=coach;
  try {
    const self=coach?coachingUri:sample;
    const other=coach?sample:coachingUri;
    (ImagePicker.launchImageLibraryAsync as jest.Mock)
      .mockResolvedValueOnce({canceled:false,assets:[{uri:'file:///self.png'}]})
      .mockResolvedValueOnce({canceled:false,assets:[{uri:'file:///peer.png'}]});
    (Camera.scanFromURLAsync as jest.Mock).mockResolvedValueOnce([{data:self}]).mockResolvedValueOnce([{data:other}]);
    (socialChatApi.identify as jest.Mock).mockRejectedValueOnce(new ApiError(400,'',{errorCode:'SOCIAL_INVALID_TARGET'} as never))
      .mockResolvedValue({action:coach?'INVITE':'REQUEST',relationshipId:'current',person:{id:'peer',displayName:'Peer'}});
    (coachingApi.getRelationships as jest.Mock).mockResolvedValueOnce({items:[
      {status:'ENDED',id:'old',counterparty:{userId:'peer'}},
      {status:'ACTIVE',id:'current',studentId:coach?'peer':'a',trainerId:coach?'a':'peer',counterparty:{userId:'peer'}},
    ]});
    openScanner();
    const stale=cameraCallback();
    await renderer.act(async()=>pressQr('Chọn ảnh QR'));
    renderer.act(()=>pressQr('Quét lại'));
    await renderer.act(async()=>{
      const picked=pressQr('Chọn ảnh QR');
      pressQr('Chọn ảnh QR');
      stale({data:self});
      await picked;
    });
    expect(socialChatApi.identify).toHaveBeenCalledTimes(2);
    expect(socialChatApi.identify).toHaveBeenLastCalledWith(coach?sample:linkCode,expect.any(Function));
    expect(mockPush).not.toHaveBeenCalled();
    await renderer.act(async()=>pressQr('Xem quan hệ huấn luyện'));
    expect(mockPush).toHaveBeenCalledWith('/coaching/current');
    expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
    expect(coachingApi.inviteStudent).not.toHaveBeenCalled();
    expect(socialChatApi.request).not.toHaveBeenCalled();
  } finally { mockCanCoach=false; }
});

it.each([false,true])('never converts a stale existing relationship into a new QR command (coach=%s)',async coach=>{
  mockCanCoach=coach;
  try {
    (socialChatApi.identify as jest.Mock).mockResolvedValue({action:coach?'INVITE':'REQUEST',relationshipId:'gone',person:{id:'peer',displayName:'Peer'}});
    (coachingApi.getRelationships as jest.Mock).mockResolvedValueOnce({items:[]});
    openScanner();
    await renderer.act(async()=>cameraCallback()({data:coach?sample:coachingUri}));
    await renderer.act(async()=>pressQr('Xem quan hệ huấn luyện'));
    expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
    expect(coachingApi.inviteStudent).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(tree.root.findByProps({label:'Quét lại'})).toBeTruthy();
  } finally { mockCanCoach=false; }
});

it.each(['a','peer'])('keeps pending QR direction when requested by %s', async requestedBy=>{
  (socialChatApi.identify as jest.Mock).mockResolvedValue({action:'REQUEST',relationshipId:'pending',person:{id:'peer',displayName:'Peer'}});
  (coachingApi.getRelationships as jest.Mock).mockResolvedValueOnce({items:[
    {status:'PENDING',id:'pending',studentId:'a',trainerId:'peer',requestedBy,counterparty:{userId:'peer'}},
  ]});
  openScanner();
  await renderer.act(async()=>cameraCallback()({data:coachingUri}));
  await renderer.act(async()=>pressQr('Xem quan hệ huấn luyện'));
  if (requestedBy==='a') {
    expect(mockPush).not.toHaveBeenCalled();
    renderer.act(()=>pressQr('Xem hoặc hủy yêu cầu'));
  }
  expect(mockPush).toHaveBeenCalledWith('/coaching/pending');
  expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
  expect(coachingApi.inviteStudent).not.toHaveBeenCalled();
});

it('rechecks the exact relationship before opening an external QR preview', async()=>{
  mockRoute={qr:'1',code:linkCode};
  const target={action:'REQUEST',person:{id:'peer',displayName:'Peer'}};
  (socialChatApi.identify as jest.Mock).mockResolvedValueOnce({...target,relationshipId:'old'}).mockResolvedValueOnce(target);
  await renderer.act(async()=>{tree=renderer.create(<MessengerScreen/>);});
  await renderer.act(async()=>pressQr('Xem quan hệ huấn luyện'));
  expect(tree.root.findByProps({label:'Quét lại'})).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
  expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
});

it.each(['PENDING','ACTIVE','PAUSED'])('opens existing %s without sending or accepting', async status => {
  (socialChatApi.identify as jest.Mock).mockResolvedValue({action:'REQUEST',person:{id:'peer',displayName:'Peer'}});
  (coachingApi.getRelationships as jest.Mock).mockResolvedValueOnce({items:[
    {status, id:'existing',requestedBy:'peer',counterparty:{userId:'peer'}},
  ]});
  openScanner();
  await renderer.act(async () => cameraCallback()({data:coachingUri}));
  await renderer.act(async()=>pressQr('Gửi yêu cầu huấn luyện'));
  expect(mockPush).toHaveBeenCalledWith('/coaching/existing');
  expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
  expect(coachingApi.inviteStudent).not.toHaveBeenCalled();
  expect(socialChatApi.request).not.toHaveBeenCalled();
});

it.each(['peer','other'])('confirms an external preview only for the same person (%s)', async id => {
  mockRoute = {qr:'1',code:linkCode};
  const peer = {action:'REQUEST',person:{id:'peer',displayName:'Peer'}};
  (socialChatApi.identify as jest.Mock).mockResolvedValueOnce(peer).mockResolvedValueOnce({...peer,person:{...peer.person,id}});
  (coachingApi.requestTrainer as jest.Mock).mockResolvedValueOnce({relationship:{id:'r',requestedBy:'a',status:'PENDING'}});
  await renderer.act(async () => {tree=renderer.create(<MessengerScreen/>);});
  expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
  const confirm = tree.root.findByProps({label:'Gửi yêu cầu huấn luyện'}).props.onPress;
  await renderer.act(async () => {confirm();confirm();});
  expect(coachingApi.requestTrainer).toHaveBeenCalledTimes(id === 'peer' ? 1 : 0);
  expect(socialChatApi.request).not.toHaveBeenCalled();
});
it('ignores an external response after switching to camera', async () => {
  mockRoute = {qr:'1',code:linkCode};
  let finish!: (result: unknown) => void;
  (socialChatApi.identify as jest.Mock).mockReturnValueOnce(new Promise(done=>{finish=done}));
  await renderer.act(async () => {tree=renderer.create(<MessengerScreen/>);});
  renderer.act(()=>pressQr('Quét lại'));
  await renderer.act(async () => finish({action:'REQUEST',person:{id:'old',displayName:'Old peer'}}));
  expect(cameraCallback()).toBeDefined();
  expect(tree.root.findAllByProps({children:'Old peer'})).toHaveLength(0);
  expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
});

it('never sends a stale friend confirmation after switching to the camera', async () => {
  (socialChatApi.identify as jest.Mock).mockResolvedValue({action:'FRIEND',person:{id:'peer',displayName:'Peer'}});
  openScanner();
  await renderer.act(async () => cameraCallback()({data:sample}));
  const stale = tree.root.findByProps({label:'Gửi lời mời kết bạn'}).props.onPress;
  renderer.act(()=>pressQr('Quét lại'));
  renderer.act(()=>stale());
  expect(socialChatApi.request).not.toHaveBeenCalled();
});
it('rejects malformed link parameters before preview', async () => {
  mockRoute = {qr:'1',code:'invalid'};
  await renderer.act(async () => {tree=renderer.create(<MessengerScreen/>);});
  expect(socialChatApi.identify).not.toHaveBeenCalled();
  expect(tree.root.findByProps({label:'Quét lại'})).toBeTruthy();
});

describe('inbox history for the same friend and coaching partner', () => {
  const open = (label: string) => renderer.act(() => tree.root.findByProps({accessibilityLabel: label}).props.onPress());
  const labels = () => Array.from(new Set<string>(tree.root.findAll(n =>
    n.props.accessibilityRole === 'button' && n.props.accessibilityLabel?.startsWith('Xem lịch sử')
  ).map(n => n.props.accessibilityLabel)));
  const search = (value: string) => renderer.act(() =>
    tree.root.findByProps({accessibilityLabel:'Tìm người trò chuyện'}).props.onChangeText(value));
  const row = (id: string, createdAt?: string, sendAllowed = false) => ({
    id, coachingPeriodId:'period-'+id, counterpartyName:'Friend B', sendAllowed, createdAt,
    studentId:mockCanCoach?'b':'a', trainerId:mockCanCoach?'a':'b',
  });
  afterEach(() => {mockCanCoach=false;});
  it.each([false,true])('uses one card with the unified preview and unread count (trainer=%s)',trainer=>{
    mockCanCoach=trainer;
    mockRows=[{id:'friend',kind:'DIRECT',sendAllowed:true,title:'Friend B',members:[mockFriends[0].person]}];
    mockCoachingPages=[[row('current',undefined,true),row('old-a','2026-10-03T05:00:00Z')]];
    mockDialogues=[{id:'current',peer:'b',sources:['current','old-a','friend'],socialId:'friend',lastMessage:'Nội dung mới',unread:3}];
    try {
      renderer.act(()=>{tree=renderer.create(<MessengerScreen/>);});
      expect(labels()).toEqual([]);
      expect(JSON.stringify(tree.toJSON())).toContain('Nội dung mới');
      expect(tree.root.findAllByProps({accessibilityLabel:'Mở trò chuyện bạn bè với Friend B · 3 tin chưa đọc'})).toHaveLength(0);
      open('Mở trò chuyện huấn luyện hiện tại với Friend B · 3 tin chưa đọc');
      expect(mockPush).toHaveBeenLastCalledWith('/chat/current');
    }finally{mockDialogues=[];}
  });
  it.each([false,true])('hides the duplicate friend card during coaching, including search (trainer=%s)', trainer => {
    mockCanCoach=trainer;
    mockRows=[{id:'friend',kind:'DIRECT',sendAllowed:true,title:'Friend B',members:[mockFriends[0].person]}];
    mockCoachingPages=[[row('current',undefined,true),row('old-a','2026-10-03T05:00:00Z'),row('old-b','2026-09-04T08:00:00Z')]];
    if (!trainer) mockPeriods=[{id:'period-old-a',mode:'HUMAN_COACH',trainerId:'b',startedAt:'2026-10-01T01:00:00Z'}];
    renderer.act(()=>{tree=renderer.create(<MessengerScreen/>);});
    const history=labels();
    expect(history).toHaveLength(2);
    expect(history[0]).toContain(trainer?'Tạo hội thoại':'Bắt đầu kỳ');
    expect(history[1]).toContain('Tạo hội thoại');
    for (const label of history) {
      expect(label).toContain('Chỉ đọc');
      expect(label).toContain('2026');
      expect(label).not.toContain('old-');
    }
    search('không khớp');
    expect(labels()).toEqual([]);
    search('friend b');
    const destinations = [
      ['Mở trò chuyện huấn luyện hiện tại với Friend B','/chat/current'],
      [history[0],'/chat/old-a'],[history[1],'/chat/old-b'],

    ];
    expect(tree.root.findAllByProps({accessibilityLabel:'Mở trò chuyện bạn bè với Friend B'})).toHaveLength(0);
    for (const [label,path] of destinations) {
      open(label);
      expect(mockPush).toHaveBeenLastCalledWith(path);
      renderer.act(()=>tree.update(<MessengerScreen/>));
      expect(labels()).toEqual(history);
    }
    open('Bạn bè');
    expect(labels()).toEqual([]);
    open(trainer?'Học viên':'Tất cả');
    expect(labels()).toEqual(history);
    expect(socialChatApi.send).not.toHaveBeenCalled();
  });
  it.each([undefined,'2026-12-01T12:00:00Z'])('keeps missing or tied timestamps distinct across overlapping pages (%s)', stamp => {
    mockCanCoach=true;
    const first=row('first',stamp);
    mockCoachingPages=[[first]];
    renderer.act(()=>{tree=renderer.create(<MessengerScreen/>);});
    const initial=labels();
    expect(initial).toHaveLength(1);
    mockCoachingPages=[[first],[first,row('second',stamp)]];
    renderer.act(()=>tree.update(<MessengerScreen/>));
    const all=labels();
    expect(all).toHaveLength(2);
    expect(all[0]).toBe(initial[0]);
    open('Bạn bè'); open('Học viên'); search('Friend');
    expect(labels()).toEqual(all);
    open(all[1]);
    expect(mockPush).toHaveBeenLastCalledWith('/chat/second');
  });
});

describe('DIRECT history labels use only an accepted peer', () => {
  it.each(['BLOCKED_BY_ME','BLOCKED_BY_PEER','LOADING','ACCEPTED'])('%s with and without a last message', state => {
    const prior = mockFriends[0];
    mockConnectionsPending = state === 'LOADING';
    mockFriends[0] = {...prior, status:state.startsWith('BLOCKED')?'BLOCKED':state, blockedByMe:state==='BLOCKED_BY_ME'};
    try {
      const accepted = state==='ACCEPTED';
      const allowed = state==='LOADING';
      const label = (accepted?'Mở trò chuyện bạn bè với ':'Mở trò chuyện trực tiếp với ') + 'Friend B' + (allowed?'':' · Chỉ đọc');
      for (const lastMessage of ['', 'Tin trước đây']) {
        mockRows=[{id:'direct',kind:'DIRECT',members:[{id:'a',displayName:'Me'},prior.person],title:'Friend B',sendAllowed:allowed,lastMessage}];
        renderer.act(()=>{tree=renderer.create(<MessengerScreen/>);});
        const item=tree.root.findByProps({accessibilityLabel:label});
        const body=item.findAll(n=>typeof n.props.children==='string').map(n=>n.props.children).join(' ');
        if (lastMessage) expect(body).toContain(lastMessage);
        if (!allowed) expect(body).toContain('Chỉ đọc');
        expect(body).not.toMatch(/chặn|Bắt đầu trò chuyện/i);
        renderer.act(()=>item.props.onPress());
        expect(mockPush).toHaveBeenLastCalledWith('/social-chat/direct');
        renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Bạn bè'}).props.onPress());
        expect(tree.root.findAllByProps({accessibilityLabel:label}).length>0).toBe(accepted);
        renderer.act(()=>tree.unmount());
      }
    } finally { mockConnectionsPending=false;mockFriends[0]=prior; }
  });
});

it.each([true, false])('removes coaching management and keeps QR for coach=%s', coach => {
  mockCanCoach = coach;
  try {
    renderer.act(() => { tree = renderer.create(<MessengerScreen />); });
    expect(JSON.stringify(tree.toJSON())).not.toContain('Quản lý huấn luyện');
    expect(tree.root.findByProps({testID:'messenger-qr'})).toBeTruthy();
  } finally { mockCanCoach = false; }
});

it.each([['Xóa bạn', 'REMOVE'], ['Chặn', 'BLOCK']])('confirms %s only after explicit choice', async (label, action) => {
  mockThread.data = {id:'thread', title:'Friend B', kind:'DIRECT', members:[mockFriends[0].person], sendAllowed:true};
  renderer.act(() => { tree = renderer.create(<SocialConversationScreen id="thread" />); });
  renderer.act(() => tree.root.findByProps({accessibilityLabel:'Chi tiết cuộc trò chuyện'}).props.onPress());
  const press = (name:string) => (tree.root.findAllByProps({label:name})[0]??tree.root.findByProps({accessibilityLabel:name})).props.onPress();
  renderer.act(() => press(label));
  renderer.act(() => press('Hủy'));
  expect(socialChatApi.decide).not.toHaveBeenCalled();
  renderer.act(() => press(label));
  (socialChatApi.decide as jest.Mock).mockResolvedValueOnce({});
  await renderer.act(async () => press(label));
  expect(socialChatApi.decide).toHaveBeenCalledWith('ab', expect.objectContaining({action, expectedVersion:1}), expect.any(Function));
  if (action === 'REMOVE') expect(mockReplace).toHaveBeenCalledWith('/messages');
  else expect(mockCache.setQueryData).toHaveBeenCalled();
});

it('drops all send and retry controls when the peer blocks, restores them after sync', () => {
  renderer.act(() => { tree = renderer.create(<SocialConversationScreen id="thread" />); });
  for (const sendAllowed of [false, true]) {
    mockThread.data = {...mockThread.data, sendAllowed};
    renderer.act(() => tree.update(<SocialConversationScreen id="thread" />));
    expect(tree.root.findAllByProps({testID:'chat-composer-row'}).length > 0).toBe(sendAllowed);
    expect(tree.root.findAllByProps({label:'Bỏ chặn'})).toHaveLength(0);
  }
});

it.each(['mine','peer','accepted','group','other'])('scopes unblock to the correct direct conversation: %s', async state => {
  const prior = mockFriends[0];
  mockFriends[0] = {...prior, status:state === 'accepted' ? 'ACCEPTED' : 'BLOCKED', blockedByMe:state !== 'peer' && state !== 'accepted'};
  try {
    renderer.act(() => { tree = renderer.create(<MessengerScreen />); });
    renderer.act(() => tree.root.findByProps({testID:'messenger-friends'}).props.onPress());
    expect(tree.root.findAllByProps({label:'Đã chặn'})).toHaveLength(0);
    expect(tree.root.findAllByProps({label:'Bỏ chặn'})).toHaveLength(0);
    renderer.act(() => tree.unmount());
    mockThread.data = {id:'thread', title:'Friend', kind:state === 'group' ? 'GROUP' : 'DIRECT',
      members:[state === 'other' ? mockFriends[1].person : prior.person], sendAllowed:state === 'accepted'};
    renderer.act(() => { tree = renderer.create(<SocialConversationScreen id="thread" />); });
    expect(tree.root.findAllByProps({label:'Bỏ chặn'})).toHaveLength(0);
    renderer.act(() => tree.root.findByProps({accessibilityLabel:'Chi tiết cuộc trò chuyện'}).props.onPress());
    if (state === 'mine') {
      expect(tree.root.findAllByProps({label:'Chặn'})).toHaveLength(0);
      expect(tree.root.findAllByProps({label:'Xóa bạn'})).toHaveLength(0);
      (socialChatApi.decide as jest.Mock).mockResolvedValueOnce({...prior,version:2});
      await renderer.act(async () => tree.root.findByProps({label:'Bỏ chặn'}).props.onPress());
      expect(socialChatApi.decide).toHaveBeenCalledWith('ab',expect.objectContaining({action:'UNBLOCK',expectedVersion:1}),expect.any(Function));
      expect(mockCache.invalidateQueries).toHaveBeenCalledWith({queryKey:['social','a']});
      expect(mockReplace).not.toHaveBeenCalled();
    }
    expect(tree.root.findAllByProps({label:'Bỏ chặn'})).toHaveLength(0);
  } finally { mockFriends[0] = prior; }
});

it('offers a blocked contact before the last page and replaces the fallback with the real thread', () => {
  const prior = mockFriends[0];
  mockFriends[0] = {...prior, status:'BLOCKED', blockedByMe:true};
  mockMoreThreads = true;
  const fallback = 'Mở trò chuyện với Friend B · Bạn đã chặn';
  try {
    renderer.act(() => { tree = renderer.create(<MessengerScreen />); });
    expect(tree.root.findByProps({accessibilityLabel:fallback})).toBeTruthy();
    expect(tree.root.findAllByProps({label:'Bỏ chặn'})).toHaveLength(0);
    mockRows = [{id:'direct',kind:'DIRECT',title:'Friend B',members:[prior.person],sendAllowed:false}];
    renderer.act(() => tree.update(<MessengerScreen />));
    expect(tree.root.findAllByProps({accessibilityLabel:fallback})).toHaveLength(0);
    renderer.act(() => tree.root.findByProps({accessibilityLabel:'Mở trò chuyện trực tiếp với Friend B · Chỉ đọc'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/social-chat/direct');
  } finally { mockFriends[0] = prior; }
});

it('opens legacy block details without reading hidden messages and retries the same command', async () => {
  const prior = mockFriends[0];
  mockFriends[0] = {...prior, status:'BLOCKED', blockedByMe:true};
  try {
    mockRows = [];
    renderer.act(() => { tree = renderer.create(<MessengerScreen />); });
    renderer.act(() => tree.root.findByProps({accessibilityLabel:'Mở trò chuyện với Friend B · Bạn đã chặn'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/social-chat/blocked/ab');
    renderer.act(() => tree.update(<RestrictedConversationScreen id="ab" />));
    expect(tree.root.findAllByProps({label:'Bỏ chặn'})).toHaveLength(0);
    expect(tree.root.findAllByProps({testID:'chat-composer-row'})).toHaveLength(0);
    renderer.act(() => tree.root.findByProps({accessibilityLabel:'Chi tiết cuộc trò chuyện'}).props.onPress());
    const decide = socialChatApi.decide as jest.Mock;
    decide.mockRejectedValueOnce(new ApiError(503,'offline')).mockResolvedValueOnce({...prior,status:'CANCELLED'});
    await renderer.act(async () => tree.root.findByProps({label:'Bỏ chặn'}).props.onPress());
    await renderer.act(async () => tree.root.findByProps({label:'Thử lại'}).props.onPress());
    expect(decide.mock.calls[0][1]).toEqual(decide.mock.calls[1][1]);
    expect(mockReplace).toHaveBeenCalledWith('/messages');
  } finally { mockFriends[0] = prior; }
});

it('keeps the conversation when remove fails', async () => {
  mockThread.data = {id:'thread', title:'Friend B', kind:'DIRECT', members:[mockFriends[0].person], sendAllowed:true};
  renderer.act(() => { tree = renderer.create(<SocialConversationScreen id="thread" />); });
  renderer.act(() => tree.root.findByProps({accessibilityLabel:'Chi tiết cuộc trò chuyện'}).props.onPress());
  const remove = () => (tree.root.findAllByProps({label:'Xóa bạn'})[0]??tree.root.findByProps({accessibilityLabel:'Xóa bạn'})).props.onPress();
  renderer.act(remove);
  (socialChatApi.decide as jest.Mock).mockRejectedValueOnce(new ApiError(409,'conflict'));
  await renderer.act(async () => remove());
  expect(mockReplace).not.toHaveBeenCalled();
  expect(mockCache.setQueryData).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({accessibilityRole:'alert'}).length).toBeGreaterThan(0);
});

it('previews a social QR link and rechecks the 48-character code before requesting', async () => {
  mockRoute = {qr:'1', code:'b'.repeat(48)};
  (socialChatApi.identify as jest.Mock).mockResolvedValue({action:'FRIEND', person:{id:'peer', displayName:'Peer'}});
  await renderer.act(async () => { tree=renderer.create(<MessengerScreen/>); });
  expect(socialChatApi.identify).toHaveBeenCalledWith(mockRoute.code,expect.any(Function));
  expect(socialChatApi.request).not.toHaveBeenCalled();
  await renderer.act(async () => { await pressQr('Gửi lời mời kết bạn'); });
  expect(socialChatApi.identify).toHaveBeenCalledTimes(2);
  expect(socialChatApi.request).toHaveBeenCalledTimes(1);
});

it('does not send read receipts for incoming rows while reading older messages',async()=>{
 (useFocusEffect as jest.Mock).mockImplementation(function useMockFocus(fn){React.useEffect(fn,[fn])});
 mockRows=[{id:'previous',body:'one',senderId:'b',sentAt:'2026-12-16T00:00:00Z'}];
 await renderer.act(async()=>{tree=renderer.create(<SocialConversationScreen id="thread"/>)});
 const layout=(id:string,y:number)=>tree.root.findAllByProps({testID:'message-row-'+id})[0].props.onLayout({nativeEvent:{layout:{y,height:60}}});
 renderer.act(()=>{layout('previous',1900)});
 expect(socialChatApi.markRead).not.toHaveBeenCalled();
 (socialChatApi.markRead as jest.Mock).mockClear();
 const scroll=tree.root.findAll(n=>!!n.props.onScrollBeginDrag && !!n.props.onScroll)[0];
 renderer.act(()=>{scroll.props.onScrollBeginDrag();scroll.props.onScroll({nativeEvent:{contentOffset:{y:350},contentSize:{height:2000},layoutMeasurement:{height:500}}})});
 mockRows=[{id:'unseen',body:'two',senderId:'b',sentAt:'2026-12-16T00:00:01Z'},...mockRows];
 await renderer.act(async()=>{tree.update(<SocialConversationScreen id="thread"/>)});
 renderer.act(()=>layout('unseen',2000));
 expect(tree.root.findAllByProps({testID:'chat-scroll-to-bottom'}).length).toBeGreaterThan(0);
 expect(socialChatApi.markRead).not.toHaveBeenCalled();
 await renderer.act(async()=>{scroll.props.onScroll({nativeEvent:{contentOffset:{y:1560},contentSize:{height:2060},layoutMeasurement:{height:500}}})});
 expect(socialChatApi.markRead).toHaveBeenCalledWith('thread',expect.any(Function),'unseen');
 (useFocusEffect as jest.Mock).mockReset();
});

it('keeps two students without messages, suppresses only an exact conversation period',()=>{
  mockCanCoach=true;
  mockContacts=['p','q'].map(id=>({id,periodId:id,status:'ACTIVE',trainerId:'a',studentId:id,counterparty:{userId:id,displayName:'An'}}));
  mockCoachingPages=[[{id:'old',trainerId:'a',studentId:'p',coachingPeriodId:'past',sendAllowed:false}]];
  try {
    renderer.act(()=>{tree=renderer.create(<MessengerScreen/>);});
    renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Học viên'}).props.onPress());
    for(const id of ['p','q']) expect(tree.root.findByProps({testID:'coaching-contact-'+id})).toBeTruthy();
    renderer.act(()=>tree.root.findByProps({testID:'coaching-contact-p'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/chat/new?studentId=p&periodId=p');
    mockCoachingPages.push([{id:'thread',trainerId:'a',studentId:'p',coachingPeriodId:'p',sendAllowed:true}]);
    renderer.act(()=>tree.update(<MessengerScreen/>));
    expect(tree.root.findAllByProps({testID:'coaching-contact-p'})).toHaveLength(0);
    expect(tree.root.findByProps({testID:'coaching-contact-q'})).toBeTruthy();
  } finally {mockCanCoach=false;mockContacts=[];}
});
it('offers two-tap accept only on actionable incoming coaching requests',()=>{
  mockInvites=[{id:'r',status:'PENDING',trainerId:'t',studentId:'a',direction:'INCOMING',canAccept:true,version:2,counterparty:{userId:'t',displayName:'An'}}];
  try {
    renderer.act(()=>{tree=renderer.create(<MessengerScreen/>);});
    renderer.act(()=>tree.root.findByProps({label:'Chấp nhận'}).props.onPress());
    expect(tree.root.findByProps({label:'Xác nhận'})).toBeTruthy();
    renderer.act(()=>tree.root.findByProps({label:'Quay lại'}).props.onPress());
    mockInvites=[{...mockInvites[0],canAccept:false}];
    renderer.act(()=>tree.update(<MessengerScreen/>));
    expect(tree.root.findAllByProps({label:'Chấp nhận'})).toHaveLength(0);
    expect(tree.root.findByProps({label:'Từ chối'})).toBeTruthy();
  } finally {mockInvites=[];}
});

it.each(['ASSIGNED','NOT_ACCEPTING','UNAVAILABLE','PAUSED'] as const)('never offers a new command when QR says %s',async status=>{
  (socialChatApi.identify as jest.Mock).mockResolvedValue({action:'REQUEST',person:{id:'peer',displayName:'An'},
    relationshipId:status==='PAUSED'?'paused':null,connection:{status,canSend:false}});
  openScanner();
  await renderer.act(async()=>cameraCallback()({data:coachingUri}));
  expect(tree.root.findAllByProps({label:'Gửi yêu cầu huấn luyện'})).toHaveLength(0);
  expect(tree.root.findAllByProps({label:'Chọn ảnh QR'})).toHaveLength(0);
  expect(tree.root.findAllByProps({testID:'social-qr-camera'})).toHaveLength(0);
  expectNoTextInViews();
  expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
  if(status==='PAUSED')expect(tree.root.findByProps({label:'Xem quan hệ'})).toBeTruthy();
});
it.each([true,false])('allows friendship via QR without replacing an existing trainer (coach=%s)',async coach=>{
  mockCanCoach=coach;
  try {
    (socialChatApi.identify as jest.Mock).mockResolvedValue({action:coach?'INVITE':'REQUEST',
      person:{id:'peer',displayName:'An',canCoach:!coach},relationshipId:null,
      connection:{status:coach?'UNAVAILABLE':'ASSIGNED',canSend:false}});
    openScanner();
    await renderer.act(async()=>cameraCallback()({data:coachingUri}));
    expect(socialChatApi.request).not.toHaveBeenCalled();
    await renderer.act(async()=>pressQr('Gửi lời mời kết bạn'));
    expect(socialChatApi.request).toHaveBeenCalledWith(expect.objectContaining({userId:'peer'}),expect.any(Function));
    expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
    expect(coachingApi.inviteStudent).not.toHaveBeenCalled();
  } finally {mockCanCoach=false;}
});
it('reconciles a committed invitation after response loss without a second write',async()=>{
  const ready={action:'INVITE',person:{id:'peer',displayName:'An'},connection:{status:'READY',canSend:true}};
  (socialChatApi.identify as jest.Mock).mockResolvedValueOnce(ready).mockResolvedValueOnce(ready)
    .mockResolvedValueOnce({...ready,relationshipId:'new',connection:{status:'PENDING',direction:'OUTGOING',version:0,canSend:false}});
  (coachingApi.inviteStudent as jest.Mock).mockReset().mockRejectedValueOnce(new Error('timeout'));
  openScanner();
  await renderer.act(async()=>cameraCallback()({data:sample}));
  const send=tree.root.findByProps({label:'Mời làm học viên'}).props.onPress;
  expectNoTextInViews();
  await renderer.act(async()=>{await Promise.all([send(),send()]);});
  expect(coachingApi.inviteStudent).toHaveBeenCalledTimes(1);
  expect(socialChatApi.identify).toHaveBeenCalledTimes(3);
  expect(tree.root.findAllByProps({testID:'gymstar-sheet-close'})).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain('Đã gửi · Chờ xác nhận · An');
});

it('filters unread direct chats without suggesting unused contacts',()=>{
 mockRows=[{id:'existing',kind:'DIRECT',title:'Tin mới',members:[{id:'a'},mockFriends[0].person],lastMessage:'Hello',unread:2,sendAllowed:true}];
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Chưa đọc'}).props.onPress());
 expect(tree.root.findAllByProps({testID:'messenger-contact-c'})).toHaveLength(0);
 expect(JSON.stringify(tree.toJSON())).toContain('Tin mới');
 renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Tất cả'}).props.onPress());
 expect(tree.root.findByProps({testID:'messenger-contact-c'})).toBeTruthy();
});

it('uses calendar dates in Vietnam across midnight and New Year',()=>{
 const now=new Date('2026-12-31T17:03:00Z');
 expect(inboxTime('2026-12-31T17:00:00Z',now)).toBe('00:00');
 expect(inboxTime('2026-12-31T16:59:00Z',now)).toBe('Hôm qua');
 expect(inboxTime('2026-12-30T12:00:00Z',now)).toBe('30/12/2026');
 expect(inboxTime(null,now)).toBe('');
});
