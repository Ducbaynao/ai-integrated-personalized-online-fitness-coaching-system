import { workoutScheduleApi } from '@/services/workoutScheduleApi';
import { previewSchedule } from '@/features/daily-diary/previewSchedule';
import { applyRangeAt } from '@/features/daily-diary/plannerPresentation';
import { plannerCalendarBuckets } from '@/features/daily-diary/monthlyPlanner';
import { emptyTemplatePlannerDay } from '@/features/daily-diary/plannerDraft';
import type { PlannerTemplate } from '@/services/monthlyPlannerApi';

jest.mock('@/services/workoutScheduleApi', () => ({workoutScheduleApi:{list:jest.fn()}}));
const day = (title: string) => ({ ...emptyTemplatePlannerDay(), title, workoutTime: '18:00' });
const plan: PlannerTemplate = {
  id: 'qa516', version: 1, name: 'QA516', templateKind: 'DATED_RANGE',
  startDate: '2026-12-28', endExclusive: '2027-01-04', timezone: 'Asia/Ho_Chi_Minh',
  days: { '2026-12-29': day('Tập ngực'), '2026-12-30': day('Tập chân'), '2027-01-01': day('Tập lưng') },
};

it('maps sparse dates from the start, keeps rest days and leaves the source intact', () => {
  const before = JSON.stringify(plan);
  expect(applyRangeAt(plan, plan.startDate!)?.days).toEqual(plan.days);
  const shifted = applyRangeAt(plan, '2027-01-04')!;
  expect(shifted.endExclusive).toBe('2027-01-11');
  expect(Object.keys(shifted.days)).toEqual(['2027-01-05', '2027-01-06', '2027-01-08']);
  expect(shifted.days['2027-01-08'].title).toBe('Tập lưng');
  expect(JSON.stringify(plan)).toEqual(before);
  expect(Object.keys(plannerCalendarBuckets({'29': plan.days['2026-12-29'], '30': plan.days['2026-12-30']}, 2026, 11))).toEqual(['2026-12-29', '2026-12-30']);
});

it('uses one-based legacy keys, rejects day zero and includes leap day across timezones', () => {
  const old = {id:'old', name:'old', version:1, days:{'1':day('A'),'29':day('B'),'30':day('C')}};
  expect(Object.keys(applyRangeAt(old,'2026-12-01')!.days)).toEqual(['2026-12-01','2026-12-29','2026-12-30']);
  expect(applyRangeAt({...old, days:{'0':day('invalid')}},'2026-12-01')).toBeNull();
  expect(applyRangeAt({...plan, timezone:'America/New_York'},'2028-02-28')?.days['2028-02-29'].title).toBe('Tập ngực');
});

it('collects all pages of existing sessions in local dates and excludes cancelled sessions', async () => {
  const list = workoutScheduleApi.list as jest.Mock;
  list.mockResolvedValueOnce({totalPages:2,items:[{status:'SCHEDULED',plannedStartAt:'2026-12-28T18:00:00Z'}]})
    .mockResolvedValueOnce({totalPages:2,items:[{status:'CANCELLED',plannedStartAt:'2026-12-29T18:00:00Z'},
      {status:'COMPLETED',plannedStartAt:'2026-12-31T18:00:00Z'}]});
  const scope = {authEpoch:1,capabilityEpoch:1,shouldContinue:()=>true};
  expect(await previewSchedule('2026-12-28','2027-01-04','Asia/Ho_Chi_Minh',scope))
    .toEqual({scheduled:['2026-12-29'],retained:['2027-01-01']});
  expect(list).toHaveBeenCalledTimes(2);
  expect(list).toHaveBeenLastCalledWith('2026-12-27T17:00:00.000Z','2027-01-03T17:00:00.000Z',1,100,scope);
});

it('keeps absolute future days only when the student explicitly keeps the remaining schedule', () => {
  const december = { ...plan, startDate: '2026-12-01', days: { ...plan.days, '2026-12-02': day('Đã qua') } };
  expect(Object.keys(applyRangeAt(december, '2026-12-14', true)!.days)).toEqual(['2026-12-29','2026-12-30','2027-01-01']);
  expect(applyRangeAt(december, '2026-12-14')!.days['2027-01-11'].title).toBe('Tập ngực');
  expect(applyRangeAt(december, '2027-01-05', true)).toBeNull();
  expect(december.days['2026-12-02']).toBeDefined();
});
