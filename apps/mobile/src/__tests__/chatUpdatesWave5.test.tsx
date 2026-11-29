import React from 'react';
import renderer from 'react-test-renderer';
import { Platform } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useChatUpdates } from '@/features/chat/useChatUpdates';
import { tokenStorage } from '@/services/storage';
jest.mock('@/services/storage', () => ({ tokenStorage: { getAccessToken: jest.fn() } }));
function Harness({ actor = 'student' }: { actor?: string }) { useChatUpdates(actor, 'STUDENT', 'conversation'); return null; }
describe('Chat browser protocol, reconnect and callback ownership', () => {
  let tree: renderer.ReactTestRenderer; let cache: QueryClient; const original = global.WebSocket; const originalPlatform = Platform.OS;
  let sockets: any[];
  beforeEach(async () => { jest.useFakeTimers(); sockets = []; (Platform as any).OS = 'web';
    (tokenStorage.getAccessToken as jest.Mock).mockResolvedValue('fixture.header.signature');
    global.WebSocket = jest.fn().mockImplementation(() => { const socket = { send: jest.fn(), close: jest.fn() }; sockets.push(socket); return socket; }) as any;
    cache = new QueryClient(); jest.spyOn(cache, 'invalidateQueries'); jest.spyOn(cache, 'removeQueries');
    await renderer.act(async () => { tree = renderer.create(<QueryClientProvider client={cache}><Harness /></QueryClientProvider>); await Promise.resolve(); });
  });
  afterEach(() => { renderer.act(() => tree.unmount()); cache.clear(); global.WebSocket = original; (Platform as any).OS = originalPlatform; jest.useRealTimers(); });
  it('authenticates browser upgrades using public and credential protocols and reconnects after 5s', async () => {
    const [url, protocols] = (global.WebSocket as unknown as jest.Mock).mock.calls[0];
    expect(url).toMatch(/^ws/); expect(url).not.toContain('fixture.header.signature'); expect(protocols).toEqual(['fitness-chat.v1', 'auth.bearer.fixture.header.signature']);
    sockets[0].onopen(); expect(sockets[0].send).toHaveBeenCalledWith(JSON.stringify({ type: 'SUBSCRIBE', conversationId: 'conversation' }));
    sockets[0].onclose({ code: 1006 }); await renderer.act(async () => { jest.advanceTimersByTime(4999); await Promise.resolve(); }); expect(sockets).toHaveLength(1);
    await renderer.act(async () => { jest.advanceTimersByTime(1); await Promise.resolve(); }); expect(sockets).toHaveLength(2);
  });
  it('ignores old session callbacks and cancels reconnect on unmount', async () => {
    const old = sockets[0]; await renderer.act(async () => { tree.update(<QueryClientProvider client={cache}><Harness actor="other" /></QueryClientProvider>); await Promise.resolve(); });
    (cache.invalidateQueries as jest.Mock).mockClear();
    old.onmessage({ data: JSON.stringify({ type: 'CHAT_UPDATED', conversationId: 'conversation' }) }); old.onclose({ code: 1006 }); old.onopen();
    expect(cache.invalidateQueries).not.toHaveBeenCalled(); expect(old.send).not.toHaveBeenCalled();
    const count = sockets.length; renderer.act(() => tree.unmount()); await renderer.act(async () => { jest.advanceTimersByTime(5000); await Promise.resolve(); }); expect(sockets).toHaveLength(count);
  });
});
