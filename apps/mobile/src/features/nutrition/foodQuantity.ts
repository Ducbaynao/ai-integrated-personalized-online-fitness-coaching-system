import type { NutritionItem } from './nutritionApi';

const amount = new Intl.NumberFormat('vi-VN', {maximumFractionDigits: 6});

export function foodQuantity(item: Pick<NutritionItem, 'servings' | 'servingLabel' | 'gramWeight' | 'quantityBasis' | 'kind'>) {
  const label = item.servingLabel?.trim();
  const unit = item.quantityBasis === 'GRAM' ? 'g' : item.quantityBasis === 'MILLILITRE' ? 'ml'
    : label || (item.quantityBasis === 'SERVING' || item.kind === 'PRIVATE_SERVING' ? 'khẩu phần' : null);
  if (unit && item.servings != null && Number.isFinite(item.servings)) return amount.format(item.servings) + ' ' + unit;
  if (item.gramWeight != null && Number.isFinite(item.gramWeight)) return amount.format(item.gramWeight) + ' g';
  return 'Chưa định lượng';
}
