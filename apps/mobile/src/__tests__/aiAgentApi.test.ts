import { aiAgentApi } from '@/services/aiAgentApi';
import { tokenStorage } from '@/services/storage';
import { API_BASE_URL } from '@/config/env';

it('sends authenticated conversation requests with one API prefix and one JSON encoding', async () => {
  const originalFetch = globalThis.fetch;
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => ({}),
  });
  globalThis.fetch = fetchMock;
  try {
    await tokenStorage.saveTokens('agent-test-access', 'agent-test-refresh');
    const signal = new AbortController().signal;
    await aiAgentApi.createConversation({ actorRole: 'STUDENT', title: 'Hi' });
    await aiAgentApi.sendTurn('conv', 'Hi', signal, { turnId: 'turn', operationKey: 'operation' });
    await aiAgentApi.listConversations();
    await aiAgentApi.getConversation('conv', signal);
    await aiAgentApi.cancelTurn('conv', 'turn');

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${API_BASE_URL}/ai/conversations`,
      `${API_BASE_URL}/ai/conversations/conv/turns`,
      `${API_BASE_URL}/ai/conversations`,
      `${API_BASE_URL}/ai/conversations/conv`,
      `${API_BASE_URL}/ai/conversations/conv/turns/turn/cancel`,
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ actorRole: 'STUDENT', title: 'Hi' });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      message: 'Hi', turnId: 'turn', operationKey: 'operation',
    });
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.headers.Authorization).toBe('Bearer agent-test-access');
    }
    expect(fetchMock.mock.calls[1][1].signal).toBe(signal);
  } finally {
    globalThis.fetch = originalFetch;
    await tokenStorage.clearTokens();
  }
});
