import { Platform } from 'react-native';
import { aiAgentApi, detectAllowedImageMagicMime } from '@/services/aiAgentApi';
import { tokenStorage } from '@/services/storage';
import { API_BASE_URL } from '@/config/env';

const mockNativeFiles: Record<string, { exists: boolean; size: number; bytes: Uint8Array }> = {};

jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation((uri: string) => {
    const entry = mockNativeFiles[uri];
    const bytes = entry?.bytes ?? new Uint8Array();
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([copy], { type: 'application/octet-stream' });
    return Object.assign(blob, {
      uri,
      exists: entry?.exists ?? false,
      bytes: async () => bytes,
    });
  }),
}));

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
    await aiAgentApi.sendTurn('conv', 'Look', signal, {
      turnId: 'turn2',
      operationKey: 'op2',
      mediaId: 'media-1',
    });
    await aiAgentApi.listConversations();
    await aiAgentApi.getConversation('conv', signal);
    await aiAgentApi.cancelTurn('conv', 'turn');

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${API_BASE_URL}/ai/conversations`,
      `${API_BASE_URL}/ai/conversations/conv/turns`,
      `${API_BASE_URL}/ai/conversations/conv/turns`,
      `${API_BASE_URL}/ai/conversations`,
      `${API_BASE_URL}/ai/conversations/conv`,
      `${API_BASE_URL}/ai/conversations/conv/turns/turn/cancel`,
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ actorRole: 'STUDENT', title: 'Hi' });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      message: 'Hi', turnId: 'turn', operationKey: 'operation',
    });
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
      message: 'Look', turnId: 'turn2', operationKey: 'op2', mediaId: 'media-1',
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

it('detects magic bytes and uploads exercise images on native File and web fetch', async () => {
  expect(detectAllowedImageMagicMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
  expect(detectAllowedImageMagicMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
  expect(detectAllowedImageMagicMime(new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]))).toBeNull();

  const makeMockBlob = (bytes: Uint8Array, mimeType: string) =>
    new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: mimeType,
    });

  const originalFetch = globalThis.fetch;
  const originalOs = Platform.OS;
  const fetchMock = jest.fn();
  globalThis.fetch = fetchMock;
  try {
    await tokenStorage.saveTokens('agent-test-access', 'agent-test-refresh');

    // 1. Native Android/iOS path reads file:// via expo-file-system File
    Platform.OS = 'android';
    mockNativeFiles['file:///fake-heic.jpg'] = {
      exists: true,
      size: 8,
      bytes: new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]),
    };
    await expect(
      aiAgentApi.uploadExerciseImage({
        fileUri: 'file:///fake-heic.jpg',
        fileName: 'fake-heic.jpg',
        mimeType: 'image/jpeg',
      }),
    ).rejects.toThrow('JPEG hoặc PNG');
    expect(fetchMock).not.toHaveBeenCalled();

    mockNativeFiles['file:///native-squat.jpg'] = {
      exists: true,
      size: 4,
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
    };
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 201,
      headers: { get: () => 'application/json' },
      json: async () => ({
        mediaId: 'media-native-1',
        sha256: 'def',
        contentType: 'image/jpeg',
        sizeBytes: 4,
      }),
    });
    const nativeUploaded = await aiAgentApi.uploadExerciseImage({
      fileUri: 'file:///native-squat.jpg',
      fileName: 'native-squat.jpg',
      mimeType: 'image/jpeg',
    });
    expect(nativeUploaded.mediaId).toBe('media-native-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2. Web path uses fetch + Blob slice
    Platform.OS = 'web';
    await tokenStorage.saveTokens('agent-test-access', 'agent-test-refresh');
    fetchMock.mockResolvedValueOnce({
      ok: true,
      blob: async () => makeMockBlob(new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]), 'image/jpeg'),
    });
    await expect(
      aiAgentApi.uploadExerciseImage({
        fileUri: 'blob:http://localhost/fake.jpg',
        fileName: 'fake.jpg',
        mimeType: 'image/jpeg',
      }),
    ).rejects.toThrow('JPEG hoặc PNG');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Valid PNG bytes upload to Spring Backend on web
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        blob: async () =>
          makeMockBlob(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), 'image/png'),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({
          mediaId: 'media-uuid-1',
          sha256: 'abc',
          contentType: 'image/png',
          sizeBytes: 9,
        }),
      });

    const uploaded = await aiAgentApi.uploadExerciseImage({
      fileUri: 'blob:http://localhost/squat.png',
      fileName: 'squat.png',
      mimeType: 'image/png',
    });
    expect(uploaded.mediaId).toBe('media-uuid-1');
    expect(fetchMock.mock.calls[3][0]).toBe(`${API_BASE_URL}/ai/media/exercise-images`);
    expect(fetchMock.mock.calls[3][1].headers.Authorization).toBe('Bearer agent-test-access');
  } finally {
    Platform.OS = originalOs;
    globalThis.fetch = originalFetch;
    await tokenStorage.clearTokens();
  }
});

it('supports cursor pagination on AI conversation summaries and turns while preserving default URLs', async () => {
  const originalFetch = globalThis.fetch;
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => ({ items: [], nextCursor: '2026-12-01T00:00:00Z|c1', hasMore: true, turns: [] }),
  });
  globalThis.fetch = fetchMock;
  try {
    await tokenStorage.saveTokens('agent-test-access', 'agent-test-refresh');
    await aiAgentApi.listConversationsPage({ cursor: '2026-12-01T00:00:00Z|c0', limit: 20 });
    await aiAgentApi.getConversation('conv-1', { cursor: 'conv-1|31', limit: 30 });

    expect(fetchMock.mock.calls[0][0]).toBe(
      `${API_BASE_URL}/ai/conversations?cursor=2026-12-01T00%3A00%3A00Z%7Cc0&limit=20`,
    );
    expect(fetchMock.mock.calls[1][0]).toBe(
      `${API_BASE_URL}/ai/conversations/conv-1?cursor=conv-1%7C31&limit=30`,
    );
  } finally {
    globalThis.fetch = originalFetch;
    await tokenStorage.clearTokens();
  }
});
