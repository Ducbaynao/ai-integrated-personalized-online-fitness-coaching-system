import React from 'react';
import renderer,{act} from 'react-test-renderer';
import {useAudioRecorder,requestRecordingPermissionsAsync,setAudioModeAsync} from 'expo-audio';
import {ChatVoiceRecorder} from '@/features/chat/ChatVoiceRecorder';
jest.mock('@/features/chat/chatMediaFiles',()=>({releaseLocal:jest.fn(),stopPlayback:jest.fn()}));
const mockRecorder={isRecording:true,uri:'file:///cache/voice.m4a',prepareToRecordAsync:jest.fn(async()=>{}),record:jest.fn(),stop:jest.fn(async()=>{})};
let tree:renderer.ReactTestRenderer;
beforeEach(()=>{jest.clearAllMocks();(useAudioRecorder as jest.Mock).mockReturnValue(mockRecorder);(requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({granted:true});});
afterEach(()=>{act(()=>tree?.unmount());jest.useRealTimers();});
const button=(label:string)=>tree.root.findAll(n=>n.props.label===label&&typeof n.props.onPress==='function')[0];
it('denied microphone permission never prepares the recorder',async()=>{
 (requestRecordingPermissionsAsync as jest.Mock).mockResolvedValue({granted:false});
 act(()=>{tree=renderer.create(<ChatVoiceRecorder live={()=>true} ready={jest.fn()} cancel={jest.fn()}/>);});
 await act(async()=>button('Bắt đầu ghi').props.onPress());
 expect(mockRecorder.prepareToRecordAsync).not.toHaveBeenCalled();
 expect(JSON.stringify(tree.toJSON())).toContain('Chưa có quyền micro');
});
it('stops and releases recording mode on screen exit',async()=>{
 act(()=>{tree=renderer.create(<ChatVoiceRecorder live={()=>true} ready={jest.fn()} cancel={jest.fn()}/>);});
 await act(async()=>button('Bắt đầu ghi').props.onPress());
 expect(mockRecorder.record).toHaveBeenCalledWith({forDuration:120});
 await act(async()=>tree.unmount());
 expect(mockRecorder.stop).toHaveBeenCalledTimes(1);
 expect(setAudioModeAsync).toHaveBeenCalledWith({allowsRecording:false});
});
it('stopping creates a preview draft and never sends it',async()=>{
 const preview=jest.fn();
 act(()=>{tree=renderer.create(<ChatVoiceRecorder live={()=>true} ready={preview} cancel={jest.fn()}/>);});
 await act(async()=>button('Bắt đầu ghi').props.onPress());
 await act(async()=>button('Dừng và nghe lại').props.onPress());
 expect(preview).toHaveBeenCalledTimes(1);
 expect(preview).toHaveBeenCalledWith(expect.objectContaining({uri:mockRecorder.uri,key:expect.any(String),mime:'audio/mp4'}));
});

it('stops at the duration limit and leaves an unsent preview', async () => {
  jest.useFakeTimers();
  const preview=jest.fn();
  const api=jest.requireActual('@/services/chatContentApi').contentApi;
  const send=jest.spyOn(api,'media').mockResolvedValue({messageId:'unexpected'});
  try {
    act(()=>{tree=renderer.create(<ChatVoiceRecorder live={()=>true} ready={preview} cancel={jest.fn()}/>);});
    await act(async()=>button('Bắt đầu ghi').props.onPress());
    await act(async()=>{jest.advanceTimersByTime(120000);});
    expect(mockRecorder.stop).toHaveBeenCalledTimes(1);
    expect(preview).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  } finally {send.mockRestore();}
});
