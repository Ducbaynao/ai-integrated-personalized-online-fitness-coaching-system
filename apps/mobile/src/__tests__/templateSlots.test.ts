import { exercisesFor,rowKey,templateRows, templateSlots } from '@/features/workout-schedule-proposals/templateSlots';
import type { PlannerTemplate } from '@/services/monthlyPlannerApi';

const day = { title: 'Bài tập', workoutTime: '23:30', exercises: [{name: 'Press'}], meals: [] };
const template = {id: 'id', name: 'Plan', version: 1, days: {'3': day}} as unknown as PlannerTemplate;

it('keeps rest-day offsets and crosses midnight without changing the template', () => {
  const rows = templateRows(template, '2026-12-29');
  expect(rows[0]).toEqual({day: '3', date: '31/12/2026', start: '23:30', end: '00:30'});
  expect(templateSlots(rows, 'Asia/Ho_Chi_Minh')[0]).toMatchObject({
    localStart: '2026-12-31T23:30', localEnd: '2027-01-01T00:30', startUtcOffset: '+07:00',
  });
  rows[0].start = '10:30';
  expect(template.days['3'].workoutTime).toBe('23:30');
});

it('preserves a dated range longer than one month', () => {
  const dated: PlannerTemplate = {...template, templateKind: 'DATED_RANGE', startDate: '2026-12-01',
    endExclusive: '2027-01-07', days: {'2027-01-05': template.days['3']}};
  expect(templateRows(dated, '2027-01-01')[0].date).toBe('05/02/2027');
});

it('rejects missing and ambiguous local times instead of guessing an offset', () => {
  for (const [date, start] of [['08/03/2026', '02:30'], ['01/11/2026', '01:30']]) {
    expect(templateSlots([{day: '1', date, start, end: '04:00'}], 'America/New_York')).toEqual([null]);
  }
});

it('separates two groups and legacy rows on the same day without leaking private fields',()=>{
  const mixed={...day,workoutSessions:[{id:'am',start:'07:00',durationMinutes:45},{id:'pm',start:'17:00',durationMinutes:30}],
    exercises:[{name:'B',sessionId:'am',order:1},{name:'C',sessionId:'pm'},{name:'A',sessionId:'am',order:0},
      {name:'Old',sessionId:'old',time:'18:30'}],meals:[{food:'Private'}]};
  const plan={...template,days:{'1':mixed}} as unknown as PlannerTemplate;
  const rows=templateRows(plan,'2026-12-31');
  expect(rows.map(rowKey)).toEqual(['1#am','1#pm','1']);
  expect(rows.map(r=>r.end)).toEqual(['07:45','17:30','00:30']);
  expect(rows.map(r=>exercisesFor(plan.days['1'],r.sessionId).map(e=>e.name))).toEqual([['A','B'],['C'],['Old']]);
  const slots=templateSlots(rows.filter(r=>r.sessionId!=='am'),'Asia/Ho_Chi_Minh');
  expect(slots[0]).toMatchObject({sessionId:'pm',day:'1',localStart:'2026-12-31T17:00'});
  expect(slots[1]).not.toHaveProperty('sessionId');
  expect(JSON.stringify(slots)).not.toContain('Private');
});
