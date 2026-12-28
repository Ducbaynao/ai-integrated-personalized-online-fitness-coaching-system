import type { WorkoutExerciseExecution, WorkoutSetExecution } from '@/types/workoutExecution';

export interface SetRow {
  setNumber: number;
  baselineSetNumber: number | null;
  saved?: WorkoutSetExecution;
  extraId?: string;
}

export function workoutSetRows(
  exercise: WorkoutExerciseExecution,
  planned: boolean,
  extraIds: string[]
): SetRow[] {
  const count = planned ? exercise.baselineSetCount ?? 0 : 0;
  const byBaseline = new Map<number, WorkoutSetExecution>();
  const used = new Set<number>();
  const persistedIds = new Set<string>();
  const others: SetRow[] = [];
  for (const saved of exercise.sets) {
    const { setNumber, baselineSetNumber } = saved;
    persistedIds.add(saved.clientSetId);
    used.add(setNumber);
    if (baselineSetNumber !== null && baselineSetNumber > 0 && baselineSetNumber <= count) {
      byBaseline.set(baselineSetNumber, saved);
    } else {
      others.push({ saved, setNumber, baselineSetNumber });
    }
  }

  // The log number is unique even for extras. Reserve 1..count for the plan
  // and use free numbers above it when a previous log already took a slot.
  let next = count + 1;
  const allocate = () => {
    while (used.has(next)) next++;
    return next++;
  };
  const rows: SetRow[] = [];
  for (let n = 1; n <= count; n++) {
    const saved = byBaseline.get(n);
    rows.push({ saved, baselineSetNumber: n, setNumber: saved?.setNumber ?? (used.has(n) ? allocate() : n) });
  }
  rows.push(...others);
  for (const extraId of extraIds) {
    if (!persistedIds.has(extraId)) rows.push({ extraId, baselineSetNumber: null, setNumber: allocate() });
  }
  return rows;
}

export function emptyWorkoutSet(
  exercise: WorkoutExerciseExecution,
  row: SetRow,
  clientSetId: string
): WorkoutSetExecution {
  return {
    clientSetId,
    baselineSetNumber: row.baselineSetNumber,
    setNumber: row.setNumber,
    setType: 'WORKING',
    completionStatus: 'PLANNED',
    repetitions: null,
    loadValue: null,
    loadUnitId: exercise.loadUnitId,
    loadUnit: exercise.loadUnit ?? null,
    durationSeconds: null,
    distanceValue: null,
    distanceUnitId: exercise.distanceUnitId,
    distanceUnit: exercise.distanceUnit ?? null,
    rpe: null,
    rir: null,
    tempo: null,
    restAfterSeconds: exercise.restSeconds,
    note: null,
    completedAt: null,
  };
}
