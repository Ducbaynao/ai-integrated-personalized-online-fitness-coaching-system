import { request } from '@/services/apiClient';

export type Nutrient = { code: string; total: number | null; knownSubtotal: number | null; knownItems: number; unknownItems: number };
export type NutritionItem = {
  id: string; mealId: string; kind: 'LEGACY' | 'PRIVATE_SERVING' | 'DESCRIPTION_ONLY' | 'CATALOG_QUANTIFIED'; name: string;
  gramWeight?: number | null;
  privateFoodId: string | null; servings: number | null; servingLabel: string | null;
  consumedAt: string; version: number; removed: boolean; nutrients: Nutrient[];
  catalogRevisionId: string | null; catalogPortionId: string | null;
  quantityBasis: 'SERVING' | 'GRAM' | 'MILLILITRE' | null;
};
export type CatalogPortion = { id: string; label: string; gramsPerServing: number | null;
  gramsPerMl: number | null; factorSource: string | null; mlFactorSource: string | null };
export type CatalogFood = { id: string; fdcId: number; dataType: 'Foundation'; sourceName: string;
  sourceRelease: string; sourceDate: string; status: 'DRAFT' | 'PUBLISHED' | 'RETIRED';
  aggregateVersion: number; revisionId: string; revisionNumber: number; name: string;
  energyKcalPer100g: number | null; proteinGPer100g: number | null;
  carbohydrateGPer100g: number | null; fatGPer100g: number | null;
  sourceRecordVersion: string; sourceUrl: string; portions: CatalogPortion[] };
export type NutritionDay = {
  studentId: string; date: string; timezone: string | null; completeness: 'NOT_LOGGED' | 'PARTIAL' | 'COMPLETE';
  version: number; noIntakeConfirmed: boolean; nutrients: Nutrient[]; items: NutritionItem[];
};
export type MutationGuard = { shouldContinue?: () => boolean };

export const nutritionApi = {
  catalogFoods: () => request<CatalogFood[]>('/nutrition/catalog/foods'),
  catalogFood: (id: string) => request<CatalogFood>(`/nutrition/catalog/foods/${id}`),
  day: (day: string, timezone: string, guard?: MutationGuard) => {
    const path = `/nutrition/days/${day}?timezone=${encodeURIComponent(timezone)}`;
    return guard?.shouldContinue ? request<NutritionDay>(path, { shouldContinue: guard.shouldContinue }) : request<NutritionDay>(path);
  },
};
