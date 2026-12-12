import type { PlannerTemplate } from '@/services/monthlyPlannerApi';
import { enumerateIsoRange } from '../chatbot/planRangeDateUtils';

export function plannerDisplayName(plan: PlannerTemplate): string {
  const name = plan.name.trim();
  if (name && name.length <= 64 && !/[\r\n]/.test(name) && !/^(dưới đây|đây là|tôi (đã|sẽ)|mình (đã|sẽ)|theo yêu cầu|đã chuẩn bị)/i.test(name)) return name;
  const days = plan.startDate && plan.endExclusive ? enumerateIsoRange(plan.startDate, plan.endExclusive).length : 30;
  const values = Object.values(plan.days);
  const meals = plan.librarySource === 'NUTRITION' || values.some(d => d.meals.some(meal => meal.food || meal.time || meal.kcal) || d.nutritionDay?.meals.length);
  const exercises = values.some(d => d.exercises.length);
  return `${meals && !exercises ? 'Thực đơn' : exercises && !meals ? 'Lịch tập' : 'Giáo án'} ${days} ngày`;
}

export function applyRangeAt(plan: PlannerTemplate, start: string): PlannerTemplate | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  const instant = new Date(`${start}T00:00:00Z`);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== start) return null;
  const span = plan.startDate && plan.endExclusive ? enumerateIsoRange(plan.startDate, plan.endExclusive).length : 30;
  if (span < 1 || span > 365) return null;
  return { ...plan, templateKind: 'DATED_RANGE', startDate: start,
    endExclusive: new Date(instant.getTime() + span * 86400000).toISOString().slice(0, 10) };
}

export function applyContentScope(plan: PlannerTemplate): string {
  const days = Object.values(plan.days);
  const meals = plan.librarySource === 'NUTRITION' || days.some(d => d.meals.some(meal => meal.food || meal.time || meal.kcal) || d.nutritionDay?.meals.length);
  const workouts = days.some(d => d.exercises.length || d.workoutTime) || (!meals && days.some(d => d.title.trim()));
  return meals && !workouts ? 'bữa ăn' : workouts && !meals ? 'lịch tập' : 'lịch tập và bữa ăn';
}
