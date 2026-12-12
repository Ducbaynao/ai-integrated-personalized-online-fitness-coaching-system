import { PlannerDayEditor } from '@/features/daily-diary/components/PlannerDayEditor';
import { moveTemplateDayPlan } from '@/features/daily-diary/components/templateCalendarDrag';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { nutritionLibraryPlan } from '@/services/plannerLibraryApi';
import { PlannerDaySummary } from '@/features/daily-diary/components/PlannerDaySummary';
import { DashboardPhase, MealPlanDayTimeline, TimelineRow } from '@/features/chatbot/MealPlanDayTimeline';
import type { MealPlanReferenceDetail } from '@/types/aiAgent';
import { normalizeTemplateDay, editMealFoods, buildTemplateTimeline, richPlannerMeal, withPlannerMealTimes, type PlannerDayDraft } from '@/features/daily-diary/plannerDraft';

it('preserves explicit times and meal identity before any timeline sorting', () => {
  const plan = { id: 'source', days: { '2027-01-31': { meals: [
    { mealId: 'later', mealSlot: 'SNACK', time: '16:10', items: [] },
    { mealId: 'earlier', mealSlot: 'SNACK', time: '08:15', items: [] },
  ] } }, findings: [] } as unknown as MealPlanReferenceDetail;
  const meals = nutritionLibraryPlan(plan).days['2027-01-31'].meals;
  expect(meals.map(m => [m.itemId, m.time])).toEqual([['later', '16:10'], ['earlier', '08:15']]);
});

it('updates the matching rich meal after reordering flat rows and clears only an explicitly cleared time', () => {
  const day = { title: '', workoutTime: '', exercises: [], meals: [
    { itemId: 'late', name: 'Late', food: 'Late food', time: '20:20', kcal: '' },
    { itemId: 'early', name: 'Early', food: 'Early food', time: '08:15', kcal: '' },
  ], nutritionDay: { meals: [
    { mealId: 'early', mealSlot: 'SNACK', time: '07:00', items: [] },
    { mealId: 'late', mealSlot: 'SNACK', items: [] },
  ] } } as unknown as PlannerDayDraft;
  const updated = withPlannerMealTimes(day);
  expect(updated.nutritionDay!.meals.map(m => [m.mealId, m.time])).toEqual([['early', '08:15'], ['late', '20:20']]);
  expect(buildTemplateTimeline(updated).map(row => richPlannerMeal(updated, row.itemId)?.mealId)).toEqual(['early', 'late']);
  expect(withPlannerMealTimes({ ...updated, meals: updated.meals.map(m => m.itemId === 'early' ? { ...m, time: '' } : m) }).nutritionDay!.meals[0].time).toBeUndefined();
});

it('does not present slot defaults as recorded meal times', () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<MealPlanDayTimeline day={{ meals: [{ mealSlot: 'LUNCH', items: [], totalsComplete: false, totals: null }] }} />); });
  expect(JSON.stringify(tree.toJSON())).toContain('Chưa chọn giờ');
  expect(JSON.stringify(tree.toJSON())).not.toContain('12:00');
  act(() => tree.unmount());
});

it('interleaves exercise and suggested meals by identity without recording the displayed clock', () => {
  const day = {
    title: 'Session', workoutTime: '18:00',
    exercises: [{ itemId: 'lift', id: 'lift', name: 'Squat', sets: '3', kind: 'reps', count: '10', load: '20', notes: 'Slow' }],
    meals: [
      { itemId: 'late', name: 'Late', food: 'Rice', time: '20:20', kcal: '' },
      { itemId: 'early', name: 'Early', food: 'Apple', time: '', kcal: '' },
    ],
    nutritionDay: { meals: [
      { mealId: 'early', title: 'Early', suggestedTime: '08:15', items: [{ foodName: 'Apple', quantity: 50, basis: 'GRAM' }] },
      { mealId: 'late', title: 'Late', time: '20:20', items: [{ foodName: 'Rice', quantity: null }] },
    ] },
  } as unknown as PlannerDayDraft;
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<PlannerDaySummary day={day} />); });
  const rows = tree.root.findAllByType(TimelineRow);
  expect(rows.map(row => row.props.time)).toEqual(['08:15', '18:00', '20:20']);
  expect(rows[0].props.suggested).toBe(true);
  expect(rows[0].props.testID).toBe('wf-meal-timeline-row-1');
  expect(JSON.stringify(tree.toJSON())).toContain('Apple (50 g)');
  expect(JSON.stringify(tree.toJSON())).not.toContain('Chưa rõ khẩu phần');
  expect(day.meals[1].time).toBe('');
  act(() => tree.unmount());
});

it('round trips multiple portions via calendar drag and library snapshot into the dashboard and current editor', async () => {
  const original = withPlannerMealTimes(editMealFoods({ title: '', workoutTime: '', exercises: [],
    meals: [{ itemId: 'breakfast', name: 'Sáng', time: '07:00', food: '', kcal: '' }] },
  'breakfast', [
    { itemId: 'oats', name: 'Yến mạch', quantity: '100', unit: 'g' },
    { itemId: 'milk', name: 'Sữa tươi', quantity: '200', unit: 'ml' },
    { itemId: 'banana', name: 'Chuối', quantity: '1', unit: 'quả' },
  ]));
  const moved = moveTemplateDayPlan({ '1': original },1,3)!;
  const day = normalizeTemplateDay(JSON.parse(JSON.stringify(moved['3'])));
  expect(day.nutritionDay?.meals[0].items).toEqual(original.nutritionDay?.meals[0].items);
  const changed = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<DashboardPhase.Provider value="future">
    <PlannerDaySummary day={day} />
  </DashboardPhase.Provider>); });
  expect(JSON.stringify(tree.toJSON())).toContain('Yến mạch (100 g), Sữa tươi (200 ml), Chuối (1 quả)');
  await act(async () => { tree.update(<PlannerDayEditor timeline date="2027-01-03" draft={day}
    onChange={changed} onClose={jest.fn()} onManage={jest.fn()} onLibrary={jest.fn()} />); });
  const tap = async (testID: string) => act(async () => { tree.root.findByProps({ testID }).props.onPress(); });
  await tap('timeline-card-breakfast');
  expect(tree.root.findByProps({ accessibilityLabel: 'Tên món 3' }).props.value).toBe('Chuối');
  await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Xóa món 2' }).props.onPress(); });
  await tap('template-item-modal-close');
  expect(changed).not.toHaveBeenCalled();
  await tap('timeline-card-breakfast');
  expect(tree.root.findByProps({ accessibilityLabel: 'Tên món 2' }).props.value).toBe('Sữa tươi');
  await act(async () => { tree.unmount(); });
});
