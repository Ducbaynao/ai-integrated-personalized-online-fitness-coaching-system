import {replyDistance} from '@/features/chat/SwipeReply';
import React from 'react';
import renderer,{act} from 'react-test-renderer';
import {Animated,PanResponder,Text} from 'react-native';
import {selectionAsync} from 'expo-haptics';
import {MessageBubble,MessageContentAction} from '@/features/chat/MessageBubble';
import {photoTransition,photoSize} from '@/features/chat/PhotoViewer';

it.each([true,false])('requires an inward horizontal swipe, mine=%s',mine=>{
  const direction=mine?-1:1;
  expect(replyDistance(mine,direction*80,3)).toBe(80);
  expect(replyDistance(mine,direction*120,3)).toBe(88);
  expect(replyDistance(mine,direction*30,4)).toBeLessThan(60);
  expect(replyDistance(mine,-direction*80,0)).toBe(0);
  expect(replyDistance(mine,direction*62,80)).toBe(0);
});

it.each([[900,1600],[300,400],[800,800],[1600,900],[500,8000]])('fits %sx%s inside the chat without padding', (w,h)=>{
  const size=photoSize(w,h,390);
  expect(size.width/size.height).toBeCloseTo(w/h);
  expect(size.width).toBeLessThanOrEqual(281);
  expect(size.height).toBeLessThanOrEqual(360);
});

let mockMotion=true;
jest.mock('expo-haptics',()=>({selectionAsync:jest.fn(async()=>{})}));
jest.mock('@/features/chat/MotionSurface',()=>({
  ...jest.requireActual('@/features/chat/MotionSurface'),
  chatMotionEnabled:()=>mockMotion,useChatMotion:()=>mockMotion
}));
afterEach(()=>{jest.restoreAllMocks();jest.clearAllMocks();mockMotion=true;});

it.each([true,false])('fires feedback only once per swipe with motion=%s',motion=>{
  mockMotion=motion;
  const reply=jest.fn();
  const create=jest.spyOn(PanResponder,'create');
  const spring=jest.spyOn(Animated,'spring');
  let tree!:renderer.ReactTestRenderer;
  act(()=>{tree=renderer.create(<MessageBubble id="a" onReply={reply} style={{}} details={null}><Text>A</Text></MessageBubble>);});
  const pan=create.mock.calls[0][0];
  const move=(dx:number)=>({dx,dy:0,numberActiveTouches:1} as Parameters<NonNullable<typeof pan.onPanResponderMove>>[1]);
  const event={} as Parameters<NonNullable<typeof pan.onPanResponderMove>>[0];
  act(()=>{
    pan.onPanResponderGrant?.(event,move(15));
    for(const x of [35,60,63,45,72])pan.onPanResponderMove?.(event,move(x));
    pan.onPanResponderRelease?.(event,move(72));
  });
  expect(reply).toHaveBeenCalledTimes(1);
  expect(selectionAsync).toHaveBeenCalledTimes(motion?1:0);
  expect(spring).toHaveBeenCalledTimes(motion?1:0);
  act(()=>{
    pan.onPanResponderGrant?.(event,move(24));
    pan.onPanResponderMove?.(event,move(70));
    pan.onPanResponderRelease?.(event,move(10));
  });
  expect(reply).toHaveBeenCalledTimes(1);
  act(()=>tree.unmount());
});

it('exposes reply and time on media without opening it',()=>{
  const reply=jest.fn(),open=jest.fn();
  let tree!:renderer.ReactTestRenderer;
  act(()=>{tree=renderer.create(<MessageBubble interactive id="a" onReply={reply} style={{}} details={null}>
    <MessageContentAction accessibilityLabel="Photo" onPress={open}><Text>Photo</Text></MessageContentAction>
  </MessageBubble>);});
  const media=tree.root.findAllByProps({accessibilityLabel:'Photo'}).find(n=>n.props.onAccessibilityAction)!;
  act(()=>media.props.onAccessibilityAction({nativeEvent:{actionName:'reply'}}));
  expect(reply).toHaveBeenCalledTimes(1);
  act(()=>media.props.onAccessibilityAction({nativeEvent:{actionName:'toggleTime'}}));
  expect(tree.root.findByProps({testID:'message-bubble-a'}).props.accessibilityState.expanded).toBe(true);
  expect(open).not.toHaveBeenCalled();
  act(()=>tree.unmount());
});

it('zooms from the visible thumbnail center with an offscreen fallback',()=>{
  const origin={x:16,y:80,width:180,height:240};
  expect(photoTransition(origin,390,844)).toMatchObject({x:-89,y:-222});
  expect(photoTransition({...origin,y:950},390,844)).toMatchObject({x:0,y:0});
});
