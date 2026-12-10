import { formatWorkoutSetResult } from '@/features/workout-execution/workoutSetPresentation';

const empty = { repetitions: null, durationSeconds: null, loadValue: null, distanceValue: null };
it('shows timed exercises instead of treating missing repetitions as the result', () => {
  expect(formatWorkoutSetResult({ ...empty, durationSeconds: 30 })).toBe('30 giây');
  expect(formatWorkoutSetResult(empty)).toBe('Chưa ghi kết quả');
});
it('preserves zero and does not invent a missing weight unit', () => {
  expect(formatWorkoutSetResult({ ...empty, repetitions: 0, loadValue: 0 })).toBe('0 lần · 0 (chưa rõ đơn vị)');
});
