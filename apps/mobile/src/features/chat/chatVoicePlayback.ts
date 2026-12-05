import { Platform } from 'react-native';
import { createAudioPlayer } from 'expo-audio';

export type PlaybackState = { playing: boolean; position: number; duration: number; ended: boolean };
export type VoicePlayback = { play: () => Promise<void>; pause: () => void; dispose: () => void };

/** Seconds come from the media engine. No synthetic timer or waveform. */
export function createVoicePlayback(uri: string, update: (state: PlaybackState) => void, failed: () => void): VoicePlayback {
  let disposed = false;
  if (Platform.OS === 'web') {
    const audio = new Audio(uri);
    const report = () => {
      if (!disposed) update({ playing: !audio.paused && !audio.ended, position: audio.currentTime || 0,
        duration: Number.isFinite(audio.duration) ? audio.duration : 0, ended: audio.ended });
    };
    audio.ontimeupdate = audio.ondurationchange = audio.onloadedmetadata = audio.onplay = audio.onpause = audio.onended = report;
    audio.onerror = () => { if (!disposed) failed(); };
    return {
      play: async () => { if (disposed) return; if (audio.ended) audio.currentTime = 0; await audio.play(); if (!disposed) report(); },
      pause: () => { if (!disposed) { audio.pause(); report(); } },
      dispose: () => {
        if (disposed) return; disposed = true;
        audio.ontimeupdate = audio.ondurationchange = audio.onloadedmetadata = audio.onplay = audio.onpause = audio.onended = audio.onerror = null;
        audio.pause(); audio.removeAttribute('src'); audio.load();
      },
    };
  }
  const audio = createAudioPlayer(uri);
  let ended = false;
  const listener = audio.addListener('playbackStatusUpdate', state => {
    if (disposed) return;
    if (state.error) { failed(); return; }
    ended = state.didJustFinish || ended && !state.playing;
    update({ playing: state.playing, position: state.currentTime, duration: state.duration, ended });
  });
  return {
    play: async () => { if (disposed) return; if (ended) { await audio.seekTo(0); ended = false; } if (!disposed) audio.play(); },
    pause: () => { if (!disposed) audio.pause(); },
    dispose: () => { if (disposed) return; disposed = true; listener.remove(); audio.remove(); },
  };
}
