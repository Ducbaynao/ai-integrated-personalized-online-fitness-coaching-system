import { infiniteQueryOptions, queryOptions, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  WORKOUT_EXECUTION_PAGE_SIZE,
  workoutExecutionApi,
} from '@/services/workoutExecutionApi';

export interface TrainerHistoryScope {
  actor: string;
  student: string;
  studentName?: string;
  relationship: string;
  period: string;
  grant: string | null;
  version: number | null;
  from: string;
  until: string | null;
  authEpoch: number;
  capabilityEpoch: number;
}

export const workoutExecutionQueryKeys = {
  all: ['workout-executions'] as const,
  trainer: (scope: TrainerHistoryScope) => [...workoutExecutionQueryKeys.all, 'trainer', scope] as const,
  student: (studentId: string) => [...workoutExecutionQueryKeys.all, 'student', studentId] as const,
  current: (studentId: string) => [...workoutExecutionQueryKeys.student(studentId), 'current'] as const,
  history: (studentId: string) => [...workoutExecutionQueryKeys.student(studentId), 'history'] as const,
  detail: (studentId: string, executionId: string) =>
    [...workoutExecutionQueryKeys.student(studentId), 'detail', executionId] as const,
};

export const currentWorkoutExecutionOptions = (studentId: string, enabled = true) =>
  queryOptions({
    queryKey: workoutExecutionQueryKeys.current(studentId),
    queryFn: () => workoutExecutionApi.current(),
    enabled: Boolean(studentId) && enabled,
    staleTime: 5_000,
  });

export const workoutExecutionHistoryOptions = (studentId: string, enabled = true, scope?: TrainerHistoryScope) =>
  infiniteQueryOptions({
    queryKey: scope ? [...workoutExecutionQueryKeys.trainer(scope), 'history'] : workoutExecutionQueryKeys.history(studentId),
    queryFn: async context => {
      if (!scope) return workoutExecutionApi.history(context.pageParam, WORKOUT_EXECUTION_PAGE_SIZE);
      const page = await workoutExecutionApi.history(context.pageParam, WORKOUT_EXECUTION_PAGE_SIZE, scope.student, context.signal);
      if (page.items.some(row => row.studentId !== scope.student)) throw new Error('Không thể xác minh buổi tập.');
      return page;
    },
    initialPageParam: 0,
    getNextPageParam: (page) =>
      page.page + 1 < page.totalPages ? page.page + 1 : undefined,
    enabled: Boolean(studentId) && enabled,
    staleTime: 10_000,
    ...(scope ? { gcTime: 0, retry: false, staleTime: 0 } : {}),
  });

export const workoutExecutionDetailOptions = (
  studentId: string,
  executionId: string,
  enabled = true,
  scope?: TrainerHistoryScope
) =>
  queryOptions({
    queryKey: scope ? [...workoutExecutionQueryKeys.trainer(scope), 'detail', executionId] : workoutExecutionQueryKeys.detail(studentId, executionId),
    queryFn: async context => {
      if (!scope) return workoutExecutionApi.detail(executionId);
      const detail = await workoutExecutionApi.detail(executionId, context.signal);
      if (detail.execution.studentId !== scope.student || detail.execution.executionId !== executionId) {
        throw new Error('Không thể xác minh buổi tập.');
      }
      return detail;
    },
    ...(scope ? { gcTime: 0, retry: false, refetchOnMount: 'always' as const } : {}),
    enabled: Boolean(studentId && executionId) && enabled,
    staleTime: 5_000,
  });

export const useCurrentWorkoutExecution = (studentId: string, enabled = true) =>
  useQuery(currentWorkoutExecutionOptions(studentId, enabled));
export const useWorkoutExecutionHistory = (studentId: string, enabled = true, scope?: TrainerHistoryScope) =>
  useInfiniteQuery(workoutExecutionHistoryOptions(studentId, enabled, scope));
export const useWorkoutExecutionDetail = (
  studentId: string,
  executionId: string,
  enabled = true,
  scope?: TrainerHistoryScope
) => useQuery(workoutExecutionDetailOptions(studentId, executionId, enabled, scope));
