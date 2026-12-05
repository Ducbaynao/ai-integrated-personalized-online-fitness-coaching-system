import React from 'react';
import renderer from 'react-test-renderer';
import { MessengerScreen, SocialConversationScreen } from '@/features/chat/MessengerScreen';
import { socialChatApi } from '@/services/socialChatApi';
const mockPush=jest.fn(); const mockReplace=jest.fn();
const mockCache={ invalidateQueries:jest.fn(async()=>{}), removeQueries:jest.fn() };
const mockFriends=[{id:'ab',person:{id:'b',displayName:'Friend B'},status:'ACCEPTED',incoming:false,blockedByMe:false,version:1},{id:'ac',person:{id:'c',displayName:'Friend C'},status:'ACCEPTED',incoming:false,blockedByMe:false,version:1}];
let mockThread: {data:object|undefined;isSuccess:boolean;isError:boolean;isPending:boolean;refetch:jest.Mock};
jest.mock('expo-router',()=>({useRouter:()=>({push:mockPush,replace:mockReplace,canGoBack:()=>false}),useFocusEffect:jest.fn()}));
jest.mock('@/features/auth/AuthContext',()=>({useAuth:()=>({user:{id:'a'},activeCapability:'STUDENT'})}));
jest.mock('@/features/chat/useChatUpdates',()=>({useChatUpdates:jest.fn()}));
jest.mock('expo-camera',()=>({Camera:{scanFromURLAsync:jest.fn()},CameraView:()=>null,useCameraPermissions:()=>[{granted:false},jest.fn()]}));
jest.mock('expo-image-picker',()=>({launchImageLibraryAsync:jest.fn()}));
jest.mock('@tanstack/react-query',()=>({
 useQueryClient:()=>mockCache,
 useQuery:({queryKey}:{queryKey:string[]})=>queryKey.at(-1)==='connections'?{data:mockFriends}:queryKey.at(-1)==='detail'?mockThread:{data:undefined,refetch:jest.fn()},
 useInfiniteQuery:()=>({data:{pages:[{items:[],hasMore:false,page:0}]},isPending:false,isError:false,hasNextPage:false,refetch:jest.fn()})
}));
jest.mock('@/services/socialChatApi',()=>({socialChatApi:{open:jest.fn(),group:jest.fn(),send:jest.fn(),markRead:jest.fn(async()=>{}),leave:jest.fn()}}));
let tree:renderer.ReactTestRenderer;
beforeEach(()=>{jest.clearAllMocks();mockThread={data:{id:'thread',title:'Friend B',kind:'DIRECT',members:[],sendAllowed:true},isSuccess:true,isError:false,isPending:false,refetch:jest.fn()};});
afterEach(()=>renderer.act(()=>tree?.unmount()));
it('exposes QR, group and contact actions directly on the inbox header',()=>{
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 for(const testID of ['messenger-qr','messenger-create-group','messenger-choose-contact'])expect(tree.root.findByProps({testID}).props.accessibilityRole).toBe('button');
 renderer.act(()=>tree.root.findByProps({testID:'messenger-choose-contact'}).props.onPress());
 expect(tree.root.findAllByProps({label:'Thêm bạn bè'}).length).toBeGreaterThan(0);expect(mockPush).not.toHaveBeenCalled();
});
it('creates a group only after choosing two accepted friends and a title',async()=>{
 (socialChatApi.group as jest.Mock).mockResolvedValue({id:'group'});
 renderer.act(()=>{tree=renderer.create(<MessengerScreen/>)});
 renderer.act(()=>tree.root.findByProps({testID:'messenger-create-group'}).props.onPress());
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
