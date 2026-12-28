import React from 'react';
import { TextInput } from 'react-native';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChatInboxScreen, ChatLinkedResourceScreen, ConversationScreen, PeriodConversation, NotificationsScreen } from '@/features/chat/ChatScreens';
import { useAuth } from '@/features/auth/AuthContext';
import { chatApi } from '@/services/chatApi';
import { ApiError } from '@/types/auth';
import * as DocumentPicker from 'expo-document-picker';

const mockPush = jest.fn();
const mockDeletePicked = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (fn:()=>void) => jest.requireActual('react').useEffect(fn,[fn]), useRouter: () => ({ push: mockPush, replace: jest.fn() }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/chat/useChatUpdates', () => ({ useChatUpdates: jest.fn() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ Paths: { cache: {} }, File: jest.fn().mockImplementation(() => ({ delete: mockDeletePicked })) }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('@/services/chatApi', () => ({ chatApi: {
  openCurrent: jest.fn(),
  conversations: jest.fn(), conversation: jest.fn(), messages: jest.fn(), send: jest.fn(),
  sendLinked: jest.fn(), openLinked: jest.fn(),
  sendAttachment: jest.fn(), attachmentContent: jest.fn(),
  receipt: jest.fn(), notifications: jest.fn(), readNotification: jest.fn(),
} }));
jest.mock('@/services/workoutPlanApi', () => ({ workoutPlanApi: { list: jest.fn(), detail: jest.fn(), version: jest.fn() } }));
jest.mock('@/services/workoutScheduleApi', () => ({ workoutScheduleApi: { list: jest.fn(), listForTrainer: jest.fn(), detail: jest.fn() } }));
jest.mock('@/services/appointmentApi', () => ({ appointmentApi: { appointments: jest.fn(), detail: jest.fn() } }));

const clients: QueryClient[] = [];
const trees: renderer.ReactTestRenderer[] = [];
function render(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: {
    queries: { retry: false, gcTime: 0, refetchInterval: false },
    mutations: { retry: false, gcTime: 0 },
  } });
  clients.push(client);
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<QueryClientProvider client={client}>{element}</QueryClientProvider>); });
  trees.push(tree);
  return tree;
}
async function settle() {
  // The page now starts only after the detail read. Flush both observer
  // notifications, including when a slow renderer commits the detail late.
  for (let cycle = 0; cycle < 50; cycle++) {
    await renderer.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    if (!trees.at(-1)?.toJSON() || !trees.at(-1)?.root.findAllByProps({ title: 'Đang tải hội thoại' }).length) return;
  }
  throw new Error('Conversation did not finish the initial detail and messages reads');
}
const conversation = {
  id: 'conversation-1', coachingPeriodId: 'period-2', studentId: 'student-1', trainerId: 'trainer-1',
  createdAt: '2026-10-17T07:00:00Z', updatedAt: '2026-10-17T08:00:00Z', sendAllowed: true,
};

describe('B08 chat screens', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'student-1' }, activeCapability: 'STUDENT' });
    (chatApi.conversations as jest.Mock).mockResolvedValue({ items: [conversation], page: 0, size: 20, hasMore: false });
    (chatApi.conversation as jest.Mock).mockResolvedValue(conversation);
    (chatApi.messages as jest.Mock).mockResolvedValue({ items: [], page: 0, size: 30, hasMore: false });
    (chatApi.receipt as jest.Mock).mockResolvedValue({});
    (chatApi.notifications as jest.Mock).mockResolvedValue({ items: [], page: 0, size: 20, hasMore: false });
  });
  afterEach(() => {
    renderer.act(() => { trees.splice(0).forEach(tree => tree.unmount()); });
    clients.splice(0).forEach(client => client.clear());
  });

  it('sends a starter once without inserting it in the composer',async()=>{
    const tree=render(<ConversationScreen conversationId="conversation-1"/>);
    await settle();
    const press=tree.root.findByProps({accessibilityLabel:'Em muốn đổi giờ tập.'}).props.onPress;
    await renderer.act(async()=>{press();press();});
    expect(tree.root.findByProps({testID:'chat-draft'}).props.value).toEqual('');
    expect(chatApi.send).toHaveBeenCalledTimes(1);
    expect((chatApi.send as jest.Mock).mock.calls[0][1].body).toBe('Em muốn đổi giờ tập.');
  });

  it('replies by reference and keeps the draft when cancelling the reply',async()=>{
    (chatApi.messages as jest.Mock).mockResolvedValue({items:[{id:'msg-71',senderId:'trainer-1',body:'Tập chân',sentAt:'2026-10-17T08:00:00Z',status:'READ'}],page:0,hasMore:false});
    (chatApi.send as jest.Mock).mockResolvedValue({conversationId:'conversation-1'});
    const tree=render(<ConversationScreen conversationId="conversation-1"/>);
    await settle();
    const press=(label:string)=>renderer.act(()=>tree.root.findByProps({accessibilityLabel:label}).props.onPress());
    renderer.act(()=>tree.root.findByProps({testID:'message-bubble-msg-71'}).props.onPress());
    renderer.act(()=>tree.root.findByProps({testID:'message-bubble-msg-71'}).props.onLongPress());
    press('Trả lời tin nhắn');
    renderer.act(()=>tree.root.findByProps({testID:'chat-draft'}).props.onChangeText('Được ạ'));
    press('Hủy trả lời');
    expect(tree.root.findByProps({testID:'chat-draft'}).props.value).toBe('Được ạ');
    renderer.act(()=>tree.root.findByProps({testID:'message-bubble-msg-71'}).props.onLongPress());
    press('Trả lời tin nhắn');
    press('Gửi tin nhắn');
    await settle();
    expect((chatApi.send as jest.Mock).mock.calls[0][1]).toMatchObject({body:'Được ạ',replyToMessageId:'msg-71'});
  });

  it('resolves the exact trainer and period before showing the composer from a student profile', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'trainer-1' }, activeCapability: 'TRAINER' });
    (chatApi.conversations as jest.Mock).mockResolvedValueOnce({
      items: [{ ...conversation, id: 'wrong', coachingPeriodId: 'period-1' },
        { ...conversation, id: 'other', trainerId: 'trainer-2' }], page: 0, hasMore: true, nextCursor: 'next',
    });
    render(<PeriodConversation studentId="student-1" periodId="period-2" />);
    await settle();
    expect(chatApi.conversations).toHaveBeenLastCalledWith(1, expect.any(Object), 'next');
    expect(chatApi.conversation).toHaveBeenCalledWith('conversation-1');
    expect(chatApi.send).not.toHaveBeenCalled();
  });

  it('lists period conversations and navigates by actual conversation identity', async () => {
    const tree = render(<ChatInboxScreen />);
    await settle();
    const open = tree.root.find(node => typeof node.props.accessibilityLabel === 'string'
      && node.props.accessibilityLabel.startsWith('Mở hội thoại'));
    renderer.act(() => open.props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/chat/conversation-1');
  });

  it('uses the Messages tab as a real coaching inbox without a second scanner, without granting social connections', async () => {
    const tree = render(<ChatInboxScreen tabPresentation />);
    await settle();
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Quét QR huấn luyện' })).toHaveLength(0);
    renderer.act(() => tree.root.findByProps({accessibilityLabel: 'Quan hệ huấn luyện',accessibilityRole:'button'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/coaching');
    expect(mockPush).not.toHaveBeenCalledWith('/coach');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Kết bạn');
    expect(chatApi.send).not.toHaveBeenCalled();
    expect(chatApi.receipt).not.toHaveBeenCalled();
  });

  it('does not mark a received message READ merely by rendering it', async () => {
    (chatApi.messages as jest.Mock).mockResolvedValue({ items: [{ id: 'message-1', conversationId: 'conversation-1',
      senderId: 'trainer-1', body: 'Xin chào', status: 'SENT', sentAt: '2026-10-17T08:00:00Z',
      receiptAllowed: true, deliveredAt: null, readAt: null }], page: 0, size: 30, hasMore: false });
    const tree = render(<ConversationScreen conversationId="conversation-1" />);
    await settle();
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Đánh dấu đã đọc' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'message-bubble-message-1' }).props.accessibilityState.expanded).toBe(false);
    renderer.act(() => tree.root.findByProps({ testID: 'message-bubble-message-1' }).props.onPress());
    expect(tree.root.findByProps({ testID: 'message-bubble-message-1' }).props.accessibilityState.expanded).toBe(true);
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Đánh dấu đã đọc' })).toHaveLength(0);
    expect(chatApi.receipt).toHaveBeenCalledWith('message-1', 'DELIVERED', expect.objectContaining({ authEpoch: expect.any(Number), capabilityEpoch: expect.any(Number), shouldContinue: expect.any(Function) }));
    expect((chatApi.receipt as jest.Mock).mock.calls.some(call => call[0] === 'message-1' && call[1] === 'READ')).toBe(false);
    renderer.act(() => tree.root.findByProps({ testID: 'message-bubble-message-1' }).props.onPress());
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Đánh dấu đã đọc' })).toHaveLength(0);
  });

  it('reads only eligible incoming rows after they stay visible, without a manual action', async () => {
    const rows = ['a','b','c','d'].map((id,i)=>({id,body:'Tin',senderId:i===3?'student-1':'trainer-1',
      receiptAllowed:i!==2,deliveredAt:'2026-10-17T08:01:00Z',readAt:null,status:'DELIVERED',sentAt:'2026-10-17T08:00:00Z'}));
    (chatApi.messages as jest.Mock).mockResolvedValue({items:rows,page:0,hasMore:false});
    (chatApi.receipt as jest.Mock).mockResolvedValue({});
    const tree=render(<ConversationScreen conversationId="conversation-1"/>);
    await settle();
    expect(chatApi.receipt).not.toHaveBeenCalled();
    const scroll=tree.root.findByProps({testID:'chat-conversation'});
    renderer.act(()=>{
      scroll.props.onLayout({nativeEvent:{layout:{height:160}}});
      for(const [id,y] of [['a',185],['b',40]]){
        tree.root.findByProps({testID:'message-row-'+id}).props.onLayout({nativeEvent:{layout:{y,height:60}}});
      }
    });
    const reads=()=>(chatApi.receipt as jest.Mock).mock.calls.map(c=>c.slice(0,2));
    expect(reads()).toEqual([]);
    await renderer.act(async()=>{await new Promise(resolve=>setTimeout(resolve,480));});
    expect(reads()).toEqual([['b','READ']]);
    renderer.act(()=>scroll.props.onScroll({nativeEvent:{contentOffset:{y:120},layoutMeasurement:{height:160},contentSize:{height:280}}}));
    await renderer.act(async()=>{await new Promise(resolve=>setTimeout(resolve,480));});
    expect(reads()).toEqual([['b','READ'],['a','READ']]);
  });

  it('does not read a message that scrolls past before the visibility delay', async () => {
    (chatApi.messages as jest.Mock).mockResolvedValue({items:[{
      id:'passing',senderId:'trainer-1',body:'Tin',receiptAllowed:true,status:'DELIVERED',
      deliveredAt:'2026-10-17T08:00:00Z',sentAt:'2026-10-17T08:00:00Z',
    }],page:0,hasMore:false});
    const tree=render(<ConversationScreen conversationId="conversation-1"/>);
    await settle();
    const scroll=tree.root.findByProps({testID:'chat-conversation'});
    renderer.act(()=>{
      scroll.props.onLayout({nativeEvent:{layout:{height:160}}});
      tree.root.findByProps({testID:'message-row-passing'}).props.onLayout({nativeEvent:{layout:{y:40,height:60}}});
    });
    await renderer.act(async()=>{await new Promise(resolve=>setTimeout(resolve,50));});
    renderer.act(()=>scroll.props.onScroll({nativeEvent:{contentOffset:{y:120},layoutMeasurement:{height:160},contentSize:{height:280}}}));
    await renderer.act(async()=>{await new Promise(resolve=>setTimeout(resolve,480));});
    expect(chatApi.receipt).not.toHaveBeenCalled();
  });

  it.each([403, 404, 503])('keeps readable rows after receipt %i across refetch without replay', async status => {
    const incoming = { id: 'received', senderId: 'trainer-1', body: 'Bản tin', receiptAllowed: true,
      status: 'SENT', sentAt: '2026-10-17T08:00:00Z' };
    (chatApi.messages as jest.Mock).mockResolvedValue({ items: [incoming], page: 0, hasMore: false });
    (chatApi.receipt as jest.Mock).mockRejectedValue(new ApiError(status, 'write failed'));
    const tree = render(<ConversationScreen conversationId="conversation-1" />);
    await settle();
    for (let i = 0; i < 3; i++) {
      await renderer.act(async () => { await clients[0].refetchQueries(); });
      expect(tree.root.findByProps({ testID: 'message-bubble-received' })).toBeTruthy();
    }
    expect(chatApi.receipt).toHaveBeenCalledTimes(1);
    (chatApi.messages as jest.Mock).mockRejectedValue(new ApiError(403, 'read denied'));
    await renderer.act(async () => { await clients[0].refetchQueries(); });
    await settle();
    expect(tree.root.findAllByProps({ testID: 'message-bubble-received' })).toHaveLength(0);
    expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
    await settle();
    expect(clients[0].getQueriesData({ queryKey: ['chat', 'student-1', 'STUDENT', 'messages'] })).toEqual([]);
  });

  it('keeps both historical pages through eight polling intervals without any receipt writes', async () => {
    jest.useFakeTimers();
    try {
      (chatApi.conversation as jest.Mock).mockResolvedValue({ ...conversation, sendAllowed: false, counterpartyName: 'Huấn luyện viên' });
      (chatApi.messages as jest.Mock).mockImplementation((_id, page) => Promise.resolve({
        page, size: 30, hasMore: page === 0, nextCursor: page === 0 ? 'older' : null,
        items: Array.from({ length: 30 }, (_, i) => ({
          id: String(60 - page * 30 - i), senderId: i % 2 ? 'trainer-1' : 'student-1',
          body: 'Tin', status: 'SENT', receiptAllowed: false, sentAt: '2026-10-17T08:00:00Z',
        })),
      }));
      const tree = render(<ConversationScreen conversationId="conversation-1" />);
      const advance = async (ms: number) => renderer.act(async () => { await jest.advanceTimersByTimeAsync(ms); });
      await advance(50); await advance(50);
      const bubble = (id: number) => tree.root.findByProps({ testID: 'message-bubble-' + id });
      expect(bubble(60)).toBeTruthy();
      const scroll = tree.root.findByProps({ testID: 'chat-conversation' });
      const event = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 390, height: 1500 }, layoutMeasurement: { width: 390, height: 600 } } });
      renderer.act(() => { scroll.props.onScrollBeginDrag(); scroll.props.onScroll(event(500)); scroll.props.onScroll(event(90)); });
      await advance(400); await advance(50);
      renderer.act(() => bubble(1).props.onPress());
      for (let i = 0; i < 8; i++) {
        await advance(15000);
        expect(bubble(1).props.accessibilityState.expanded).toBe(true);
        expect(bubble(60)).toBeTruthy();
        expect(tree.root.findAllByProps({ title: 'Đang tải hội thoại' })).toHaveLength(0);
      }
      expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
      expect(chatApi.send).not.toHaveBeenCalled();
      expect(chatApi.messages).toHaveBeenCalledTimes(18);
      expect(chatApi.conversation).toHaveBeenCalledTimes(9);
      expect(chatApi.receipt).not.toHaveBeenCalled();
    } finally {
      renderer.act(() => trees.pop()?.unmount());
      clients.pop()?.clear();
      jest.useRealTimers();
    }
  });

  it.each([false, true])('gates history by receipt row and paces a full page (%s)', async receiptAllowed => {
    (chatApi.conversation as jest.Mock).mockResolvedValue({ ...conversation, sendAllowed: false });
    const items = Array.from({length: 30}, (_, i) => ({ id: String(i), senderId: 'trainer-1', body: 'Tin',
      status: 'SENT', receiptAllowed, sentAt: '2026-10-17T08:00:00Z' }));
    (chatApi.messages as jest.Mock).mockResolvedValue({ items, page: 0, hasMore: true });
    const tree = render(<ConversationScreen conversationId="conversation-1" />);
    await settle();
    renderer.act(() => tree.root.findByProps({ testID: 'message-bubble-0' }).props.onPress());
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Đánh dấu đã đọc (30)' })).toHaveLength(0);
    expect(chatApi.receipt).toHaveBeenCalledTimes(receiptAllowed ? 1 : 0);
  });

  it('shows an unavailable linked resource without a navigation action', async () => {
    (chatApi.messages as jest.Mock).mockResolvedValue({ items: [{ id: 'linked-1', conversationId: 'conversation-1',
      senderId: 'trainer-1', body: 'Lịch tập', status: 'SENT', sentAt: '2026-10-17T08:00:00Z',
      deliveredAt: '2026-10-17T08:01:00Z', readAt: null, linkedResourceType: 'PLANNED_WORKOUT',
      linkedResourceId: null, linkedResourceAvailable: false }], page: 0, size: 30, hasMore: false });
    const tree = render(<ConversationScreen conversationId="conversation-1" />);
    await settle();
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Mở tài nguyên được chia sẻ' })).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).toContain('Tài nguyên không còn khả dụng');
  });

  it('does not render a stale linked source when the open command is denied', async () => {
    (chatApi.openLinked as jest.Mock).mockRejectedValue(new ApiError(404, 'hidden'));
    const tree = render(<ChatLinkedResourceScreen messageId="linked-1" />);
    await settle();
    expect(JSON.stringify(tree.toJSON())).toContain('Không còn quyền xem');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Phiên bản 1');
  });

  it('keeps an old period readable without offering a send action', async () => {
    (chatApi.conversation as jest.Mock).mockResolvedValue({ ...conversation, sendAllowed: false });
    const tree = render(<ConversationScreen conversationId="conversation-1" />);
    await settle();
    expect(tree.root.findAll(node => node.props.children === 'Hội thoại chỉ đọc').length).toBeGreaterThan(0);
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Gửi tin nhắn' })).toHaveLength(0);
  });

  it('retries an uncertain network send with the same body and command key', async () => {
    (chatApi.send as jest.Mock).mockRejectedValueOnce(new ApiError(0, 'offline')).mockResolvedValueOnce({
      id: 'message-2', conversationId: 'conversation-2', senderId: 'student-1', body: 'Xin chào',
      status: 'SENT', sentAt: '2026-10-17T08:00:00Z', deliveredAt: null, readAt: null,
    });
    const tree = render(<ConversationScreen studentId="student-1" />);
    renderer.act(() => tree.root.findByProps({ testID: 'chat-draft' }).props.onChangeText('Xin chào'));
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Gửi tin nhắn' }).props.onPress());
    await settle();
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Thử gửi lại' }).props.onPress());
    await settle();
    expect(chatApi.send).toHaveBeenCalledTimes(2);
    expect((chatApi.send as jest.Mock).mock.calls[0]).toEqual((chatApi.send as jest.Mock).mock.calls[1]);
  });

  it('picks a supported attachment and retries uncertain upload with the same file and command key', async () => {
    (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{
      uri: 'file:///private/cache/DocumentPicker/photo.png', name: 'photo.png', mimeType: 'image/jpg', size: 1024,
    }] });
    (chatApi.sendAttachment as jest.Mock).mockRejectedValueOnce(new ApiError(0, 'offline'))
      .mockResolvedValueOnce({ id: 'message-file', conversationId: 'conversation-1' });
    const tree = render(<ConversationScreen studentId="student-1" />);
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Đính kèm và chia sẻ' }).props.onPress());
    await renderer.act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Chọn JPEG, PNG hoặc PDF' }).props.onPress();
      await Promise.resolve();
    });
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Gửi tệp đính kèm' }).props.onPress());
    await settle();
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Thử gửi lại tệp' }).props.onPress());
    await settle();
    expect(chatApi.sendAttachment).toHaveBeenCalledTimes(2);
    expect((chatApi.sendAttachment as jest.Mock).mock.calls[0]).toEqual((chatApi.sendAttachment as jest.Mock).mock.calls[1]);
    expect((chatApi.sendAttachment as jest.Mock).mock.calls[0][1].mimeType).toBe('image/jpeg');
    expect(mockDeletePicked).toHaveBeenCalledTimes(1);
  });

  it('conceals inaccessible conversation content and send action', async () => {
    (chatApi.conversation as jest.Mock).mockRejectedValue(new ApiError(404, 'hidden'));
    const tree = render(<ConversationScreen conversationId="old-period" />);
    await settle();
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Gửi tin nhắn' })).toHaveLength(0);
    expect(tree.root.findAll(node => node.props.children === 'Không còn quyền xem nội dung này.').length)
      .toBeGreaterThan(0);
  });

  it.each(['TRAINER','STUDENT'])('opens the specific coaching invitation in Messages from the bell for %s', async role => {
    (useAuth as jest.Mock).mockReturnValue({user:{id:'viewer'},activeCapability:role});
    (chatApi.notifications as jest.Mock).mockResolvedValue({items:[{
      id:'invite', eventType:'COACHING_REQUEST_PENDING', relatedEntityType:'COACHING_REQUEST',
      relatedEntityId:'relation', title:'Lời mời', body:'Huấn luyện',
      createdAt:'2026-10-17T08:00:00Z', readAt:'2026-10-17T09:00:00Z',
    }],page:0,size:20,hasMore:false});
    const tree = render(<NotificationsScreen />);
    await settle();
    renderer.act(() => tree.root.findByProps({testID:'notification-invite'}).props.onPress());
    renderer.act(() => tree.root.findByProps({label:'Xem yêu cầu huấn luyện'}).props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/messages?invitation=relation&invitationType=coaching');
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('shows generic in-app notification without message body', async () => {
    (chatApi.notifications as jest.Mock).mockResolvedValue({ items: [{ id: 'notice-1', eventType: 'CHAT_MESSAGE',
      title: 'Tin nhắn mới', body: 'Bạn có tin nhắn mới', messageId: 'message-1', coachingPeriodId: 'period-2',
      createdAt: '2026-10-17T08:00:00Z', readAt: null }], page: 0, size: 20, hasMore: false });
    const tree = render(<NotificationsScreen />);
    await settle();
    expect(tree.root.findAll(node => node.props.children === 'Bạn có tin nhắn mới').length).toBeGreaterThan(0);
    expect(chatApi.readNotification).not.toHaveBeenCalled();
  });

  it('omits the retired attention target and does not mark a notice READ on GET', async () => {
    (chatApi.notifications as jest.Mock).mockResolvedValue({ items: [{
      id: 'notice-return', eventType: 'ATTENTION_DETECTED',
      title: 'Thông báo mới', body: 'Bạn có cập nhật mới',
      messageId: null, relatedEntityType: 'WORKOUT_ATTENTION_SIGNAL', relatedEntityId: 'signal-1',
      coachingPeriodId: null, createdAt: '2026-10-23T08:00:00Z', readAt: null,
    }], page: 0, size: 20, hasMore: false });
    const tree = render(<NotificationsScreen />);
    await settle();
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Xem tín hiệu và đánh giá' })).toHaveLength(0);
    expect(mockPush).not.toHaveBeenCalled();
    expect(chatApi.readNotification).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).not.toContain('signal-1');
  });
  it('binds the exact current period and blocks synchronous double submit and retained callbacks after unmount', async () => {
    let finish!: (value: any) => void;
    (chatApi.send as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const tree = render(<ConversationScreen studentId="student-1" expectedCoachingPeriodId="period-A" />);
    renderer.act(() => tree.root.findByProps({ testID: 'chat-draft' }).props.onChangeText('Bound draft'));
    const submit = tree.root.findByProps({ accessibilityLabel: 'Gửi tin nhắn' }).props.onPress;
    renderer.act(() => { submit(); submit(); }); await settle();
    expect(chatApi.send).toHaveBeenCalledTimes(1);
    const [target, body, scope] = (chatApi.send as jest.Mock).mock.calls[0];
    expect(target).toBe('student-1'); expect(body).toEqual({ body: 'Bound draft', commandKey: expect.any(String), expectedCoachingPeriodId: 'period-A' });
    expect(scope.shouldContinue()).toBe(true);
    renderer.act(() => tree.unmount()); expect(scope.shouldContinue()).toBe(false);
    renderer.act(() => submit()); await settle(); expect(chatApi.send).toHaveBeenCalledTimes(1);
    finish({ conversationId: 'old', id: 'message' }); await settle();
  });
  it('keeps the composer outside scrolling messages and hides tools until explicitly opened', () => {
    const tree = render(<ConversationScreen studentId="student-1" />);
    expect(tree.root.findByProps({ testID: 'chat-conversation' }).findAllByProps({ testID: 'chat-draft' })).toHaveLength(0);
    expect(tree.root.findAllByType(TextInput).filter(input => input.props.testID === 'chat-draft')).toHaveLength(1);
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Chọn JPEG, PNG hoặc PDF' })).toHaveLength(0);
    expect(DocumentPicker.getDocumentAsync).not.toHaveBeenCalled();
  });
  it('discards a late picker result after route unmount without sending through a newer session', async () => {
    let finish!: (value: any) => void;
    (DocumentPicker.getDocumentAsync as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const tree = render(<ConversationScreen studentId="student-1" expectedCoachingPeriodId="period-A" />);
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Đính kèm và chia sẻ' }).props.onPress());
    renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Chọn JPEG, PNG hoặc PDF' }).props.onPress());
    renderer.act(() => tree.unmount());
    finish({ canceled: false, assets: [{ uri: 'file:///private/cache/DocumentPicker/late.pdf', name: 'late.pdf', mimeType: 'application/pdf', size: 42 }] }); await settle();
    expect(chatApi.sendAttachment).not.toHaveBeenCalled(); expect(mockDeletePicked).toHaveBeenCalledTimes(1);
  });

  it('exposes camera, album and inline plus tray in a new coaching conversation', () => {
    const tree = render(<ConversationScreen studentId="student-1" expectedCoachingPeriodId="period-A" />);
    expect(tree.root.findByProps({ testID: 'chat-camera-button' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'chat-album-button' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'chat-plus-button' })).toBeTruthy();
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Ghi tin nhắn âm thanh' })).toHaveLength(0);
  });
  it('keeps the share sheet and draft through successful refetch and a transient background failure, then conceals on revoked access', async () => {
    (chatApi.messages as jest.Mock).mockResolvedValue({items:[{id:'selected',senderId:'student-1',body:'Tin chọn',status:'SENT',sentAt:'2026-12-10T08:52:00Z'}],page:0,size:30,hasMore:false});
    const tree = render(<ConversationScreen conversationId="conversation-1" />);
    await settle();
    renderer.act(() => tree.root.findByProps({testID:'message-bubble-selected'}).props.onPress());
    renderer.act(() => tree.root.findByProps({ testID: 'chat-draft' }).props.onChangeText('Bản nháp đang giữ'));
    renderer.act(() => tree.root.findByProps({ testID: 'chat-plus-button' }).props.onPress());
    renderer.act(() => tree.root.findByProps({ testID: 'plus-tile-plan' }).props.onPress());
    const sheetOpen = () => tree.root.findAllByProps({ title: 'Chia sẻ giáo án' }).length > 0;
    expect(sheetOpen()).toBe(true);
    const client = clients.at(-1)!;
    await renderer.act(async () => { await client.invalidateQueries({ queryKey: ['chat', 'student-1', 'STUDENT'] }); });
    await settle();
    expect(sheetOpen()).toBe(true);
    expect(tree.root.findByProps({testID:'message-time-selected'}).props.children).toBe('15:52');
    (chatApi.conversation as jest.Mock).mockRejectedValueOnce(new ApiError(503, 'temporary outage'));
    await renderer.act(async () => { await client.invalidateQueries({ queryKey: ['chat', 'student-1', 'STUDENT', 'detail'] }); });
    await settle();
    expect(sheetOpen()).toBe(true);
    expect(tree.root.findAllByProps({title:'Không thể mở hội thoại'})).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).toContain('Chưa cập nhật được hội thoại');
    expect(tree.root.findByProps({ testID: 'chat-draft' }).props.value).toBe('Bản nháp đang giữ');
    (chatApi.conversation as jest.Mock).mockRejectedValue(new ApiError(403, 'revoked'));
    await renderer.act(async () => { await client.invalidateQueries({ queryKey: ['chat', 'student-1', 'STUDENT', 'detail'] }); });
    await settle();
    expect(sheetOpen()).toBe(false);
  });

  it.each([undefined, 'HLV Demo'])('loads older coaching history from scroll without a load button (coach=%s)', async coachName => {
    (chatApi.messages as jest.Mock).mockImplementation((_id, page) => Promise.resolve({items:page===0?[{id:'visible-message',senderId:'student-1',body:'Tin đang đọc',status:'SENT',sentAt:'2026-12-10T06:00:00Z'}]:[],page,size:30,hasMore:page===0,nextCursor:page===0?'older':null}));
    const tree=render(<ConversationScreen conversationId="conversation-1" coachName={coachName} />);
    await settle();
    expect(tree.root.findAllByProps({label:'Tải tin cũ'})).toHaveLength(0);
    expect(tree.root.findAllByProps({testID:'chat-older-status'}).length).toBeGreaterThan(0);
    renderer.act(()=>tree.root.findByProps({testID:'chat-draft'}).props.onChangeText('Giữ bản nháp'));
    const scroll=tree.root.findByProps({testID:coachName?'coach-chat-messages':'chat-conversation'});
    expect(tree.root.findAllByProps({testID:'message-bubble-visible-message'}).length).toBeGreaterThan(0);
    const event=(y:number)=>({nativeEvent:{contentOffset:{x:0,y},contentSize:{width:390,height:1400},layoutMeasurement:{width:390,height:600}}});
    renderer.act(()=>{scroll.props.onScrollBeginDrag();scroll.props.onScroll(event(500));scroll.props.onScroll(event(120));scroll.props.onScroll(event(80));});
    await renderer.act(async()=>{await new Promise(resolve=>setTimeout(resolve,300));});
    expect((chatApi.messages as jest.Mock).mock.calls.filter(call=>call[1]===1)).toHaveLength(1);
    expect((chatApi.messages as jest.Mock).mock.calls.find(call=>call[1]===1)?.[2]).toBe('older');
    expect(tree.root.findByProps({testID:'chat-draft'}).props.value).toBe('Giữ bản nháp');

  });

  it.each([false,true])('resumes an older-page read cancelled by incoming-message invalidation without losing draft or sheet (refetch failure=%s)',async failRefresh=>{
    let oldReply!: (value:any)=>void; let olderRequests=0, latestReads=0;
    const currentMessage={id:'current',senderId:'student-1',body:'Đang đọc',status:'SENT',sentAt:'2026-12-10T06:00:00Z'};
    (chatApi.messages as jest.Mock).mockImplementation((_id,page)=>page===0?failRefresh&&++latestReads===2?Promise.reject(new ApiError(503,'refetch unavailable')):Promise.resolve({items:[currentMessage],page:0,size:30,hasMore:true,nextCursor:'older'}):++olderRequests===1?new Promise(resolve=>{oldReply=resolve;}):Promise.resolve({items:[],page:1,size:30,hasMore:false}));
    const tree=render(<ConversationScreen conversationId="conversation-1"/>);await settle();
    renderer.act(()=>tree.root.findByProps({testID:'chat-draft'}).props.onChangeText('Giữ draft khi tin mới đến'));
    renderer.act(()=>tree.root.findByProps({testID:'chat-plus-button'}).props.onPress());
    renderer.act(()=>tree.root.findByProps({testID:'plus-tile-plan'}).props.onPress());
    const scroll=tree.root.findByProps({testID:'chat-conversation'});
    const event=(y:number)=>({nativeEvent:{contentOffset:{x:0,y},contentSize:{width:390,height:1400},layoutMeasurement:{width:390,height:600}}});
    renderer.act(()=>{scroll.props.onScrollBeginDrag();scroll.props.onScroll(event(500));scroll.props.onScroll(event(120));});await settle();
    expect(olderRequests).toBe(1);
    try {
      await renderer.act(async()=>{await clients.at(-1)!.invalidateQueries({queryKey:['chat','student-1','STUDENT','messages','conversation-1']});});
      await renderer.act(async()=>{await new Promise(resolve=>setTimeout(resolve,40));});
      expect(olderRequests).toBe(2);
      expect(tree.root.findByProps({testID:'chat-draft'}).props.value).toBe('Giữ draft khi tin mới đến');
      expect(tree.root.findAllByProps({title:'Chia sẻ giáo án'}).length).toBeGreaterThan(0);
    } finally {oldReply({items:[],page:1,size:30,hasMore:false});await settle();}
  });

});
