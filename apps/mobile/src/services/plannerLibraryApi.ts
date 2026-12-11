import { aiAgentApi } from './aiAgentApi';
import { monthlyPlannerApi, PlannerTemplate } from './monthlyPlannerApi';
import { AuthSessionBinding } from './apiClient';
import { MealPlanReferenceDetail, MealPlanReferenceSummary, NutritionMealPlanDay } from '@/types/aiAgent';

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
          time: '', kcal: meal.totalsComplete && meal.totals?.energyKcal != null ? String(meal.totals.energyKcal) : '', itemId: `meal-${i}` })),
        nutritionDay: day,
      }];
    })) : {},
  };
}

export const plannerLibraryApi = {
  async list(scope: AuthSessionBinding, includeNutrition: boolean, signal?: AbortSignal): Promise<PlannerTemplate[]> {
    const [templates, nutrition] = await Promise.all([
      monthlyPlannerApi.templates(scope, { includeDated: true }),
      includeNutrition ? aiAgentApi.listNutritionMealPlanReferences({ scope, signal }) : Promise.resolve([]),
    ]);
    // One collection and one renderer. Do not merge the contents of independently accepted plans.
    return [...nutrition.map(nutritionLibraryPlan), ...templates];
  },
  async detail(plan: PlannerTemplate, scope: AuthSessionBinding): Promise<PlannerTemplate> {
    return plan.librarySource === 'NUTRITION'
      ? nutritionLibraryPlan(await aiAgentApi.getNutritionMealPlanReference(plan.id, { scope })) : plan;
  },
};
