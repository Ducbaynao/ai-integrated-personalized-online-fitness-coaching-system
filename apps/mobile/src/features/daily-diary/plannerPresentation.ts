import type { PlannerTemplate } from '@/services/monthlyPlannerApi';
import { addDaysIso, enumerateIsoRange } from '../chatbot/planRangeDateUtils';

export function plannerDisplayName(plan: PlannerTemplate): string {
  const name = plan.name.trim();
  if (name && name.length <= 64 && !/[\r\n]/.test(name) && !/^(dưới đây|đây là|tôi (đã|sẽ)|mình (đã|sẽ)|theo yêu cầu|đã chuẩn bị)/i.test(name)) return name;
  const days = plan.startDate && plan.endExclusive ? enumerateIsoRange(plan.startDate, plan.endExclusive).length : 30;
  const values = Object.values(plan.days);
  const meals = plan.librarySource === 'NUTRITION' || values.some(d => d.meals.some(meal => meal.food || meal.time || meal.kcal) || d.nutritionDay?.meals.length);
  const exercises = values.some(d => d.exercises.length);
  return `${meals && !exercises ? 'Thực đơn' : exercises && !meals ? 'Lịch tập' : 'Giáo án'} ${days} ngày`;
}

export function applyRangeAt(plan: PlannerTemplate, start: string, keepRemaining = false): PlannerTemplate | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  const instant = new Date(`${start}T00:00:00Z`);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== start) return null;
  const dated = plan.templateKind === 'DATED_RANGE';
  if (dated && (!plan.startDate || !plan.endExclusive)) return null;
  const dates = dated ? enumerateIsoRange(plan.startDate!, plan.endExclusive!) : [];
  if (keepRemaining) {
    if (!dated || !dates.includes(start)) return null;
    const days = Object.fromEntries(Object.entries(plan.days).filter(([date]) => date >= start && dates.includes(date)));
    return Object.keys(days).length ? { ...plan, startDate: start, days } : null;
  }
  const span = dated ? dates.length : 30;
  const endExclusive = addDaysIso(start, span);
  if (span < 1 || span > 90 || start < '2000-01-01' || !endExclusive || endExclusive > '2101-01-01') return null;
  const days: PlannerTemplate['days'] = {};
  for (const [key, day] of Object.entries(plan.days)) {
    const offset = dated ? dates.indexOf(key) : Number(key) - 1;
    if (!Number.isInteger(offset) || offset < 0 || offset >= span) return null;
    const date = addDaysIso(start, offset);
    if (!date || days[date]) return null;
    days[date] = day;
  }
  return { ...plan, templateKind: 'DATED_RANGE', days, startDate: start, endExclusive };
}

export function applyContentScope(plan: PlannerTemplate): string {
  const days = Object.values(plan.days);
  const meals = plan.librarySource === 'NUTRITION' || days.some(d => d.meals.some(meal => meal.food || meal.time || meal.kcal) || d.nutritionDay?.meals.length);
  const workouts = days.some(d => d.exercises.length || d.workoutTime) || (!meals && days.some(d => d.title.trim()));
  return meals && !workouts ? 'bữa ăn' : workouts && !meals ? 'lịch tập' : 'lịch tập và bữa ăn';
}
