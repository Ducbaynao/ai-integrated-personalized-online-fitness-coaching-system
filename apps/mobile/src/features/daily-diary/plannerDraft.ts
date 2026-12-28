import {sessionProblem} from './plannerSessions';
import {hashKey} from '@tanstack/react-query';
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
  sessionId?: string | null;
  parameterSources?: Record<string, string> | null;
};
export type WorkoutSession = {id:string;start:string;durationMinutes:number};
export type PlannerFood = {id:string;name:string;quantity:string;unit:string};
export type PlannerMeal = {
  items?: PlannerFood[];
  mealType?: 'BREAKFAST'|'LUNCH'|'DINNER'|'SNACK';
  suggestedTime?: string;
  name: string;
  food: string;
  time: string;
  kcal: string;
  itemId?: string;
  order?: number;
};
export type PlannerDayDraft = { workoutSessions?:WorkoutSession[]; title: string; workoutTime: string; exercises: PlannerExercise[]; meals: PlannerMeal[]; nutritionDay?: import('@/types/aiAgent').NutritionMealPlanDay };

/** Called on explicit edits; joins before sorting, never by slot or display position. */
export function withPlannerMealTimes(day: PlannerDayDraft): PlannerDayDraft {
  if (!day.nutritionDay) return day;
  const byId = new Map(day.meals.map(meal => [meal.itemId, meal]));
  const meals = day.nutritionDay.meals.flatMap((meal, index) => {
    const mealId = meal.mealId || `meal-${index}`;
    const recorded = byId.get(mealId);
    if (!recorded) return [];
    const next = { ...meal, mealId, title: recorded.name };
    if (recorded.time !== (meal.time ?? '')) {
      next.time = recorded.time || undefined;
      next.suggestedTime = undefined;
      next.timeStatus = recorded.time ? 'EDITED' : 'SUGGESTED';
    }
    return [next];
  });
  const removed = meals.length !== day.nutritionDay.meals.length;
  const retained = new Set(meals.flatMap(meal => meal.items.map(item => item.itemId)));
  return { ...day, nutritionDay: { ...day.nutritionDay, meals, ...(removed ? { ...invalidatedTotals,
    findings: day.nutritionDay.findings?.filter(f => !f.itemId || retained.has(f.itemId)) } : {}) } };
}

const invalidatedTotals = { totals: null, totalsComplete: false, targetComparison: null, fullyValidated: false, validationStatus: 'UNVERIFIED' };

export type FoodEdit = { itemId: string; name: string; quantity: string; unit: string };
function legacyUnit(item: {basis: string; portionLabel?: string | null}) {
  const unit = 'unit' in item && typeof item.unit === 'string' ? item.unit.trim() : '';
  return item.portionLabel || unit;
}

// Some old snapshots contain a quantity but no basis. Adapt only the view, never the saved items.
export function displayPlannerMeal(day: PlannerDayDraft, itemId?: string) {
  const meal = richPlannerMeal(day, itemId);
  if (!meal) return;
  return {...meal, items: meal.items.map(item => item.basis || item.quantity == null ? item :
    {...item, basis: legacyUnit(item) || 'chưa rõ đơn vị'})};
}

export function editFoodFields(item: import('@/types/aiAgent').NutritionMealPlanItem): FoodEdit {
  return { itemId: item.itemId, name: item.catalogFoodName || item.foodName || item.foodNameQuery || '',
    quantity: item.quantity == null ? '' : String(item.quantity),
    unit: item.portionLabel || ({ GRAM: 'g', MILLILITRE: 'ml' } as Record<string,string>)[item.basis] || item.basis || legacyUnit(item) };
}

export function editMealFoods(day: PlannerDayDraft, id: string, fields: FoodEdit[]): PlannerDayDraft {
  const source = richPlannerMeal(day, id);
  const previous = new Map(source?.items.map(item => [item.itemId, item]));
  const flat = day.meals.find(meal => meal.itemId === id);
  if (!fields.length || new Set(fields.map(row => row.itemId)).size !== fields.length) throw new Error('Thêm món ăn.');
  const changed = new Set(previous.keys());
  const items = fields.map((field, index) => {
    const item = previous.get(field.itemId);
    const before = item && editFoodFields(item);
    const name = field.name.trim();
    const unit = field.unit.trim();
    const amount = field.quantity.trim().replace(',', '.');
    const quantity = amount ? Number(amount) : null;
    if (item && before && field.name === before.name && field.quantity === before.quantity && field.unit === before.unit) {
      changed.delete(field.itemId);
      return item;
    }
    if (!field.itemId || !name || (quantity !== null && (!unit || !/^[0-9]+(?:[.][0-9]+)?$/.test(amount) || !Number.isFinite(quantity) || quantity <= 0)) ||
        (quantity === null && unit)) throw new Error('Nhập tên món và kiểm tra khẩu phần.');
    const sameFood = item && before && before.name === field.name;
    if (sameFood) changed.delete(field.itemId);
    return { ...(sameFood ? item : {}),
      itemId: field.itemId, sequenceNumber: index + 1, foodNameQuery: !source && flat?.food === field.name ? field.name : name,
      quantity, basis: unit === 'g' ? 'GRAM' : unit === 'ml' ? 'MILLILITRE' : unit ? 'SERVING' : '', portionLabel: unit || null,
      resolutionStatus: sameFood && item.catalogFoodId ? item.resolutionStatus : 'CUSTOM_REFERENCE',
      computedNutrients: null, computedGrams: null,
      allergenVerificationStatus: sameFood ? item.allergenVerificationStatus : 'UNVERIFIED',
      restrictionVerificationStatus: sameFood ? item.restrictionVerificationStatus : 'UNVERIFIED' };
  });
  if (source && source.items.length === items.length && items.every((item,i) => item === source.items[i])) return day;
  const meals = [...(day.nutritionDay?.meals ?? [])];
  const meal = { ...source, mealId: id, mealSlot: source?.mealSlot || 'CUSTOM', title: flat?.name,
    items: items.map((item,i) => item.sequenceNumber === i+1 ? item : { ...item, sequenceNumber: i+1 }),
    totals: null, totalsComplete: false };
  if (source) meals[meals.indexOf(source)] = meal;
  else meals.push(meal);
  const preserveCalories = !source && fields.length === 1 && !fields[0].quantity && flat?.food === fields[0].name;
  return { ...day, meals: day.meals.map(row => row.itemId !== id ? row : { ...row,
    food: items.map(item => editFoodFields(item).name).join(', '), kcal: preserveCalories ? row.kcal : '' }),
    nutritionDay: { date: '', ...day.nutritionDay, ...invalidatedTotals, meals,
      findings: day.nutritionDay?.findings?.filter(f => !f.itemId || !changed.has(f.itemId)) } };
}

export function richPlannerMeal(day: PlannerDayDraft, itemId?: string) {
  return day.nutritionDay?.meals.find((meal, index) => (meal.mealId || `meal-${index}`) === itemId);
}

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
    .filter(meal => Boolean(meal.items || meal.food.trim() || meal.time || meal.kcal))
    .map((meal, index) => ({
      ...meal,
      itemId: meal.itemId && meal.itemId.trim() ? meal.itemId : day.nutritionDay ? `meal-${index}` : generateId(),
      order: typeof meal.order === 'number' && meal.order >= 0 ? meal.order : baseOrder + index,
    }));
  return {
    ...(day.workoutSessions?.length ? {workoutSessions:day.workoutSessions} : {}),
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
  | { kind: 'exercise'; itemId: string; order: number; time: string; exercise: PlannerExercise; session?:WorkoutSession; exercises?:PlannerExercise[] }
  | { kind: 'meal'; itemId: string; order: number; time: string; meal: PlannerMeal };

export function buildTemplateTimeline(day: PlannerDayDraft): TemplateTimelineEntry[] {
  const entries: TemplateTimelineEntry[] = [
    ...day.exercises.flatMap((exercise, index) => {
      const session=day.workoutSessions?.find(s=>s.id===exercise.sessionId);
      const rows=session ? day.exercises.filter(e=>e.sessionId===session.id) : undefined;
      if (rows && rows[0]!==exercise) return [];
      return [{
      kind: 'exercise' as const,
      itemId: exercise.itemId || `exercise-${index}`,
      order: typeof exercise.order === 'number' ? exercise.order : index,
      time: (exercise.time ?? '').trim(),
      exercise,
      ...(session ? {session,exercises:rows?.sort((a,b)=>(a.order??0)-(b.order??0))} : {}),
    }];}),
    ...day.meals.map((meal, index) => ({
      kind: 'meal' as const,
      itemId: meal.itemId || `meal-${index}`,
      order: typeof meal.order === 'number' ? meal.order : day.exercises.length + index,
      time: (meal.time ?? '').trim(),
      meal,
    })),
  ];
  return entries.sort(compareTimelineEntries);
}

export function compareTimelineEntries(a: { time: string; order: number }, b: { time: string; order: number }) {
  const aTimed = TIME_PATTERN.test(a.time);
  const bTimed = TIME_PATTERN.test(b.time);
  if (aTimed !== bTimed) return aTimed ? -1 : 1;
  if (aTimed && bTimed && a.time !== b.time) return a.time.localeCompare(b.time);
  return a.order - b.order;
}

/** Display-only clocks must never enter the editor or the save payload. */
// Mirror MealTimeSuggestions.aroundWorkouts for display only. Explicit times always win.
export function previewMealTimes(meals: { time?: string; suggestedTime?: string; mealSlot?: string }[], reserved: string[]) {
  const used = new Set([...reserved, ...meals.map(m => m.time).filter(Boolean)]);
  const times = meals.map(({ time, suggestedTime }) => {
    if (time || !suggestedTime) return time || '';
    if (used.has(suggestedTime)) return null;
    used.add(suggestedTime);
    return suggestedTime;
  });
  return times.map((time, i) => {
    if (time !== null) return time;
    const slot = meals[i].mealSlot?.toUpperCase();
    const start = slot === 'BREAKFAST' ? 14 : slot === 'LUNCH' ? 24 : slot === 'DINNER' ? 39 : 31;
    for (let step = start; step < start + 48; step++) {
      const candidate = String(Math.floor(step / 2) % 24).padStart(2, '0') + (step % 2 ? ':30' : ':00');
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
    return '';
  });
}

export function readOnlyTimeline(day: PlannerDayDraft): TemplateTimelineEntry[] {
  const times = previewMealTimes(day.meals.map((meal, i) => {
    const rich = richPlannerMeal(day, meal.itemId || `meal-${i}`);
    return { time: meal.time, suggestedTime: rich?.suggestedTime || meal.suggestedTime, mealSlot: rich?.mealSlot || meal.mealType };
  }), [day.workoutTime, ...day.exercises.map(ex => ex.time || '')]);
  const byId = new Map(day.meals.map((meal, i) => [meal.itemId || `meal-${i}`, times[i]]));
  return buildTemplateTimeline(day)
    .filter(item => item.kind === 'exercise' || item.meal.items?.length || item.meal.food || item.time || item.meal.kcal || richPlannerMeal(day, item.itemId))
    .map(item => ({ ...item, time: item.time || (item.kind === 'exercise'
      ? day.workoutTime : byId.get(item.itemId)) || '' }))
    .sort(compareTimelineEntries);
}

export function plannerDraftKey(actor: string, capability: string, authEpoch: number, capabilityEpoch: number, recipient: string, date: string) {
  return JSON.stringify([actor, capability, authEpoch, capabilityEpoch, recipient, date]);
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const POSITIVE_INT_PATTERN = /^[1-9]\d{0,3}$/;
const NUMBER_PATTERN = /^\d{1,7}(?:[.,]\d{1,3})?$/;

export function validatePlannerExercise(row: PlannerExercise): string | null {
  const source: PlannerExerciseSource = row.source ?? (row.id ? 'CATALOG' : 'CUSTOM');
  if (source === 'CATALOG' && !row.id) return 'Chọn bài từ thư viện.';
  if (source === 'CUSTOM' && row.id) return 'Bài tự nhập không được gắn mã danh mục.';
  if (row.name.length>160 || (row.notes?.length??0)>300 || (row.variantLabel?.length??0)>120 ||
      (row.loadUnit?.length??0)>20) return 'Thông số bài tập quá dài.';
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

export function formatPlannedKcal(value: string) {
  return value.replace('.', ',');
}

export function templateExerciseStats(exercise: PlannerExercise): string[] {
  const sets = exercise.sets?.trim();
  const count = exercise.count?.trim();
  const load = exercise.load?.trim();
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
  return parts;
}

export function formatTemplateExerciseMeta(exercise: PlannerExercise): string {
  return templateExerciseStats(exercise).join(' · ') || 'Chưa nhập thông số';
}

export function workflowDayToPlannerDayDraft(rawDay: Record<string, unknown> | null | undefined): PlannerDayDraft {
  if (!rawDay || typeof rawDay !== 'object') return emptyTemplatePlannerDay();
  const isRangeStyle = typeof rawDay.isRestDay === 'boolean';
  const nutritionDay = rawDay.nutritionDay as import('@/types/aiAgent').NutritionMealPlanDay | undefined;
  if (isRangeStyle && rawDay.isRestDay && !nutritionDay) {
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
      ...(typeof ex.sessionId === 'string' && ex.sessionId.trim() ? { sessionId: ex.sessionId } : {}),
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
      parameterSources: ex.parameterSources as PlannerExercise['parameterSources'],
      notes: typeof ex.notes === 'string' ? ex.notes : null,
    };
  });
  const rawMeals = Array.isArray(rawDay.meals) ? (rawDay.meals as Record<string, unknown>[]) : [];
  const meals: PlannerMeal[] = rawMeals.map((m, idx) => ({
    ...(Array.isArray(m.items) ? {items:m.items as PlannerFood[]} : {}),
    ...(m.mealType ? {mealType:m.mealType as PlannerMeal['mealType']} : {}),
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
    ...(!rawDay.isRestDay && Array.isArray(rawDay.workoutSessions) ? {workoutSessions:rawDay.workoutSessions as WorkoutSession[]} : {}),
    exercises: rawDay.isRestDay ? [] : exercises,
    ...(nutritionDay ? { nutritionDay } : {}),
    meals: nutritionDay ? [...meals.filter(m=>!nutritionDay.meals.some((source,i)=>(source.mealId||'meal-'+i)===m.itemId)),...nutritionDay.meals.map((meal, index) => ({
      itemId: meal.mealId || `meal-${index}`, name: meal.title || meal.mealSlot,
      food: meal.items.map(item => item.catalogFoodName || item.foodName || item.foodNameQuery || 'Món ăn').join(', '),
      time: meal.time || '', kcal: meal.totalsComplete && meal.totals?.energyKcal != null ? String(meal.totals.energyKcal) : '',
    }))] : meals,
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
  if (meal.name.length>60 || meal.food.length>1000) return 'Tên bữa hoặc mô tả quá dài.';
  if (meal.items && (!meal.items.length || !meal.food.trim() || new Set(meal.items.map(i=>i.id)).size!==meal.items.length ||
      meal.items.some(i=>!i.id.trim() || i.id.length>60 || !i.name.trim() || i.name.length>160 || !i.unit.trim() ||
        i.unit.length>30 || !/^\d{1,7}([.,]\d{1,3})?$/.test(i.quantity) || Number(i.quantity.replace(',','.'))<=0)))
    return 'Nhập tên món, số lượng dương và đơn vị.';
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

export function validateTemplateDayDetails(day: PlannerDayDraft, allowUntimedMeals = false): TemplateDayValidationErrors {
  const items: Record<string, string> = {};
  const exercises: Record<number, string> = {};
  const meals: Record<number, string> = {};
  let firstMessage: string | null = sessionProblem(day);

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
    const error = validatePlannerMeal(meal) ?? (!allowUntimedMeals && !meal.time.trim() ? 'Chọn giờ cho bữa ăn.' : null);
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

// Sort object keys only. Arrays, ordering, variations, prescription and nutrition
// fields remain significant. Generated UI row keys are not part of a prescription.
export function plannerEditSignature(day?:PlannerDayDraft) {
  const normalized=normalizeTemplateDay(day,()=> '');
  return hashKey([{
    ...normalized,
    exercises: normalized.exercises.map(row=>({
      ...row, itemId:undefined,
      catalogVariationId:row.catalogVariationId??null,variantLabel:row.variantLabel??null,
      restSeconds:row.restSeconds??null,loadUnit:row.loadUnit??(row.load?'kg':null),
      loadGuidance:row.loadGuidance??null,notes:row.notes??null,
      sessionId:row.sessionId??null,parameterSources:row.parameterSources??null,
    })),
    meals: normalized.meals.map(row=>({...row,itemId:normalized.nutritionDay?row.itemId:undefined})),
  }]);
}
