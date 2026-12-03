import {Platform} from 'react-native';
import {playLocal,stopPlayback} from '@/features/chat/chatMediaFiles';
jest.mock('expo-audio',()=>({createAudioPlayer:jest.fn()}));
const previous=Platform.OS,oldAudio=globalThis.Audio;
let instance:any;
class WebAudio {
 onended:any=null;onerror:any=null;
 pause=jest.fn();removeAttribute=jest.fn();load=jest.fn();
 play=jest.fn(()=>Promise.resolve());
 constructor(_uri:string){instance=this;}
}
beforeEach(()=>{Object.defineProperty(Platform,'OS',{configurable:true,value:'web'});globalThis.Audio=WebAudio as any;});
afterEach(()=>{stopPlayback();Object.defineProperty(Platform,'OS',{configurable:true,value:previous});globalThis.Audio=oldAudio;});
it('manual stop detaches callbacks before clearing the source and does not report a decode error',()=>{
 const ended=jest.fn(),failed=jest.fn();const stop=playLocal('blob:fixture',ended,failed);
 stop();expect(instance.onended).toBeNull();expect(instance.onerror).toBeNull();
 expect(ended).toHaveBeenCalledTimes(1);expect(failed).not.toHaveBeenCalled();
});
it('a decode failure stops once and exposes the playback failure',()=>{
 const ended=jest.fn(),failed=jest.fn();playLocal('blob:fixture',ended,failed);instance.onerror();
 expect(ended).toHaveBeenCalledTimes(1);expect(failed).toHaveBeenCalledTimes(1);
 expect(instance.pause).toHaveBeenCalledTimes(1);
});
