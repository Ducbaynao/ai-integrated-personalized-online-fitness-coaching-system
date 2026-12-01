/** Ephemeral design only. No storage or domain write is performed by this module. */
export type PlannerExercise = { id: string; name: string; sets: string; kind: 'reps' | 'seconds'; count: string; load: string };
export type PlannerMeal = { name: string; food: string; time: string; kcal: string };
export type PlannerDayDraft = { title: string; workoutTime: string; exercises: PlannerExercise[]; meals: PlannerMeal[] };
export function emptyPlannerDay(): PlannerDayDraft {
  return { title: '', workoutTime: '', exercises: [], meals: ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].map(name => ({ name, food: '', time: '', kcal: '' })) };
}
export function plannerDraftKey(actor: string, capability: string, authEpoch: number, capabilityEpoch: number, recipient: string, date: string) {
  return JSON.stringify([actor, capability, authEpoch, capabilityEpoch, recipient, date]);
}
export function validatePlannerDay(day: PlannerDayDraft): string | null {
  if (!day.title.trim()) return 'Nhập tên kế hoạch.';
  if (day.workoutTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(day.workoutTime)) return 'Giờ tập cần có dạng HH:mm.';
  for (const row of day.exercises) {
    if (!row.id || !row.name.trim()) return 'Chọn bài từ danh mục.';
    if (!/^[1-9]\d*$/.test(row.sets) || !/^[1-9]\d*$/.test(row.count)) return 'Số hiệp và số lần/giây phải là số nguyên dương.';
    if (row.load && (!/^\d+(?:[.,]\d+)?$/.test(row.load) || !Number.isFinite(Number(row.load.replace(',', '.'))))) return 'Tạ phải là số không âm hoặc để trống.';
  }
  for (const meal of day.meals) {
    if (meal.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(meal.time)) return `${meal.name}: giờ cần có dạng HH:mm.`;
    if (meal.kcal && (!/^\d+(?:[.,]\d+)?$/.test(meal.kcal) || !Number.isFinite(Number(meal.kcal.replace(',', '.'))))) return `${meal.name}: calo không hợp lệ.`;
  }
  return null;
}
function dayNumber(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Ngày không hợp lệ.');
  const timestamp = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) throw new Error('Ngày không hợp lệ.');
  return timestamp / 86400000;
}
/** Snapshot preview preserves day offsets; it never assigns or reschedules anything. */
export function rebasePlannerPreview(days: Record<string, PlannerDayDraft>, destination: string): Record<string, PlannerDayDraft> {
  const dates = Object.keys(days).sort();
  const target = dayNumber(destination);
  if (!dates.length) return {};
  const origin = dayNumber(dates[0]);
  return Object.fromEntries(dates.map(date => [new Date((target + dayNumber(date) - origin) * 86400000).toISOString().slice(0, 10), JSON.parse(JSON.stringify(days[date])) as PlannerDayDraft]));
}
