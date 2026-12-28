import {socialChatApi} from '@/services/socialChatApi';
import { useEffect, useRef, useState } from 'react';
import { chatApi, type ChatMessage, type ChatScope } from '@/services/chatApi';
import { useReadViewport } from './useReadViewport';
import { ApiError } from '@/types/auth';

// The parent is keyed by actor, capability, auth epoch and thread. A rejected write
// is not evidence that GET access was revoked. REST polling reconciles timestamps.
export function useCoachingReceipts(actor: string, rows: ChatMessage[], scope: ChatScope, enabled: boolean, obscured: boolean, onRead: () => void) {
  const attempted = useRef(new Set<string>());
  const busy = useRef(false);
  const nextAt = useRef(0);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const viewport = useReadViewport(enabled && !obscured);
  const reading = useRef(false);

  useEffect(() => {
    if (!enabled || !actor) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const pump = () => {
      if (stopped || !scope.shouldContinue()) return;
      const row = rows.find(item => !item.social && item.receiptAllowed && item.senderId !== actor && !item.deliveredAt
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

  // Collapse a screenful of individual read receipts into a single inbox refresh.
  const dirty = useRef(false);
  useEffect(() => () => {
    if (dirty.current) onRead();
  }, [onRead]);
  const [retryAt, setRetryAt] = useState(0);
  useEffect(() => {
    if (!scope.shouldContinue() || reading.current) return;
    const row = rows.find(item => item.receiptAllowed && item.senderId !== actor && !item.readAt
      && !closed.has(item.id) && viewport.visible?.has(item.id));
    if ((!viewport.active || !row || retryAt > Date.now()) && dirty.current) {
      dirty.current = false;
      onRead();
    }
    if (!viewport.active || !row) return;
    if (retryAt > Date.now()) {
      const timer = setTimeout(() => setRetryAt(0), retryAt - Date.now());
      return () => clearTimeout(timer);
    }
    reading.current = true;
    attempted.current.add(row.id);
    void (row.social ? socialChatApi.markRead(row.conversationId,scope.shouldContinue,row.id) : chatApi.receipt(row.id, 'READ', scope)).then(() => {
      if (!scope.shouldContinue()) return;
      setClosed(previous => new Set(previous).add(row.id));
      dirty.current = true;
    }).catch(error => {
      if (!scope.shouldContinue()) return;
      if (error instanceof ApiError && [403,404].includes(error.status)) {
        setClosed(previous => new Set(previous).add(row.id));
      } else setRetryAt(Date.now() + 5000);
    }).finally(() => { reading.current = false; });
  }, [actor, closed, onRead, retryAt, rows, scope, viewport.active, viewport.visible]);
  return viewport;
}
