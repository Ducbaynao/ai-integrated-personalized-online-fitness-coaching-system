import { agentQa } from './agentQa';
import { aiAgentApi } from './aiAgentApi';
import { monthlyPlannerApi, PlannerTemplate } from './monthlyPlannerApi';
import { AuthSessionBinding } from './apiClient';
import { MealPlanReferenceDetail, MealPlanReferenceSummary, NutritionMealPlanDay, NutritionMealPlanFinding } from '@/types/aiAgent';

/** Read adapter only: accepted nutrition snapshots retain their owning domain and identity. */
export function nutritionLibraryPlan(plan: MealPlanReferenceSummary | MealPlanReferenceDetail): PlannerTemplate {
  const detail = 'days' in plan ? plan : null;
  return {
    id: plan.id, name: plan.title, version: plan.version, schemaVersion: 2,
    templateKind: 'DATED_RANGE', startDate: plan.startDate, endExclusive: plan.endExclusive,
    timezone: plan.timezone, librarySource: 'NUTRITION', nutritionReference: detail,
    days: detail ? Object.fromEntries(Object.entries(detail.days).map(([date, value]) => {
      const day = value as NutritionMealPlanDay;
      return [date, { title: '', workoutTime: '', exercises: [],
        meals: day.meals.map((meal, i) => ({ name: meal.title || meal.mealSlot, food: meal.items.map(item => item.catalogFoodName || item.foodName || item.foodNameQuery || 'Món ăn').join(', '),
          time: meal.time && /^([01]\d|2[0-3]):[0-5]\d$/.test(meal.time) ? meal.time : '', kcal: meal.totalsComplete && meal.totals?.energyKcal != null ? String(meal.totals.energyKcal) : '', itemId: meal.mealId || `meal-${i}` })),
        nutritionDay: { ...day, date, validationStatus: detail.validationStatus, fullyValidated: detail.fullyValidated, findings: detail.findings.filter((f): f is Record<string, unknown> & NutritionMealPlanFinding =>
          (!f.date || f.date === date) && typeof f.message === 'string' && typeof f.reasonCode === 'string' && typeof f.severity === 'string') },
      }];
    })) : {},
  };
}

export const plannerLibraryApi = {
  needsDetail(plan: PlannerTemplate) {
    return plan.librarySource === 'NUTRITION' && !plan.nutritionReference;
  },
  apply(id: string, body: Parameters<typeof monthlyPlannerApi.apply>[1], source?: PlannerTemplate['librarySource']) {
    return source === 'NUTRITION' ? monthlyPlannerApi.applyNutrition(id, body) : monthlyPlannerApi.apply(id, body);
  },
  async list(scope: AuthSessionBinding, includeNutrition: boolean, signal?: AbortSignal): Promise<PlannerTemplate[]> {
    const [templates, nutrition] = await Promise.all([
      monthlyPlannerApi.templates(scope, { includeDated: true }),
      includeNutrition && !agentQa ? aiAgentApi.listNutritionMealPlanReferences({ scope, signal }) : Promise.resolve([]),
    ]);
    // One collection and one renderer. Do not merge the contents of independently accepted plans.
    const stored = new Set(templates.map(plan => plan.id));
    return [...nutrition.filter(plan => !stored.has(plan.id)).map(nutritionLibraryPlan), ...templates];
  },
  async detail(plan: PlannerTemplate, scope: AuthSessionBinding): Promise<PlannerTemplate> {
    return plannerLibraryApi.needsDetail(plan)
      ? nutritionLibraryPlan(await aiAgentApi.getNutritionMealPlanReference(plan.id, { scope })) : plan;
  },
};
