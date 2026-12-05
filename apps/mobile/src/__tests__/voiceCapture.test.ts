import {prepareWebVoice,prepareNativeVoice} from '@/features/chat/voiceCapture';
import {requestRecordingPermissionsAsync,setAudioModeAsync,type AudioRecorder} from 'expo-audio';
jest.mock('@/features/chat/chatMediaFiles',()=>({releaseLocal:jest.fn()}));
const flush=async()=>{for(let n=0;n<12;n++)await Promise.resolve();};
const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
const oldMediaRecorder=globalThis.MediaRecorder;
afterEach(()=>{if(oldNavigator)Object.defineProperty(globalThis,'navigator',oldNavigator);else delete (globalThis as any).navigator;globalThis.MediaRecorder=oldMediaRecorder;jest.clearAllMocks();});
it('a late Web permission grant stops its real acquired tracks without creating a recorder',async()=>{
 let grant!:(s:any)=>void,allowed=true;
 const track={stop:jest.fn()},stream={getTracks:()=>[track]};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{getUserMedia:jest.fn(()=>new Promise(r=>{grant=r;}))}}});
 const construct=jest.fn();globalThis.MediaRecorder=Object.assign(construct,{isTypeSupported:()=>true}) as any;
 const preparing=prepareWebVoice(()=>allowed);allowed=false;grant(stream);
 await expect(preparing).rejects.toThrow('Đã hủy');expect(track.stop).toHaveBeenCalledTimes(1);expect(construct).not.toHaveBeenCalled();
});
it('native canceled prepare releases audio mode before another actor recorder starts',async()=>{
 (requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({granted:true});(setAudioModeAsync as jest.Mock).mockResolvedValue(undefined);
 let ready!:()=>void,allowed=true;
 const a={prepareToRecordAsync:jest.fn(()=>new Promise<void>(r=>{ready=r;})),stop:jest.fn(async()=>{}),uri:null};
 const b={prepareToRecordAsync:jest.fn(async()=>{}),stop:jest.fn(async()=>{}),uri:null};
 const first=prepareNativeVoice(a as unknown as AudioRecorder,()=>allowed);const rejected=expect(first).rejects.toThrow('Đã hủy');await flush();
 const second=prepareNativeVoice(b as unknown as AudioRecorder,()=>true);await flush();expect(b.prepareToRecordAsync).not.toHaveBeenCalled();
 allowed=false;ready();await rejected;const next=await second;
 expect(a.stop).toHaveBeenCalledTimes(1);expect(b.prepareToRecordAsync).toHaveBeenCalledTimes(1);await next.discard();
 expect(setAudioModeAsync).toHaveBeenLastCalledWith({allowsRecording:false});
});
