import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { CoachChatModal } from '@/features/daily-diary/coach/CoachChatModal';
import { ApiError } from '@/types/auth';

jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({privateGate: null}) }));
let mockQuery: any;
const mockMount = jest.fn(), mockUnmount = jest.fn();
jest.mock('@tanstack/react-query', () => ({ useQuery: () => mockQuery }));
jest.mock('expo-router', () => ({useRouter: () => ({push: jest.fn()})}));
jest.mock('@/features/daily-diary/useDiaryScope', () => ({useDiaryScope: () => () => true}));
jest.mock('@/features/chat/ChatScreens', () => ({ConversationScreen: function Screen() {
  const React = jest.requireActual<typeof import('react')>('react');
  const {Text} = jest.requireActual<typeof import('react-native')>('react-native');
  React.useEffect(() => {mockMount();return mockUnmount;}, []);
  const [draft, setDraft] = React.useState('');
  return React.createElement(Text, {testID:'retained-chat',onPress:()=>setDraft('draft kept')}, draft);
}}));
it('retains the loaded modal conversation and draft on transient background failure but conceals authority denial', () => {
  const relationship = {studentId:'s',trainerId:'t',counterparty:{displayName:'Coach'}} as any;
  const props = {relationship,periodId:'period',draftStore:{} as any,onClose:jest.fn()};
  let tree!: renderer.ReactTestRenderer;
  mockQuery = {data:'conversation',isPending:false,isError:false};
  act(() => {tree=renderer.create(<CoachChatModal {...props}/>);});
  act(() => tree.root.findByProps({testID:'retained-chat'}).props.onPress());
  for (const status of [0,408,429,503]) {
    mockQuery={...mockQuery,isError:true,error:new ApiError(status,'temporary')};
    act(() => tree.update(<CoachChatModal {...props}/>));
    expect(tree.root.findByProps({testID:'retained-chat'}).props.children).toBe('draft kept');
    expect(mockMount).toHaveBeenCalledTimes(1);
    expect(mockUnmount).not.toHaveBeenCalled();
  }
  mockQuery={...mockQuery,isError:false,error:null};
  act(() => tree.update(<CoachChatModal {...props}/>));
  expect(mockMount).toHaveBeenCalledTimes(1);
  mockQuery={...mockQuery,isError:true,error:new ApiError(403,'denied')};
  act(() => tree.update(<CoachChatModal {...props}/>));
  expect(tree.root.findAllByProps({testID:'retained-chat'})).toHaveLength(0);
  expect(mockUnmount).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());
});

it('keeps a visible back action during lookup loading and denied lookup',()=>{
 const close=jest.fn();const props={relationship:{studentId:'s',trainerId:'t',counterparty:{displayName:'Coach'}} as any,periodId:'p',draftStore:{} as any,onClose:close};
 let tree!:renderer.ReactTestRenderer;mockQuery={isPending:true,isError:false};
 act(()=>{tree=renderer.create(<CoachChatModal {...props}/>);});
 act(()=>tree.root.findByProps({accessibilityLabel:'Quay lại tin nhắn'}).props.onPress());
 expect(close).toHaveBeenCalledTimes(1);
 mockQuery={isPending:false,isError:true,error:new ApiError(403,'denied')};act(()=>tree.update(<CoachChatModal {...props}/>));
 act(()=>tree.root.findByProps({accessibilityLabel:'Quay lại tin nhắn'}).props.onPress());
 expect(close).toHaveBeenCalledTimes(2);expect(tree.root.findAllByProps({testID:'retained-chat'})).toHaveLength(0);
 act(()=>tree.unmount());
});
