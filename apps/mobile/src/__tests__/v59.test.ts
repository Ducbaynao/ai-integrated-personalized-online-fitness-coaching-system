import { canRefresh, refreshOnRoute } from '@/features/shared/useCoachingRefresh';
import { localRange, scheduleSummary, weeklySlot } from '@/features/workout-schedule/scheduleSummary';

test.each(['planner-proposals','planner-trainer-month','workout-recurrence'])('planner refreshes %s', key => {
  expect(refreshOnRoute('/personalize', [key])).toBe(true);
  expect(refreshOnRoute('/chat', [key])).toBe(false);
});
test('series detail, month and transient failures recover without retries on denial', () => {
  expect(refreshOnRoute('/planned-workout-series/1', ['workout-recurrence','detail'])).toBe(true);
  expect(refreshOnRoute('/personalize', ['daily-diary','month-schedule'])).toBe(true);
  expect(refreshOnRoute('/personalize', ['daily-diary','month-nutrition'])).toBe(false);
  expect(canRefresh('error', new TypeError())).toBe(true);
  expect(canRefresh('error', {status:503})).toBe(true);
  expect(canRefresh('error', {status:403})).toBe(false);
});
test('confirmed slots use stored zone and retain rollover', () => {
  expect(scheduleSummary('2026-12-31T16:45Z','2026-12-31T17:30Z','Asia/Ho_Chi_Minh')).toBe('31/12/2026 · 23:45 – 01/01/2027 00:30 · 45 phút');
  expect(scheduleSummary('2026-12-31T16:45Z',null,null)).toContain('Chưa xác định');
  expect(localRange('2026-12-30T15:00:00','2026-12-30T15:45:00')).toBe('30/12/2026 · 15:00 – 15:45');
  expect(weeklySlot('2026-12-21T13:00','2026-12-21T13:45')).toBe('Thứ Hai · 13:00 – 13:45');
});
