import { Platform } from 'react-native';
import { contentApi } from '@/services/chatContentApi';
import { blockPrivateRequests, request } from '@/services/apiClient';
const mockBytes=jest.fn(async()=>new Uint8Array([1,2,3]));
jest.mock('expo-file-system',()=>({File:jest.fn().mockImplementation(()=>({exists:true,size:3,bytes:mockBytes}))}));
jest.mock('@/services/apiClient',()=>({...jest.requireActual('@/services/apiClient'),request:jest.fn(async()=>({messageId:'saved'})),downloadAuthenticated:jest.fn(),getAuthSessionBinding:()=>({authEpoch:1,capabilityEpoch:1})}));
let originalOS:typeof Platform.OS;
let originalBlob:typeof Blob;
let originalForm:typeof FormData;
beforeEach(()=>{
 jest.clearAllMocks();originalOS=Platform.OS;originalBlob=global.Blob;originalForm=global.FormData;
 Object.defineProperty(Platform,'OS',{configurable:true,value:'android'});
 global.Blob=class {constructor(){throw new Error('RN typed-array Blob is unsupported');}} as unknown as typeof Blob;
 global.FormData=class {parts:unknown[][]=[];append(...args:unknown[]){this.parts.push(args);}} as unknown as typeof FormData;
});
afterEach(()=>{Object.defineProperty(Platform,'OS',{configurable:true,value:originalOS});global.Blob=originalBlob;global.FormData=originalForm;});
it('uploads a native private file without constructing a typed-array Blob',async()=>{
 await contentApi.media({channel:'SOCIAL',thread:'thread',live:()=>true},{uri:'file:///cache/photo',mime:'image/jpg',name:'photo.jpg',key:'same-key',caption:'Ảnh tập luyện'});
 const options=(request as jest.Mock).mock.calls[0][1];
 const file=options.body.parts.find((p:unknown[])=>p[0]==='file')[1];
 expect(file.type).toBe('image/jpeg');expect(file.name).toBe('photo.jpg');
 expect(await file.bytes()).toEqual(new Uint8Array([1,2,3]));
 expect(options.body.parts.find((p:unknown[])=>p[0]==='commandKey')[1]).toBe('same-key');
 expect(options.body.parts.find((p:unknown[])=>p[0]==='caption')[1]).toBe('Ảnh tập luyện');
});
it('blocks deferred native file serialization once its session is no longer current',async()=>{
 let current=true;
 await contentApi.media({channel:'SOCIAL',thread:'thread',live:()=>current},{uri:'file:///cache/voice',mime:'audio/mp4',name:'voice.m4a',key:'same-key'});
 const file=(request as jest.Mock).mock.calls[0][1].body.parts.find((p:unknown[])=>p[0]==='file')[1];
 current=false;await expect(file.bytes()).rejects.toThrow('Phiên hội thoại đã thay đổi');
 expect(mockBytes).not.toHaveBeenCalled();
});

it('invalidates pending multipart reads on background even if verification then succeeds', async () => {
  const target = {channel:'COACHING' as const, thread:'coaching', live:()=>true};
  const draft = {uri:'file:///cache/picked',mime:'image/png',name:'photo.png',key:'photo-key'};
  await contentApi.media(target,draft);
  const options=(request as jest.Mock).mock.calls[0][1];
  const file=options.body.parts.find((p:unknown[])=>p[0]==='file')[1];
  blockPrivateRequests(true);
  try {
    await expect(contentApi.media(target,draft)).rejects.toThrow();
  } finally { blockPrivateRequests(false); }
  await expect(file.bytes()).rejects.toThrow();
  expect(mockBytes).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
});

it('pauses chat reads and downloads during gallery verification without denying the cached thread', async () => {
  const client = jest.requireActual<typeof import('@/services/apiClient')>('@/services/apiClient');
  blockPrivateRequests(true);
  try {
    await expect(client.request('/social-chat/threads/id')).rejects.toMatchObject({status: 0});
    await expect(client.request('/chat/conversations/id', {method: 'GET'})).rejects.toMatchObject({status: 0});
    await expect(client.downloadAuthenticated('/chat-content/media/id')).rejects.toMatchObject({status: 0});
  } finally {
    blockPrivateRequests(false);
  }
});
