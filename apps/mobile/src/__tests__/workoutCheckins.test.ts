import {
  completedDays,
  completedWeeks,
  resultLabel,
  weeklySummary,
  type TrainingDay,
} from '@/features/daily-diary/workoutCheckins';
import { homeWeeklyProgress } from '@/features/daily-diary/homeWeeklyProgress';
const today = '2026-12-19';
const base = homeWeeklyProgress(today, 'UTC', new Date(today), 'student', []);
const day = (date: string, done = false): TrainingDay => ({
  day: date,
  today,
  timezone: 'UTC',
  revision: 0,
  result: done ? 'DONE' : 'UNCONFIRMED',
  editable: date <= today,
  recordedAt: null,
  sessions: ['07:00', '19:00'].map((time) => ({
    time,
    day: date,
    sessionKey: date + time,
    source: 'PERSONAL',
    start: date + 'T' + time + ':00Z',
    end: null,
    exerciseCount: 1,
    occurrenceId: null,
    name: 'Squat',
  })),
});
it('counts days once regardless of session count', () => {
  const rows = [day(today, true), day('2026-12-18'), day('2026-12-21')];
  expect(weeklySummary(base, rows)).toMatchObject({ total: 2, completed: 1, percent: 50 });
  expect(completedDays(rows)).toEqual(new Set([today]));
  expect(weeklySummary(base, []).ratio).toBeNull();
});
it('labels unconfirmed days using the student calendar', () => {
  expect([day('2026-12-18'), day(today), day('2026-12-20')].map(resultLabel)).toEqual([
    'Chưa ghi nhận',
    'Chưa xác nhận',
    'Sắp tới',
  ]);
});
it('counts fully confirmed weeks and respects undo', () => {
  const rows = [day(today, true), day('2026-12-12', true)];
  expect(completedWeeks(rows, today)).toBe(2);
  rows[0] = day(today);
  expect(completedWeeks(rows, today)).toBe(0);
  expect(completedDays(rows).has(today)).toBe(false);
});
