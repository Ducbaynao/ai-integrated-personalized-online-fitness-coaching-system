/** Ephemeral design only. No storage or domain write is performed by this module. */
export type PlannerExerciseSource = 'CATALOG' | 'CUSTOM';
export type PlannerExercise = {
  id: string;
  name: string;
  sets: string;
  kind: 'reps' | 'seconds';
  count: string;
  load: string;
  time?: string;
  source?: PlannerExerciseSource;
  itemId?: string;
  order?: number;
  catalogVariationId?: string | null;
  variantLabel?: string | null;
  loadUnit?: string | null;
  loadGuidance?: string | null;
  restSeconds?: number | null;
  notes?: string | null;
  parameterSources?: Record<string, string> | null;
};
export type PlannerMeal = {
  name: string;
  food: string;
  time: string;
  kcal: string;
  itemId?: string;
  order?: number;
};
export type PlannerDayDraft = { title: string; workoutTime: string; exercises: PlannerExercise[]; meals: PlannerMeal[]; nutritionDay?: import('@/types/aiAgent').NutritionMealPlanDay };

export function emptyPlannerDay(): PlannerDayDraft {
  return { title: '', workoutTime: '', exercises: [], meals: ['Bữa sáng', 'Bữa trưa', 'Bữa tối'].map(name => ({ name, food: '', time: '', kcal: '' })) };
}

export function emptyTemplatePlannerDay(): PlannerDayDraft {
  return { title: '', workoutTime: '', exercises: [], meals: [] };
}

let fallbackSeq = 0;
function nextFallbackId(prefix: string): string {
  fallbackSeq += 1;
  return `${prefix}-${fallbackSeq}`;
}

export function normalizeTemplateDay(
  day?: PlannerDayDraft,
  generateId: () => string = () => nextFallbackId('planner-item')
): PlannerDayDraft {
  if (!day) return emptyTemplatePlannerDay();
  const exercises = (day.exercises ?? []).map((row, index) => ({
    ...row,
    time: row.time ?? '',
    source: row.source ?? (row.id ? 'CATALOG' : 'CUSTOM'),
    itemId: row.itemId && row.itemId.trim() ? row.itemId : generateId(),
    order: typeof row.order === 'number' && row.order >= 0 ? row.order : index,
  }));
  const baseOrder = exercises.reduce((max, row) => Math.max(max, row.order ?? 0), -1) + 1;
  const meals = (day.meals ?? [])
    .filter(meal => Boolean(meal.food.trim() || meal.time || meal.kcal))
    .map((meal, index) => ({
      ...meal,
      itemId: meal.itemId && meal.itemId.trim() ? meal.itemId : generateId(),
      order: typeof meal.order === 'number' && meal.order >= 0 ? meal.order : baseOrder + index,
    }));
  return {
    title: day.title ?? '',
    ...(day.nutritionDay ? { nutritionDay: day.nutritionDay } : {}),
    workoutTime: day.workoutTime ?? '',
    exercises,
    meals,
  };
}

export function nextPlannerOrder(day: PlannerDayDraft): number {
  const exerciseMax = day.exercises.reduce((max, row, index) => Math.max(max, row.order ?? index), -1);
  const mealMax = day.meals.reduce((max, row, index) => Math.max(max, row.order ?? day.exercises.length + index), -1);
  return Math.max(exerciseMax, mealMax) + 1;
}

export type TemplateTimelineEntry =
  | { kind: 'exercise'; itemId: string; order: number; time: string; exercise: PlannerExercise }
  | { kind: 'meal'; itemId: string; order: number; time: string; meal: PlannerMeal };

export function buildTemplateTimeline(day: PlannerDayDraft): TemplateTimelineEntry[] {
  const entries: TemplateTimelineEntry[] = [
    ...day.exercises.map((exercise, index) => ({
      kind: 'exercise' as const,
      itemId: exercise.itemId || `exercise-${index}`,
      order: typeof exercise.order === 'number' ? exercise.order : index,
      time: (exercise.time ?? '').trim(),
      exercise,
    })),
    ...day.meals.map((meal, index) => ({
      kind: 'meal' as const,
      itemId: meal.itemId || `meal-${index}`,
      order: typeof meal.order === 'number' ? meal.order : day.exercises.length + index,
      time: (meal.time ?? '').trim(),
      meal,
    })),
  ];
  return entries.sort((a, b) => {
    const aTimed = TIME_PATTERN.test(a.time);
    const bTimed = TIME_PATTERN.test(b.time);
    if (aTimed !== bTimed) return aTimed ? -1 : 1;
    if (aTimed && bTimed && a.time !== b.time) return a.time.localeCompare(b.time);
    return a.order - b.order;
  });
}

export function plannerDraftKey(actor: string, capability: string, authEpoch: number, capabilityEpoch: number, recipient: string, date: string) {
  return JSON.stringify([actor, capability, authEpoch, capabilityEpoch, recipient, date]);
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const POSITIVE_INT_PATTERN = /^[1-9]\d{0,3}$/;
const NUMBER_PATTERN = /^\d+(?:[.,]\d+)?$/;

export function validatePlannerExercise(row: PlannerExercise): string | null {
  const source: PlannerExerciseSource = row.source ?? (row.id ? 'CATALOG' : 'CUSTOM');
  if (source === 'CATALOG' && !row.id) return 'Chọn bài từ thư viện.';
  if (source === 'CUSTOM' && row.id) return 'Bài tự nhập không được gắn mã danh mục.';
  if (!row.name.trim()) return 'Nhập tên bài tập.';
  const time = (row.time ?? '').trim();
  if (time && !TIME_PATTERN.test(time)) return 'Giờ tập cần có dạng HH:mm.';
  const sets = row.sets.trim();
  if (sets && !POSITIVE_INT_PATTERN.test(sets)) {
    return 'Số hiệp phải là số nguyên dương hoặc để trống.';
  }
  const count = row.count.trim();
  if (count && !POSITIVE_INT_PATTERN.test(count)) {
    return 'Số lần hoặc thời gian phải là số nguyên dương hoặc để trống.';
  }
  const load = row.load.trim();
  if (load && (!NUMBER_PATTERN.test(load) || !Number.isFinite(Number(load.replace(',', '.'))))) {
    return 'Tạ phải là số không âm hoặc để trống.';
  }
  if (row.restSeconds !== null && row.restSeconds !== undefined) {
    if (!Number.isInteger(row.restSeconds) || row.restSeconds < 0 || row.restSeconds > 600) {
      return 'Thời gian nghỉ phải từ 0 đến 600 giây.';
    }
  }
  return null;
}

export function formatTemplateExerciseMeta(exercise: PlannerExercise): string {
  const sets = exercise.sets.trim();
  const count = exercise.count.trim();
  const load = exercise.load.trim();
  const unit = exercise.kind === 'seconds' ? 'giây' : 'lần';
  const parts: string[] = [];
  if (sets && count) {
    parts.push(`${sets} hiệp × ${count} ${unit}`);
  } else if (sets) {
    parts.push(`${sets} hiệp`);
  } else if (count) {
    parts.push(`${count} ${unit}`);
  }
  if (load) {
    parts.push(exercise.loadUnit ? `${load} ${exercise.loadUnit}` : `${load}`);
  } else if (exercise.loadGuidance) {
    parts.push(`Hướng dẫn chọn tải: ${exercise.loadGuidance}`);
  }
  if (typeof exercise.restSeconds === 'number') {
    parts.push(`Nghỉ ${exercise.restSeconds} giây`);
  }
  return parts.length ? parts.join(' · ') : 'Chưa nhập thông số';
}

export function workflowDayToPlannerDayDraft(rawDay: Record<string, unknown> | null | undefined): PlannerDayDraft {
  if (!rawDay || typeof rawDay !== 'object') return emptyTemplatePlannerDay();
  const isRangeStyle = typeof rawDay.isRestDay === 'boolean';
  if (isRangeStyle && rawDay.isRestDay) {
    return emptyTemplatePlannerDay();
  }
  const rawExercises = Array.isArray(rawDay.exercises) ? (rawDay.exercises as Record<string, unknown>[]) : [];
  const exercises: PlannerExercise[] = rawExercises.map((ex, idx) => {
    const rawKind = String(ex.kind ?? 'reps').toLowerCase();
    const kind: 'reps' | 'seconds' = rawKind === 'seconds' || rawKind === 'duration' ? 'seconds' : 'reps';
    return {
      id: typeof ex.id === 'string' ? ex.id : typeof ex.catalogExerciseId === 'string' ? ex.catalogExerciseId : '',
      name: String(ex.name ?? ex.displayName ?? 'Bài tập'),
      sets: ex.sets !== null && ex.sets !== undefined ? String(ex.sets) : '',
      kind,
      count: ex.count !== null && ex.count !== undefined ? String(ex.count) : '',
      load: ex.load !== null && ex.load !== undefined ? String(ex.load) : '',
      time: typeof ex.time === 'string' ? ex.time : '',
      source: ex.source === 'CUSTOM' ? 'CUSTOM' : 'CATALOG',
      itemId: typeof ex.itemId === 'string' ? ex.itemId : `wf-ex-${idx}`,
      order: typeof ex.order === 'number' ? ex.order : typeof ex.sequenceNumber === 'number' ? ex.sequenceNumber - 1 : idx,
      catalogVariationId: typeof ex.catalogVariationId === 'string' ? ex.catalogVariationId : null,
      variantLabel:
        typeof ex.variantLabel === 'string'
          ? ex.variantLabel
          : typeof ex.variationName === 'string'
            ? ex.variationName
            : null,
      loadUnit: typeof ex.loadUnit === 'string' ? ex.loadUnit : null,
      loadGuidance: typeof ex.loadGuidance === 'string' ? ex.loadGuidance : null,
      restSeconds: typeof ex.restSeconds === 'number' ? ex.restSeconds : null,
      notes: typeof ex.notes === 'string' ? ex.notes : null,
    };
  });
  const rawMeals = Array.isArray(rawDay.meals) ? (rawDay.meals as Record<string, unknown>[]) : [];
  const meals: PlannerMeal[] = rawMeals.map((m, idx) => ({
    name: String(m.name ?? `Bữa ${idx + 1}`),
    food: typeof m.food === 'string' ? m.food : '',
    time: typeof m.time === 'string' ? m.time : '',
    kcal: m.kcal !== null && m.kcal !== undefined ? String(m.kcal) : '',
    itemId: typeof m.itemId === 'string' ? m.itemId : `wf-meal-${idx}`,
    order: typeof m.order === 'number' ? m.order : exercises.length + idx,
  }));
  const title =
    typeof rawDay.title === 'string' && rawDay.title.trim()
      ? rawDay.title
      : typeof rawDay.focus === 'string' && rawDay.focus.trim()
        ? rawDay.focus
        : '';
  return {
    title,
    workoutTime: typeof rawDay.workoutTime === 'string' ? rawDay.workoutTime : '',
    exercises,
    meals,
  };
}

function timelineEntryLabel(entry: TemplateTimelineEntry): string {
  if (entry.kind === 'exercise') {
    return `bài tập "${entry.exercise.name.trim() || 'chưa đặt tên'}"`;
  }
  return `bữa ăn "${entry.meal.name.trim() || 'chưa đặt tên'}"`;
}

export function findDuplicateTimeConflict(
  day: PlannerDayDraft,
  candidateTime: string,
  excludeItemId?: string
): string | null {
  const normalized = candidateTime.trim();
  if (!TIME_PATTERN.test(normalized)) return null;
  for (const entry of buildTemplateTimeline(day)) {
    if (excludeItemId && entry.itemId === excludeItemId) continue;
    if (entry.time === normalized) {
      return `Giờ ${normalized} đang được dùng bởi ${timelineEntryLabel(entry)}. Hãy chọn giờ khác.`;
    }
  }
  return null;
}

export function findFirstDuplicateTimeError(day: PlannerDayDraft): string | null {
  const seen = new Map<string, TemplateTimelineEntry>();
  for (const entry of buildTemplateTimeline(day)) {
    if (!TIME_PATTERN.test(entry.time)) continue;
    const first = seen.get(entry.time);
    if (!first) {
      seen.set(entry.time, entry);
      continue;
    }
    return `Giờ ${entry.time} bị trùng giữa ${timelineEntryLabel(first)} và ${timelineEntryLabel(entry)}. Hãy chọn giờ khác.`;
  }
  return null;
}

export type TemplateDayValidationErrors = {
  items: Record<string, string>;
  exercises: Record<number, string>;
  meals: Record<number, string>;
  firstMessage: string | null;
};

export function validatePlannerMeal(meal: PlannerMeal): string | null {
  if (!meal.name.trim()) return 'Nhập tên hoặc chọn loại bữa ăn.';
  if (meal.time && !TIME_PATTERN.test(meal.time)) return 'Giờ ăn cần có dạng HH:mm.';
  if (meal.kcal && (!NUMBER_PATTERN.test(meal.kcal) || !Number.isFinite(Number(meal.kcal.replace(',', '.'))))) {
    return 'Kcal dự kiến phải là số không âm hoặc để trống.';
  }
  if (!meal.food.trim() && !meal.time && !meal.kcal) {
    return 'Nhập món ăn hoặc chọn giờ cho bữa ăn.';
  }
  if (meal.kcal && !meal.food.trim()) {
    return 'Nhập món ăn cho bữa có kcal.';
  }
  return null;
}

export function validateTemplateDayDetails(day: PlannerDayDraft): TemplateDayValidationErrors {
  const items: Record<string, string> = {};
  const exercises: Record<number, string> = {};
  const meals: Record<number, string> = {};
  let firstMessage: string | null = null;

  const exerciseIndexById = new Map<string, number>();
  day.exercises.forEach((row, index) => {
    const itemId = row.itemId || `exercise-${index}`;
    exerciseIndexById.set(itemId, index);
    const error = validatePlannerExercise(row) ?? (!(row.time ?? '').trim() ? 'Chọn giờ cho bài tập.' : null);
    if (error) {
      exercises[index] = error;
      items[itemId] = error;
      if (!firstMessage) firstMessage = error;
    }
  });

  const mealIndexById = new Map<string, number>();
  day.meals.forEach((meal, index) => {
    const itemId = meal.itemId || `meal-${index}`;
    mealIndexById.set(itemId, index);
    const error = validatePlannerMeal(meal) ?? (!meal.time.trim() ? 'Chọn giờ cho bữa ăn.' : null);
    if (error) {
      meals[index] = error;
      items[itemId] = error;
      if (!firstMessage) firstMessage = error;
    }
  });

  const seenTimes = new Map<string, TemplateTimelineEntry>();
  for (const entry of buildTemplateTimeline(day)) {
    if (!TIME_PATTERN.test(entry.time)) continue;
    const first = seenTimes.get(entry.time);
    if (!first) {
      seenTimes.set(entry.time, entry);
      continue;
    }
    const conflictForSecond = `Giờ ${entry.time} bị trùng với ${timelineEntryLabel(first)}. Hãy đổi giờ khác.`;
    if (!items[entry.itemId]) {
      items[entry.itemId] = conflictForSecond;
    }
    if (entry.kind === 'exercise') {
      const idx = exerciseIndexById.get(entry.itemId);
      if (idx !== undefined && !exercises[idx]) exercises[idx] = conflictForSecond;
    } else {
      const idx = mealIndexById.get(entry.itemId);
      if (idx !== undefined && !meals[idx]) meals[idx] = conflictForSecond;
    }
    if (!items[first.itemId]) {
      items[first.itemId] = `Giờ ${entry.time} bị trùng với ${timelineEntryLabel(entry)}. Hãy đổi giờ khác.`;
    }
    if (first.kind === 'exercise') {
      const idx = exerciseIndexById.get(first.itemId);
      if (idx !== undefined && !exercises[idx]) exercises[idx] = items[first.itemId];
    } else {
      const idx = mealIndexById.get(first.itemId);
      if (idx !== undefined && !meals[idx]) meals[idx] = items[first.itemId];
    }
    if (!firstMessage) firstMessage = conflictForSecond;
  }

  return { items, exercises, meals, firstMessage };
}

export function validatePlannerDay(day: PlannerDayDraft): string | null {
  if (!day.title.trim()) return 'Nhập tên kế hoạch.';
  if (day.workoutTime && !TIME_PATTERN.test(day.workoutTime)) return 'Giờ tập cần có dạng HH:mm.';
  for (const row of day.exercises) {
    const error = validatePlannerExercise(row);
    if (error) return error;
  }
  for (const meal of day.meals) {
    if (!meal.name.trim()) return 'Nhập tên hoặc chọn loại bữa ăn.';
    if (meal.time && !TIME_PATTERN.test(meal.time)) return `${meal.name}: giờ cần có dạng HH:mm.`;
    if (meal.kcal && (!NUMBER_PATTERN.test(meal.kcal) || !Number.isFinite(Number(meal.kcal.replace(',', '.'))))) {
      return `${meal.name}: calo không hợp lệ.`;
    }
  }
  return findFirstDuplicateTimeError(day);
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
