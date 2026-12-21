import React from 'react';
import {AccessibilityInfo, Animated, Text} from 'react-native';
import renderer,{act} from 'react-test-renderer';
import {selectionAsync} from 'expo-haptics';
import {appendedIds,ThreadRow,StarterChip} from '@/features/chat/ChatMotion';

jest.mock('expo-haptics',()=>({selectionAsync:jest.fn(async()=>{})}));

const rows=(...ids:string[])=>ids.map(id=>({id}));
it('animates arrivals only, avoiding history, reconnects without an anchor and receipt updates',()=>{
  expect([...appendedIds(undefined,rows('one','two'))]).toEqual([]);
  expect([...appendedIds('two',rows('zero','one','two'))]).toEqual([]);
  expect([...appendedIds('two',rows('one','two','three','four'))]).toEqual(['three','four']);
  expect([...appendedIds('missing',rows('one','two'))]).toEqual([]);
  expect([...appendedIds('',rows('first'))]).toEqual(['first']);
  expect(appendedIds('one',rows('one','2','3','4','5','6','7','8')).size).toBe(6);
});

afterEach(()=>{jest.restoreAllMocks();jest.clearAllMocks();});
it.each([true,false])('long press respects reduced motion (%s) while keeping the menu',async reduced=>{
  jest.spyOn(AccessibilityInfo,'isReduceMotionEnabled').mockResolvedValue(reduced);
  const menu=jest.fn(),open=jest.fn();
  let tree!:renderer.ReactTestRenderer;
  await act(async()=>{tree=renderer.create(<ThreadRow label="A" style={{}} buttonStyle={{}}
    selected={false} menu={menu} onPress={open}><Text>A</Text></ThreadRow>);});
  try{
    const button=tree.root.findByProps({accessibilityLabel:'A'});
    const timing=jest.spyOn(Animated,'timing');
    act(()=>{button.props.onPressIn();button.props.onLongPress();button.props.onPressOut();});
    expect(button.props.delayLongPress).toBe(400);
    expect(menu).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    expect(selectionAsync).toHaveBeenCalledTimes(reduced?0:1);
    if(reduced)expect(timing).not.toHaveBeenCalled();
    else expect(timing).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({duration:100,toValue:0.98}));
  }finally{act(()=>tree.unmount());}
});
it('starter sends on activation only, never on press-in or cancellation',()=>{
  const choose=jest.fn();
  let tree!:renderer.ReactTestRenderer;
  act(()=>{tree=renderer.create(<StarterChip text="Hi" choose={choose} style={{}}><Text>Hi</Text></StarterChip>);});
  const button=tree.root.findByProps({accessibilityLabel:'Hi'});
  act(()=>{button.props.onPressIn();button.props.onPressOut();});
  expect(choose).not.toHaveBeenCalled();
  act(()=>button.props.onPress());
  expect(choose).toHaveBeenCalledWith('Hi');
  act(()=>tree.unmount());
});
