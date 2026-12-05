import React from 'react';
import renderer from 'react-test-renderer';
import { Platform, StyleSheet } from 'react-native';
import { MetricRuler } from '@/features/measurements/MetricRuler';
import { BodyFigure } from '@/features/measurements/BodyFigure';

const event = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y } });
describe('body ruler release boundary', () => {
  let tree: renderer.ReactTestRenderer;
  const commit = jest.fn(), manual = jest.fn(), lock = jest.fn();
  let current = true;
  function mount(value: number | null = null) { renderer.act(() => { tree = renderer.create(<MetricRuler label="Cân nặng" value={value} min={20} max={500} disabled={false} isCurrent={() => current} onPreviewLock={lock} onManual={manual} onCommit={commit} />); }); return () => tree.root.findByProps({ testID: 'weight-ruler' }); }
  beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); current = true; });
  afterEach(() => { renderer.act(() => tree?.unmount()); jest.useRealTimers(); });
  it('does not write its default thumb on a tap and commits exactly once after a drag release', () => {
    const ruler = mount();
    renderer.act(() => { ruler().props.onResponderGrant(event(100, 100)); ruler().props.onResponderRelease(); });
    expect(commit).not.toHaveBeenCalled();
    renderer.act(() => { ruler().props.onResponderGrant(event(100, 100)); ruler().props.onResponderMove(event(68, 100)); });
    expect(commit).not.toHaveBeenCalled();
    renderer.act(() => { ruler().props.onResponderRelease(); ruler().props.onResponderRelease(); });
    expect(commit).toHaveBeenCalledTimes(1); expect(commit).toHaveBeenCalledWith(72);
  });
  it('cancels on termination, cross-axis scrolling, stale session and unmount', () => {
    const ruler = mount(65);
    renderer.act(() => { ruler().props.onResponderGrant(event(100, 100)); ruler().props.onResponderMove(event(50, 100)); ruler().props.onResponderTerminate(); ruler().props.onResponderRelease(); });
    renderer.act(() => { ruler().props.onResponderGrant(event(100, 100)); ruler().props.onResponderMove(event(100, 150)); ruler().props.onResponderRelease(); });
    renderer.act(() => { ruler().props.onResponderGrant(event(100, 100)); ruler().props.onResponderMove(event(50, 100)); current = false; ruler().props.onResponderRelease(); });
    expect(commit).not.toHaveBeenCalled();
    current = true; renderer.act(() => ruler().props.onResponderGrant(event(100, 100))); renderer.act(() => tree.unmount()); renderer.act(() => jest.runOnlyPendingTimers());
    expect(manual).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
  });
  it('a stationary hold opens manual entry and release performs no write', () => {
    const ruler = mount(65); renderer.act(() => ruler().props.onResponderGrant(event(100, 100))); renderer.act(() => jest.advanceTimersByTime(400)); renderer.act(() => ruler().props.onResponderRelease());
    expect(manual).toHaveBeenCalledTimes(1); expect(commit).not.toHaveBeenCalled();
  });
  it('moves the mechanical tape at 16px/kg, preserves fractions and never jumps on grant', () => {
    const ruler = mount(70.5);
    const tick = () => StyleSheet.flatten(tree.root.findByProps({ testID: 'weight-tick-70' }).props.style);
    expect(StyleSheet.flatten(ruler().props.style).height).toBe(70);
    expect(tick().transform).toEqual([{ translateX: -8.5 }]);
    renderer.act(() => ruler().props.onResponderGrant(event(300, 100)));
    expect(ruler().props.accessibilityValue.now).toBe(70.5);
    renderer.act(() => ruler().props.onResponderMove(event(284, 100)));
    expect(ruler().props.accessibilityValue.now).toBe(71.5);
    expect(tick().transform).toEqual([{ translateX: -24.5 }]);
    expect(commit).not.toHaveBeenCalled();
    renderer.act(() => ruler().props.onResponderRelease());
    expect(commit).toHaveBeenCalledTimes(1); expect(commit).toHaveBeenCalledWith(71.5);
    renderer.act(() => { ruler().props.onResponderGrant(event(300, 100)); ruler().props.onResponderMove(event(316, 100)); ruler().props.onResponderRelease(); });
    expect(commit).toHaveBeenLastCalledWith(69.5);
  });
  it('keeps valid readings beyond the prototype range and discards a disabled retained gesture', () => {
    const ruler = mount(280.3);
    expect(ruler().props.accessibilityValue.now).toBe(280.3);
    renderer.act(() => { ruler().props.onResponderGrant(event(100, 100)); ruler().props.onResponderMove(event(84, 100)); });
    const retainedRelease = ruler().props.onResponderRelease;
    const props = tree.root.findByType(MetricRuler).props as React.ComponentProps<typeof MetricRuler>;
    renderer.act(() => tree.update(<MetricRuler {...props} disabled />));
    renderer.act(() => tree.update(<MetricRuler {...props} />));
    expect(ruler().props.accessibilityValue.now).toBe(280.3);
    renderer.act(() => retainedRelease());
    expect(commit).not.toHaveBeenCalled();
    expect(ruler().props.accessibilityValue.now).toBe(280.3);
  });
});
it('each SVG region opens its anatomical metric rather than a neighboring region', () => {
  const select = jest.fn(); let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<BodyFigure onSelect={select} />); });
  const expected = [['M153 85', 'CHEST_CIRCUMFERENCE'], ['M136 148', 'WAIST_CIRCUMFERENCE'], ['M144 195', 'HIP_CIRCUMFERENCE'], ['M126 91', 'ARM_CIRCUMFERENCE'], ['M214 91', 'ARM_CIRCUMFERENCE'], ['m100 148', 'FOREARM_CIRCUMFERENCE'], ['m240 148', 'FOREARM_CIRCUMFERENCE'], ['m135 230', 'THIGH_CIRCUMFERENCE'], ['m205 230', 'THIGH_CIRCUMFERENCE'], ['M135 342', 'CALF_CIRCUMFERENCE'], ['M186 342', 'CALF_CIRCUMFERENCE']];
  for (const [prefix, code] of expected) {
    const region = tree.root.findAll(node => typeof node.props.d === 'string' && node.props.d.startsWith(prefix) && typeof node.props.onLongPress === 'function')[0];
    renderer.act(() => region.props.onLongPress()); expect(select).toHaveBeenLastCalledWith(code);
  }
  renderer.act(() => tree.unmount());
});
it('Web SVG uses pointer holds and cancels release, movement, cancellation and unmount without forwarding native handlers', () => {
  const platform = Platform.OS;
  Platform.OS = 'web'; jest.useFakeTimers();
  const select = jest.fn(); let tree!: renderer.ReactTestRenderer;
  try {
    renderer.act(() => { tree = renderer.create(<BodyFigure onSelect={select} />); });
    const region = tree.root.findAll(node => node.props.d?.startsWith('M136 148') && typeof node.props.onPointerDown === 'function')[0];
    expect(region.props.onLongPress).toBeUndefined();
    const down = { isPrimary: true, button: 0, clientX: 100, clientY: 100 };
    renderer.act(() => { region.props.onPointerDown(down); region.props.onPointerUp(); jest.advanceTimersByTime(400); });
    renderer.act(() => { region.props.onPointerDown(down); region.props.onPointerMove({ clientX: 100, clientY: 120 }); jest.advanceTimersByTime(400); });
    renderer.act(() => { region.props.onPointerDown(down); region.props.onPointerCancel(); jest.advanceTimersByTime(400); });
    expect(select).not.toHaveBeenCalled();
    renderer.act(() => { region.props.onPointerDown(down); jest.advanceTimersByTime(400); region.props.onPointerUp(); });
    expect(select).toHaveBeenCalledTimes(1); expect(select).toHaveBeenCalledWith('WAIST_CIRCUMFERENCE');
    renderer.act(() => { region.props.onPointerDown(down); tree.unmount(); });
    renderer.act(() => jest.runOnlyPendingTimers()); expect(select).toHaveBeenCalledTimes(1);
  } finally { renderer.act(() => tree?.unmount()); Platform.OS = platform; jest.useRealTimers(); }
});

it.each([175, 103.6, 70.3, null])('publishes the displayed Web value without an invented unknown (%s)', value => {
  const previous = Platform.OS;
  Object.defineProperty(Platform, 'OS', {configurable:true, value:'web'});
  let tree!: renderer.ReactTestRenderer;
  try {
    renderer.act(() => { tree=renderer.create(<MetricRuler label="Metric" value={value} min={20} max={500} disabled={false} isCurrent={() => true} onPreviewLock={jest.fn()} onManual={jest.fn()} onCommit={jest.fn()} />); });
    const ruler=tree.root.findByProps({testID:'weight-ruler'});
    expect(ruler.props['aria-valuenow']).toBe(value ?? undefined);
    if(value===null) expect(ruler.props.accessibilityRole).toBe('text');
    else expect(ruler.props['aria-valuetext']).toBe(String(value).replace('.', ',')+' kg');
  } finally {
    renderer.act(() => tree?.unmount());
    Object.defineProperty(Platform, 'OS', {configurable:true, value:previous});
  }
});

it('Web keyboard uses fractional steps and rejects retained actions after the session changes',()=>{
 const previous=Platform.OS;Object.defineProperty(Platform,'OS',{configurable:true,value:'web'});
 let current=true;const commit=jest.fn(),manual=jest.fn();let tree!:renderer.ReactTestRenderer;
 try {
  renderer.act(()=>{tree=renderer.create(<MetricRuler label="Cân nặng" value={70.3} min={20} max={500} disabled={false} isCurrent={()=>current} onPreviewLock={jest.fn()} onManual={manual} onCommit={commit}/>);});
  const key=tree.root.findByProps({testID:'weight-ruler'}).props.onKeyDown;
  renderer.act(()=>key({nativeEvent:{key:'ArrowRight'},preventDefault:jest.fn()}));expect(commit).toHaveBeenLastCalledWith(70.4);
  renderer.act(()=>key({nativeEvent:{key:'Enter'},preventDefault:jest.fn()}));expect(manual).toHaveBeenCalledTimes(1);
  current=false;renderer.act(()=>key({nativeEvent:{key:'ArrowRight'},preventDefault:jest.fn()}));expect(commit).toHaveBeenCalledTimes(1);
 }finally{renderer.act(()=>tree.unmount());Object.defineProperty(Platform,'OS',{configurable:true,value:previous});}
});
