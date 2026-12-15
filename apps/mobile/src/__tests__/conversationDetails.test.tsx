import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConversationDetails } from '@/features/chat/ConversationDetails';
import { contentApi } from '@/services/chatContentApi';
jest.mock('@/services/chatContentApi', () => ({contentApi: {items: jest.fn(), detail: jest.fn(), bytes: jest.fn()}}));
jest.mock('@/services/apiClient', () => ({getAuthSessionBinding: () => ({authEpoch:1,capabilityEpoch:1})}));
jest.mock('@/features/chat/ChatContentCard', () => ({ChatContentCard: () => null}));
const target = {channel:'SOCIAL' as const,thread:'only-this-thread',live:()=>true};
let tree: renderer.ReactTestRenderer, client: QueryClient;
// React Query notifies observers asynchronously. Wait for the rendered state.
const waitForContent = async (ready: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    if (ready()) return;
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
  expect(ready()).toBe(true);
};
const press = async (label: string) => {
  await act(async () => {tree.root.findAll(n => n.props?.accessibilityLabel === label && typeof n.props.onPress === 'function')[0].props.onPress();});
};
beforeEach(() => {jest.clearAllMocks();client=new QueryClient({defaultOptions:{queries:{retry:false}}});});
afterEach(() => {act(()=>tree?.unmount());client.clear();});
it.each(['SOCIAL','COACHING'] as const)('%s uses metadata pages and removes revoked items after its existing invalidation hint', async (channel) => {
  (contentApi.items as jest.Mock).mockResolvedValueOnce({items:[{id:'one',kind:'PHOTO',sender:'b',sharedAt:'2026-12-03T00:00:00Z'}],nextCursor:'next-page'})
    .mockResolvedValueOnce({items:[{id:'two',kind:'PHOTO',sender:'b',sharedAt:'2026-12-02T00:00:00Z'}],nextCursor:null});
  act(()=>{tree=renderer.create(<QueryClientProvider client={client}><ConversationDetails target={{...target,channel}} actor="a" role="STUDENT" title="Fixture" relationship="Bạn bè" members={[]} onClose={jest.fn()} /></QueryClientProvider>);});

  await waitForContent(() => tree.root.findAllByProps({testID:'shared-content-one'}).length > 0);
  expect(contentApi.items).toHaveBeenCalledTimes(1);
  expect(contentApi.items).toHaveBeenCalledWith(expect.anything(), 'PHOTO', null);
  expect(tree.root.findAllByProps({testID:'shared-content-one'}).length).toBeGreaterThan(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain('Tin nhắn thoại');
  await press('Ảnh');
  await waitForContent(() => tree.root.findAllByProps({label:'Tải thêm nội dung'}).length > 0);
  expect(contentApi.items).toHaveBeenCalledWith(expect.objectContaining({thread:'only-this-thread'}),'PHOTO',null);
  await press('Tải thêm nội dung');
  await waitForContent(() => tree.root.findAllByProps({testID:'shared-content-two'}).length > 0);
  expect(contentApi.items).toHaveBeenLastCalledWith(expect.objectContaining({thread:'only-this-thread'}),'PHOTO','next-page');
  expect(contentApi.bytes).not.toHaveBeenCalled();expect(contentApi.detail).not.toHaveBeenCalled();
  expect(tree.root.findAll(n=>n.props?.testID==='shared-content-two').length).toBeGreaterThan(0);
  expect(tree.root.findAll(n=>n.props?.accessibilityLabel==='Mở nội dung two')).toHaveLength(0);
  (contentApi.items as jest.Mock).mockResolvedValue({items:[],nextCursor:null});
  await act(async () => {await client.invalidateQueries({queryKey:channel === 'SOCIAL' ? ['social','a'] : ['chat','a','STUDENT']});});
  await waitForContent(() => JSON.stringify(tree.toJSON()).includes('Chưa có nội dung khả dụng.'));
  expect(tree.root.findAll(n=>n.props?.testID==='shared-content-two')).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain('Chưa có nội dung khả dụng.');

});
