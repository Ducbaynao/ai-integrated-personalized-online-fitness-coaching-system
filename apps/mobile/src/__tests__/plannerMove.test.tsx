import React from 'react';
import renderer,{act} from 'react-test-renderer';
import {plannerHistory, readCalendarMonth} from '@/features/daily-diary/plannerAvailability';
import {PlannerMove} from '@/features/daily-diary/components/PlannerMove';
import {DateInputField} from '@/components/ui/DateInputField';
import {monthlyPlannerApi,type PlannerMonth} from '@/services/monthlyPlannerApi';
import {workoutExecutionApi} from '@/services/workoutExecutionApi';
import {workoutScheduleApi} from '@/services/workoutScheduleApi';

jest.mock('@/services/monthlyPlannerApi',()=>({monthlyPlannerApi:{month:jest.fn(),studentWorkouts:jest.fn(),saveCalendars:jest.fn()}}));
jest.mock('@/services/workoutExecutionApi',()=>({workoutExecutionApi:{history:jest.fn()}}));
jest.mock('@/services/workoutScheduleApi',()=>({workoutScheduleApi:{listForTrainer:jest.fn(),list:jest.fn()}}));
jest.mock('@/services/apiClient',()=>({getAuthSessionBinding:()=>({authEpoch:1,capabilityEpoch:1})}));

const zone='Asia/Ho_Chi_Minh';
const today='2026-12-31';
const day={title:'A',workoutTime:'',exercises:[{id:'x',name:'A',sets:'3',count:'8',load:'',kind:'reps' as const,time:'08:00'}],meals:[]};
const history=workoutExecutionApi.history as jest.Mock;
const schedule=workoutScheduleApi.list as jest.Mock;
const save=monthlyPlannerApi.saveCalendars as jest.Mock;
const actual={studentId:'me',executionId:'actual',status:'COMPLETED',performedStartedAt:'2026-12-30T17:03:00Z'};
const page=(items:unknown[])=>({items,totalPages:items.length?1:0,totalItems:items.length,page:0,size:50});
let tree:renderer.ReactTestRenderer;
let target:PlannerMonth;
function mount(date='2027-01-02',blocked=new Set<string>()){
  const source={month:date.slice(0,7),version:3,replacesMonth:false,days:{2:day}};
  (monthlyPlannerApi.month as jest.Mock).mockImplementation(async key=>key===source.month?source:target);
  act(()=>{tree=renderer.create(<PlannerMove actor="me" refresh={jest.fn()} source={source} date={date} today={today} zone={zone}
    blocked={blocked} close={jest.fn()} commit={calendars=>void monthlyPlannerApi.saveCalendars({calendars,commandKey:'qa-command-key-123'})}/>);});
  act(()=>tree.root.findByType(DateInputField).props.onChange(today));
}
async function submit(label='Tiếp tục'){
  await act(async()=>{tree.root.findByProps({label}).props.onPress();});
}
beforeEach(()=>{
  jest.useFakeTimers({now:Date.parse('2026-12-31T03:00:00Z')});
  jest.resetAllMocks();
  target={month:'2026-12',version:5,replacesMonth:false,days:{}};
  history.mockResolvedValue(page([]));
  schedule.mockResolvedValue({...page([]),size:100});
});
afterEach(()=>{act(()=>tree?.unmount());jest.useRealTimers();});
it.each(['2027-01-02','2026-11-02'])('allows a move/copy from %s to local today with only a real workout',async date=>{
  history.mockResolvedValue(page([actual]));
  mount(date);await submit();
  expect(save).toHaveBeenCalledTimes(1);
});

const occurrence={occurrenceId:'slot',studentId:'me',plannedStartAt:'2026-12-31T02:00:00Z'};
it.each(['CANCELLED','RESCHEDULED'])('allows %s and aborted duplicates, even on rapid double press',async status=>{
  const row={...occurrence,status};
  schedule.mockResolvedValue({...page([row,row]),size:100});
  history.mockResolvedValue(page([{...actual,status:'ABORTED'}]));
  mount();
  const press=tree.root.findByProps({label:'Tiếp tục'}).props.onPress;
  await act(async()=>{press();press();});
  expect(save).toHaveBeenCalledTimes(1);
  expect(history).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0][0].calendars).toMatchObject([{month:'2027-01',expectedVersion:3},
    {month:'2026-12',expectedVersion:5,days:{31:day}}]);
});
it('moves only the personal plan when a separate workout is scheduled on the target date',async()=>{
  schedule.mockResolvedValue({...page([{...occurrence,status:'SCHEDULED'}]),size:100});
  mount();await submit();
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0][0].calendars[1].days[31]).toEqual(day);
});
it('treats repeated history rows as one workout and submits only once',async()=>{
  history.mockResolvedValue(page([actual,actual]));
  mount();await submit();
  expect(save).toHaveBeenCalledTimes(1);
});
it.each(['draft','incomplete','other','missing page','offline'])('does not write to %s',async cause=>{
  if(cause==='incomplete')schedule.mockResolvedValue({...page([]),size:100,totalItems:1,totalPages:1});
  if(cause==='other')history.mockResolvedValue(page([{...actual,studentId:'trainer'}]));
  if(cause==='missing page')history.mockResolvedValue({...page([]),totalPages:1,totalItems:1});
  if(cause==='offline')history.mockRejectedValue(new Error('network'));
  mount(undefined,new Set(cause==='draft'?[today]:[]));await submit();
  expect(save).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({accessibilityRole:'alert'}).length).toBeGreaterThan(0);
  if(cause==='offline'){history.mockResolvedValue(page([]));await submit();expect(save).toHaveBeenCalledTimes(1);}
});
it.each(['execution','target version','source version','unchanged'])('rechecks swap after confirmation: %s',async cause=>{
  target.days[31]=day;
  mount();await submit();
  expect(save).not.toHaveBeenCalled();
  if(cause==='execution')history.mockResolvedValue(page([actual]));
  if(cause==='target version')target={...target,version:6};
  if(cause==='source version')(monthlyPlannerApi.month as jest.Mock).mockResolvedValueOnce({month:'2027-01',version:4,days:{2:day}});
  await submit('Xác nhận hoán đổi');
  expect(save).toHaveBeenCalledTimes(cause==='unchanged' || cause==='execution'?1:0);
});
it('rejects old responses after switching owners',async()=>{
  let finish!:(v:unknown)=>void;
  const pending=new Promise(resolve=>{finish=resolve;});
  history.mockReturnValue(pending);mount();await submit();
  expect(history).toHaveBeenCalled();
  await act(async()=>{tree.unmount();});
  await act(async()=>{finish(page([]));});
  expect(save).not.toHaveBeenCalled();
});
it('finds a local execution past page five and stops on the first older date',async()=>{
  const data=Array.from({length:700},(_,i)=>({...actual,executionId:String(i),performedStartedAt:
    i<305?'2027-01-02T00:00:00Z':i===305?actual.performedStartedAt:'2026-11-30T00:00:00Z'}));
  history.mockImplementation(async (index:number)=>({...page(data.slice(index*50,index*50+50)),totalItems:700,totalPages:14,page:index}));
  expect(await plannerHistory('me',zone,today,today)).toEqual([data[305]]);
  expect(history.mock.calls.length).toBeLessThan(7);
  data[305].performedStartedAt='2026-12-30T16:59:59Z';
  expect(await plannerHistory('me',zone,today,today)).toEqual([]);
});
it('never uses personal history to represent a student',async()=>{
  (monthlyPlannerApi.studentWorkouts as jest.Mock).mockResolvedValue(target);
  (workoutScheduleApi.listForTrainer as jest.Mock).mockResolvedValue({...page([]),size:100});
  await readCalendarMonth(target.month,zone,'me','student');
  expect(history).not.toHaveBeenCalled();
  expect(schedule).not.toHaveBeenCalled();
});
