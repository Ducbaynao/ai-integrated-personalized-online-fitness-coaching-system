import { useQuery } from '@tanstack/react-query';
import { measurementApi } from '@/services/measurementApi';
import {getAuthSessionBinding} from '@/services/apiClient';
import {queryReadScope} from '@/features/shared/queryReadScope';
import {plannerSchedule} from './plannerAvailability';
import {
  buildWeightSevenDaySummary,
  getMonthQueryBounds,
  getRecentSevenDayKeys,
} from './dailyDiaryCalendar';

export const dailyDiaryQueryKeys = {
  all: ['daily-diary'] as const,
  monthSchedule: (studentId: string, year: number, monthIndex: number, timezone: string) =>
    [...dailyDiaryQueryKeys.all, 'month-schedule', studentId, year, monthIndex, timezone] as const,
  weightSevenDay: (studentId: string, todayKey: string, timezone: string) =>
    [...dailyDiaryQueryKeys.all, 'weight-7d', studentId, todayKey, timezone] as const,
};

export function useDiaryMonthSchedule(
  studentId: string,
  year: number,
  monthIndex: number,
  timezone: string,
  enabled: boolean
) {
  const binding=getAuthSessionBinding();
  const bounds = getMonthQueryBounds(year, monthIndex, timezone);
  return useQuery({
    queryKey: dailyDiaryQueryKeys.monthSchedule(studentId, year, monthIndex, timezone),
    queryFn: ({signal}) => plannerSchedule(bounds.fromIso, bounds.untilIso, studentId, undefined, queryReadScope(binding,signal)),
    enabled: Boolean(studentId) && enabled,
    staleTime: 15_000,
  });
}

export function useSevenDayWeight(
  studentId: string,
  todayKey: string,
  timezone: string,
  enabled: boolean,
  through = todayKey
) {
  return useQuery({
    queryKey: [...dailyDiaryQueryKeys.weightSevenDay(studentId, todayKey, timezone),through],
    queryFn: async () => {
      const sevenDays = getRecentSevenDayKeys(todayKey);
      const observations = [];
      // Descending lifetime query: collect the full window, plus the latest valid reading
      // even when it predates the chart. No arbitrary page cap or one-year default.
      for (let pageIndex = 0; ; pageIndex += 1) {
        const page = await measurementApi.getMeasurements({
          metricCode: 'WEIGHT', fromDate: '0001-01-01', toDate: through<todayKey ? through : todayKey,
          timezone, page: pageIndex, size: 100, sort: 'desc',
        });
        observations.push(...page.content);
        const summary = buildWeightSevenDaySummary(sevenDays, observations, timezone);
        const oldest = page.content[page.content.length - 1];
        const beforeWindow = oldest && new Date(oldest.measuredAt).getTime()
          < new Date(sevenDays[0] + 'T00:00:00Z').getTime() - 14 * 3600_000;
        if (!page.hasMore || page.content.length === 0 || (beforeWindow && summary.latestValue !== null)) return summary;
      }
    },
    enabled: Boolean(studentId) && enabled,
    staleTime: 30_000,
  });
}
