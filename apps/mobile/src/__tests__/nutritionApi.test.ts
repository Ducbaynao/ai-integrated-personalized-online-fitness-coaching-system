import { request } from '@/services/apiClient';
import { nutritionApi } from '@/features/nutrition/nutritionApi';
import { workoutExecutionApi } from '@/services/workoutExecutionApi';

jest.mock('@/services/apiClient', () => ({ request: jest.fn() }));

it('keeps the chart and AI catalog reads without manual diary writers', async () => {
  await nutritionApi.day('2026-10-13', 'Asia/Ho_Chi_Minh');
  await nutritionApi.catalogFoods();
  expect(request).toHaveBeenNthCalledWith(1, '/nutrition/days/2026-10-13?timezone=Asia%2FHo_Chi_Minh');
  expect(request).toHaveBeenNthCalledWith(2, '/nutrition/catalog/foods');
  for (const action of ['foods', 'createFood', 'updateFood', 'addItem', 'addCatalogItem', 'correct', 'corrections', 'confirm', 'trainerDay']) {
    expect(nutritionApi).not.toHaveProperty(action);
  }
  for (const action of ['logUnplanned', 'quickComplete', 'baselinePreview']) {
    expect(workoutExecutionApi).not.toHaveProperty(action);
  }
});
