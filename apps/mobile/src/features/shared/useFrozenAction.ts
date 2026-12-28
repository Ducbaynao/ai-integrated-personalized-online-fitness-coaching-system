import { useLayoutEffect, useRef, useState } from 'react';
import { ApiError } from '@/types/auth';

/** An uncertain write retains its exact command; stale owners cannot dispatch or settle it. */
export function useFrozenAction(live: () => boolean) {
  const current = useRef<{ execute: () => Promise<unknown>; settle: (value: unknown) => void | Promise<void> } | null>(null);
  const sending = useRef(false);
  const [state, setState] = useState(() => ({ owner: live, busy: false, error: '', uncertain: false }));
  if (state.owner !== live) setState({ owner: live, busy: false, error: '', uncertain: false });
  const setBusy = (busy: boolean) => setState(previous => ({ ...previous, busy }));
  const setError = (error: string) => setState(previous => ({ ...previous, error }));
  const setUncertain = (uncertain: boolean) => setState(previous => ({ ...previous, uncertain }));
  const generation = useRef<object | null>(null);
  useLayoutEffect(() => {
    const token = {}; generation.current = token; current.current = null; sending.current = false;
    return () => { if (generation.current === token) generation.current = null; };
  }, [live]);
  const perform = async () => {
    const ownGeneration = generation.current;
    const intent = current.current;
    if (!live() || sending.current || !intent) return;
    sending.current = true; setBusy(true); setError('');
    try {
      const result = await intent.execute();
      if (!live() || current.current !== intent) return;
      await intent.settle(result);
      if (!live() || current.current !== intent) return;
      current.current = null; setUncertain(false);
    } catch (failure) {
      if (!live() || current.current !== intent) return;
      const definitive = failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && ![408, 429].includes(failure.status);
      if (definitive) current.current = null;
      setUncertain(!definitive);
      if (definitive && failure.errorResponse?.errorCode === 'CHAT_REPLY_NOT_AVAILABLE') {
        setError('Tin gốc không còn khả dụng. Hãy hủy trả lời hoặc chọn tin khác.');
        return;
      }
      setError(definitive ? failure instanceof ApiError && failure.status === 409 ? 'Dữ liệu đã thay đổi. Tải lại rồi thực hiện lại.' : 'Không thực hiện được. Kiểm tra quyền và thông tin rồi thử lại.' : 'Chưa xác nhận được kết quả. Thử lại đúng thao tác đang chờ.');
    } finally { if (generation.current === ownGeneration) { sending.current = false; if (live()) setBusy(false); } }
  };
  const run = <T,>(execute: () => Promise<T>, settle: (value: T) => void | Promise<void>) => {
    if (!live() || current.current || sending.current) return;
    current.current = { execute, settle: value => settle(value as T) };
    void perform();
  };
  return { busy: state.busy, error: state.error, uncertain: state.uncertain, locked: state.busy || state.uncertain, run, retry: () => void perform() };
}
