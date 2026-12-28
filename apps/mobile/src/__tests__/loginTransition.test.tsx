import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Pressable, Animated } from 'react-native';
import { LoginTransitionProvider, useLoginTransition } from '@/features/auth/LoginTransition';
import type { CurrentUserResponse } from '@/types/auth';

let mockMotion = true;
let mockQr = false;
jest.mock('@/features/chat/MotionSurface', () => ({ useChatMotion: () => mockMotion }));
jest.mock('@/features/coaching/pendingQrIntent', () => ({ getPendingCoachingQrIntent: () => mockQr }));
jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({user:{id:'qa'},status:'AUTHENTICATED'}),
}));

function Start({account, missing = false}: {account: CurrentUserResponse; missing?:boolean}) {
  const transition = useLoginTransition();
  return <Pressable testID="trigger" onPress={() => transition?.begin(account,missing ? null : {x:170,y:130,size:78})}/>;
}
it.each([
  ['student',false,true,false,true,true],
  ['coach',true,true,false,true,true],
  ['student without measurement',false,true,false,true,true],
  ['coach without measurement',true,true,false,true,true],
  ['QR redirect',true,true,true,true,false],
  ['onboarding',false,false,false,true,false],
  ['reduced motion',false,true,false,false,false],
] as const)('login motion for %s', (scenario,coach,student,qr,motion,expected) => {
  jest.useFakeTimers();
  mockMotion = motion;
  mockQr = qr;
  const account = {id:'qa',capabilities:{hasStudentProfile:student,hasTrainerProfile:coach,canCoach:coach}} as CurrentUserResponse;
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree=renderer.create(<LoginTransitionProvider><Start account={account} missing={scenario.includes('without measurement')}/></LoginTransitionProvider>); });
  const visible=()=>tree.root.findAllByProps({testID:'login-transition'}).length>0;
  expect(visible()).toBe(false);
  act(()=>tree.root.findByProps({testID:'trigger'}).props.onPress());
  expect(visible()).toBe(expected);
  act(()=>{jest.advanceTimersByTime(1600);});
  expect(visible()).toBe(expected);
  act(()=>{jest.advanceTimersByTime(10000);});
  expect(visible()).toBe(false);
  act(()=>tree.unmount());
  jest.useRealTimers();
});

it.each([[false,true],[true,true],[false,false],[true,false]])('lands on the stable home mark (coach=%s, delayed=%s)', (coach, delayed) => {
  jest.useFakeTimers();
  mockMotion = true;
  mockQr = false;
  const account = {id:'qa',capabilities:{hasStudentProfile:true,hasTrainerProfile:coach,canCoach:coach}} as CurrentUserResponse;
  const stopLoop = jest.fn();
  const loop = jest.spyOn(Animated,'loop').mockReturnValue({start:jest.fn(),stop:stopLoop,reset:jest.fn()});
  const timing = jest.spyOn(Animated,'timing').mockImplementation((_,config) => ({
    start: callback => { setTimeout(() => callback?.({finished:true}),config.duration); },
    stop: jest.fn(), reset: jest.fn(),
  }));
  function Header() {
    const transition = useLoginTransition();
    const target = transition?.target;
    React.useLayoutEffect(() => {
      target?.(mark as unknown as React.ComponentRef<typeof import('react-native').View>);
      return () => { target?.(null); };
    },[target]);
    return null;
  }
  const render = (ready:boolean) => <LoginTransitionProvider>
    <Start account={account}/>
    {ready && <Header/>}
  </LoginTransitionProvider>;
  let reads = 0;
  const mark = {measureInWindow: (cb:(x:number,y:number,w:number,h:number)=>void) =>
    cb(++reads === 1 ? 100 : 18,22,25,25)};
  let tree!: renderer.ReactTestRenderer;
  act(()=>{tree=renderer.create(render(false));});
  act(()=>tree.root.findByProps({testID:'trigger'}).props.onPress());
  const shown = (id:string) => tree.root.findAllByProps({testID:id}).length > 0;
  if (delayed) {
    act(()=>{jest.advanceTimersByTime(499);});
    expect(shown('login-waves')).toBe(false);
    act(()=>{jest.advanceTimersByTime(1);});
    expect(shown('login-waves')).toBe(true);
    act(()=>{jest.advanceTimersByTime(2499);});
    expect(shown('login-wait-caption')).toBe(false);
    act(()=>{jest.advanceTimersByTime(1);});
    expect(shown('login-wait-caption')).toBe(true);
    expect(tree.root.findAllByProps({testID:'login-transition'}).length).toBeGreaterThan(0);
  } else {
    act(()=>{jest.advanceTimersByTime(320);});
  }
  act(()=>tree.update(render(true)));
  act(()=>{jest.advanceTimersByTime(150);});
  expect(reads).toBeGreaterThanOrEqual(3);
  act(()=>{jest.advanceTimersByTime(700);});
  expect(tree.root.findAllByProps({testID:'login-transition'})).toHaveLength(0);
  act(()=>tree.unmount());
  jest.useRealTimers();
  expect(loop).toHaveBeenCalledTimes(delayed ? 1 : 0);
  if (delayed) expect(stopLoop).toHaveBeenCalled();
  loop.mockRestore();
  timing.mockRestore();
});
