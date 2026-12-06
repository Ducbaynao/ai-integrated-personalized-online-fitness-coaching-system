type Source = { name?: string | null; sourceName?: string | null; sourceRelease?: string | null;
  sourceRecordVersion?: string | null; sourceUrl?: string | null; fdcId?: number; dataType?: string; sourceDate?: string | null }
export function foodSourcePresentation(food: Source): { status: 'SYNTHETIC' | 'MISSING' | 'CONFLICT' | 'DECLARED'; label: string } {
  const markers = [food.name, food.sourceName, food.sourceRelease, food.sourceRecordVersion].join(' ').toUpperCase()
  if (/SYNTHETIC|NOT[- _]+USDA|(?:QA|TEST)[- _]+ONLY/.test(markers)) return { status: 'SYNTHETIC', label: 'Dữ liệu kiểm thử — không phải nguồn USDA' }
  if (![food.sourceName, food.sourceRelease, food.sourceRecordVersion, food.sourceUrl, food.sourceDate].every(v => v?.trim())) return { status: 'MISSING', label: 'Thiếu thông tin nguồn — chưa xác minh' }
  const urls = [`https://fdc.nal.usda.gov/food-details/${food.fdcId}/nutrients`, `https://api.nal.usda.gov/fdc/v1/food/${food.fdcId}`]
  if (!urls.includes(food.sourceUrl!) || food.dataType !== 'Foundation' || food.sourceName !== 'USDA FoodData Central') return { status: 'CONFLICT', label: 'Thông tin nguồn mâu thuẫn — cần kiểm tra' }
  return { status: 'DECLARED', label: 'USDA FoodData Central · nguồn khai báo, chưa xác minh' }
}
export const foodStatusLabels = { DRAFT: 'Bản nháp', PUBLISHED: 'Đã công bố', RETIRED: 'Ngừng dùng' }
