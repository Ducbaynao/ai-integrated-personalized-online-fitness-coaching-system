import { minimumAge } from '../features/shared/useCoachingRefresh';

test('only accelerate visible inbox queries', () => {
  expect(minimumAge('/personalize',['planner-proposals'])).toBe(2000);
  expect(minimumAge('/personalize',['daily-diary','month-schedule'])).toBe(14000);
  expect(minimumAge('/appointments',['planner-proposals'])).toBe(14000);
});
