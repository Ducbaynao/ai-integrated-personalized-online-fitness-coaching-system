import type { WorkoutSetExecution } from '@/types/workoutExecution';

/** Actual results retain units and distinguish unknown from a recorded zero. */
export function formatWorkoutSetResult(set: Pick<WorkoutSetExecution, 'repetitions' | 'durationSeconds' | 'loadValue' | 'loadUnit' | 'distanceValue' | 'distanceUnit'>) {
  const parts: string[] = [];
  if (set.repetitions != null) parts.push(`${set.repetitions} lần`);
  if (set.durationSeconds != null) parts.push(`${set.durationSeconds} giây`);
  if (set.distanceValue != null) parts.push(`${set.distanceValue} ${set.distanceUnit?.symbol ?? '(chưa rõ đơn vị)'}`);
  if (set.loadValue != null) parts.push(`${set.loadValue} ${set.loadUnit?.symbol ?? '(chưa rõ đơn vị)'}`);
  return parts.join(' · ') || 'Chưa ghi kết quả';
}
