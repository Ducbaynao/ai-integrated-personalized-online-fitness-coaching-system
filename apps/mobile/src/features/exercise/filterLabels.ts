import type { ExerciseCatalogFilters } from '@/types/exercise';

// Persisted selections from older clients can contain retired dimensions.
export function visibleExerciseFilters(filters: ExerciseCatalogFilters): ExerciseCatalogFilters {
  const { muscleGroupCodes, equipmentCodes } = filters;
  return {
    ...(muscleGroupCodes && { muscleGroupCodes: [...new Set(muscleGroupCodes)] }),
    ...(equipmentCodes && { equipmentCodes: [...new Set(equipmentCodes)] }),
  };
}

const patterns: Record<string,string> = {
  PUSH:'Đẩy', PULL:'Kéo', SQUAT:'Ngồi xổm', HINGE:'Gập hông', LUNGE:'Chùng chân',
  CARRY:'Mang tạ', CORE_STABILITY:'Ổn định thân giữa', ISOLATION:'Cô lập nhóm cơ',
  MOBILITY:'Tăng khả năng vận động', LOCOMOTION:'Di chuyển',
};
export const movementLabel = (code:string) => patterns[code] ?? 'Khác';
export function uniqueOptions<T extends {code:string; name:string}>(options:readonly T[]) {
  const seen = new Set<string>();
  return options.filter(item => {
    const key = item.name.trim().normalize('NFC').toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
