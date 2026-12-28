import { chatApi } from '@/services/chatApi';
import { downloadAuthenticated, request } from '@/services/apiClient';

jest.mock('@/services/apiClient', () => ({ request: jest.fn(), downloadAuthenticated: jest.fn(), getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));

describe('B08 chat and in-app notification API', () => {
  beforeEach(() => { jest.clearAllMocks(); (request as jest.Mock).mockResolvedValue({}); });

  it('uses separate authorized conversation, message, and inbox reads with page coordinates', async () => {
    await chatApi.conversations(2);
    await chatApi.conversation('period-conversation');
    (request as jest.Mock).mockResolvedValueOnce({items:[]});
    await chatApi.messages('period-conversation', 3);
    await chatApi.notifications(4);
    expect(request).toHaveBeenNthCalledWith(1, '/chat/conversations?page=2&size=20', {});
    expect(request).toHaveBeenNthCalledWith(2, '/chat/conversations/period-conversation');
    expect(request).toHaveBeenNthCalledWith(3, '/chat/dialogues/period-conversation/messages?page=3&size=30', {});
    expect(request).toHaveBeenNthCalledWith(4, '/notifications/me?page=4&size=20');
  });

  it('preserves the caller supplied command key and body on send retry', async () => {
    const body = { body: 'Xin chào', commandKey: 'same-command-key' };
    await chatApi.send('student-1', body);
    await chatApi.send('student-1', body);
    expect(request).toHaveBeenNthCalledWith(1, '/chat/students/student-1/messages', { method: 'POST', body });
    expect(request).toHaveBeenNthCalledWith(2, '/chat/students/student-1/messages', { method: 'POST', body });
  });

  it('uses a stable linked-resource command and a separately authorized open', async () => {
    const body = { type: 'WORKOUT_PLAN_VERSION' as const, resourceId: 'version-1',
      parentId: 'plan-1', commandKey: 'same-link-key' };
    await chatApi.sendLinked('student-1', body);
    await chatApi.sendLinked('student-1', body);
    await chatApi.openLinked('message-1');
    expect(request).toHaveBeenNthCalledWith(1, '/chat/students/student-1/linked-resources', { method: 'POST', body });
    expect(request).toHaveBeenNthCalledWith(2, '/chat/students/student-1/linked-resources', { method: 'POST', body });
    expect(request).toHaveBeenNthCalledWith(3, '/chat/messages/message-1/linked-resource');
  });

  it('uses explicit recipient receipt and notification read commands only', async () => {
    await chatApi.receipt('message-1', 'DELIVERED');
    await chatApi.receipt('message-1', 'READ');
    await chatApi.readNotification('notice-1');
    expect(request).toHaveBeenNthCalledWith(1, '/chat/messages/message-1/receipts', { method: 'POST', body: { kind: 'DELIVERED' } });
    expect(request).toHaveBeenNthCalledWith(2, '/chat/messages/message-1/receipts', { method: 'POST', body: { kind: 'READ' } });
    expect(request).toHaveBeenNthCalledWith(3, '/notifications/me/notice-1/read', { method: 'POST' });
  });

  it('requests the signed-in inbox with server-side unread filtering and pagination', async () => {
    await chatApi.notifications();
    await chatApi.notifications(1, true);
    expect(request).toHaveBeenNthCalledWith(1, '/notifications/me?page=0&size=20');
    expect(request).toHaveBeenNthCalledWith(2, '/notifications/me?page=1&size=20&unreadOnly=true');
  });

  it('serializes a real multipart file and stable command key without JSON wrapping', async () => {
    const file = { uri: 'file:///picked.pdf', name: 'plan.pdf', mimeType: 'application/pdf', size: 1024 };
    const localBlob = new Blob(['%PDF-1.7']);
    const localFetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true,
      blob: async () => localBlob } as Response);
    const append = jest.spyOn(FormData.prototype, 'append');
    await chatApi.sendAttachment('student-1', file, 'same-key');
    const [path, options] = (request as jest.Mock).mock.calls[0];
    expect(path).toBe('/chat/students/student-1/attachments');
    expect(options.method).toBe('POST');
    expect(options.body).toBeInstanceOf(FormData);
    expect(append).toHaveBeenCalledWith('commandKey', 'same-key');
    expect(append).toHaveBeenCalledWith('file', expect.any(Blob), file.name);
    expect((append.mock.calls.find(call => call[0] === 'file')?.[1] as Blob).type).toBe(file.mimeType);
    expect(localFetch).toHaveBeenCalledWith(file.uri);
    append.mockRestore();
    localFetch.mockRestore();
    await chatApi.attachmentContent('attachment-1');
    expect(downloadAuthenticated).toHaveBeenCalledWith('/chat/attachments/attachment-1/content');
  });
  it('checks the original session again after local file decoding before issuing an authenticated upload', async () => {
    let live = true; let resolveBlob!: (blob: Blob) => void;
    const localFetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, blob: () => new Promise<Blob>(resolve => { resolveBlob = resolve; }) } as Response);
    const operation = chatApi.sendAttachment('student-A', { uri: 'file:///picked.pdf', name: 'picked.pdf', mimeType: 'application/pdf', size: 42 }, 'original-key', 'period-A', { authEpoch: 1, capabilityEpoch: 1, shouldContinue: () => live });
    await Promise.resolve(); await Promise.resolve(); live = false; resolveBlob(new Blob(['%PDF-1.7']));
    await expect(operation).rejects.toThrow('Phiên hội thoại đã thay đổi.'); expect(request).not.toHaveBeenCalled(); localFetch.mockRestore();
  });

});

it('passes the captured actor scope to coaching inbox reads and retries', async () => {
  const shouldContinue = jest.fn(() => true);
  await chatApi.conversations(2, {authEpoch: 9, capabilityEpoch: 4, shouldContinue});
  expect(request).toHaveBeenLastCalledWith('/chat/conversations?page=2&size=20', {
    expectedAuthEpoch: 9, expectedCapabilityEpoch: 4, shouldContinue,
  });
});

it('forwards optional cursor parameter on coaching conversations and messages reads', async () => {
  (request as jest.Mock).mockResolvedValue({ items: [], page: 0, size: 20, hasMore: false, nextCursor: null });
  await chatApi.conversations(1, undefined, '2026-12-01T00:00:00Z|c-1');
  expect(request).toHaveBeenCalledWith(
    '/chat/conversations?page=1&size=20&cursor=2026-12-01T00%3A00%3A00Z%7Cc-1',
    {},
  );
  (request as jest.Mock).mockResolvedValueOnce({items:[]});
    await chatApi.messages('c-1', 1, 'c-1|2026-12-01T00:00:00Z|m-1');
  expect(request).toHaveBeenCalledWith(
    '/chat/dialogues/c-1/messages?page=1&size=30&cursor=c-1%7C2026-12-01T00%3A00%3A00Z%7Cm-1', {},
  );
});
