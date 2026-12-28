import { TextDecoder, TextEncoder } from 'node:util';
import { aiAgentApi } from '@/services/aiAgentApi';
import { getAuthSessionBinding, invalidateCapabilitySession } from '@/services/apiClient';
import { readTurnStream } from '@/services/aiTurnStream';

const original = { fetch: globalThis.fetch, TextDecoder: globalThis.TextDecoder };
const result = { turnId: 't', status: 'SUCCEEDED', resultType: 'INFORMATION', assistantMessage: 'Cơ 💪' };
const processing = 'event: processing\r\ndata: {}\r\n\r\n';
const frames = processing + 'event: delta\ndata: {"text":"Cơ "}\n\nevent: delta\ndata: {"text":"💪"}\n\n'
  + 'event: turn\ndata: ' + JSON.stringify(result) + '\n\n';
function response(data: string, buffered = false) {
  const bytes = new TextEncoder().encode(data);
  let offset = 0;
  const reader = {
    read: async () => offset < bytes.length
      ? { value: bytes.subarray(offset, ++offset), done: false } : { done: true },
    cancel: jest.fn(async () => undefined),
    releaseLock: jest.fn(),
  };
  return {
    ok: true, status: 200, headers: { get: () => 'text/event-stream;charset=UTF-8' },
    body: buffered ? null : { getReader: () => reader },
    text: async () => data,
  } as unknown as Response;
}

beforeEach(() => { Object.assign(globalThis, { TextDecoder }); });
afterEach(() => { Object.assign(globalThis, original); });

it.each([true, false])('handles split UTF-8 and CRLF frames, buffered=%s', async buffered => {
  const events = jest.fn();
  const turn = await readTurnStream(response(frames, buffered), events, () => {});
  expect(events.mock.calls.flat()).toEqual([
    { type: 'processing' }, { type: 'text', text: 'Cơ ' }, { type: 'text', text: 'Cơ 💪' },
  ]);
  expect(turn).toEqual(result);
});

it.each([processing, 'event: interrupted\ndata: {}\n\n', 'event: turn\ndata: {}\n\n',
  frames.replace('Cơ 💪', 'different')])('rejects unfinished or inconsistent streams without resending', async data => {
  const send = jest.fn().mockResolvedValue(response(data));
  globalThis.fetch = send;
  await expect(aiAgentApi.sendTurn('id', 'Hi', undefined, {
    onStream: jest.fn(), operationKey: 'key', turnId: 't',
  })).rejects.toMatchObject({ status: 0 });
  expect(send).toHaveBeenCalledTimes(1);
  const opts = send.mock.calls[0][1];
  expect(opts.headers.Accept).toContain('text/event-stream');
  expect(JSON.parse(opts.body)).toEqual({ message: 'Hi', operationKey: 'key', turnId: 't' });
});

it('receives old JSON response without issuing a fallback POST', async () => {
  const events = jest.fn();
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => result,
  });
  await expect(aiAgentApi.sendTurn('id', 'Hi', undefined, { onStream: events })).resolves.toEqual(result);
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  expect(events).not.toHaveBeenCalled();
});

it('aborts before notifying further events after a capability change', async () => {
  const events = jest.fn(invalidateCapabilitySession);
  globalThis.fetch = jest.fn().mockResolvedValue(response(frames, true));
  await expect(aiAgentApi.sendTurn('id', 'Hi', undefined, {
    onStream: events, scope: getAuthSessionBinding(),
  })).rejects.toMatchObject({ status: 401 });
  expect(events).toHaveBeenCalledTimes(1);
});

it('does not deliver text after stop', async () => {
  const stop = new AbortController();
  globalThis.fetch = jest.fn().mockResolvedValue(response(frames));
  const events = jest.fn(() => stop.abort());
  await expect(aiAgentApi.sendTurn('id', 'Hi', stop.signal, { onStream: events }))
    .rejects.toMatchObject({ name: 'AbortError' });
  expect(events).toHaveBeenCalledTimes(1);
});
