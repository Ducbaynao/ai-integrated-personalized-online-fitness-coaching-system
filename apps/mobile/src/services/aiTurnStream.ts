import type { AiConversationTurn } from '@/types/aiAgent';
import { ApiError } from '@/types/auth';

export type TurnStreamEvent = { type: 'processing' } | { type: 'text'; text: string };

// A missing terminal frame is an unknown outcome, never permission to repeat a POST.
function disconnected() {
  return new ApiError(0, 'Kết nối bị gián đoạn. Hãy kiểm tra lại kết quả.');
}

export async function readTurnStream(
  response: Response,
  notify: (event: TurnStreamEvent) => void,
  checkAccess: () => void,
): Promise<AiConversationTurn> {
  let pending = '';
  let text = '';

  const consume = (chunk: string): AiConversationTurn | undefined => {
    checkAccess();
    pending += chunk;
    let separator;
    while ((separator = /\r?\n\r?\n/.exec(pending))) {
      const frame = pending.slice(0, separator.index);
      pending = pending.slice(separator.index + separator[0].length);
      const lines = frame.split(/\r?\n/);
      const event = lines.find(line => line.startsWith('event:'))?.slice(6).trim();
      const data = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5)).join('\n');
      checkAccess();
      if (event === 'processing') {
        notify({ type: 'processing' });
      } else if (event === 'delta') {
        const delta = JSON.parse(data);
        if (typeof delta?.text !== 'string') throw disconnected();
        text += delta.text;
        notify({ type: 'text', text });
      } else if (event === 'turn') {
        const turn = JSON.parse(data);
        if (typeof turn?.turnId !== 'string' || !['PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED'].includes(turn.status)
            || (text && (turn.assistantMessage !== text || turn.status !== 'SUCCEEDED' ||
              turn.resultType !== 'INFORMATION'))) throw disconnected();
        return turn;
      } else if (event === 'interrupted') {
        throw disconnected();
      }
    }
  };

  // Expo 58 and browsers expose streaming fetch. A buffered runtime consumes
  // the same response once, without reconnecting or losing operation identity.
  const reader = typeof TextDecoder !== 'undefined' ? response.body?.getReader?.() : undefined;
  try {
    if (!reader) {
      const turn = consume(await response.text());
      if (turn) return turn;
    } else {
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        const turn = consume(decoder.decode(value, { stream: !done }));
        if (turn) return turn;
        if (done) break;
      }
    }
    throw disconnected();
  } catch (error) {
    checkAccess();
    if (error instanceof ApiError || (error instanceof Error && error.name === 'AbortError')) throw error;
    throw disconnected();
  } finally {
    if (reader) {
      void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}
