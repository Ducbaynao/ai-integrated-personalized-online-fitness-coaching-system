import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { type AudioRecorder, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { createCommandKey } from '@/services/coachingApi';
import { releaseLocal } from './chatMediaFiles';
import type { CapturedVoice, VoiceCapture } from './inlineVoiceSession';

const canceled = () => new Error('Đã hủy yêu cầu microphone.');
const stopTracks = (stream: MediaStream) => stream.getTracks().forEach(track => track.stop());

/** Own the stream directly on Web so a late permission grant can always release its tracks. */
export async function prepareWebVoice(allowed: () => boolean): Promise<VoiceCapture> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
    throw new Error('Thiết bị chưa có microphone khả dụng. Thử lại hoặc xóa để trở về ô nhập.');
  const mime = 'audio/webm';
  if (!MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) throw new Error('Trình duyệt chưa hỗ trợ ghi WebM/Opus.');
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { throw new Error('Chưa mở được microphone. Kiểm tra quyền và thiết bị rồi thử lại.'); }
  if (!allowed()) { stopTracks(stream); throw canceled(); }
  let recorder: MediaRecorder;
  try { recorder = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 128000 }); }
  catch (e) { stopTracks(stream); throw e; }
  let elapsed = 0, runningSince = 0, running = false, interrupted = false, bytes = 0, closed = false;
  let final: Promise<CapturedVoice> | undefined;
  const chunks: Blob[] = [];
  const duration = () => elapsed + (running ? performance.now() - runningSince : 0);
  const accumulate = () => { elapsed = duration(); running = false; };
  const onStart = () => { runningSince = performance.now(); running = true; };
  const onPause = () => accumulate();
  const onData = (event: BlobEvent) => { if (event.data.size) { chunks.push(event.data); bytes += event.data.size; } };
  const onError = () => { interrupted = true; stopTracks(stream); };
  const trackEnded = () => { if (!closed) interrupted = true; };
  recorder.addEventListener('start', onStart); recorder.addEventListener('resume', onStart);
  recorder.addEventListener('pause', onPause); recorder.addEventListener('dataavailable', onData); recorder.addEventListener('error', onError);
  stream.getTracks().forEach(track => track.addEventListener('ended', trackEnded));
  const clear = () => {
    closed = true; running = false; stopTracks(stream);
    recorder.removeEventListener('start', onStart); recorder.removeEventListener('resume', onStart);
    recorder.removeEventListener('pause', onPause); recorder.removeEventListener('dataavailable', onData); recorder.removeEventListener('error', onError);
    stream.getTracks().forEach(track => track.removeEventListener('ended', trackEnded));
    chunks.length = 0;
  };
  const finish = () => {
    if (final) return final;
    const durationMs = duration(); accumulate();
    final = new Promise<CapturedVoice>((resolve, reject) => {
      const finishStop = () => {
        cleanup();
        try {
          const blob = new Blob(chunks, { type: mime });
          if (!blob.size || interrupted) throw new Error('Bản ghi rỗng hoặc microphone đã bị ngắt. Hãy ghi lại.');
          const uri = URL.createObjectURL(blob);
          resolve({ uri, mime, name: 'voice.webm', key: createCommandKey(), bytes: blob.size, durationMs, cleanup: () => releaseLocal(uri) });
        } catch (e) { reject(e); }
        finally { clear(); }
      };
      const failed = () => { cleanup(); clear(); reject(new Error('Không kết thúc được bản ghi. Hãy ghi lại.')); };
      const timer = setTimeout(failed, 5000);
      const cleanup = () => { clearTimeout(timer); recorder.removeEventListener('stop', finishStop); recorder.removeEventListener('error', failed); };
      recorder.addEventListener('stop', finishStop); recorder.addEventListener('error', failed);
      try { recorder.stop(); stopTracks(stream); } catch { failed(); }
    });
    return final;
  };
  return {
    start: () => { if (closed) throw canceled(); recorder.start(250); },
    pause: () => { accumulate(); recorder.pause(); }, resume: () => recorder.resume(),
    status: () => ({ durationMs: duration(), bytes, recording: recorder.state === 'recording', interrupted }),
    finish,
    discard: async () => {
      if (closed && !final) return;
      if (!final && recorder.state === 'inactive') { clear(); return; }
      try { const draft = await finish(); draft.cleanup?.(); } catch { clear(); }
    },
  };
}

// Audio mode is process-wide on native. A canceled old preparation must finish cleanup
// before a new thread/actor can enable recording on its own recorder.
let nativeTail: Promise<void> = Promise.resolve();
async function nativeLease() {
  const previous = nativeTail;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  nativeTail = previous.catch(() => {}).then(() => held);
  await previous.catch(() => {});
  return release;
}
export async function prepareNativeVoice(recorder: AudioRecorder, allowed: () => boolean): Promise<VoiceCapture> {
  const unlock = await nativeLease();
  let prepared = false, closed = false, final: Promise<CapturedVoice> | undefined;
  const uri = () => { try { return recorder.uri; } catch { return null; } };
  const discard = async () => {
    if (final) { try { (await final).cleanup?.(); } catch { /* Finalization already cleaned up. */ } return; }
    if (closed) return; closed = true;
    try { if (prepared) await recorder.stop(); } catch { /* A device interruption may already have stopped it. */ }
    finally { const file = uri(); if (file) releaseLocal(file); await setAudioModeAsync({ allowsRecording: false }).catch(() => {}); unlock(); }
  };
  try {
    if (!allowed()) throw canceled();
    if (!(await requestRecordingPermissionsAsync()).granted) throw new Error('Chưa có quyền microphone. Kiểm tra quyền rồi thử lại.');
    if (!allowed()) throw canceled();
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: false });
    if (!allowed()) { await discard(); throw canceled(); }
    prepared = true; await recorder.prepareToRecordAsync();
    if (!allowed()) { await discard(); throw canceled(); }
  } catch (e) { await discard(); throw e; }
  return {
    start: () => recorder.record(), pause: () => recorder.pause(), resume: () => recorder.record(),
    status: () => { const status = recorder.getStatus(); return { durationMs: status.durationMillis, bytes: status.fileSize, recording: status.isRecording, interrupted: status.mediaServicesDidReset }; },
    finish: () => {
      if (final) return final;
      const durationMs = recorder.getStatus().durationMillis;
      final = (async () => {
        try {
          await recorder.stop(); closed = true;
          const fileUri = uri(); if (!fileUri) throw new Error('Chưa thu được âm thanh.');
          const file = new File(fileUri);
          return { uri: fileUri, mime: 'audio/mp4', name: 'voice.m4a', key: createCommandKey(), bytes: file.size, durationMs, cleanup: () => releaseLocal(fileUri) };
        } catch (e) { const file = uri(); if (file) releaseLocal(file); throw e; }
        finally { await setAudioModeAsync({ allowsRecording: false }).catch(() => {}); unlock(); }
      })();
      return final;
    }, discard,
  };
}

export const prepareVoiceCapture = (recorder: AudioRecorder, allowed: () => boolean) =>
  Platform.OS === 'web' ? prepareWebVoice(allowed) : prepareNativeVoice(recorder, allowed);
