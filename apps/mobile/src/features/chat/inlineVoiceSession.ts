import type { MediaDraft } from '@/services/chatContentApi';
import { CHAT_MEDIA_LIMITS } from '@/config/chatMedia';

export type CaptureStatus = { durationMs: number; bytes: number; recording: boolean; interrupted?: boolean };
export type CapturedVoice = MediaDraft & { bytes: number; durationMs: number };
export interface VoiceCapture {
  start(): void;
  pause(): void;
  resume(): void;
  status(): CaptureStatus;
  finish(): Promise<CapturedVoice>;
  discard(): Promise<void>;
}
export type VoiceState = {
  phase: 'idle' | 'starting' | 'canceling' | 'recording' | 'paused' | 'stopping' | 'preview' | 'uploading' | 'error';
  durationMs: number; draft?: CapturedVoice; error: string; retry: boolean;
};
type Dependencies = {
  live: () => boolean;
  prepare: (allowed: () => boolean) => Promise<VoiceCapture>;
  upload: (draft: MediaDraft, signal: AbortSignal, allowed: () => boolean) => Promise<unknown>;
  sent: () => void;
  claim: (stop: () => void) => () => void;
  stopPlayback: () => void;
};
const empty: VoiceState = { phase: 'idle', durationMs: 0, error: '', retry: false };

/** One capture/upload identity, independent of React render and gesture callbacks. */
export class InlineVoiceSession {
  private state: VoiceState = empty;
  private listeners = new Set<() => void>();
  private capture?: VoiceCapture;
  private preparing?: Promise<void>;
  private finishing?: Promise<CapturedVoice | undefined>;
  private canceling?: Promise<void>;
  private timer?: ReturnType<typeof setInterval>;
  private abort?: AbortController;
  private unclaim?: () => void;
  private epoch = 0;
  private held = false;
  private sending = false;
  private active = false;
  constructor(private deps: Dependencies) {}
  snapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  activate() { this.active = true; }
  deactivate() { this.active = false; void this.cancel(); }
  private live = () => this.active && this.deps.live();
  private publish(next: Partial<VoiceState>) { this.state = { ...this.state, ...next }; this.listeners.forEach(f => f()); }
  private clearTimer() { if (this.timer) clearInterval(this.timer); this.timer = undefined; }
  private releaseClaim() { this.unclaim?.(); this.unclaim = undefined; }
  start = (mode: 'tap' | 'hold' = 'tap') => {
    if (!this.live() || this.preparing || this.canceling || !['idle', 'error'].includes(this.state.phase)) return;
    const epoch = ++this.epoch;
    this.held = mode === 'hold';
    const allowed = () => this.live() && epoch === this.epoch && (mode !== 'hold' || this.held);
    this.publish({ ...empty, phase: 'starting' });
    this.unclaim = this.deps.claim(() => { void this.cancel(); });
    const task = (async () => {
      let capture: VoiceCapture | undefined;
      try {
        capture = await this.deps.prepare(allowed);
        if (!allowed()) { await capture.discard(); return; }
        this.capture = capture;
        capture.start();
        // Hold release controls the end, not the continued validity of an active recording.
        this.publish({ phase: 'recording' });
        this.timer = setInterval(this.tick, 100);
      } catch (e) {
        await capture?.discard().catch(() => {});
        if (epoch === this.epoch && this.live()) {
          this.capture = undefined; this.releaseClaim();
          this.publish({ phase: 'error', error: e instanceof Error ? e.message : 'Không mở được microphone. Thử lại hoặc xóa để trở về ô nhập.' });
        }
      }
    })();
    this.preparing = task;
    void task.finally(() => { if (this.preparing === task) this.preparing = undefined; });
  };
  releaseHold = () => {
    if (!this.held) return;
    this.held = false;
    if (this.state.phase === 'starting') void this.cancel();
    else if (['recording', 'paused'].includes(this.state.phase)) void this.preview();
  };
  private tick = () => {
    if (!this.live()) { void this.cancel(); return; }
    try {
      const status = this.capture?.status();
      if (!status) return;
      if (status.interrupted) { void this.cancel('Microphone đã bị gián đoạn. Hãy ghi lại.'); return; }
      this.publish({ durationMs: status.durationMs });
      // Leave room for encoder/container finalization; server still enforces the exact limits.
      if (status.durationMs >= CHAT_MEDIA_LIMITS.maxSeconds * 1000 - 500 || status.bytes >= CHAT_MEDIA_LIMITS.maxBytes - 65536)
        void this.preview();
    } catch { void this.cancel('Microphone không còn khả dụng. Hãy ghi lại.'); }
  };
  togglePause = () => {
    if (!this.live() || !this.capture) return;
    try {
      if (this.state.phase === 'recording') { this.capture.pause(); this.publish({ phase: 'paused' }); }
      else if (this.state.phase === 'paused') { this.capture.resume(); this.publish({ phase: 'recording' }); }
      this.tick();
    } catch { void this.cancel('Không tiếp tục được bản ghi. Hãy ghi lại.'); }
  };
  private finish = (): Promise<CapturedVoice | undefined> => {
    if (this.finishing) return this.finishing;
    if (!this.capture || !['recording', 'paused'].includes(this.state.phase)) return Promise.resolve(this.state.draft);
    const epoch = this.epoch, capture = this.capture;
    this.clearTimer(); this.publish({ phase: 'stopping' });
    const task = (async () => {
      try {
        const draft = await capture.finish();
        this.capture = undefined; this.releaseClaim();
        if (epoch !== this.epoch || !this.live()) { draft.cleanup?.(); return; }
        if (draft.durationMs < 300 || !draft.bytes || draft.bytes > CHAT_MEDIA_LIMITS.maxBytes || draft.durationMs > CHAT_MEDIA_LIMITS.maxSeconds * 1000) {
          draft.cleanup?.(); throw new Error('Bản ghi quá ngắn, rỗng hoặc vượt giới hạn. Hãy ghi lại.');
        }
        this.publish({ phase: 'preview', draft, durationMs: draft.durationMs });
        return draft;
      } catch (e) {
        await capture.discard().catch(() => {}); this.capture = undefined; this.releaseClaim();
        if (epoch === this.epoch && this.live()) this.publish({ phase: 'error', error: e instanceof Error ? e.message : 'Không lưu được bản ghi. Hãy ghi lại.' });
      }
    })();
    this.finishing = task;
    void task.finally(() => { if (this.finishing === task) this.finishing = undefined; });
    return task;
  };
  preview = async () => { await this.finish(); };
  send = async () => {
    if (!this.live() || this.sending || !['recording', 'paused', 'preview'].includes(this.state.phase)) return;
    this.sending = true;
    const epoch = this.epoch;
    try {
      const draft = this.state.draft ?? await this.finish();
      if (!draft || epoch !== this.epoch || !this.live()) return;
      this.deps.stopPlayback();
      const abort = new AbortController(); this.abort = abort;
      const allowed = () => this.live() && epoch === this.epoch && !abort.signal.aborted;
      this.publish({ phase: 'uploading', error: '', retry: true });
      try {
        await this.deps.upload(draft, abort.signal, allowed);
        if (allowed()) { this.deps.sent(); await this.cancel(); }
      } catch (e) {
        if (allowed()) this.publish({ phase: 'preview', retry: true, error: e instanceof Error ? e.message : 'Chưa xác nhận gửi. Thử lại dùng cùng bản ghi.' });
      }
    } finally { if (epoch === this.epoch) { this.sending = false; this.abort = undefined; } }
  };
  cancel = (message = ''): Promise<void> => {
    if (this.canceling) return this.canceling;
    ++this.epoch; this.held = false; this.clearTimer(); this.releaseClaim();
    this.deps.stopPlayback(); this.abort?.abort(); this.abort = undefined; this.sending = false;
    const capture = this.capture; this.capture = undefined;
    this.state.draft?.cleanup?.();
    this.publish({ ...empty, phase: this.preparing || capture || this.finishing ? 'canceling' : 'idle', draft: undefined, error: message });
    const task = (async () => {
      // Serializes canceled preparation/finalization before another native recorder can start.
      await this.preparing;
      if (this.finishing) await this.finishing;
      else await capture?.discard().catch(() => {});
      this.publish({ phase: 'idle' });
    })();
    this.canceling = task;
    void task.finally(() => { if (this.canceling === task) this.canceling = undefined; });
    return task;
  };
}
