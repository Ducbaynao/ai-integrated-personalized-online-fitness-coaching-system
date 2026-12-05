import { Platform } from 'react-native';
import { createVoicePlayback } from '@/features/chat/chatVoicePlayback';
jest.mock('expo-audio', () => ({createAudioPlayer: jest.fn()}));
let instance: any;
const oldAudio = globalThis.Audio, previous = Platform.OS;
class FakeAudio {
  paused = true; ended = false; currentTime = 0; duration = 12;
  ontimeupdate: any; ondurationchange: any; onloadedmetadata: any; onplay: any; onpause: any; onended: any; onerror: any;
  play = jest.fn(async () => {this.paused = false; this.onplay?.();});
  pause = jest.fn(() => {this.paused = true; this.onpause?.();});
  removeAttribute = jest.fn(); load = jest.fn();
  constructor(_uri: string) {instance = this;}
}
beforeEach(() => {Object.defineProperty(Platform,'OS',{configurable:true,value:'web'});globalThis.Audio = FakeAudio as any;});
afterEach(() => {globalThis.Audio = oldAudio;Object.defineProperty(Platform,'OS',{configurable:true,value:previous});});
it('reports real engine time, resumes at the paused position and replays ended audio from zero', async () => {
  const update = jest.fn(), failed = jest.fn(), player = createVoicePlayback('blob:fixture',update,failed);
  await player.play();instance.currentTime = 4;instance.ontimeupdate();player.pause();
  expect(update).toHaveBeenLastCalledWith({playing:false,position:4,duration:12,ended:false});
  await player.play();expect(instance.currentTime).toBe(4);
  instance.ended = true;instance.currentTime = 12;instance.onended();await player.play();expect(instance.currentTime).toBe(0);
  player.dispose();expect(instance.ontimeupdate).toBeNull();expect(instance.onerror).toBeNull();expect(instance.removeAttribute).toHaveBeenCalledWith('src');expect(failed).not.toHaveBeenCalled();
});
