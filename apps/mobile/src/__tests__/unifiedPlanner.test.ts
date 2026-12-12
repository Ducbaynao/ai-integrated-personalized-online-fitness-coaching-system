import { editFoodFields, editMealFoods, withPlannerMealTimes, workflowDayToPlannerDayDraft } from '@/features/daily-diary/plannerDraft';

const nutritionDay = { date: '2026-12-12', totalsComplete: true, totals: { energyKcal: 300 }, meals: [
  { mealId: 'breakfast', mealSlot: 'BREAKFAST', time: '08:15', totalsComplete: true, totals: { energyKcal: 300 },
    items: [{ itemId: 'egg', foodName: 'Egg', quantity: 2, basis: 'SERVING', computedNutrients: { energyKcal: 300 } }] },
] };

it('keeps breakfast on a workout rest day and invalidates only edited facts', () => {
  const day = workflowDayToPlannerDayDraft({ isRestDay: true, nutritionDay });
  expect(day.meals[0]).toMatchObject({ itemId: 'breakfast', time: '08:15', kcal: '300' });
  expect(day.exercises).toEqual([]);
  const edited = editMealFoods(day, 'breakfast', [{ itemId: 'egg', name: 'Rice', quantity: '1', unit: 'bowl' }]);
  expect(edited.nutritionDay).toMatchObject({ totals: null, fullyValidated: false, validationStatus: 'UNVERIFIED' });
  expect(edited.nutritionDay?.meals[0].items[0]).toMatchObject({ itemId: 'egg', computedNutrients: null, quantity: 1, resolutionStatus: 'CUSTOM_REFERENCE' });
  expect(withPlannerMealTimes({ ...day, meals: [] }).nutritionDay?.meals).toEqual([]);
  expect(day.nutritionDay).toEqual(nutritionDay);
});

it('adds meals to the same day as exercises without flattening the source', () => {
  const day = workflowDayToPlannerDayDraft({ isRestDay: false, exercises: [{ name: 'Squat', time: '18:00' }], nutritionDay });
  expect(day.exercises[0].name).toBe('Squat');
  expect(withPlannerMealTimes(day).nutritionDay?.meals[0].items).toEqual(nutritionDay.meals[0].items);
});

const recipe = [
  { itemId: 'a', name: 'Yến mạch', quantity: '100', unit: 'g' },
  { itemId: 'b', name: 'Sữa tươi', quantity: '200', unit: 'ml' },
  { itemId: 'c', name: 'Chuối', quantity: '1', unit: 'quả' },
];
const breakfast = { title: '', workoutTime: '', exercises: [],
  meals: [{ itemId: 'meal', name: 'Sáng', time: '07:00', food: 'Cơm, cá', kcal: '520' }] };
const create = (rows = recipe) => withPlannerMealTimes(editMealFoods(breakfast, 'meal', rows));

it.each([1,3,7])('round trips %i separate foods in one meal', count => {
  const rows = Array.from({ length: count }, (_, i) => ({ ...recipe[i % 3], itemId: String(i) }));
  const day = create(rows);
  const reopened = JSON.parse(JSON.stringify(day));
  expect(reopened.meals).toHaveLength(1);
  expect(reopened.nutritionDay.meals[0].time).toBe('07:00');
  expect(reopened.nutritionDay.meals[0].items.map(editFoodFields)).toEqual(rows);
  expect(editMealFoods(reopened, 'meal', rows)).toBe(reopened);
});
it.each([0,1,2])('removes item %i without reassigning surviving identities', i => {
  const rows = recipe.filter((_, n) => n !== i);
  const edited = editMealFoods(create(), 'meal', rows);
  expect(edited.nutritionDay?.meals[0].items.map(editFoodFields)).toEqual(rows);
  expect(edited.meals[0].food).toEqual(rows.map(row => row.name).join(', '));
});
it('preserves unknown portions and literal commas, and rejects empty and invalid edits', () => {
  const legacy = { itemId: 'old', name: 'Cơm, cá', quantity: '', unit: '' };
  const day = create([legacy, ...recipe]);
  expect(day.nutritionDay?.meals[0].items[0]).toMatchObject({ foodNameQuery: legacy.name, quantity: null });
  expect(day.meals[0].kcal).toBe('');
  expect(() => editMealFoods(day,'meal',[])).toThrow();
  expect(() => create([{ ...recipe[0], quantity: '-1' }])).toThrow();
  expect(() => create([recipe[0],recipe[0]])).toThrow();
  const changed = editMealFoods(day,'meal',[legacy,{ ...recipe[1], quantity: '0,5', unit: 'l' }]);
  expect(changed.nutritionDay?.meals[0].items[1]).toMatchObject({ quantity: 0.5, portionLabel: 'l', computedNutrients: null });
});
it('preserves AI evidence on unchanged food and clears stale totals', () => {
  const day = workflowDayToPlannerDayDraft({ isRestDay: true, nutritionDay });
  const egg = day.nutritionDay!.meals[0].items[0];
  const edited = editMealFoods(day,'breakfast',[...recipe,editFoodFields(egg)]);
  expect(edited.nutritionDay?.meals[0].items[3].computedNutrients).toEqual(egg.computedNutrients);
  expect(edited.meals[0].kcal).toBe('');
  expect(edited.nutritionDay?.meals[0].totals).toBeNull();
});

it('changes one of two equal names without carrying catalog references to a replacement', () => {
  const day = create([recipe[0],{ ...recipe[0], itemId: 'other' }]);
  const first = day.nutritionDay!.meals[0].items[0];
  first.catalogFoodId = 'original';
  const updated = editMealFoods(day,'meal',[{ ...recipe[0], name: 'Gạo' },{ ...recipe[0], itemId: 'other' }]);
  expect(updated.nutritionDay?.meals[0].items[0].catalogFoodId).toBeUndefined();
  expect(updated.nutritionDay?.meals[0].items[1]).toEqual(day.nutritionDay!.meals[0].items[1]);
  expect(first.catalogFoodId).toBe('original');
});
