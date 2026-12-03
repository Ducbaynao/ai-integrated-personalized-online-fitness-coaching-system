import React,{useState} from 'react';
import renderer,{act} from 'react-test-renderer';
import {ChatContentComposer} from '@/features/chat/ChatContentComposer';
import {ChatTextEntry} from '@/features/chat/ChatTextEntry';
import {prepareVoiceCapture} from '@/features/chat/voiceCapture';
import {contentApi} from '@/services/chatContentApi';
jest.mock('expo-router',()=>({useFocusEffect:(f:()=>void)=>jest.requireActual('react').useEffect(f,[f])}));
jest.mock('@/features/auth/AuthContext',()=>({useAuth:()=>({user:{timezone:'Asia/Ho_Chi_Minh'}})}));
jest.mock('@/features/chat/voiceCapture',()=>({prepareVoiceCapture:jest.fn()}));
jest.mock('@/services/chatContentApi',()=>({...jest.requireActual('@/services/chatContentApi'),contentApi:{media:jest.fn()}}));
jest.mock('@/features/chat/chatMediaFiles',()=>({claimPlayback:()=>jest.fn(),stopPlayback:jest.fn(),releaseLocal:jest.fn()}));
jest.mock('@/features/chat/ChatVoicePlayer',()=>({ChatVoicePlayer:()=>null}));
const live=()=>true,refresh=jest.fn();
let tree:renderer.ReactTestRenderer;
const draft={uri:'file:///cache/mic.m4a',mime:'audio/mp4',name:'voice.m4a',key:'record-key',durationMs:1400,bytes:2048,cleanup:jest.fn()};
const capture={start:jest.fn(),pause:jest.fn(),resume:jest.fn(),status:()=>({durationMs:1400,bytes:2048,recording:true}),finish:jest.fn(async()=>draft),discard:jest.fn(async()=>{})};
function Harness(){const [text,setText]=useState('Text đang soạn 😊');return <ChatContentComposer recipient="Fixture" target={{channel:'SOCIAL',thread:'a',live}} refresh={refresh} entry={<ChatTextEntry value={text} onChange={setText} onSend={jest.fn()} onEmoji={jest.fn()} locked={false} busy={false}/>}/>;}
const control=(label:string)=>tree.root.findAll(n=>n.props?.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];
async function press(label:string){await act(async()=>{control(label).props.onPress({nativeEvent:{detail:0}});for(let n=0;n<12;n++)await Promise.resolve();});}
beforeEach(()=>{jest.clearAllMocks();(prepareVoiceCapture as jest.Mock).mockResolvedValue(capture);(contentApi.media as jest.Mock).mockResolvedValue({messageId:'sent'});});
afterEach(()=>{act(()=>tree?.unmount());});
it('recording inline has no modal/start button and preserves text through cancel and send',async()=>{
 act(()=>{tree=renderer.create(<Harness/>);});await press('Ghi tin nhắn âm thanh');
 expect(capture.start).toHaveBeenCalledTimes(1);expect(JSON.stringify(tree.toJSON())).not.toContain('Bắt đầu ghi');
 expect(tree.root.findAll(n=>n.props?.title==='Ghi âm')).toHaveLength(0);
 await press('Xóa bản ghi âm');expect(tree.root.findAll(n=>n.props?.accessibilityLabel==='Nội dung tin nhắn' && typeof n.props.onChangeText==='function')[0].props.value).toBe('Text đang soạn 😊');
 await press('Ghi tin nhắn âm thanh');await press('Gửi bản ghi âm');
 expect(contentApi.media).toHaveBeenCalledTimes(1);expect(refresh).toHaveBeenCalledTimes(1);expect(tree.root.findAll(n=>n.props?.accessibilityLabel==='Nội dung tin nhắn' && typeof n.props.onChangeText==='function')[0].props.value).toBe('Text đang soạn 😊');
});
