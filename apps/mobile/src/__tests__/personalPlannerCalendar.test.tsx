import {weekOf} from '@/features/daily-diary/plannerDates';
import { StyleSheet } from 'react-native';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { PersonalPlannerCalendar } from '@/features/daily-diary/components/PersonalPlannerCalendar';
import { ReadOnlyScheduleCalendar, ScheduleDayCell } from '@/features/daily-diary/components/ReadOnlyScheduleCalendar';
import { plannerCalendarBuckets, hasPlannerContent } from '@/features/daily-diary/monthlyPlanner';
import type { PlannerMonth } from '@/services/monthlyPlannerApi';
import type { PlannerDayDraft } from '@/features/daily-diary/plannerDraft';

const plan = (name: string): PlannerDayDraft => ({ title: '', workoutTime: '', exercises: [
  { id: '', name, source: 'CUSTOM', itemId: name, order: 0, time: '08:00', sets: '', kind: 'reps', count: '', load: '' },
], meals: [{ name: 'Bữa phụ', food: 'Táo', time: '10:00', kcal: '', itemId: `meal-${name}`, order: 1 }] });
const original: PlannerMonth = { month: '2026-12', version: 2, replacesMonth: false, days: { '8': plan('Squat'), '31': plan('Plank') } };
let tree: renderer.ReactTestRenderer;
let commit: jest.Mock;
let navigate: jest.Mock;
let select: jest.Mock;
let dragging: jest.Mock;

function render(month = original, overrides = {}) {
  const [year, number] = month.month.split('-').map(Number);
  return <PersonalPlannerCalendar month={month} disabled={false} onCommit={commit} onDraggingChange={dragging}
    calendar={{ year, monthIndex: number - 1, today: '2026-12-05', selected: '', buckets: plannerCalendarBuckets(month.days, year, number - 1),
      loading: false, error: false, onRetry: jest.fn(), onMonth: navigate, onSelect: select, ...overrides }} />;
}
function measureCells() {
  const drag = tree.root.findByType(ReadOnlyScheduleCalendar).props.drag;
  for (let day = 1; day <= 31; day++) {
    const x = ((day - 1) % 7) * 44, y = Math.floor((day - 1) / 7) * 46 + 80;
    drag.cellRef(day, { measureInWindow: (callback: (x: number, y: number, w: number, h: number) => void) => callback(x, y, 44, 46) });
    drag.onCellLayout(day, { nativeEvent: { layout: { x, y, width: 44, height: 46 } } });
  }
  tree.root.findByProps({ testID: 'personal-planner-drag-root' }).instance.measureInWindow =
    (callback: (x: number, y: number, w: number, h: number) => void) => callback(0, 0, 308, 500);
}
function point(day: number) { return { absoluteX: ((day - 1) % 7) * 44 + 22, absoluteY: Math.floor((day - 1) / 7) * 46 + 103 }; }
function gesture(_day: number) { return tree.root.findByProps({ testID: 'gesture-detector' }).props.__gesture.__handlers; }
beforeEach(() => { commit = jest.fn(); navigate = jest.fn(); select = jest.fn(); dragging = jest.fn(); act(() => { tree = renderer.create(render()); }); measureCells(); });
afterEach(() => { act(() => tree.unmount()); jest.useRealTimers(); });

it('moves full activity data while preserving day 31 and clearing the source with an explicit empty day', () => {
  const held = gesture(8);
  act(() => held.onStart(point(8)));
  act(() => held.onEnd(point(30), true));
  const change = commit.mock.calls[0][0][0];
  expect(change.expectedVersion).toBe(2);
  expect(change.days['30']).toEqual(original.days['8']);
  expect(hasPlannerContent(change.days['8'])).toBe(false);
  expect(change.days['31']).toEqual(original.days['31']);
  expect(original.days['8'].exercises[0].name).toBe('Squat');
});
it('only exchanges occupied days after confirmation', () => {
  const held = gesture(8);
  act(() => held.onStart(point(8)));
  act(() => held.onEnd(point(31), true));
  expect(commit).not.toHaveBeenCalled();
  act(() => tree.root.findByProps({ label: 'Đổi lịch' }).props.onPress());
  const days = commit.mock.calls[0][0][0].days;
  expect(days['8']).toEqual(original.days['31']);
  expect(days['31']).toEqual(original.days['8']);
});
it.each([false, true])('uses the shared delete confirmation, confirming=%s', confirm => {
  const held = gesture(8);
  act(() => held.onStart(point(8)));
  tree.root.findByProps({ testID: 'personal-planner-trash' }).instance.measureInWindow =
    (callback: (x: number, y: number, w: number, h: number) => void) => callback(0, 400, 308, 72);
  act(() => tree.root.findByProps({ testID: 'personal-planner-trash' }).props.onLayout());
  act(() => held.onEnd({ absoluteX: 100, absoluteY: 430 }, true));
  expect(commit).not.toHaveBeenCalled();
  expect(tree.root.findByProps({ testID: 'template-clear-day-confirm' })).toBeTruthy();
  act(() => tree.root.findByProps({ testID: confirm ? 'confirm-clear-day' : 'cancel-clear-day' }).props.onPress());
  if (confirm) {
    const days = commit.mock.calls[0][0][0].days;
    expect(hasPlannerContent(days['8'])).toBe(false);
    expect(days['31']).toEqual(original.days['31']);
  } else expect(commit).not.toHaveBeenCalled();
});
it.each([1, 31])('keeps the lifted source across edge navigation and commits both versions, target day %s', target => {
  jest.useFakeTimers();
  const held = gesture(31);
  act(() => held.onStart(point(31)));
  act(() => held.onUpdate({ absoluteX: 306, absoluteY: 200 }));
  act(() => jest.advanceTimersByTime(699));
  expect(navigate).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(1));
  expect(navigate).toHaveBeenCalledWith(1);
  act(() => tree.update(render({ month: '2027-01', version: 4, replacesMonth: false, days: {} })));
  // Refresh native measurements for newly mounted month cells during the same gesture.
  act(() => tree.update(render({ month: '2027-01', version: 4, replacesMonth: false, days: {} }, { loading: true })));
  act(() => tree.update(render({ month: '2027-01', version: 4, replacesMonth: false, days: {} })));
  expect(gesture(31)).toBe(held);
  measureCells();
  act(() => held.onEnd(point(target), true));
  const changes = commit.mock.calls[0][0];
  expect(changes).toHaveLength(2);
  expect(changes[0]).toMatchObject({ month: '2026-12', expectedVersion: 2 });
  expect(hasPlannerContent(changes[0].days['31'])).toBe(false);
  expect(changes[1]).toMatchObject({ month: '2027-01', expectedVersion: 4, days: { [target]: original.days['31'] } });
});
it('rejects drops into past days and cancels finalized drags', () => {
  const held = gesture(8);
  act(() => held.onStart(point(8)));
  expect(tree.root.findByType(ReadOnlyScheduleCalendar).props.drag.appearance(1)).toBe('past-blocked');
  act(() => held.onEnd(point(1), true));
  expect(commit).not.toHaveBeenCalled();
  act(() => held.onStart(point(8)));
  act(() => held.onFinalize());
  expect(tree.root.findAllByProps({ testID: 'personal-planner-ghost' })).toHaveLength(0);
});
it('copies a past day to a future day without clearing history or offering trash', () => {
  const month = { ...original, days: { ...original.days, '2': plan('Historical') } };
  act(() => tree.update(render(month)));
  measureCells();
  const held = gesture(2);
  act(() => held.onStart(point(2)));
  expect(tree.root.findAllByProps({ testID: 'personal-planner-trash' })).toHaveLength(0);
  act(() => held.onEnd(point(30), true));
  const changes = commit.mock.calls[0][0];
  expect(changes).toHaveLength(1);
  expect(changes[0].days['2']).toEqual(month.days['2']);
  expect(changes[0].days['30']).toEqual(month.days['2']);
  expect(changes[0].days['30']).not.toBe(changes[0].days['2']);
});
it.each([false, true])('confirms replacing a future occupied day with a copy across months, accept=%s', accept => {
  const history = { month: '2026-11', version: 3, replacesMonth: false, days: { '30': plan('Past month') } };
  act(() => tree.update(render(history)));
  measureCells();
  const held = gesture(30);
  act(() => held.onStart(point(30)));
  act(() => tree.update(render(original)));
  measureCells();
  act(() => held.onEnd(point(8), true));
  expect(commit).not.toHaveBeenCalled();
  act(() => tree.root.findByProps({ label: accept ? 'Sao chép và thay thế' : 'Giữ lại' }).props.onPress());
  if (accept) {
    const changes = commit.mock.calls[0][0];
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ month: '2026-12', expectedVersion: 2 });
    expect(changes[0].days['8']).toEqual(history.days['30']);
    expect(history.days['30']).toEqual(plan('Past month'));
  } else expect(commit).not.toHaveBeenCalled();
});

it('distinguishes history independently of drag, selection and year', () => {
  const cells = () => tree.root.findAllByType(ScheduleDayCell);
  act(() => tree.update(render(original, { distinguishPast: true, today: '2026-12-09', selected: '2026-12-08' })));
  expect(cells()[0].props).toMatchObject({ isPast: true, planned: false });
  expect(cells()[7].props).toMatchObject({ isPast: true, planned: true, isSelected: true });
  expect(cells()[8].props).toMatchObject({ isPast: false, isToday: true });
  expect(cells()[30].props).toMatchObject({ isPast: false, planned: true });
  act(() => tree.update(render(original, { distinguishPast: true, today: '2027-01-01' })));
  expect(cells().every(cell => cell.props.isPast)).toBe(true);
  act(() => tree.update(render(original, { distinguishPast: true, today: '2025-12-31' })));
  expect(cells().some(cell => cell.props.isPast)).toBe(false);
});

it('keeps the trash above the grid when the calendar sits low on the screen', () => {
  tree.root.findByProps({ testID: 'personal-planner-drag-root' }).instance.measureInWindow =
    (callback: (x: number, y: number, w: number, h: number) => void) => callback(0, 470, 308, 320);
  act(() => gesture(8).onStart(point(8)));
  const trash = tree.root.findByProps({ testID: 'personal-planner-trash' });
  expect(StyleSheet.flatten(trash.props.style).bottom).toBe('100%');
});

// Register the seven rendered cells, including cells belonging to the neighbouring month.
function weekDrag(from:string,to:string,selected:string,today:string,occupied=false,hasHistory=false,trash=false){
  const dates=weekOf(selected);
  const months=[...new Set(dates.map(d=>d.slice(0,7)))].map((month,index):PlannerMonth=>({
    month,version:7+index,replacesMonth:false,days:{
      ...(month===from.slice(0,7)?{[Number(from.slice(-2))]:plan('A')}:{}),
      ...(occupied && month===to.slice(0,7)?{[Number(to.slice(-2))]:plan('B')}:{}),
    },
  }));
  const current=months.find(m=>selected.startsWith(m.month))!;
  const neighbour=months.find(m=>m!==current);
  const buckets=Object.fromEntries(dates.map(date=>[date,{dateKey:date,hasPlanned:date===from || (occupied && date===to),
    plannedOccurrences:[],actualExecutions:hasHistory && date===to?[{executionId:'done'}]:[],hasLoggedWorkout:hasHistory && date===to}]));
  const props={adjacentMonth:neighbour};
  act(()=>tree.update(<PersonalPlannerCalendar {...props} month={current} disabled={false} onCommit={commit} onDraggingChange={dragging}
    calendar={{year:Number(current.month.slice(0,4)),monthIndex:Number(current.month.slice(5))-1,week:true,planner:true,
      selected,today,buckets:buckets as never,loading:false,error:false,onRetry:jest.fn(),onMonth:navigate,onSelect:select}}/>));
  const cells=tree.root.findAllByType(ScheduleDayCell);
  expect(cells).toHaveLength(7);
  cells.forEach((cell,index)=>{
    const x=index*44;
    cell.props.cellRef({measureInWindow:(cb:(...args:number[])=>void)=>cb(x,80,44,46)});
    cell.props.onCellLayout({nativeEvent:{layout:{x,y:80,width:44,height:46}}});
  });
  const held=gesture(0);
  act(()=>held.onBegin(point(1+dates.indexOf(from))));
  act(()=>held.onStart(point(1+dates.indexOf(from))));
  if(trash){
    const bin=tree.root.findByProps({testID:'personal-planner-trash'});
    bin.instance.measureInWindow=(cb:(...args:number[])=>void)=>cb(0,400,308,72);
    act(()=>bin.props.onLayout());
    act(()=>held.onEnd({absoluteX:100,absoluteY:430},true));
  }else act(()=>held.onEnd(point(1+dates.indexOf(to)),true));
  return months;
}
it.each([
  ['2026-12-31','2027-01-01','2026-12-31','2026-12-28'],
  ['2027-01-01','2026-12-31','2026-12-31','2026-12-28'],
  ['2026-12-31','2027-01-01','2027-01-01','2026-12-28'],
  ['2027-01-01','2026-12-31','2027-01-01','2026-12-28'],
  ['2028-02-29','2028-03-01','2028-02-29','2028-02-28'],
  ['2028-03-01','2028-02-29','2028-03-01','2028-02-28'],
  ['2026-04-30','2026-05-01','2026-04-30','2026-04-27'],
  ['2026-05-01','2026-04-30','2026-04-30','2026-04-27'],
])('moves %s to %s directly in the week of %s',(from,to,selected,today)=>{
  const months=weekDrag(from,to,selected,today);
  expect(commit).toHaveBeenCalledTimes(1);
  const changes=commit.mock.calls[0][0];
  expect(changes).toHaveLength(2);
  expect(changes[0]).toMatchObject({month:from.slice(0,7),expectedVersion:months.find(m=>from.startsWith(m.month))!.version});
  expect(changes[1]).toMatchObject({month:to.slice(0,7),expectedVersion:months.find(m=>to.startsWith(m.month))!.version});
  expect(hasPlannerContent(changes[0].days[Number(from.slice(-2))])).toBe(false);
  expect(changes[1].days[Number(to.slice(-2))]).toEqual(plan('A'));
  expect(navigate).not.toHaveBeenCalled();
});

it.each(['Giữ lại','Đổi lịch'])('confirms or cancels a cross-year swap via %s',label=>{
  weekDrag('2027-01-01','2026-12-31','2026-12-31','2026-12-28',true);
  expect(commit).not.toHaveBeenCalled();
  act(()=>tree.root.findByProps({label}).props.onPress());
  expect(commit).toHaveBeenCalledTimes(label==='Giữ lại'?0:1);
  if(label==='Đổi lịch')expect(commit.mock.calls[0][0]).toMatchObject([
    {month:'2027-01',expectedVersion:8,days:{1:plan('B')}},
    {month:'2026-12',expectedVersion:7,days:{31:plan('A')}}]);
});
it('copies a past day across the year without changing the original',()=>{
  weekDrag('2026-12-31','2027-01-01','2027-01-01','2027-01-01',true);
  expect(commit).not.toHaveBeenCalled();
  act(()=>tree.root.findByProps({label:'Sao chép và thay thế'}).props.onPress());
  expect(commit.mock.calls[0][0]).toEqual([{month:'2027-01',expectedVersion:8,days:{1:plan('A')}}]);
});
it('moves a personal plan onto a day with a completed workout',()=>{
  weekDrag('2027-01-02','2026-12-31','2027-01-02','2026-12-31',false,true);
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0][1].days[31]).toEqual(plan('A'));
});
it.each(['self','past'])('prevents week drop onto %s',cause=>{
  weekDrag('2027-01-02',cause==='self'?'2027-01-02':'2026-12-31','2027-01-02',cause==='past'?'2027-01-01':'2026-12-31');
  expect(commit).not.toHaveBeenCalled();
});

it('deletes only the adjacent lifted day after confirmation',()=>{
  weekDrag('2027-01-01','2026-12-31','2026-12-31','2026-12-28',true,false,true);
  expect(commit).not.toHaveBeenCalled();
  act(()=>tree.root.findByProps({testID:'confirm-clear-day'}).props.onPress());
  const [changes,,check]=commit.mock.calls[0];
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({month:'2027-01',expectedVersion:8});
  expect(hasPlannerContent(changes[0].days[1])).toBe(false);
  expect(check.source.date).toBe('2027-01-01');
});
