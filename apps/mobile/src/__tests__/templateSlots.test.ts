import { templateRows, templateSlots } from '@/features/workout-schedule-proposals/templateSlots';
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
