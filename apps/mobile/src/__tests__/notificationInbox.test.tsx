import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import renderer, { act } from 'react-test-renderer';
import { useAuth } from '@/features/auth/AuthContext';
import { NotificationBell } from '@/features/chat/NotificationBell';
import { NotificationsScreen } from '@/features/chat/ChatScreens';
import { useChatUpdates } from '@/features/chat/useChatUpdates';
import { chatApi } from '@/services/chatApi';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/chat/useChatUpdates', () => ({ useChatUpdates: jest.fn() }));
jest.mock('@/services/chatApi', () => ({ chatApi: { notifications: jest.fn(), readNotification: jest.fn() } }));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-file-system', () => ({}));
jest.mock('expo-sharing', () => ({}));

const row = { id: 'n1', title: 'Tin nhắn mới', eventType: 'CHAT_MESSAGE', body: 'Bạn có tin nhắn mới',
  createdAt: '2026-12-15T05:30:00Z', readAt: null };
const readRow = { ...row, id: 'n2', readAt: row.createdAt };
const list = chatApi.notifications as jest.Mock;
const mark = chatApi.readNotification as jest.Mock;
let client: QueryClient;
let tree: renderer.ReactTestRenderer;
const mount = (screen: React.ReactElement) => {
  act(() => { tree = renderer.create(<QueryClientProvider client={client}>{screen}</QueryClientProvider>); });
};
const settle = async () => {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
};
const button = (testID: string) => tree.root.findByProps({ testID, accessibilityRole: 'button' });
beforeEach(() => {
  jest.resetAllMocks();
  client = new QueryClient({defaultOptions:{queries:{retry:false}}});
  (useAuth as jest.Mock).mockReturnValue({user:{id:'actor'},activeCapability:'STUDENT'});
});
afterEach(() => { act(() => tree.unmount()); client.clear(); });

it('uses trainer session identity inside the personal scope and server count beyond page one', async () => {
  (useAuth as jest.Mock).mockReturnValue({user:{id:'dual'},activeCapability:'STUDENT',sessionCapability:'TRAINER'});
  list.mockResolvedValue({items:[row],page:0,hasMore:true,unreadCount:126});
  mount(<NotificationBell />);
  await settle();
  expect(useChatUpdates).toHaveBeenCalledWith('dual','TRAINER');
  expect(button('home-notifications').props.accessibilityLabel).toBe('Thông báo, 126 chưa đọc');
  expect(list).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(tree.toJSON())).toContain('99+');
});
it('counts unique unread items from an older paginated server and conceals stale counts after failure', async () => {
  list.mockResolvedValueOnce({items:[row,readRow],page:0,hasMore:true})
    .mockResolvedValueOnce({items:[row,{...row,id:'n3'}],page:1,hasMore:false});
  mount(<NotificationBell />);
  await settle();
  expect(button('home-notifications').props.accessibilityLabel).toBe('Thông báo, 2 chưa đọc');
  list.mockRejectedValue(new Error('offline'));
  await act(async () => { await client.invalidateQueries({queryKey:['chat','actor','STUDENT','notifications']}); });
  await settle();
  expect(button('home-notifications').props.accessibilityLabel).toBe('Thông báo');
});
it('opens all, filters on the server and reads only the opened item, then refreshes the bell', async () => {
  let read = false;
  list.mockImplementation(async (_page, unread) => ({
    items: unread ? (read ? [] : [row]) : [read ? {...row,readAt:row.createdAt} : row,readRow],
    page:0,hasMore:false,unreadCount:read?0:1,
  }));
  mark.mockImplementation(async () => {read=true;return {...row,readAt:row.createdAt};});
  mount(<NotificationsScreen />);
  await settle();
  expect(button('notification-n2')).toBeTruthy();
  expect(mark).not.toHaveBeenCalled();
  act(()=>button('notifications-unread').props.onPress());
  await settle();
  expect(list).toHaveBeenCalledWith(0,true);
  expect(tree.root.findAllByProps({testID:'notification-n2'})).toHaveLength(0);
  act(()=>button('notification-n1').props.onPress());
  await settle();
  expect(mark.mock.calls[0][0]).toBe('n1');
  expect(button('notification-n1').props.accessibilityState.expanded).toBe(true);
  act(()=>button('notification-n1').props.onPress());
  await settle();
  expect(JSON.stringify(tree.toJSON())).toContain('Bạn đã đọc hết thông báo.');
  act(()=>tree.update(<QueryClientProvider client={client}><NotificationBell /></QueryClientProvider>));
  await settle();
  expect(button('home-notifications').props.accessibilityLabel).toBe('Thông báo, 0 chưa đọc');
  expect(mark).toHaveBeenCalledTimes(1);
});
