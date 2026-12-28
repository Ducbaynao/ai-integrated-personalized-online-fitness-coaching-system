import moment from 'moment-timezone';
import { workoutScheduleApi } from '@/services/workoutScheduleApi';

export async function previewSchedule(start: string, end: string, timezone: string,
  scope: { authEpoch: number; capabilityEpoch: number; shouldContinue: () => boolean }) {
  const scheduled = new Set<string>();
  const retained = new Set<string>();
  let cursor = moment.tz(start, 'YYYY-MM-DD', true, timezone);
  const until = moment.tz(end, 'YYYY-MM-DD', true, timezone);
  while (cursor.isBefore(until) && scope.shouldContinue()) {
    const next = moment.min(cursor.clone().add(28, 'days'), until);
    for (let page = 0; scope.shouldContinue(); page++) {
      const result = await workoutScheduleApi.list(cursor.toISOString(), next.toISOString(), page, 100, scope);
      for (const row of result.items) {
        const date = moment(row.plannedStartAt).tz(timezone).format('YYYY-MM-DD');
        if (date < start || date >= end) continue;
        if (row.status === 'SCHEDULED') scheduled.add(date);
        if (row.status === 'COMPLETED' || row.status === 'ATTEMPTED') retained.add(date);
      }
      if (page + 1 >= result.totalPages || !result.items.length) break;
    }
    cursor = next;
  }
  return { scheduled: [...scheduled], retained: [...retained].sort() };
}
