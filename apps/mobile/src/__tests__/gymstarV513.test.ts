import { proposalHistory } from '@/features/workout-schedule-proposals/proposalHistory';
import { templateRows, templateSlots } from '@/features/workout-schedule-proposals/templateSlots';
import type { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';
import type { WorkoutScheduleChangeProposal } from '@/types/workoutScheduleChangeProposal';
import type { PlannerTemplate } from '@/services/monthlyPlannerApi';

const base = {trainerId:'coach',studentId:'actor',proposalId:'p',sourcePlanName:'A',
  status:'ACCEPTED',proposedAt:'2026-12-02T12:00:00Z', items:[{clientItemId:'a',localStart:'2026-12-03T08:00',
    localEnd:'2026-12-03T08:45',startUtcOffset:'+07:00',endUtcOffset:'+07:00'}]} as WorkoutScheduleProposal;

it('uses only server-confirmed outcomes and deduplicates successive pages within the selected pair', () => {
  const missed: WorkoutScheduleProposal = {...base,endedSessions:[{occurrenceId:'o',clientItemId:'a',
    occurredAt:'2026-12-04T10:00:00Z',status:'MISSED'}]};
  const retired: WorkoutScheduleProposal = {...base,proposalId:'old',status:'WITHDRAWN',
    withdrawnAt:'2026-12-01T12:00:00Z',supersededByProposalId:'p'};
  const rows = proposalHistory([base,retired,missed,missed,{...retired,proposalId:'wrong',studentId:'another'}],[],'coach','actor');
  expect(rows.map(r=>r.label)).toEqual(['Hết hiệu lực','Đã cập nhật']);
  expect(proposalHistory([base],[],'coach','actor')).toEqual([]);
});

it('keeps one transaction when an approved cancellation and its occurrence arrive on different pages', () => {
  const cancel = {trainerId:'coach',studentId:'actor',proposalId:'c',status:'ACCEPTED',changeType:'CANCEL',
    occurrenceId:'o',oldPlannedStartAt:'2026-12-03T01:00:00Z',oldTimezone:'Asia/Ho_Chi_Minh',
    decidedAt:'2026-12-02T13:00:00Z'} as WorkoutScheduleChangeProposal;
  const rows = proposalHistory([{...base,endedSessions:[{clientItemId:'a',occurrenceId:'o',
    occurredAt:'2026-12-02T13:00:00Z',status:'CANCELLED'}]}],[cancel,cancel],'coach','actor');
  expect(rows).toHaveLength(1);
  expect(rows[0].route).toBe('change-proposals/c');
});

it.each([1,7,30,60,90])('retains rest days and the original template over %i days', count => {
  const days = Object.fromEntries(Array.from({length:count},(_,i)=>[i+1,
    {title:'Tập',exercises:i%3===0 && count>1 ? [] : [{name:'Bird-dog'}],workoutTime:'23:45'}]));
  const template = {days,templateKind:'LEGACY_30_DAY'} as unknown as PlannerTemplate;
  const before = JSON.stringify(template);
  const rows = templateRows(template,'2026-12-15');
  expect(rows[0].date).toBe(count===1 ? '15/12/2026':'16/12/2026');
  const slots = templateSlots(rows,'Asia/Ho_Chi_Minh');
  expect(slots).toHaveLength(count===1 ? 1 : count-Math.ceil(count/3));
  expect(slots.every(slot => slot?.localEnd.endsWith('T00:45'))).toBe(true);
  expect(JSON.stringify(template)).toEqual(before);
});

it('preserves dated offsets across New Year and sorts a sparse custom template', () => {
  const day = {title:'Thân dưới '.repeat(20), exercises:[{name:'Bài tự tạo'}], workoutTime:'23:40'};
  const template = {templateKind:'DATED_RANGE', startDate:'2026-12-30',days:{
    '2027-01-02':day,'2026-12-30':{exercises:[]},'2026-12-31':day,
  }} as unknown as PlannerTemplate;
  const slots = templateSlots(templateRows(template,'2026-12-30'),'Asia/Ho_Chi_Minh');
  expect(slots.map(slot=>slot?.localEnd)).toEqual(['2027-01-01T00:40','2027-01-03T00:40']);
});
