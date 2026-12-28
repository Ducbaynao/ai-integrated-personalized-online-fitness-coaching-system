import {PlannerOwners,swipeStep} from '@/features/daily-diary/components/PlannerOwners';
import {Platform} from 'react-native';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ReadOnlyScheduleCalendar, scheduleCalendarStyles } from '@/features/daily-diary/components/ReadOnlyScheduleCalendar';
import { advanceDate, weekOf, moveDay, addExercises } from '@/features/daily-diary/plannerDates';
import { emptyTemplatePlannerDay } from '@/features/daily-diary/plannerDraft';

it('keeps the selected local day across weeks, short months, leap days and years', () => {
  expect(advanceDate('2026-12-29',1,true)).toBe('2027-01-05');
  expect(advanceDate('2024-01-31',1,false)).toBe('2024-02-29');
  expect(advanceDate('2026-03-31',-1,false)).toBe('2026-02-28');
  expect(weekOf('2027-01-01')).toEqual(['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']);
});
it.each([true,false])('only draws dots for scheduled workouts while keeping pending dates accessible (week=%s)', week => {
  let tree!: renderer.ReactTestRenderer;
  const selected='2026-12-29';
  const pendingOnly=week?'2027-01-01':'2026-12-30';
  act(()=>{tree=renderer.create(<ReadOnlyScheduleCalendar year={2026} monthIndex={11} selected={selected} today={selected}
    buckets={{[selected]:{dateKey:selected,plannedOccurrences:[{status:'SCHEDULED'} as never],actualExecutions:[{status:'COMPLETED'} as never],hasLoggedWorkout:true,hasPlanned:true}}}
    planner week={week} onToggleWeek={jest.fn()} pendingDays={new Set([selected,pendingOnly])} loading={false} error={false}
    onMonth={jest.fn()} onSelect={jest.fn()} onRetry={jest.fn()} />);});
  const label = (date:string) => tree.root.findByProps({testID:'schedule-day-'+date}).props.accessibilityLabel;
  expect(label(selected)).toMatch(/có lịch dự kiến.*hôm nay.*chờ phản hồi/);
  expect(label(pendingOnly)).toMatch(/chưa có lịch.*chờ phản hồi/);
  const dots=(date:string)=>tree.root.findByProps({testID:'schedule-day-'+date}).findAll(
    node=>Array.isArray(node.props.style) && node.props.style.includes(scheduleCalendarStyles.dot), {deep:false});
  expect(label(selected)).not.toContain('đã khóa');
  expect(tree.root.findAllByProps({name:'plannerLock'})).toHaveLength(0);
  expect(dots(selected)).toHaveLength(1);
  expect(dots(pendingOnly)).toHaveLength(0);
  expect(tree.root.findAllByProps({children:'Chờ phản hồi'})).toHaveLength(0);
  act(()=>tree.unmount());
});
it('keeps catalog identity separate from each draft row and preserves both versions on a swap',()=>{
  const first=addExercises(emptyTemplatePlannerDay(),[{id:'a',name:'A'},{id:'b',name:'B'}]);
  expect(first.exercises[0].itemId).not.toEqual(first.exercises[1].itemId);
  expect(first.exercises.map(x=>[x.id,x.time])).toEqual([['a',''],['b','']]);
  const other={...emptyTemplatePlannerDay(), title:'Other'};
  const from={month:'2026-12',version:3,days:{31:first},replacesMonth:false};
  const to={month:'2027-01',version:7,days:{1:other},replacesMonth:false};
  const change=moveDay(from,31,to,1,false);
  expect(change.map(c=>c.expectedVersion)).toEqual([3,7]);
  expect(change[0].days[31]).toEqual(other);
  expect(change[1].days[1]).toEqual(first);
  expect(moveDay(from,31,to,1,true)).toHaveLength(1);
  expect(from.days[31]).toEqual(first);
});

it('changes owners once per horizontal swipe and ignores vertical, cancelled and frozen gestures',()=>{
  expect(swipeStep(-34,0)).toBe(0);
  expect(swipeStep(-35,0)).toBe(1);
  expect(swipeStep(220,5)).toBe(-1);
  expect(swipeStep(50,40)).toBe(0);
  const choose=jest.fn();
  const people=['Minh','Minh','Linh'].map((displayName,i)=>({id:'r'+i,studentId:'s'+i,counterparty:{displayName}}));
  const props={people,roster:{},account:{id:'actor',name:'Lan'},trainer:true,hasSelf:true,
    disabled:false,picking:true,pick:jest.fn(),choose} as unknown as React.ComponentProps<typeof PlannerOwners>;
  const render=(target:string,disabled=false)=><PlannerOwners {...props} target={target} disabled={disabled}/>;
  let tree!:renderer.ReactTestRenderer;
  act(()=>{tree=renderer.create(render(''));});
  const rail=()=>tree.root.findByProps({testID:'planner-owner-rail'}).props;
  act(()=>rail().onLayout({nativeEvent:{layout:{width:390}}}));
  const swipe=(x:number,y=0,cancel=false)=>act(()=>{
    const event=(pageX:number,pageY:number)=>({nativeEvent:{pageX,pageY}});
    const web=Platform.OS==='web';
    rail()[web?'onPointerDown':'onTouchStart'](event(180,10));
    rail()[web?'onPointerMove':'onTouchMove'](event(180+x,10+y));
    if(cancel)rail()[web?'onPointerCancel':'onTouchCancel']();
    rail()[web?'onPointerUp':'onTouchEnd'](event(180+x,10+y));
  });
  expect(tree.root.findByProps({testID:'planner-result-r0'}).props.accessibilityLabel).toBe('Minh · s0');
  expect(tree.root.findByProps({testID:'planner-result-r1'}).props.accessibilityLabel).toBe('Minh · s1');
  swipe(-60,90);swipe(-50,0,true);
  expect(choose).not.toHaveBeenCalled();
  swipe(-150);
  act(()=>tree.root.findByProps({accessibilityLabel:'Tôi'}).props.onPress());
  act(()=>tree.update(render('r0')));
  swipe(-80);
  act(()=>tree.update(render('r1')));
  swipe(76);
  act(()=>tree.update(render('r0',true)));
  swipe(-70);
  expect(choose.mock.calls).toEqual([['r0'],['r1'],['r0']]);
  act(()=>tree.unmount());
});
