import type { PlannerDays, PlannerMonth, PlannerTemplate } from '@/services/monthlyPlannerApi';
import type { CalendarDayBucket } from './dailyDiaryCalendar';
import { emptyPlannerDay, normalizeTemplateDay, type PlannerDayDraft, validatePlannerDay, validateTemplateDayDetails } from './plannerDraft';

export function hasPlannerContent(day: PlannerDayDraft): boolean {
  return Boolean(day.title.trim() || day.workoutTime || day.exercises.length || day.meals.some(meal => meal.food.trim() || meal.time || meal.kcal));
}

function canonicalDaySignature(day?: PlannerDayDraft): string {
  if (!day || !hasPlannerContent(day)) return '';
  const exercises = (day.exercises ?? [])
    .map(ex => {
      const source = ex.source ?? (ex.id ? 'CATALOG' : 'CUSTOM');
      return {
        id: source === 'CATALOG' ? (ex.id ?? '').trim() : '',
        source,
        name: (ex.name ?? '').trim(),
        time: (ex.time ?? '').trim(),
        sets: (ex.sets ?? '').trim(),
        kind: ex.kind === 'seconds' ? 'seconds' : 'reps',
        count: (ex.count ?? '').trim(),
        load: (ex.load ?? '').trim(),
      };
    })
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

  const meals = (day.meals ?? [])
    .filter(meal => Boolean((meal.food ?? '').trim() || (meal.time ?? '').trim() || (meal.kcal ?? '').trim()))
    .map(meal => ({
      name: (meal.name ?? '').trim(),
      food: (meal.food ?? '').trim(),
      time: (meal.time ?? '').trim(),
      kcal: (meal.kcal ?? '').trim(),
    }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

  return JSON.stringify({
    title: (day.title ?? '').trim(),
    workoutTime: (day.workoutTime ?? '').trim(),
    exercises,
    meals,
  });
}

export function isTemplateAppliedToCurrentMonth(
  template: PlannerTemplate,
  month?: PlannerMonth | null
): boolean {
  if (!month || !month.replacesMonth || month.sourceTemplateId !== template.id) {
    return false;
  }
  const match = /^(\d{4})-(\d{2})$/.exec(month.month);
  if (!match) return false;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  const monthLength = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const maxDay = Math.min(30, monthLength);
  for (let day = 1; day <= maxDay; day += 1) {
    const key = String(day);
    if (canonicalDaySignature(template.days[key]) !== canonicalDaySignature(month.days[key])) {
      return false;
    }
  }
  return true;
}
export function plannerDaysFromDates(days: PlannerDays): PlannerDays {
  return Object.fromEntries(Object.entries(days).filter(([date, day]) => Number(date.slice(-2)) <= 30 && hasPlannerContent(day))
    .map(([date, day]) => [String(Number(date.slice(-2))), day]));
}
export function plannerDaysError(days: PlannerDays): string | null {
  for (const [date, day] of Object.entries(days)) {
    if (!hasPlannerContent(day)) continue;
    const message = validatePlannerDay({ ...day, title: day.title.trim() || 'Kế hoạch ngày' });
    if (message) return `Ngày ${Number(date.slice(-2)) || date}: ${message}`;
  }
  return null;
}
export function plannerTemplateDaysError(days: PlannerDays): string | null {
  for (const [date, day] of Object.entries(days)) {
    if (!hasPlannerContent(day)) continue;
    const message = validateTemplateDayDetails(normalizeTemplateDay(day)).firstMessage;
    if (message) return `Ngày ${Number(date.slice(-2)) || date}: ${message}`;
  }
  return null;
}
export function plannerCalendarBuckets(days: PlannerDays, year: number, month: number): Record<string, CalendarDayBucket> {
  return Object.fromEntries(Object.entries(days).filter(([, day]) => hasPlannerContent(day)).map(([number]) => {
    const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(number).padStart(2, '0')}`;
    return [dateKey, { dateKey, plannedOccurrences: [], actualExecutions: [], hasPlanned: true, hasLoggedWorkout: false }];
  }));
}
export function plannerDayOrEmpty(days: PlannerDays, day: number): PlannerDayDraft { return days[String(day)] ?? emptyPlannerDay(); }

export function extractPlannerDraftSnapshot(
  drafts: Record<string, PlannerDayDraft>,
  actor: string,
  capability: string,
  authEpoch: number,
  capabilityEpoch: number,
  subject: string
): Record<string, PlannerDayDraft> {
  const scope = JSON.stringify([actor, capability, authEpoch, capabilityEpoch, subject]);
  return Object.fromEntries(
    Object.entries(drafts).flatMap(([key, value]) => {
      const parts = JSON.parse(key) as unknown[];
      return JSON.stringify(parts.slice(0, 5)) === scope ? [[String(parts[5]), value]] : [];
    })
  );
}
