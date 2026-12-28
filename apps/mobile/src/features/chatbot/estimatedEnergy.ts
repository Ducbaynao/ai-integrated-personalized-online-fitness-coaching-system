import type { NutritionMealPlanItem } from '@/types/aiAgent';

type Meal = { items: NutritionMealPlanItem[]; totalsComplete: boolean };

// Recompute from current grams. Never show a partial sum as a full meal or day.
export function estimatedKcal(meals: Meal[]): number | null {
  if (!meals.length) return null;
  let total = 0;
  for (const meal of meals) {
    if (meal.totalsComplete || !meal.items.length) return null;
    for (const item of meal.items) {
      const density = item.aiKcalPer100g;
      const grams = item.quantity;
      if (item.basis !== 'GRAM' || item.resolutionStatus !== 'CUSTOM_REFERENCE' ||
          typeof grams !== 'number' || !Number.isFinite(grams) || grams <= 0 || grams > 10000 ||
          typeof density !== 'number' || !Number.isInteger(density) || density < 0 || density > 900) return null;
      total += grams * density / 100;
    }
  }
  return Math.round(total);
}
