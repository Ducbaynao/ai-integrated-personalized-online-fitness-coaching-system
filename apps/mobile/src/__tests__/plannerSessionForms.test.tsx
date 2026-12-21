import React from 'react';
import renderer,{act} from 'react-test-renderer';
import {PlannerMealForm} from '@/features/daily-diary/components/PlannerMealForm';
import {PlannerWorkoutSessionForm} from '@/features/daily-diary/components/PlannerWorkoutSessionForm';
import {ExerciseCatalogContent} from '@/features/exercise/components/ExerciseCatalogContent';
import {emptyTemplatePlannerDay} from '@/features/daily-diary/plannerDraft';
import {TemplateRangePicker} from '@/features/daily-diary/components/DatedRangeCalendar';

jest.mock('@/features/exercise/components/ExerciseCatalogContent',()=>({ExerciseCatalogContent:()=>null,rememberExercise:jest.fn()}));
let tree:renderer.ReactTestRenderer;
const apply=jest.fn(),close=jest.fn();
const props={context:'Ngày thứ 1 / 30',day:emptyTemplatePlannerDay(),close,apply};
const tap=(testID:string)=>act(()=>tree.root.findByProps({testID}).props.onPress());
const choice=(label:string)=>act(()=>tree.root.findByProps({label}).props.press());
const add=(name:string)=>{tap('add-exercise');act(()=>tree.root.findByType(ExerciseCatalogContent).props.manual(name));tap('manual-confirm');};
const field=(label:string,v:string)=>act(()=>tree.root.findByProps({accessibilityLabel:label}).props.onChangeText(v));
afterEach(()=>{act(()=>tree.unmount());jest.clearAllMocks();});

it('preserves the original when cancelling edits and merges only when requested',()=>{
  const day={...props.day,workoutSessions:[{id:'one',start:'07:00',durationMinutes:45}],
    exercises:[{id:'e',itemId:'a',name:'A',time:'07:00',sessionId:'one',order:0,sets:'2',count:'30',kind:'seconds' as const,load:''}]};
  act(()=>{tree=renderer.create(<PlannerWorkoutSessionForm {...props} day={day}/>);});
  add('B');add('C');tap('session-exercise-0');choice('Xuống');tap('confirm-item-form');
  expect(apply).not.toHaveBeenCalled();
  expect(JSON.stringify(tree.toJSON())).toContain('Trùng buổi 07:00–07:45');
  tap('gymstar-sheet-close');
  act(()=>tree.root.findByProps({label:'Tiếp tục sửa'}).props.onPress());
  tap('merge-session');
  expect(apply.mock.calls[0][0].workoutSessions).toEqual(day.workoutSessions);
  expect(apply.mock.calls[0][0].exercises.map((e:{name:string})=>e.name)).toEqual(['A','C','B']);
  expect(day.exercises).toHaveLength(1);
  expect(close).not.toHaveBeenCalled();
});
it('discards a pending activity without modifying the existing day',()=>{
  act(()=>{tree=renderer.create(<PlannerWorkoutSessionForm {...props}/>);});
  add('A');tap('gymstar-sheet-close');tap('discard-item');
  expect(close).toHaveBeenCalledTimes(1);
  expect(apply).not.toHaveBeenCalled();
});
it('stores manual portions, never copies nutrition, keeps the custom time through a type change',()=>{
  act(()=>{tree=renderer.create(<PlannerMealForm {...props}/>);});
  tap('form-time-trigger');choice('Trưa');tap('hour-12:30');choice('Tối');
  field('Tên món','A');field('Số lượng','0');tap('manual-confirm');
  expect(apply).not.toHaveBeenCalled();
  field('Số lượng','1,5');choice('bát');tap('manual-confirm');
  tap('add-food');field('Tên món','B');field('Số lượng','120');choice('ml');tap('manual-confirm');
  tap('confirm-item-form');
  expect(apply.mock.calls[0][0].meals[0]).toMatchObject({time:'12:30',mealType:'DINNER',kcal:'',food:'A · 1,5 bát, B · 120 ml'});
});
it('keeps selected dishes when cancelling manual entry and supports a mixed meal',()=>{
  act(()=>{tree=renderer.create(<PlannerMealForm {...props} suggestions={[{id:'rice',name:'Cơm',quantity:'1',unit:'bát'}]}/>);});
  expect(tree.root.findAllByProps({testID:'food-search'})).toHaveLength(0);
  field('Tên món','Cơ');choice('Cơm · 1 bát');tap('manual-confirm');tap('add-food');field('Tên món','Bỏ');tap('manual-cancel');
  tap('add-food');field('Tên món','Canh');tap('manual-confirm');tap('confirm-item-form');
  expect(apply.mock.calls[0][0].meals[0].food).toBe('Cơm · 1 bát, Canh · 1 phần');
});
it('mixes library and custom exercises and validates the manual draft',()=>{
  act(()=>{tree=renderer.create(<PlannerWorkoutSessionForm {...props}/>);});
  tap('add-exercise');
  const catalog=()=>tree.root.findByType(ExerciseCatalogContent).props;
  act(()=>catalog().renderExercise({id:'s',name:'Squat'},false).props.onPress());
  act(()=>catalog().manual('Plank nghiêng'));
  choice('Đổi sang giây');field('Giây','0');tap('manual-confirm');
  expect(apply).not.toHaveBeenCalled();
  field('Giây','30');field('Nghỉ (giây, tùy chọn)','45');tap('manual-confirm');tap('confirm-item-form');
  expect(apply.mock.calls[0][0].exercises).toMatchObject([
    {id:'s',source:'CATALOG'},{name:'Plank nghiêng',source:'CUSTOM',kind:'seconds',count:'30',restSeconds:45}
  ]);
});
it('picks both endpoints of a leap month and cancels without saving',()=>{
  const accept=jest.fn();
  act(()=>{tree=renderer.create(<TemplateRangePicker start="2028-02-01" end="2028-02-03" locked={false} cancel={close} accept={accept}/>);});
  tap('range-2028-02-01');tap('range-2028-02-29');
  expect(tree.root.findByProps({testID:'range-2028-02-15'}).props.accessibilityState.selected).toBe(true);
  choice('Hủy');expect(accept).not.toHaveBeenCalled();
  act(()=>tree.root.findByProps({label:'Xong'}).props.onPress());
  expect(accept).toHaveBeenCalledWith('2028-02-01','2028-02-29');
});
