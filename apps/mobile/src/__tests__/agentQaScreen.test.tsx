import React from 'react';
import renderer from 'react-test-renderer';
import * as SecureStore from 'expo-secure-store';
import { AgentQaRoot } from '@/features/chatbot/AgentQaRoot';

jest.mock('@/services/agentQa',()=>{
  process.env.EXPO_PUBLIC_CHATGIHIHI_QA='usb-v1';
  return jest.requireActual('@/services/agentQa');
});
jest.mock('expo-splash-screen',()=>({hideAsync:async()=>undefined}));
jest.mock('expo-camera',()=>({useCameraPermissions:()=>[{granted:true}],CameraView:'Camera'}));
jest.mock('expo-router',()=>({useRouter:()=>({})}));
jest.mock('expo-secure-store',()=>({getItemAsync:jest.fn(),deleteItemAsync:jest.fn(async()=>undefined)}));
jest.mock('@/features/chat/ChatCapture',()=>({ChatCaptureModal:()=>null}));

it('restores a validated QA ticket, sends a single turn through the chat screen and exits',async()=>{
 const previous=global.fetch;
 const actor='11111111-1111-4111-8111-111111111111';
 const message='Tạo giáo án giảm cân trong 2 tuần.';
 const answer='Bạn muốn bắt đầu từ ngày nào?';
 const plan={id:actor,name:'Giáo án 1 ngày',phase:'DRAFT_READY',start:'2027-01-01',revision:1,
   days:{'2027-01-01':{title:'Buổi 1',workoutTime:'08:00',meals:[],exercises:[]}}};
 const network=jest.fn()
   .mockResolvedValueOnce({ok:true,status:204})
   .mockResolvedValueOnce({ok:true,status:200,json:async()=>({conversationId:actor,actorRole:'STUDENT',subjectId:actor,title:message})})
   .mockResolvedValueOnce({ok:true,status:200,json:async()=>({turnId:actor,turnIndex:1,userMessage:message,assistantMessage:answer,
     status:'SUCCEEDED',resultType:'INFORMATION',citations:[]})})
   .mockResolvedValueOnce({ok:true,status:200,json:async()=>({phase:'AWAITING_CONFIRMATION'})})
   .mockResolvedValueOnce({ok:true,status:200,json:async()=>({turnId:'second',turnIndex:2,userMessage:'Tạo giáo án cho tôi',
     assistantMessage:'Đã tạo bản nháp',status:'SUCCEEDED',resultType:'INFORMATION',citations:[]})})
   .mockResolvedValueOnce({ok:true,status:200,json:async()=>plan})
   .mockResolvedValueOnce({ok:true,status:200,json:async()=>({...plan,phase:'SAVED'})})
   .mockResolvedValueOnce({ok:true,status:204});
 global.fetch=network;
 (SecureStore.getItemAsync as jest.Mock).mockResolvedValue('CHATQA1:'+JSON.stringify({actor,bearer:'fake.test.only',expires:Date.now()+60000}));
 let view!:renderer.ReactTestRenderer;
 try{
   await renderer.act(async()=>{view=renderer.create(<AgentQaRoot ready/>);});
   expect(view.root.findAllByProps({testID:'chatbot-plus-button'})).toHaveLength(0);
   renderer.act(()=>view.root.findByProps({testID:'chatbot-draft'}).props.onChangeText(message));
   await renderer.act(async()=>{
     const send=view.root.findByProps({testID:'chatbot-send'}).props.onPress;
     send();send();
   });
   expect(network).toHaveBeenCalledTimes(4);
   expect(JSON.parse(network.mock.calls[2][1].body)).toMatchObject({message,turnId:expect.any(String)});
   expect(JSON.stringify(view.toJSON())).toContain(answer);
   const press=(label:string)=>view.root.findByProps({accessibilityLabel:label}).props.onPress();
   await renderer.act(async()=>{press('Tạo giáo án');});
   expect(JSON.parse(network.mock.calls[4][1].body).message).toBe('Tạo giáo án cho tôi');
   await renderer.act(async()=>{press('Xem giáo án');});
   expect(JSON.stringify(view.toJSON())).toContain('Quay lại hội thoại');
   await renderer.act(async()=>{press('Quay lại hội thoại');});
   await renderer.act(async()=>{press('Lưu vào kho');press('Lưu vào kho');});
   expect(network.mock.calls[6][0]).toContain('/qa-plans/'+actor+'/save');
   expect(network).toHaveBeenCalledTimes(7);
   expect(JSON.stringify(view.toJSON())).toContain('Đã lưu vào kho');
   await renderer.act(async()=>{view.root.findByProps({accessibilityLabel:'Đăng xuất QA'}).props.onPress();});
   expect(network.mock.calls[7][0]).toBe('http://127.0.0.1:18080/qa/session/logout');
   expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('chatgihihi.qa.usb.v1');
   expect(JSON.stringify(view.toJSON())).not.toContain(answer);
 }finally{
   global.fetch=previous;
   renderer.act(()=>view?.unmount());
 }
});
