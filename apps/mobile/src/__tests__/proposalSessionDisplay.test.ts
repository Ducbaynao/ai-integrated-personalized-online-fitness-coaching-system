import { proposalSessionDisplay as display } from '@/features/workout-schedule-proposals/proposalSessionDisplay';

const slot = (day: string, hour = '18', clientItemId = day) => ({
  clientItemId, localStart: day+'T'+hour+':00:00', localEnd: day+'T19:00:00',
  startUtcOffset: '+07:00', endUtcOffset: '+07:00',
});

it('orders frozen slots by instant across years without reordering the command', () => {
  const slots = Object.freeze(['2026-12-30','2026-12-28','2027-01-01'].map(d => Object.freeze(slot(d))));
  const result = display(slots,'Asia/Ho_Chi_Minh');
  expect(result.range).toBe('28/12/2026 – 01/01/2027');
  expect(result.ordered.map(i => i.sourceIndex)).toEqual([1,0,2]);
  expect(result.ordered.map(i => i.month)).toEqual(['12 · 2026','12 · 2026','1 · 2027']);
  expect(slots[0].clientItemId).toBe('2026-12-30');
});
it('uses the stable id at equal instants, prints a shared date once and supports leap days', () => {
  const d = '2028-02-29';
  const result = display([slot(d,'18','z'),slot(d,'18','a'),slot(d,'11','b')]);
  expect(result.ordered.map(i => i.key)).toEqual(['b','a','z']);
  expect(result.range).toBe('29/02/2028');
});
it('respects the two offsets at a DST fold and converts the calendar separately', () => {
  const fold = {localStart:'2026-11-01T01:45',localEnd:'2026-11-01T01:15',startUtcOffset:'-04:00',endUtcOffset:'-05:00'};
  const result = display([{...fold, localStart:'2026-11-01T01:00',startUtcOffset:'-05:00'},fold],'America/Los_Angeles');
  expect(result.first.sourceIndex).toBe(1);
  expect(result.first.time).toBe('01:45 – 01:15 (-04:00 → -05:00)');
  expect(result.first.calendarDate).toBe('2026-10-31');
  expect(result.first.viewer).toBe('31/10/2026 · 22:45');
});
it('keeps overnight sessions together and retains invalid rows without guessed dates', () => {
  const night = {...slot('2026-12-31','23'), localEnd:'2027-01-01T01:00'};
  expect(display([night]).range).toBe('31/12/2026 · 23:00 – 01/01/2027 · 01:00');
  const rows = display([{},slot('2027-02-29'),night,{...night,startUtcOffset:''}]);
  expect(rows.ordered).toHaveLength(4);
  expect(rows.range).toBe('Chưa đủ ngày tập');
  expect(rows.last.calendarDate).toBeUndefined();
  expect(display([]).first).toBeUndefined();
});
