import { useEffect, useRef, useState } from 'react';
import { chatApi, type ChatMessage, type ChatScope } from '@/services/chatApi';
import { ApiError } from '@/types/auth';

// The parent is keyed by actor, capability, auth epoch and thread. A rejected write
// is not evidence that GET access was revoked. REST polling reconciles timestamps.
export function useCoachingReceipts(actor: string, rows: ChatMessage[], scope: ChatScope, enabled: boolean) {
  const attempted = useRef(new Set<string>());
  const busy = useRef(false);
  const nextAt = useRef(0);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [readPending, setReadPending] = useState(false);
  const reading = useRef(false);

  useEffect(() => {
    if (!enabled || !actor) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const pump = () => {
      if (stopped || !scope.shouldContinue()) return;
      const row = rows.find(item => item.receiptAllowed && item.senderId !== actor && !item.deliveredAt
        && !item.readAt && !attempted.current.has(item.id) && !closed.has(item.id));
      if (!row) return;
      const wait = nextAt.current - Date.now();
      if (busy.current || wait > 0) {
        timer = setTimeout(pump, Math.max(wait, 250));
        return;
      }
      attempted.current.add(row.id);
      busy.current = true;
      void chatApi.receipt(row.id, 'DELIVERED', scope).catch(error => {
        if (scope.shouldContinue() && error instanceof ApiError && [403, 404].includes(error.status)) {
          setClosed(previous => new Set(previous).add(row.id));
        }
      }).finally(() => {
        busy.current = false;
        nextAt.current = Date.now() + 750;
        pump();
      });
    };
    pump();
    return () => { stopped = true; clearTimeout(timer); };
  }, [actor, rows, scope, enabled, closed]);

  const canRead = (row: ChatMessage) => row.receiptAllowed === true && row.senderId !== actor
    && !row.readAt && !closed.has(row.id);
  const read = async (row: ChatMessage) => {
    if (!enabled || reading.current || !scope.shouldContinue() || !canRead(row)) return;
    reading.current = true;
    setReadPending(true);
    attempted.current.add(row.id);
    try {
      await chatApi.receipt(row.id, 'READ', scope);
      if (scope.shouldContinue()) setClosed(previous => new Set(previous).add(row.id));
    } catch (error) {
      if (scope.shouldContinue() && error instanceof ApiError && [403, 404].includes(error.status)) {
        setClosed(previous => new Set(previous).add(row.id));
      }
    } finally {
      reading.current = false;
      if (scope.shouldContinue()) setReadPending(false);
    }
  };
  return { read, canRead, readPending };
}
