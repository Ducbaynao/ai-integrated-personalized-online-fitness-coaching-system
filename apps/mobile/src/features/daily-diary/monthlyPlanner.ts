import type { ActivePlannerSelection, PlannerDays, PlannerMonth, PlannerTemplate } from '@/services/monthlyPlannerApi';
import type { CalendarDayBucket } from './dailyDiaryCalendar';
import { emptyPlannerDay, normalizeTemplateDay, type PlannerDayDraft, validatePlannerDay, validateTemplateDayDetails } from './plannerDraft';
import {
  daysInMonth,
  enumerateIsoRange,
  formatDisplayDateVi,
  groupIsoDatesByMonth,
  inclusiveEndFromExclusive,
} from '../chatbot/planRangeDateUtils';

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
        catalogVariationId: source === 'CATALOG' ? (ex.catalogVariationId ?? null) : null,
        variantLabel: ex.variantLabel ?? null,
        name: (ex.name ?? '').trim(),
        time: (ex.time ?? '').trim(),
        sets: (ex.sets ?? '').trim(),
        kind: ex.kind === 'seconds' ? 'seconds' : 'reps',
        count: (ex.count ?? '').trim(),
        load: (ex.load ?? '').trim(),
        loadUnit: ex.loadUnit ?? null,
        loadGuidance: ex.loadGuidance ?? null,
        restSeconds: ex.restSeconds ?? null,
        notes: ex.notes ?? null,
      };
    })
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

  const meals = (day.meals ?? [])
    .filter(meal => Boolean((meal.food ?? '').trim() || (meal.time ?? '').trim() || (meal.kcal ?? '').trim()))
    .map(meal => ({
      name: (meal.name ?? '').trim(),
      food: (meal.food ?? '').trim(),
      items: day.nutritionDay?.meals.find(source => source.mealId === meal.itemId)?.items.map(item =>
        [item.itemId, item.quantity, item.basis, item.portionLabel]),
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

export type TemplateSelectionMatch = {
  isSelected: boolean;
  inSync: boolean;
  statusNote: string | null;
};

export function resolveTemplateSelectionState(
  template: PlannerTemplate,
  activeSelection?: ActivePlannerSelection | null,
): TemplateSelectionMatch {
  if (!activeSelection || !activeSelection.active || activeSelection.templateId !== template.id) {
    return { isSelected: false, inSync: false, statusNote: null };
  }
  const templateDrifted =
    activeSelection.templateModifiedAfterApply ||
    (activeSelection.currentTemplateVersion !== null && activeSelection.currentTemplateVersion !== activeSelection.templateVersion) ||
    template.version !== activeSelection.templateVersion;
  const calendarDrifted = activeSelection.calendarModifiedAfterApply;
  const inSync = !templateDrifted && !calendarDrifted && activeSelection.syncStatus === 'IN_SYNC';

  if (templateDrifted && calendarDrifted) {
    return {
      isSelected: true,
      inSync: false,
      statusNote: `Đang sử dụng bản v${activeSelection.templateVersion}; kho đã cập nhật v${activeSelection.currentTemplateVersion ?? template.version} và lịch đã chỉnh sửa thủ công.`,
    };
  }
  if (templateDrifted) {
    return {
      isSelected: true,
      inSync: false,
      statusNote: `Đang sử dụng bản v${activeSelection.templateVersion}; kho đã có bản v${activeSelection.currentTemplateVersion ?? template.version} chưa áp dụng lên lịch.`,
    };
  }
  if (calendarDrifted) {
    return {
      isSelected: true,
      inSync: false,
      statusNote: `Đang sử dụng bản v${activeSelection.templateVersion}; lịch trong phạm vi đã được chỉnh sửa thủ công.`,
    };
  }
  if (!inSync) {
    return {
      isSelected: true,
      inSync: false,
      statusNote: `Đang sử dụng bản v${activeSelection.templateVersion}; lịch hiện tại chưa đồng bộ hoàn toàn.`,
    };
  }
  return { isSelected: true, inSync: true, statusNote: null };
}

export type DatedApplyScopePreview = {
  canApply: boolean;
  hasPastDays: boolean;
  isExpired: boolean;
  scopeMode: 'FULL_RANGE' | 'FROM_TODAY';
  effectiveStartDate: string | null;
  endExclusive: string | null;
  inclusiveEndDate: string | null;
  effectiveDaysCount: number;
  preservedPastStartDate: string | null;
  preservedPastEndDate: string | null;
  affectedMonths: string[];
  blockedReason: string | null;
};

export function resolveDatedApplyScopePreview(
  template: PlannerTemplate,
  currentMonth: string,
  todayIso: string,
): DatedApplyScopePreview {
  if (template.templateKind !== 'DATED_RANGE' || !template.startDate || !template.endExclusive) {
    return {
      canApply: true,
      hasPastDays: false,
      isExpired: false,
      scopeMode: 'FULL_RANGE',
      effectiveStartDate: null,
      endExclusive: null,
      inclusiveEndDate: null,
      effectiveDaysCount: 0,
      preservedPastStartDate: null,
      preservedPastEndDate: null,
      affectedMonths: [currentMonth],
      blockedReason: null,
    };
  }
  const { startDate, endExclusive } = template;
  if (endExclusive <= todayIso) {
    return {
      canApply: false,
      hasPastDays: true,
      isExpired: true,
      scopeMode: 'FROM_TODAY',
      effectiveStartDate: null,
      endExclusive,
      inclusiveEndDate: inclusiveEndFromExclusive(endExclusive),
      effectiveDaysCount: 0,
      preservedPastStartDate: startDate,
      preservedPastEndDate: inclusiveEndFromExclusive(endExclusive),
      affectedMonths: [],
      blockedReason: `Giáo án này đã kết thúc trước hôm nay (${formatDisplayDateVi(todayIso)}).`,
    };
  }
  const hasPastDays = startDate < todayIso;
  const effectiveStartDate = hasPastDays ? todayIso : startDate;
  const dates = enumerateIsoRange(effectiveStartDate, endExclusive);
  const groups = groupIsoDatesByMonth(dates);
  return {
    canApply: dates.length > 0,
    hasPastDays,
    isExpired: false,
    scopeMode: hasPastDays ? 'FROM_TODAY' : 'FULL_RANGE',
    effectiveStartDate,
    endExclusive,
    inclusiveEndDate: inclusiveEndFromExclusive(endExclusive),
    effectiveDaysCount: dates.length,
    preservedPastStartDate: hasPastDays ? startDate : null,
    preservedPastEndDate: hasPastDays ? inclusiveEndFromExclusive(todayIso) : null,
    affectedMonths: groups.map(group => group.month),
    blockedReason: dates.length > 0 ? null : `Giáo án không còn ngày hợp lệ từ hôm nay (${formatDisplayDateVi(todayIso)}) trở đi.`,
  };
}

export function affectedMonthsForTemplate(template: PlannerTemplate, currentMonth: string, todayIso?: string): string[] {
  if (template.templateKind === 'DATED_RANGE' && template.startDate && template.endExclusive) {
    if (todayIso) {
      return resolveDatedApplyScopePreview(template, currentMonth, todayIso).affectedMonths;
    }
    const groups = groupIsoDatesByMonth(enumerateIsoRange(template.startDate, template.endExclusive));
    return groups.map(group => group.month);
  }
  return [currentMonth];
}

export function formatTemplateApplyScope(template: PlannerTemplate, currentMonth: string, todayIso?: string): string {
  if (template.templateKind === 'DATED_RANGE' && template.startDate && template.endExclusive) {
    const preview = todayIso ? resolveDatedApplyScopePreview(template, currentMonth, todayIso) : null;
    const effectiveStart = preview?.effectiveStartDate ?? template.startDate;
    const dates = enumerateIsoRange(effectiveStart, template.endExclusive);
    const inclusiveEnd = inclusiveEndFromExclusive(template.endExclusive) ?? template.endExclusive;
    const tzPart = template.timezone ? ` · ${template.timezone}` : '';
    return `Từ ${formatDisplayDateVi(effectiveStart)} đến ${formatDisplayDateVi(inclusiveEnd)} (${dates.length} ngày${tzPart})`;
  }
  const match = /^(\d{4})-(\d{2})$/.exec(currentMonth);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const maxDay = Math.min(30, daysInMonth(year, month));
    return `Ngày 1–${maxDay} của tháng ${String(month).padStart(2, '0')}/${year} (giữ nguyên ngày 31 nếu có)`;
  }
  return `Tháng ${currentMonth}`;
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
function formatPlannerErrorKey(key: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (m) return `Ngày ${m[3]}/${m[2]}/${m[1]}`;
  return `Ngày ${Number(key.slice(-2)) || key}`;
}

export function plannerTemplateDaysError(days: PlannerDays, allowUntimedMeals = false): string | null {
  for (const [date, day] of Object.entries(days)) {
    if (!hasPlannerContent(day)) continue;
    const message = validateTemplateDayDetails(normalizeTemplateDay(day), allowUntimedMeals).firstMessage;
    if (message) return `${formatPlannerErrorKey(date)}: ${message}`;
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


export function plannerReplacesWorkouts(month: PlannerMonth, day: number): boolean {
  if (month.replacedWorkoutDays != null) return month.replacedWorkoutDays.includes(String(day));
  return Boolean(month.replacedDays?.includes(String(day)) || (month.replacesMonth && day <= 30));
}
