import {displayPlannerMeal,buildTemplateTimeline,normalizeTemplateDay,plannerEditSignature,validateTemplateDayDetails,validatePlannerMeal,type PlannerDayDraft} from '@/features/daily-diary/plannerDraft';
import {duplicatePlannerDay,copySession,endClock,overlappingSession,sessionProblem} from '@/features/daily-diary/plannerSessions';

const first={id:'a',start:'07:00',durationMinutes:45};
const next={id:'b',start:'07:45',durationMinutes:30};
const row={name:'Row',id:'e',itemId:'one',order:2,sets:'3',kind:'reps' as const,count:'10',time:first.start,sessionId:'a',load:'2',notes:'slow'};
const lunch={itemId:'l',name:'Lunch',time:'12:00',food:'A, B',kcal:'',items:[
  {id:'f',name:'A',quantity:'1,5',unit:'bát'},{id:'g',name:'B',quantity:'150',unit:'g'},
]};
const day:PlannerDayDraft={title:'Plan',workoutTime:'',workoutSessions:[first,next],
  exercises:[row,{...row,itemId:'two',order:1},{...row,itemId:'three',order:3,sessionId:'b',time:next.start}],meals:[lunch]};

it('presents old AI units without inventing a serving or mutating the nutrition snapshot',()=>{
  const foods = [{quantity:80,unit:'g'},{quantity:12},{quantity:null}];
  const plan = {...day,nutritionDay:{meals:[{mealId:'ai',items:foods}]}} as unknown as PlannerDayDraft;
  expect(displayPlannerMeal(plan,'ai')?.items.map(item=>item.basis)).toEqual(['g','chưa rõ đơn vị',undefined]);
  expect(foods.every(item=>!('basis' in item))).toBe(true);
});

it('sorts activities and rows separately and preserves IDs and portions on reopening',()=>{
  const saved=normalizeTemplateDay(JSON.parse(JSON.stringify(day)));
  expect(validateTemplateDayDetails(saved).firstMessage).toBeNull();
  expect(plannerEditSignature(saved)).toEqual(plannerEditSignature(day));
  const list=buildTemplateTimeline(saved);
  expect(list.map(i=>i.time)).toEqual(['07:00','07:45','12:00']);
  expect(list[0].kind==='exercise' && list[0].exercises?.map(x=>x.itemId)).toEqual(['two','one']);
  expect(saved.meals[0].items).toEqual(lunch.items);
  expect(plannerEditSignature({...day,workoutSessions:[first,{...next,durationMinutes:31}]})).not.toEqual(plannerEditSignature(day));
});

it('compares half-open intervals, ignores self and checks midnight and malformed references',()=>{
  expect(overlappingSession(day,first)).toBeUndefined();
  expect(overlappingSession(day,{...next,start:'07:30'})).toEqual(first);
  expect(endClock({...first,start:'23:15'})).toBe('24:00');
  expect(sessionProblem({...day,workoutSessions:[first,{...next,start:'23:50'}]})).toMatch(/vượt/);
  expect(sessionProblem({...day,workoutSessions:[first,first]})).toMatch(/Mã buổi/);
  expect(sessionProblem({...day,workoutSessions:[first,{...next,id:'unknown'}]})).toMatch(/Chọn bài/);
  expect(sessionProblem({...day,exercises:[...day.exercises,row]})).toMatch(/lặp/);
  expect(sessionProblem({...day,exercises:[{...row,time:'06:59'},...day.exercises.slice(1)]})).toMatch(/khớp/);
  expect(sessionProblem({...day,exercises:Array(41).fill(row)})).toMatch(/40/);
  expect(sessionProblem({...day,meals:Array(11).fill(lunch)})).toMatch(/10/);
});

it('clones into an occupied day with fresh IDs, preserving the target and source order',()=>{
  let i=0;
  const copied=copySession(day,day,'a','18:30',()=>String(++i))!;
  expect(copied.meals).toEqual(day.meals);
  expect(copied.exercises).toHaveLength(5);
  expect(sessionProblem(copied)).toBeNull();
  expect(copied.exercises.slice(3).map(e=>e.sessionId)).toEqual(['1','1']);
  expect(copied.exercises.slice(3).map(e=>e.itemId)).toEqual(['2','3']);
  expect(day.exercises).toHaveLength(3);
});
it.each(['0','-1','1.2.3','0,000','1.2345',''])('rejects invalid food quantity %s',quantity=>{
  expect(validatePlannerMeal({...lunch,items:[{...lunch.items[0],quantity}]})).toMatch(/số lượng/);
});

it('assigns fresh row and item identities only on a copy and keeps session links intact',()=>{
  let i=0;
  const result=duplicatePlannerDay(day,()=>String(++i));
  expect(result.workoutSessions?.map(s=>s.id)).toEqual(['1','2']);
  expect(result.exercises.map(row=>row.sessionId)).toEqual(['1','1','2']);
  expect(result.exercises.map(row=>row.itemId)).toEqual(['3','4','5']);
  expect(result.meals[0].items?.map(food=>food.id)).toEqual(['7','8']);
  expect(result.meals[0].items?.map(food=>food.quantity)).toEqual(['1,5','150']);
  expect(day.workoutSessions?.[0].id).toBe('a');
  expect(validateTemplateDayDetails(result).firstMessage).toBeNull();
});
