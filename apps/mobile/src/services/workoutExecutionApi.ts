import { request } from '@/services/apiClient';
import {
  FinishWorkoutExecutionInput,
  LogUnplannedWorkoutInput,
  QuickCompleteWorkoutInput,
  SubstituteWorkoutExerciseInput,
  UpsertWorkoutSetInput,
  WorkoutBaselinePreview,
  WorkoutExecutionDetail,
  WorkoutExecutionPage,
} from '@/types/workoutExecution';
import type { SkipPlannedWorkoutResponse } from '@/types/workoutSchedule';

export const WORKOUT_EXECUTION_PAGE_SIZE = 20;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeWorkoutExecutionId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return UUID_PATTERN.test(normalized) ? normalized : null;
}

const pageQuery = (page: number, size: number) => `page=${page}&size=${size}`;

export const workoutExecutionApi = {
  start(occurrenceId: string, expectedOccurrenceVersion: number, commandKey: string) {
    return request<WorkoutExecutionDetail>(`/planned-workouts/${occurrenceId}/executions`, {
      method: 'POST', body: { expectedOccurrenceVersion, commandKey },
    });
  },
  skip(occurrenceId: string, expectedOccurrenceVersion: number, commandKey: string, shouldContinue?: () => boolean) {
    return request<SkipPlannedWorkoutResponse>(`/planned-workouts/${occurrenceId}/skip`, {
      method: 'POST', body: { expectedOccurrenceVersion, commandKey }, ...(shouldContinue ? { shouldContinue } : {}),
    });
  },
  current() {
    return request<WorkoutExecutionDetail>('/workout-executions/current', { method: 'GET' });
  },
  history(page = 0, size = WORKOUT_EXECUTION_PAGE_SIZE, studentId?: string, signal?: AbortSignal) {
    if (studentId !== undefined && !normalizeWorkoutExecutionId(studentId)) throw new Error('Học viên không hợp lệ.');
    const subject = studentId === undefined ? '' : '&studentId=' + encodeURIComponent(studentId.trim());
    return request<WorkoutExecutionPage>(`/workout-executions?${pageQuery(page, size)}${subject}`, {
      method: 'GET', ...(signal ? { signal } : {}),
    });
  },
  detail(executionId: string, signal?: AbortSignal) {
    return request<WorkoutExecutionDetail>(`/workout-executions/${executionId}`, { method: 'GET', ...(signal ? { signal } : {}) });
  },
  upsertSet(
    executionId: string,
    clientSetId: string,
    expectedVersion: number,
    input: UpsertWorkoutSetInput
  ) {
    return request<WorkoutExecutionDetail>(
      `/workout-executions/${executionId}/sets/${clientSetId}`,
      { method: 'PUT', body: { expectedVersion, ...input } }
    );
  },
  substitute(
    executionId: string,
    exerciseExecutionId: string,
    expectedVersion: number,
    input: SubstituteWorkoutExerciseInput
  ) {
    return request<WorkoutExecutionDetail>(
      `/workout-executions/${executionId}/exercises/${exerciseExecutionId}`,
      { method: 'PUT', body: { expectedVersion, ...input } }
    );
  },
  complete(
    executionId: string,
    expectedVersion: number,
    input: FinishWorkoutExecutionInput,
    commandKey: string
  ) {
    return request<WorkoutExecutionDetail>(`/workout-executions/${executionId}/complete`, {
      method: 'POST',
      body: { expectedVersion, commandKey, ...input },
    });
  },
  abort(
    executionId: string,
    expectedVersion: number,
    input: FinishWorkoutExecutionInput,
    commandKey: string
  ) {
    return request<WorkoutExecutionDetail>(`/workout-executions/${executionId}/abort`, {
      method: 'POST',
      body: { expectedVersion, commandKey, ...input },
    });
  },
  baselinePreview(occurrenceId: string) {
    return request<WorkoutBaselinePreview>(
      `/planned-workouts/${encodeURIComponent(occurrenceId)}/baseline-preview`,
      { method: 'GET' }
    );
  },
  logUnplanned(input: LogUnplannedWorkoutInput, shouldContinue?: () => boolean) {
    return request<WorkoutExecutionDetail>('/workout-executions/unplanned', {
      method: 'POST',
      body: input,
      ...(shouldContinue ? { shouldContinue } : {}),
    });
  },
  quickComplete(occurrenceId: string, input: QuickCompleteWorkoutInput, shouldContinue?: () => boolean) {
    return request<WorkoutExecutionDetail>(
      `/planned-workouts/${encodeURIComponent(occurrenceId)}/quick-complete`,
      {
        method: 'POST',
        body: input,
        ...(shouldContinue ? { shouldContinue } : {}),
      }
    );
  },
};
