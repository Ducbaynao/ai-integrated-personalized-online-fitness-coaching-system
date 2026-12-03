import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {Platform} from 'react-native';
import {InlineMicrophone} from '@/features/chat/InlineVoiceRecorder';
import type {InlineVoiceSession} from '@/features/chat/inlineVoiceSession';
const previous=Platform.OS;
let tree:renderer.ReactTestRenderer;
const session={start:jest.fn(),releaseHold:jest.fn(),cancel:jest.fn()};
beforeEach(()=>{jest.useFakeTimers();jest.clearAllMocks();});
afterEach(()=>{act(()=>tree?.unmount());Object.defineProperty(Platform,'OS',{configurable:true,value:previous});jest.useRealTimers();});
function mount(os:'web'|'ios'){Object.defineProperty(Platform,'OS',{configurable:true,value:os});act(()=>{tree=renderer.create(<InlineMicrophone session={session as unknown as InlineVoiceSession} disabled={false} hidden={false}/>);});return tree.root.findAll(n=>n.props?.accessibilityLabel==='Ghi tin nhắn âm thanh' && typeof n.props.onPress==='function')[0].props;}
it('Web tap starts once; hold release plus its click never double-starts',()=>{
 const mic=mount('web'),event={button:0,pointerId:1,currentTarget:{setPointerCapture:jest.fn()}};
 act(()=>{mic.onPointerDown(event);mic.onPointerUp();mic.onPress({nativeEvent:{detail:1}});});expect(session.start).toHaveBeenCalledWith('tap');
 session.start.mockClear();act(()=>{mic.onPointerDown(event);jest.advanceTimersByTime(350);mic.onPointerUp();mic.onPress({nativeEvent:{detail:1}});});
 expect(session.start).toHaveBeenCalledTimes(1);expect(session.start).toHaveBeenCalledWith('hold');expect(session.releaseHold).toHaveBeenCalledTimes(1);
 act(()=>mic.onPress({nativeEvent:{detail:0}}));expect(session.start).toHaveBeenLastCalledWith('tap');
});
it('Web pointer cancel during hold cancels capture and consumes the click',()=>{
 const mic=mount('web');act(()=>{mic.onPointerDown({button:0,pointerId:1,currentTarget:{setPointerCapture:jest.fn()}});jest.advanceTimersByTime(350);mic.onPointerCancel();mic.onPress({nativeEvent:{detail:1}});});
 expect(session.cancel).toHaveBeenCalledTimes(1);expect(session.start).toHaveBeenCalledTimes(1);
});
it('native hold release previews, suppresses click, and a later tap remains usable',()=>{
 const mic=mount('ios');act(()=>{mic.onPressIn();mic.onLongPress();mic.onPressOut();mic.onPress({nativeEvent:{}});});expect(session.start).toHaveBeenCalledTimes(1);expect(session.releaseHold).toHaveBeenCalledTimes(1);
 act(()=>{mic.onPressIn();mic.onPressOut();mic.onPress({nativeEvent:{}});});expect(session.start).toHaveBeenLastCalledWith('tap');
});
