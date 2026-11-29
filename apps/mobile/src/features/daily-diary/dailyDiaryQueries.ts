import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { measurementApi } from '@/services/measurementApi';
import { progressDashboardApi } from '@/services/progressDashboardApi';
import { workoutExecutionApi } from '@/services/workoutExecutionApi';
import { workoutScheduleApi } from '@/services/workoutScheduleApi';
import { workoutScheduleQueryKeys } from '@/features/workout-schedule/workoutScheduleQueries';
import { workoutExecutionQueryKeys } from '@/features/workout-execution/workoutExecutionQueries';
import { nutritionApi, type NutritionDay } from '@/features/nutrition/nutritionApi';
import { ApiError } from '@/types/auth';
import type { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import type {
  LogUnplannedWorkoutInput,
  QuickCompleteWorkoutInput,
  WorkoutExecutionSummary,
} from '@/types/workoutExecution';
import {
  buildWeightSevenDaySummary,
  getMonthQueryBounds,
  getRecentSevenDayKeys,
  toLocalDateKey,
} from './dailyDiaryCalendar';

export const dailyDiaryQueryKeys = {
  all: ['daily-diary'] as const,
  monthSchedule: (studentId: string, year: number, monthIndex: number, timezone: string) =>
    [...dailyDiaryQueryKeys.all, 'month-schedule', studentId, year, monthIndex, timezone] as const,
  monthExecutions: (studentId: string) =>
    [...dailyDiaryQueryKeys.all, 'month-executions', studentId] as const,
  weightSevenDay: (studentId: string, todayKey: string, timezone: string) =>
    [...dailyDiaryQueryKeys.all, 'weight-7d', studentId, todayKey, timezone] as const,
  energySevenDay: (studentId: string, todayKey: string, timezone: string) =>
    [...dailyDiaryQueryKeys.all, 'energy-7d', studentId, todayKey, timezone] as const,
  dayNutrition: (studentId: string, dateKey: string, timezone: string) =>
    [...dailyDiaryQueryKeys.all, 'day-nutrition', studentId, dateKey, timezone] as const,
  occurrenceBaselinePreview: (studentId: string, occurrenceId: string) =>
    [...dailyDiaryQueryKeys.all, 'occurrence-baseline-preview', studentId, occurrenceId] as const,
};

async function fetchAllMonthOccurrences(fromIso: string, untilIso: string): Promise<PlannedWorkoutOccurrence[]> {
  const collected: PlannedWorkoutOccurrence[] = [];
  let page = 0;
  const maxPages = 10;
  while (page < maxPages) {
    const res = await workoutScheduleApi.list(fromIso, untilIso, page, 100);
    collected.push(...res.items);
    if (page + 1 >= res.totalPages || res.items.length === 0) break;
    page += 1;
  }
  return collected;
}

async function fetchRecentExecutions(): Promise<WorkoutExecutionSummary[]> {
  const collected: WorkoutExecutionSummary[] = [];
  let page = 0;
  const maxPages = 5;
  while (page < maxPages) {
    const res = await workoutExecutionApi.history(page, 50);
    collected.push(...res.items);
    if (page + 1 >= res.totalPages || res.items.length === 0) break;
    page += 1;
  }
  return collected;
}

export type DayEnergyPoint = {
  dateKey: string;
  intakeKcal: number | null;
  intakePartial: boolean;
  intakeCompleteness: NutritionDay['completeness'] | 'TIMEZONE_CONFLICT';
  exerciseKcal: number | null;
};

export type SevenDayEnergySummary = {
  todayIntakeKcal: number | null;
  todayIntakePartial: boolean;
  todayIntakeState: DayEnergyPoint['intakeCompleteness'];
  todayExerciseKcal: number | null;
  days: DayEnergyPoint[];
};

export type DayNutritionResult =
  | { status: 'OK'; day: NutritionDay }
  | { status: 'TIMEZONE_CONFLICT' };

export function useDiaryMonthSchedule(
  studentId: string,
  year: number,
  monthIndex: number,
  timezone: string,
  enabled: boolean
) {
  const bounds = getMonthQueryBounds(year, monthIndex, timezone);
  return useQuery({
    queryKey: dailyDiaryQueryKeys.monthSchedule(studentId, year, monthIndex, timezone),
    queryFn: () => fetchAllMonthOccurrences(bounds.fromIso, bounds.untilIso),
    enabled: Boolean(studentId) && enabled,
    staleTime: 15_000,
  });
}

export function useDiaryExecutions(studentId: string, enabled: boolean) {
  return useQuery({
    queryKey: dailyDiaryQueryKeys.monthExecutions(studentId),
    queryFn: () => fetchRecentExecutions(),
    enabled: Boolean(studentId) && enabled,
    staleTime: 15_000,
  });
}

export function useSevenDayWeight(
  studentId: string,
  todayKey: string,
  timezone: string,
  enabled: boolean
) {
  return useQuery({
    queryKey: dailyDiaryQueryKeys.weightSevenDay(studentId, todayKey, timezone),
    queryFn: async () => {
      const page = await measurementApi.getMeasurements({
        metricCode: 'WEIGHT',
        size: 30,
        sort: 'desc',
      });
      const sevenDays = getRecentSevenDayKeys(todayKey);
      return buildWeightSevenDaySummary(sevenDays, page.content, timezone);
    },
    enabled: Boolean(studentId) && enabled,
    staleTime: 30_000,
  });
}

export function useSevenDayEnergy(
  studentId: string,
  todayKey: string,
  timezone: string,
  enabled: boolean
) {
  return useQuery({
    queryKey: dailyDiaryQueryKeys.energySevenDay(studentId, todayKey, timezone),
    queryFn: async (): Promise<SevenDayEnergySummary> => {
      const sevenDays = getRecentSevenDayKeys(todayKey);
      const fromDate = sevenDays[0] ?? todayKey;
      const toDate = sevenDays[sevenDays.length - 1] ?? todayKey;

      const [nutritionResults, progressSummary] = await Promise.all([
        Promise.all(
          sevenDays.map(async (dayKey) => {
            try {
              const day = await nutritionApi.day(dayKey, timezone);
              return { dateKey: dayKey, status: 'OK' as const, day };
            } catch (error) {
              if (error instanceof ApiError && error.status === 409) {
                return { dateKey: dayKey, status: 'TIMEZONE_CONFLICT' as const, day: null };
              }
              throw error;
            }
          })
        ),
        progressDashboardApi.getSummary({
          scope: 'LIFETIME',
          fromDate,
          toDate,
        }).catch(() => null),
      ]);

      const exerciseKcalByDay = new Map<string, number>();
      const actualSessions = progressSummary?.workout?.actualSessions ?? [];
      for (const session of actualSessions) {
        if (typeof session.caloriesBurnedEstimate === 'number' && session.caloriesBurnedEstimate >= 0) {
          const dayKey =
            session.performedLocalDate ??
            toLocalDateKey(session.performedStartAt, null, timezone);
          if (dayKey) {
            exerciseKcalByDay.set(dayKey, (exerciseKcalByDay.get(dayKey) ?? 0) + session.caloriesBurnedEstimate);
          }
        }
      }

      const days: DayEnergyPoint[] = nutritionResults.map((entry) => {
        const exerciseKcal = exerciseKcalByDay.get(entry.dateKey) ?? null;
        if (entry.status === 'TIMEZONE_CONFLICT' || !entry.day) {
          return {
            dateKey: entry.dateKey,
            intakeKcal: null,
            intakePartial: false,
            intakeCompleteness: 'TIMEZONE_CONFLICT',
            exerciseKcal,
          };
        }
        const energy = entry.day.nutrients.find((n) => n.code === 'B07_ENERGY_KCAL');
        const exact = energy?.total ?? null;
        const subtotal = energy?.knownSubtotal ?? null;
        const intakeKcal = exact !== null ? exact : subtotal;
        const intakePartial = exact === null && subtotal !== null;
        return {
          dateKey: entry.dateKey,
          intakeKcal,
          intakePartial,
          intakeCompleteness: entry.day.completeness,
          exerciseKcal,
        };
      });

      const todayPoint = days[days.length - 1];
      return {
        todayIntakeKcal: todayPoint?.intakeKcal ?? null,
        todayIntakePartial: todayPoint?.intakePartial ?? false,
        todayIntakeState: todayPoint?.intakeCompleteness ?? 'NOT_LOGGED',
        todayExerciseKcal: todayPoint?.exerciseKcal ?? null,
        days,
      };
    },
    enabled: Boolean(studentId) && enabled,
    staleTime: 20_000,
  });
}

export function useDayNutrition(
  studentId: string,
  dateKey: string,
  timezone: string,
  enabled: boolean
) {
  return useQuery({
    queryKey: dailyDiaryQueryKeys.dayNutrition(studentId, dateKey, timezone),
    queryFn: async (): Promise<DayNutritionResult> => {
      try {
        const day = await nutritionApi.day(dateKey, timezone);
        return { status: 'OK', day };
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          return { status: 'TIMEZONE_CONFLICT' };
        }
        throw error;
      }
    },
    enabled: Boolean(studentId && dateKey) && enabled,
    staleTime: 10_000,
  });
}

export function useOccurrenceBaselinePreview(
  studentId: string,
  occurrenceId: string | null,
  enabled: boolean
) {
  return useQuery({
    queryKey: dailyDiaryQueryKeys.occurrenceBaselinePreview(studentId, occurrenceId ?? ''),
    queryFn: () => workoutExecutionApi.baselinePreview(occurrenceId ?? ''),
    enabled: Boolean(studentId && occurrenceId) && enabled,
    staleTime: 10_000,
  });
}

function invalidateWorkoutDiaryQueries(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: dailyDiaryQueryKeys.all }),
    queryClient.invalidateQueries({ queryKey: workoutScheduleQueryKeys.all }),
    queryClient.invalidateQueries({ queryKey: workoutExecutionQueryKeys.all }),
    queryClient.invalidateQueries({ queryKey: ['progress-dashboard'] }),
  ]);
}

export function useLogUnplannedWorkoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LogUnplannedWorkoutInput) => workoutExecutionApi.logUnplanned(input),
    onSuccess: () => void invalidateWorkoutDiaryQueries(queryClient),
  });
}

export function useQuickCompleteWorkoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      occurrenceId,
      input,
    }: {
      occurrenceId: string;
      input: QuickCompleteWorkoutInput;
    }) => workoutExecutionApi.quickComplete(occurrenceId, input),
    onSuccess: () => void invalidateWorkoutDiaryQueries(queryClient),
  });
}

export function useSkipOccurrenceMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      occurrenceId,
      expectedOccurrenceVersion,
      commandKey,
    }: {
      occurrenceId: string;
      expectedOccurrenceVersion: number;
      commandKey: string;
    }) => workoutExecutionApi.skip(occurrenceId, expectedOccurrenceVersion, commandKey),
    onSuccess: () => void invalidateWorkoutDiaryQueries(queryClient),
  });
}
