import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { formatRecordedScheduleTime } from '@/features/workout-schedule/scheduleDisplay';
import { HomeMetricCards } from '@/features/daily-diary/components/HomeMetricCards';

jest.mock('@/features/daily-diary/useChartIntro',()=>({useChartIntro:()=>1}));

it('uses the selected day for weight including gaps',()=>{
  const kind='weight';
  const days = ['2026-12-07','2026-12-12','2026-12-13'];
  const props = { isPending:false,isError:false,refetch:jest.fn() };
  const weight = {...props, data:{latestValue:89.9,latestObservedDate:days[1],latestUnitSymbol:"kg",deltaValue:null,points:days.map((dateKey,i)=>({dateKey,value:[76.7,89.9,null][i]}))}};
  function Chart(){const [day,chooseDay]=React.useState(days[2]);return <HomeMetricCards day={day} chooseDay={chooseDay} weight={weight} workout={props} opener={null} open={jest.fn()} lock={jest.fn()}/>;}
  let tree!: renderer.ReactTestRenderer;
  act(()=>{tree=renderer.create(<Chart/>);});
  act(()=>tree.root.findByProps({testID:'home-'+kind+'-card'}).props.onPress());
  expect(tree.root.findByProps({testID:'home-'+kind+'-card'}).props.accessibilityState.selected).toBe(true);
  const value = () => tree.root.findByProps({testID:'selected-metric-value'}).props.children.at(-1);
  expect(value()).toBe('Chưa ghi nhận');
  act(()=>tree.root.findByProps({accessibilityLabel:'07/12'}).props.onPress());
  expect(value()).toBe('76,7 kg');
  act(()=>tree.root.findByProps({accessibilityLabel:'12/12'}).props.onPress());
  expect(value()).toBe('89,9 kg');
  act(()=>tree.unmount());
});

it('dates the last measurement and the comparison even when the selected day is empty',()=>{
  const props = { isPending:false,isError:false,refetch:jest.fn() };
  const weight = {...props, data:{latestValue:89.9,latestObservedDate:'2026-12-12',latestUnitSymbol:'kg',deltaValue:13.25,
    points:['07','12','13'].map((day,i)=>({dateKey:'2026-12-'+day,value:[76.65,89.9,null][i]}))}};
  let tree!: renderer.ReactTestRenderer;
  act(()=>{tree=renderer.create(<HomeMetricCards weight={weight} workout={props} open={jest.fn()} opener={null} lock={jest.fn()} chooseDay={jest.fn()} day="2026-12-13" />);});
  const label=tree.root.findByProps({testID:'home-weight-card'}).props.accessibilityLabel;
  expect(label).toContain('12/12');
  expect(label).toContain('Tăng 13,3 kg so với 07/12');
  act(()=>tree.unmount());
});

it('keeps the UTC date across local midnight and distinguishes missing from recorded UTC',()=>{
  const at='2026-12-12T17:05:00Z';
  expect(formatRecordedScheduleTime(at,null,'2026-12-12')).toBe('17:05 UTC · Thiếu múi giờ gốc');
  expect(formatRecordedScheduleTime(at,null,'2026-12-13')).toContain('12 thg 12, 2026 UTC');
  expect(formatRecordedScheduleTime(at,null)).toBe('17:05 12 thg 12, 2026 UTC · Thiếu múi giờ gốc');
  expect(formatRecordedScheduleTime(at,'UTC')).toBe('17:05 12 thg 12, 2026 UTC');
  expect(formatRecordedScheduleTime(at,'Asia/Ho_Chi_Minh')).toContain('00:05 13 thg 12');
  expect(formatRecordedScheduleTime('2026-12-13',null)).toBeNull();
});

it('uses the changed touch to swipe one week across a year and releases the tab lock',()=>{
  const props={isPending:false,isError:false,refetch:jest.fn()};
  const chooseDay=jest.fn(),lock=jest.fn();
  let tree!:renderer.ReactTestRenderer;
  act(()=>{tree=renderer.create(<HomeMetricCards weight={props} workout={props} open={jest.fn()}
    opener={null} lock={lock} chooseDay={chooseDay} day="2026-12-26"/>);});
  const area=tree.root.findByProps({testID:'home-week-swipe'}).props;
  const begin=()=>area.onTouchStart({nativeEvent:{touches:[{pageX:240,pageY:50}]}});
  act(()=>{begin();area.onTouchEnd({nativeEvent:{changedTouches:[{pageX:40,pageY:55}]}});});
  expect(chooseDay).toHaveBeenCalledWith('2027-01-02');
  expect(lock.mock.calls).toEqual([[true],[false]]);
  act(()=>{begin();area.onTouchEnd({nativeEvent:{changedTouches:[{pageX:200,pageY:250}]}});});
  expect(chooseDay).toHaveBeenCalledTimes(1);
  act(()=>{begin();tree.unmount();});
  expect(lock).toHaveBeenLastCalledWith(false);
});
