import { ApiError } from '@/types/auth';
import React from 'react';
import renderer from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';
import { MessengerScreen, SocialConversationScreen } from '@/features/chat/MessengerScreen';
import { socialChatApi } from '@/services/socialChatApi';
import { Camera } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
const mockPush=jest.fn(); const mockReplace=jest.fn();
const mockCache={ invalidateQueries:jest.fn(async()=>{}), removeQueries:jest.fn() };
const mockFriends=[{id:'ab',person:{id:'b',displayName:'Friend B'},status:'ACCEPTED',incoming:false,blockedByMe:false,version:1},{id:'ac',person:{id:'c',displayName:'Friend C'},status:'ACCEPTED',incoming:false,blockedByMe:false,version:1}];
let mockOnline: string[] = [];
let mockCanCoach = false;
let mockRows: object[] = [];
let mockPermission = { granted: true, canAskAgain: true };
const mockRequestPermission = jest.fn(async () => ({ granted: false }));
const mockCameraView = (props: object) => <View {...props} />;
let mockThread: {error?:unknown;data:object|undefined;isSuccess:boolean;isError:boolean;isPending:boolean;refetch:jest.Mock};
jest.mock('expo-router',()=>({useRouter:()=>({push:mockPush,replace:mockReplace,canGoBack:()=>false}),useFocusEffect:jest.fn()}));
jest.mock('@/features/auth/AuthContext',()=>({useAuth:()=>({user:{id:'a',capabilities:{canCoach:mockCanCoach}},activeCapability:'STUDENT'})}));
jest.mock('@/features/chat/useChatUpdates',()=>({useChatUpdates:()=>mockOnline}));
jest.mock('expo-camera',()=>({Camera:{scanFromURLAsync:jest.fn()},CameraView:(props:object)=>mockCameraView(props),useCameraPermissions:()=>[mockPermission,mockRequestPermission]}));
jest.mock('expo-image-picker',()=>({launchImageLibraryAsync:jest.fn()}));
jest.mock('@tanstack/react-query',()=>({
 useQueryClient:()=>mockCache,
 useQuery:({queryKey}:{queryKey:string[]})=>queryKey.at(-1)==='connections'?{data:mockFriends}:queryKey.at(-1)==='detail'?mockThread:{data:undefined,refetch:jest.fn()},
 useInfiniteQuery:({queryKey}:{queryKey:string[]})=>({data:{pages:[{items:queryKey[0]==='social'?mockRows:mockCanCoach?[{id:'coaching-b',trainerId:'a',studentId:'b',counterpartyName:'Friend B',sendAllowed:false}]:[],hasMore:false,page:0}]},isSuccess:true,isPending:false,isError:false,hasNextPage:false,refetch:jest.fn()})
}));
jest.mock('@/services/socialChatApi',()=>({socialChatApi:{open:jest.fn(),group:jest.fn(),send:jest.fn(),resolve:jest.fn(),request:jest.fn(),markRead:jest.fn(async()=>{}),leave:jest.fn()}}));
let tree:renderer.ReactTestRenderer;
beforeEach(()=>{jest.clearAllMocks();mockRows=[];mockOnline=[];mockPermission={granted:true,canAskAgain:true};mockThread={data:{id:'thread',title:'Friend B',kind:'DIRECT',members:[],sendAllowed:true},isSuccess:true,isError:false,isPending:false,refetch:jest.fn()};});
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
it('resolves a scanned QR once and waits for an explicit friend request',async()=>{
 (socialChatApi.resolve as jest.Mock).mockResolvedValue({id:'new-peer',displayName:'Bạn mới'});
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-qr'}).props.onPress());
 const scan=tree.root.findAllByProps({testID:'social-qr-camera'})[0].props.onBarcodeScanned;
 await renderer.act(async()=>{scan({data:'gymstar://social?v=1&code='+'a'.repeat(48)});scan({data:'gymstar://social?v=1&code='+'a'.repeat(48)});});
 expect(socialChatApi.resolve).toHaveBeenCalledTimes(1);
 expect(socialChatApi.request).not.toHaveBeenCalled();
 expect(tree.root.findByProps({label:'Gửi lời mời kết bạn'})).toBeTruthy();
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
