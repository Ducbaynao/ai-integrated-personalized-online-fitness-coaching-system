import { InlineVoiceSession, type CapturedVoice, type VoiceCapture } from '@/features/chat/inlineVoiceSession';
const flush = async () => { for (let n=0;n<8;n++) await Promise.resolve(); };
let session: InlineVoiceSession, capture: VoiceCapture, draft: CapturedVoice, duration: number, current: boolean;
let prepare: jest.Mock, upload: jest.Mock, sent: jest.Mock;
beforeEach(() => {
  jest.useFakeTimers();duration=1400;current=true;
  draft={uri:'file:///cache/mic.m4a',mime:'audio/mp4',name:'voice.m4a',key:'immutable-command',bytes:2048,durationMs:duration,cleanup:jest.fn()};
  capture={start:jest.fn(),pause:jest.fn(),resume:jest.fn(),status:jest.fn(()=>({durationMs:duration,bytes:1024,recording:true})),finish:jest.fn(async()=>({...draft,durationMs:duration})),discard:jest.fn(async()=>{})};
  prepare=jest.fn(async()=>capture);upload=jest.fn(async()=>({messageId:'saved'}));sent=jest.fn();
  session=new InlineVoiceSession({live:()=>current,prepare,upload,sent,claim:()=>jest.fn(),stopPlayback:jest.fn()});session.activate();
});
afterEach(async()=>{session.deactivate();await flush();jest.useRealTimers();});
it('tap starts one capture, pause/resume uses the real controls, preview does not send',async()=>{
  session.start();session.start();await flush();expect(prepare).toHaveBeenCalledTimes(1);expect(capture.start).toHaveBeenCalledTimes(1);
  session.togglePause();expect(capture.pause).toHaveBeenCalledTimes(1);expect(session.snapshot().phase).toBe('paused');
  session.togglePause();expect(capture.resume).toHaveBeenCalledTimes(1);await session.preview();expect(session.snapshot().phase).toBe('preview');expect(upload).not.toHaveBeenCalled();
});
it('hold release during permission prevents late recording and discards the acquired capture',async()=>{
  let grant!: (capture: VoiceCapture)=>void;prepare.mockImplementationOnce(()=>new Promise(resolve=>{grant=resolve;}));
  session.start('hold');session.releaseHold();grant(capture);await flush();
  expect(capture.start).not.toHaveBeenCalled();expect(capture.discard).toHaveBeenCalledTimes(1);expect(upload).not.toHaveBeenCalled();expect(session.snapshot().phase).toBe('idle');
});
it('release of an active hold ends into preview, never sends',async()=>{
  session.start('hold');await flush();session.releaseHold();await flush();
  expect(capture.finish).toHaveBeenCalledTimes(1);expect(session.snapshot().phase).toBe('preview');expect(upload).not.toHaveBeenCalled();
});
it('send during recording finalizes and uploads once despite repeated taps',async()=>{
  session.start();await flush();await Promise.all([session.send(),session.send(),session.send()]);
  expect(capture.finish).toHaveBeenCalledTimes(1);expect(upload).toHaveBeenCalledTimes(1);expect(sent).toHaveBeenCalledTimes(1);expect(session.snapshot().phase).toBe('idle');
});
it('an uncertain send retains exactly the same draft and command identity for retry',async()=>{
  upload.mockRejectedValueOnce(new Error('lost response'));session.start();await flush();await session.send();const pending=session.snapshot().draft;
  expect(session.snapshot()).toEqual(expect.objectContaining({phase:'preview',retry:true,error:'lost response'}));expect(draft.cleanup).not.toHaveBeenCalled();
  await session.send();expect(upload).toHaveBeenCalledTimes(2);expect(upload.mock.calls[0][0]).toBe(pending);expect(upload.mock.calls[1][0]).toBe(pending);expect(draft.cleanup).toHaveBeenCalledTimes(1);
});
it('logout during upload aborts and ignores its late result',async()=>{
  let acknowledge!:()=>void;upload.mockImplementationOnce(()=>new Promise<void>(r=>{acknowledge=r;}));
  session.start();await flush();const sending=session.send();await flush();const signal=upload.mock.calls[0][1];
  current=false;session.deactivate();await flush();expect(signal.aborted).toBe(true);acknowledge();await sending;
  expect(sent).not.toHaveBeenCalled();expect(session.snapshot().draft).toBeUndefined();expect(draft.cleanup).toHaveBeenCalledTimes(1);
});
it('a canceled preparation is serialized before a second recorder starts',async()=>{
  let grant!:(capture:VoiceCapture)=>void;prepare.mockImplementationOnce(()=>new Promise(r=>{grant=r;}));
  session.start();const cancel=session.cancel();session.start();expect(prepare).toHaveBeenCalledTimes(1);
  grant(capture);await cancel;session.start();await flush();expect(prepare).toHaveBeenCalledTimes(2);expect(capture.start).toHaveBeenCalledTimes(1);
});
it.each([0,120])('rejects a too-short capture (%ims) before upload',async(ms)=>{
  duration=ms;session.start();await flush();await session.send();expect(upload).not.toHaveBeenCalled();expect(session.snapshot().phase).toBe('error');expect(draft.cleanup).toHaveBeenCalled();
});
it('capture limit ends into an unsent preview',async()=>{
  session.start();await flush();duration=119600;await jest.advanceTimersByTimeAsync(100);
  expect(session.snapshot().phase).toBe('preview');expect(upload).not.toHaveBeenCalled();expect(capture.finish).toHaveBeenCalledTimes(1);
});
it('denied permission exposes retry without a broken draft',async()=>{
  prepare.mockRejectedValueOnce(new Error('Permission denied'));session.start();await flush();expect(session.snapshot().phase).toBe('error');expect(upload).not.toHaveBeenCalled();
  session.start();await flush();expect(capture.start).toHaveBeenCalledTimes(1);
});
it('cancel during finalization drops the late file without uploading',async()=>{
  let finish!:(d:CapturedVoice)=>void;(capture.finish as jest.Mock).mockImplementationOnce(()=>new Promise(r=>{finish=r;}));
  session.start();await flush();const send=session.send();await flush();const canceled=session.cancel();finish(draft);await Promise.all([send,canceled]);
  expect(upload).not.toHaveBeenCalled();expect(draft.cleanup).toHaveBeenCalledTimes(1);expect(session.snapshot().phase).toBe('idle');
});

it.each([0,10*1024*1024+1])('rejects invalid final size (%ibytes) without uploading',async(bytes)=>{
  (capture.finish as jest.Mock).mockResolvedValueOnce({...draft,bytes});session.start();await flush();await session.send();
  expect(upload).not.toHaveBeenCalled();expect(session.snapshot().phase).toBe('error');expect(draft.cleanup).toHaveBeenCalled();
});
it('an interrupted capture stops without sending',async()=>{
  (capture.status as jest.Mock).mockReturnValue({durationMs:500,bytes:1024,recording:false,interrupted:true});
  session.start();await flush();await jest.advanceTimersByTimeAsync(100);await flush();
  expect(capture.discard).toHaveBeenCalledTimes(1);expect(upload).not.toHaveBeenCalled();expect(session.snapshot().phase).toBe('idle');
});
