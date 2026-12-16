import { parseExactInstant } from '@/localization/instantDisplay';
import moment from 'moment-timezone';
import { DEFAULT_APP_TIMEZONE, isSupportedTimezone } from '@/features/shared/timezoneUtils';
import type { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import type { WorkoutExecutionSummary } from '@/types/workoutExecution';
import type { Measurement } from '@/types/measurement';

export const DIARY_DEFAULT_TIMEZONE = DEFAULT_APP_TIMEZONE;

export function resolveDiaryTimezone(userTimezone?: string | null): string {
  if (userTimezone && isSupportedTimezone(userTimezone)) {
    return userTimezone;
  }
  return DIARY_DEFAULT_TIMEZONE;
}

export function getTodayInTimezone(timezone: string, now: Date = new Date()): string {
  const tz = isSupportedTimezone(timezone) ? timezone : DIARY_DEFAULT_TIMEZONE;
  return moment(now).tz(tz).format('YYYY-MM-DD');
}

export function formatIsoDateShort(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}`;
}

export function formatIsoDateVietnamese(dateKey: string): { title: string; weekday: string } {
  const m = moment.tz(dateKey, 'YYYY-MM-DD', true, DIARY_DEFAULT_TIMEZONE);
  if (!m.isValid()) {
    return { title: dateKey, weekday: '' };
  }
  const weekdays = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const weekday = `${weekdays[m.day()]}, ${m.year()}`;
  const title = `Ngày ${m.date()} tháng ${m.month() + 1}`;
  return { title, weekday };
}

export function getMonthQueryBounds(year: number, monthIndexZeroBased: number, timezone: string) {
  const tz = isSupportedTimezone(timezone) ? timezone : DIARY_DEFAULT_TIMEZONE;
  const start = moment.tz({ year, month: monthIndexZeroBased, day: 1, hour: 0, minute: 0, second: 0 }, tz);
  const end = start.clone().add(1, 'month');
  return {
    fromIso: start.toISOString(),
    untilIso: end.toISOString(),
    fromDate: start.format('YYYY-MM-DD'),
    toDate: end.clone().subtract(1, 'day').format('YYYY-MM-DD'),
  };
}

export function getRecentSevenDayKeys(todayDateKey: string): string[] {
  const base = moment.tz(todayDateKey, 'YYYY-MM-DD', true, DIARY_DEFAULT_TIMEZONE);
  if (!base.isValid()) return [];
  const days: string[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    days.push(base.clone().subtract(i, 'days').format('YYYY-MM-DD'));
  }
  return days;
}

export function toLocalDateKey(instantIso: string | null | undefined, recordTimezone: string | null | undefined, fallbackTimezone: string): string | null {
  if (!instantIso) return null;
  const parsed = moment.parseZone(instantIso);
  if (!parsed.isValid()) return null;
  const tz = recordTimezone && isSupportedTimezone(recordTimezone) ? recordTimezone : fallbackTimezone;
  return parsed.tz(tz).format('YYYY-MM-DD');
}

export function isActivePlannedStatus(status: PlannedWorkoutOccurrence['status']): boolean {
  return status !== 'RESCHEDULED' && status !== 'CANCELLED';
}

export type CalendarDayBucket = {
  dateKey: string;
  plannedOccurrences: PlannedWorkoutOccurrence[];
  actualExecutions: WorkoutExecutionSummary[];
  hasPlanned: boolean;
  hasLoggedWorkout: boolean;
};

export function buildMonthDayBuckets(
  year: number,
  monthIndexZeroBased: number,
  occurrences: readonly PlannedWorkoutOccurrence[],
  executions: readonly WorkoutExecutionSummary[],
  fallbackTimezone: string,
  useViewerDate = false
): Record<string, CalendarDayBucket> {
  const buckets: Record<string, CalendarDayBucket> = {};
  const daysInMonth = new Date(year, monthIndexZeroBased + 1, 0).getDate();

  for (let d = 1; d <= daysInMonth; d += 1) {
    const key = `${year}-${String(monthIndexZeroBased + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    buckets[key] = {
      dateKey: key,
      plannedOccurrences: [],
      actualExecutions: [],
      hasPlanned: false,
      hasLoggedWorkout: false,
    };
  }

  for (const occ of occurrences) {
    if (!isActivePlannedStatus(occ.status)) continue;
    const key = useViewerDate ? toLocalDateKey(occ.plannedStartAt, null, fallbackTimezone) :
      occ.localStart && /^\d{4}-\d{2}-\d{2}/.test(occ.localStart)
        ? occ.localStart.slice(0, 10)
        : toLocalDateKey(occ.plannedStartAt, occ.timezone, fallbackTimezone);
    if (key && buckets[key]) {
      buckets[key].plannedOccurrences.push(occ);
      buckets[key].hasPlanned = true;
    }
  }

  const seenExecutions = new Set<string>();
  for (const exec of executions) {
    if (seenExecutions.has(exec.executionId) || exec.status === 'ABORTED') continue;
    seenExecutions.add(exec.executionId);
    const key = toLocalDateKey(exec.performedStartedAt, null, fallbackTimezone);
    if (key && buckets[key]) {
      buckets[key].actualExecutions.push(exec);
      buckets[key].hasLoggedWorkout = true;
    }
  }

  return buckets;
}

export type WeightSevenDaySummary = {
  latestValue: number | null;
  latestUnitSymbol: string;
  latestObservedDate: string | null;
  deltaValue: number | null;
  points: { dateKey: string; value: number | null }[];
};

export function measurementDay(instant: string, timezone: string) {
  return parseExactInstant(instant) === null ? null : toLocalDateKey(instant, null, timezone);
}

export function measurementTime(instant: string, timezone: string) {
  const ms = parseExactInstant(instant);
  return ms == null ? null : new Intl.DateTimeFormat('vi-VN', {dateStyle:'medium', timeStyle:'short', timeZone:timezone}).format(ms);
}

// PostgreSQL retains microseconds. JS Date alone would break ties by UUID too early.
function compareInstant(left: string, right: string) {
  const tail = (value: string) => (value?.match(/\.(\d+)/)?.[1] ?? '').padEnd(9,'0').slice(3,9);
  return (Date.parse(left) || 0) - (Date.parse(right) || 0) || Number(tail(left)) - Number(tail(right));
}

export function buildWeightSevenDaySummary(
  sevenDays: readonly string[],
  observations: readonly Measurement[],
  timezone: string
): WeightSevenDaySummary {
  // Normalize only known mass units; an unknown unit cannot join this kg series.
  const factors: Record<string, number> = { KG: 1, G: 0.001, B07_GRAM: 0.001, LB: 0.45359237 };
  const validWeightObs = observations
    .filter((m) => parseExactInstant(m.measuredAt) !== null && Number.isFinite(m.numericValue) && factors[m.unitCode?.toUpperCase() ?? ''] !== undefined)
    .map((m) => ({ ...m, numericValue: m.numericValue! * factors[m.unitCode!.toUpperCase()], unitSymbol: 'kg' }))
    .filter((m) => m.metricCode === 'WEIGHT' && m.validationStatus === 'VALID' && !m.supersededById && typeof m.numericValue === 'number')
    .slice()
    .sort((a, b) => compareInstant(a.measuredAt,b.measuredAt)
      || compareInstant(a.createdAt,b.createdAt)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const byDay = new Map<string, Measurement>();
  for (const obs of validWeightObs) {
    const dayKey = measurementDay(obs.measuredAt, timezone);
    if (dayKey && dayKey <= (sevenDays[sevenDays.length - 1] ?? '')) {
      byDay.set(dayKey, obs);
    }
  }

  const points = sevenDays.map((dayKey) => ({
    dateKey: dayKey,
    value: byDay.get(dayKey)?.numericValue ?? null,
  }));

  const dated = validWeightObs.filter((m) => {
    const day = measurementDay(m.measuredAt, timezone);
    return day && day <= (sevenDays[sevenDays.length - 1] ?? '');
  });
  const latest = dated[dated.length - 1] ?? null;
  const inWindow = points.filter((p): p is { dateKey: string; value: number } => p.value !== null);
  const deltaValue = inWindow.length >= 2 ? Number((inWindow[inWindow.length - 1].value - inWindow[0].value).toFixed(2)) : null;

  return {
    latestValue: latest?.numericValue ?? null,
    latestUnitSymbol: latest?.unitSymbol || 'kg',
    latestObservedDate: latest ? measurementDay(latest.measuredAt, timezone) : null,
    deltaValue,
    points,
  };
}
