import { foodQuantity } from '../features/nutrition/foodQuantity';
import { minimumAge } from '../features/shared/useCoachingRefresh';

test('legacy weights do not become servings', () => {
  const item = { kind:'LEGACY', servings:100, servingLabel:null, quantityBasis:null, gramWeight:100 } as const;
  expect(foodQuantity(item)).toBe('100 g');
  expect(foodQuantity({...item, gramWeight:null})).toBe('Chưa định lượng');
  expect(foodQuantity({...item,quantityBasis:'MILLILITRE'})).toBe('100 ml');
  expect(foodQuantity({...item,quantityBasis:'SERVING',servings:1.5})).toBe('1,5 khẩu phần');
});

test('only accelerate visible inbox queries', () => {
  expect(minimumAge('/personalize',['planner-proposals'])).toBe(2000);
  expect(minimumAge('/personalize',['daily-diary','month-schedule'])).toBe(14000);
  expect(minimumAge('/appointments',['planner-proposals'])).toBe(14000);
});
