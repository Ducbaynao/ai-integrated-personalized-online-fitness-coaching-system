import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { coachingApi } from '@/services/coachingApi';
import { ApiError } from '@/types/auth';
import React from 'react';
import renderer from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';
import { MessengerScreen, SocialConversationScreen } from '@/features/chat/MessengerScreen';
import { socialChatApi } from '@/services/socialChatApi';
import { Camera } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
const mockPush=jest.fn(); const mockReplace=jest.fn();
const mockSaveImage = jest.fn();
let mockQrUri: string | undefined;
jest.mock('@/features/coaching/useCoachingQrImageExport', () => ({
 useCoachingQrImageExport: () => ({saveImage: mockSaveImage}),
}));
const mockCache={ invalidateQueries:jest.fn(async()=>{}), removeQueries:jest.fn() };
const mockFriends=[{id:'ab',person:{id:'b',displayName:'Friend B'},status:'ACCEPTED',incoming:false,blockedByMe:false,version:1},{id:'ac',person:{id:'c',displayName:'Friend C'},status:'ACCEPTED',incoming:false,blockedByMe:false,version:1}];
let mockOnline: string[] = [];
let mockCanCoach = false;
let mockPersonalScope = false;
let mockFriendState = 'READY';
jest.mock('@/services/coachingApi',()=>({
 ...jest.requireActual('@/services/coachingApi'),
 coachingApi:{...jest.requireActual('@/services/coachingApi').coachingApi,requestTrainer:jest.fn(),inviteStudent:jest.fn()}
}));
let mockRows: object[] = [];
let mockPermission = { granted: true, canAskAgain: true };
const mockRequestPermission = jest.fn(async () => ({ granted: false }));
const mockCameraView = (props: object) => <View {...props} />;
let mockThread: {error?:unknown;data:object|undefined;isSuccess:boolean;isError:boolean;isPending:boolean;refetch:jest.Mock};
jest.mock('expo-router',()=>({useRouter:()=>({push:mockPush,replace:mockReplace,canGoBack:()=>false}),useFocusEffect:jest.fn()}));
jest.mock('@/features/auth/AuthContext',()=>({useAuth:()=>({user:{id:'a',capabilities:{canCoach:mockCanCoach}},activeCapability:mockCanCoach&&!mockPersonalScope?'TRAINER':'STUDENT',sessionCapability:mockPersonalScope?'TRAINER':undefined})}));
jest.mock('@/features/chat/useChatUpdates',()=>({useChatUpdates:()=>mockOnline}));
jest.mock('expo-camera',()=>({Camera:{scanFromURLAsync:jest.fn()},CameraView:(props:object)=>mockCameraView(props),useCameraPermissions:()=>[mockPermission,mockRequestPermission]}));
jest.mock('expo-image-picker',()=>({launchImageLibraryAsync:jest.fn()}));
jest.mock('@tanstack/react-query',()=>({
 useQueryClient:()=>mockCache,
 useQuery:({queryKey}:{queryKey:string[]})=>queryKey[0]==='friend-coaching'
 ? {data:{userId:'b',student:true,trainer:true,state:mockFriendState,relationshipId:mockFriendState==='READY'?null:'relation',direction:'INCOMING'},refetch:jest.fn()}
 :queryKey.at(-1)==='my-qr'?{data:mockQrUri?{qrUri:mockQrUri}:undefined,isError:false}:queryKey.at(-1)==='connections'?{data:mockFriends,refetch:jest.fn()}:queryKey.at(-1)==='detail'?mockThread:{data:undefined,refetch:jest.fn()},
 useInfiniteQuery:({queryKey}:{queryKey:string[]})=>({data:{pages:[{items:queryKey[0]==='social'?mockRows:mockCanCoach?[{id:'coaching-b',trainerId:'a',studentId:'b',counterpartyName:'Friend B',sendAllowed:false}]:[],hasMore:false,page:0}]},isSuccess:true,isPending:false,isError:false,hasNextPage:false,refetch:jest.fn()})
}));
jest.mock('@/services/socialChatApi',()=>({socialChatApi:{open:jest.fn(),group:jest.fn(),send:jest.fn(),resolve:jest.fn(),request:jest.fn(),decide:jest.fn(),markRead:jest.fn(async()=>{}),leave:jest.fn()}}));
let tree:renderer.ReactTestRenderer;
beforeEach(()=>{jest.clearAllMocks();
 (socialChatApi.resolve as jest.Mock).mockReset();
 (ImagePicker.launchImageLibraryAsync as jest.Mock).mockReset();
 (Camera.scanFromURLAsync as jest.Mock).mockReset();
 mockRows=[];mockOnline=[];mockPermission={granted:true,canAskAgain:true};mockThread={data:{id:'thread',title:'Friend B',kind:'DIRECT',members:[],sendAllowed:true},isSuccess:true,isError:false,isPending:false,refetch:jest.fn()};});
afterEach(()=>renderer.act(()=>tree?.unmount()));
it('keeps the horizontal avatar strip alongside unmessaged friend cards',()=>{
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 for(const testID of ['messenger-qr','messenger-create-group'])expect(tree.root.findByProps({testID}).props.accessibilityRole).toBe('button');
 expect(tree.root.findAllByProps({testID:'messenger-choose-contact'})).toHaveLength(0);
 for(const id of ['b','c']) expect(tree.root.findByProps({testID:`messenger-contact-${id}`}).props.accessibilityRole).toBe('button');
 expect(tree.root.findByProps({testID:'messenger-avatar-strip'}).props.horizontal).toBe(true);
 for(const id of ['b','c'])expect(tree.root.findByProps({testID:`messenger-avatar-${id}`})).toBeTruthy();
 const horizontalAvatar = tree.root.findByProps({testID:'messenger-avatar-b'}).findAll(node => node.props.style && StyleSheet.flatten(node.props.style).borderRadius === 35);
 expect(horizontalAvatar.length).toBeGreaterThan(0);
 expect(StyleSheet.flatten(horizontalAvatar[0].props.style).width).toBe(70);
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
  expect(tree.root.findByProps({testID:'messenger-avatar-b'})).toBeTruthy();
 } finally {mockFriends[0].person.displayName=old;}
});
it('renders existing direct conversations once and searches their participant names',()=>{
 mockRows=[{id:'existing',kind:'DIRECT',title:'Tên hội thoại',members:[{id:'a',displayName:'Me'},mockFriends[0].person],lastMessage:'Hello',unread:0}];
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 expect(tree.root.findAllByProps({testID:'messenger-contact-b'})).toHaveLength(0);
 expect(tree.root.findByProps({testID:'messenger-avatar-b'})).toBeTruthy();
 renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Tìm người trò chuyện'}).props.onChangeText('friend b'));
 expect(tree.root.findByProps({accessibilityLabel:'Mở Tên hội thoại'})).toBeTruthy();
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
 for(const label of ['Quay lại kết nối','Xem người dùng','Quét QR','Dừng camera'])expect(tree.root.findAllByProps({label})).toHaveLength(0);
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
  expect(tree.root.findByProps({label:'Lời mời kết bạn (1)'})).toBeTruthy();
  renderer.act(()=>tree.root.findByProps({label:'Lời mời kết bạn (1)'}).props.onPress());
  const labels=tree.root.findAll(node=>!!node.props.label).map(node=>node.props.label);
  expect(labels).toContain('Từ chối');
  expect(labels).toContain('Hủy lời mời');
  expect(labels.indexOf('Đồng ý')).toBeLessThan(labels.indexOf('Hủy lời mời'));
  await renderer.act(async()=>tree.root.findByProps({label:'Đồng ý'}).props.onPress());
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
 (socialChatApi.resolve as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({id:'peer',displayName:'Peer'});
 openScanner();
 const first=cameraCallback();
 await renderer.act(async()=>{first({data:sample})});
 await renderer.act(async()=>{first({data:sample})});
 expect(socialChatApi.resolve).toHaveBeenCalledTimes(1);
 renderer.act(()=>pressQr(label));
 if(label==='QR của tôi') renderer.act(()=>pressQr(label));
 await renderer.act(async()=>{cameraCallback()({data:sample})});
 expect(socialChatApi.resolve).toHaveBeenCalledTimes(2);
 expect(tree.root.findAllByProps({children:'Peer'}).length).toBeGreaterThan(0);
 expect(socialChatApi.request).not.toHaveBeenCalled();
});
it('retries from an image after offline and ignores camera events during the picker',async()=>{
 (socialChatApi.resolve as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({id:'peer',displayName:'Peer'});
 (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({canceled:true}).mockResolvedValueOnce({canceled:false,assets:[{uri:'file:///retry.png'}]});
 (Camera.scanFromURLAsync as jest.Mock).mockResolvedValueOnce([{data:sample}]);
 openScanner();
 const scan=cameraCallback();
 await renderer.act(async()=>{scan({data:sample})});
 await renderer.act(async()=>{pressQr('Chọn ảnh QR'); scan({data:sample.replace(/b/g,'a')})});
 expect(socialChatApi.resolve).toHaveBeenCalledTimes(1);
 expect(cameraCallback()).toBeDefined();
 await renderer.act(async()=>pressQr('Chọn ảnh QR'));
 expect(socialChatApi.resolve).toHaveBeenCalledTimes(2);
 expect(tree.root.findAllByProps({children:'Peer'}).length).toBeGreaterThan(0);
 expect(socialChatApi.request).not.toHaveBeenCalled();
});
it('drops pending results and old frames after closing and reopening the scanner',async()=>{
 let finish!: (person:object)=>void;
 (socialChatApi.resolve as jest.Mock).mockReturnValueOnce(new Promise(done=>{finish=done}));
 openScanner();
 const old=cameraCallback();
 renderer.act(()=>old({data:sample}));
 renderer.act(()=>tree.root.findByProps({title:'Quét mã QR'}).props.onClose());
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 await renderer.act(async()=>{finish({id:'old',displayName:'Old'})});
 await renderer.act(async()=>{old({data:sample})});
 expect(socialChatApi.resolve).toHaveBeenCalledTimes(1);
 expect(tree.root.findAllByProps({label:'Gửi lời mời kết bạn'})).toHaveLength(0);
 expect(cameraCallback()).toBeDefined();
});
it('resolves a scanned QR once and waits for an explicit friend request',async()=>{
 (socialChatApi.resolve as jest.Mock).mockResolvedValue({id:'new-peer',displayName:'Bạn mới'});
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 const scan=tree.root.findAllByProps({testID:'social-qr-camera'})[0].props.onBarcodeScanned;
 await renderer.act(async()=>{scan({data:'gymstar://social?v=1&code='+'a'.repeat(48)});scan({data:'gymstar://social?v=1&code='+'a'.repeat(48)});});
 expect(socialChatApi.resolve).toHaveBeenCalledTimes(1);
 expect(socialChatApi.request).not.toHaveBeenCalled();
 expect(tree.root.findByProps({label:'Gửi lời mời kết bạn'})).toBeTruthy();
 await renderer.act(async()=>tree.root.findByProps({label:'Gửi lời mời kết bạn'}).props.onPress());
 expect(socialChatApi.request).toHaveBeenCalledWith(expect.objectContaining({userId:'new-peer'}),expect.any(Function));
 expect(tree.root.findByProps({accessibilityLabel:'Tìm bạn theo tên hoặc email'})).toBeTruthy();
});
it('reads a single friend QR from an image through the real resolver contract',async()=>{
 const raw='gymstar://social?v=1&code='+'b'.repeat(48);
 (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({canceled:false,assets:[{uri:'file:///qr.png'}]});
 (Camera.scanFromURLAsync as jest.Mock).mockResolvedValue([{data:raw}]);
 (socialChatApi.resolve as jest.Mock).mockResolvedValue({id:'image-peer',displayName:'Bạn từ QR'});
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 await renderer.act(async()=>tree.root.findByProps({label:'Chọn ảnh QR'}).props.onPress());
 expect(Camera.scanFromURLAsync).toHaveBeenCalledWith('file:///qr.png',['qr']);
 expect(socialChatApi.resolve).toHaveBeenCalledWith(raw,expect.any(Function));
 expect(socialChatApi.request).not.toHaveBeenCalled();
});
it('returns to scanning after cancelling image selection',async()=>{
 (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({canceled:true,assets:[]});
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 await renderer.act(async()=>tree.root.findByProps({label:'Chọn ảnh QR'}).props.onPress());
 expect(socialChatApi.resolve).not.toHaveBeenCalled();
 expect(tree.root.findAllByProps({testID:'social-qr-camera'}).length).toBeGreaterThan(0);
});
it('creates a group only after choosing two accepted friends and a title',async()=>{
 (socialChatApi.group as jest.Mock).mockResolvedValue({id:'group'});
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-create-group'}).props.onPress());
 expect(tree.root.findAllByProps({label:'Quay lại kết nối'})).toHaveLength(0);
 expect(tree.root.findByProps({label:'Tạo nhóm'}).props.disabled).toBe(true);
 renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Tên nhóm chat'}).props.onChangeText('Bạn tập QA'));
 for(const name of ['Friend B','Friend C']){
  expect(tree.root.findByProps({accessibilityRole:'checkbox',accessibilityLabel:name}).props['aria-checked']).toBe(false);
  renderer.act(()=>tree.root.findByProps({accessibilityRole:'checkbox',accessibilityLabel:name}).props.onPress());
  expect(tree.root.findByProps({accessibilityRole:'checkbox',accessibilityLabel:name}).props['aria-checked']).toBe(true);
 }
 await renderer.act(async()=>tree.root.findByProps({label:'Tạo nhóm'}).props.onPress());
 expect(socialChatApi.group).toHaveBeenCalledWith(expect.objectContaining({title:'Bạn tập QA',memberIds:['b','c'],commandKey:expect.any(String)}),expect.any(Function));
 expect(mockPush).toHaveBeenCalledWith('/social-chat/group');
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
    expect(visible('Nhắn tin với Friend B')).toBe(true);
    filter('Học viên');
    expect(visible('Mở Friend B')).toBe(false);
    expect(visible('Nhắn tin với Friend B')).toBe(true);
    filter('Bạn bè');
    expect(visible('Mở Friend B')).toBe(true);
    expect(visible('Nhắn tin với Friend B')).toBe(false);
  } finally { mockCanCoach = false; }
});

function showFriend() {
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>);});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-friends'}).props.onPress());
 renderer.act(()=>tree.root.findByProps({testID:'friend-info-b'}).props.onPress());
}
it.each([true,false])('confirms a friend command once and reuses the key on uncertain retry, trainer=%s',async trainer=>{
 mockCanCoach=trainer;
 try {
  const send=(trainer?coachingApi.inviteStudent:coachingApi.requestTrainer) as jest.Mock;
  send.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({relationship:{id:'new',status:'PENDING'}});
  showFriend();
  expect(socialChatApi.open).not.toHaveBeenCalled();
  renderer.act(()=>tree.root.findByProps({label:trainer?'Mời làm học viên':'Yêu cầu huấn luyện'}).props.onPress());
  expect(send).not.toHaveBeenCalled();
  const confirm=tree.root.findByProps({label:'Xác nhận gửi'}).props.onPress;
  await renderer.act(async()=>{confirm();confirm();});
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('b',expect.any(String),expect.objectContaining({fromFriend:true}));
  await renderer.act(async()=>tree.root.findByProps({label:'Thử gửi lại'}).props.onPress());
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  expect(tree.root.findByProps({label:'Xem yêu cầu'})).toBeTruthy();
  renderer.act(()=>tree.root.findByProps({label:'Xem yêu cầu'}).props.onPress());
  expect(mockPush).toHaveBeenCalledWith('/coaching/new');
 } finally {mockCanCoach=false;}
});
it.each(['ASSIGNED','UNAVAILABLE','ACTIVE','PAUSED','PENDING'])('prevents duplicate or ineligible sending for %s',state=>{
 mockFriendState=state;
 try {
  showFriend();
  expect(tree.root.findAllByProps({label:'Yêu cầu huấn luyện'})).toHaveLength(0);
  if(['ACTIVE','PAUSED','PENDING'].includes(state)){
   renderer.act(()=>tree.root.findByProps({label:state==='PENDING'?'Xem yêu cầu':'Xem quan hệ huấn luyện'}).props.onPress());
   expect(mockPush).toHaveBeenCalledWith('/coaching/relation');
  }
 } finally {mockFriendState='READY';}
});

it.each([['DIRECT',true,true],['DIRECT',false,false],['GROUP',true,false]] as const)(
 'limits friend details to a connected social direct thread (%s, %s)', (kind,sendAllowed,visible)=>{
  mockThread={...mockThread,data:{...mockThread.data,kind,sendAllowed,members:[{id:'a',displayName:'Me'},mockFriends[0].person]}};
  renderer.act(()=>{tree=renderer.create(<SocialConversationScreen id="thread"/>);});
  renderer.act(()=>tree.root.findByProps({accessibilityLabel:'Chi tiết cuộc trò chuyện'}).props.onPress());
  const rows=tree.root.findAllByProps({accessibilityLabel:'Thông tin bạn bè'});
  expect(rows.length>0).toBe(visible);
  if(visible){
   renderer.act(()=>rows[0].props.onPress());
   expect(tree.root.findByProps({label:'Yêu cầu huấn luyện'})).toBeTruthy();
   expect(socialChatApi.open).not.toHaveBeenCalled();
  }
 });
it('invalidates the prior confirmation after a capability change',()=>{
 showFriend();
 renderer.act(()=>tree.root.findByProps({label:'Yêu cầu huấn luyện'}).props.onPress());
 const stale=tree.root.findByProps({label:'Xác nhận gửi'}).props.onPress;
 try {
  mockCanCoach=true;
  renderer.act(()=>tree.update(<MessengerScreen/>));
  renderer.act(()=>stale());
  expect(tree.root.findAllByProps({label:'Xác nhận gửi'})).toHaveLength(0);
  expect(coachingApi.requestTrainer).not.toHaveBeenCalled();
 } finally {mockCanCoach=false;}
});

it('keeps the friend entry aligned with search and separates multi-digit counts from filters',()=>{
 mockCanCoach=true;
 const original=mockFriends.length;
 try {
  for(let i=0;i<12;i++)mockFriends.push({...mockFriends[0],id:'pending-'+i,status:'PENDING',incoming:true});
  renderer.act(()=>{tree=renderer.create(<MessengerScreen/>);});
  const entry=tree.root.findByProps({label:'Lời mời kết bạn (12)'});
  expect(StyleSheet.flatten(entry.props.style)).toMatchObject({marginHorizontal:20,marginBottom:12});
 } finally {mockCanCoach=false;mockFriends.splice(original);}
});

it('uses the signed-in trainer role inside a personal student tab without switching roles',()=>{
 mockPersonalScope=true;mockCanCoach=true;
 try {
  showFriend();
  expect(tree.root.findByProps({accessibilityLabel:'Tất cả'})).toBeTruthy();
  expect(tree.root.findByProps({label:'Mời làm học viên'})).toBeTruthy();
  expect(tree.root.findAllByProps({label:'Yêu cầu huấn luyện'})).toHaveLength(0);
 } finally {mockPersonalScope=false;mockCanCoach=false;}
});
