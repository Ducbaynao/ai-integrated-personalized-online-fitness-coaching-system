import React from 'react';
import { Text, Pressable, StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { MealPlanDayTimeline } from '@/features/chatbot/MealPlanDayTimeline';
import { colors } from '@/design-system/tokens/colors';
import type { NutritionMealPlanDay } from '@/types/aiAgent';

it('renders chronological read-only yellow meal cards, preserves zero kcal and omits unknown kcal', async () => {
  const day = { meals: [
    { mealSlot: 'DINNER', time: '20:20', totalsComplete: false, totals: null,
      items: [{ itemId: 'fish', foodNameQuery: 'Cá hấp', quantity: 150, basis: 'GRAM' }] },
    { mealSlot: 'BREAKFAST', time: '08:15', totalsComplete: true, totals: { energyKcal: 0 },
      items: [{ itemId: 'water', foodNameQuery: 'Nước', quantity: 250, basis: 'MILLILITRE' }] },
  ] } as NutritionMealPlanDay;
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<MealPlanDayTimeline day={day} />); });
  const text = tree.root.findAllByType(Text).map(t => t.props.children).flat().join(' ');
  expect(text).toContain('08:15');
  expect(text).toContain('20:20');
  expect(text).not.toContain('Giờ ăn gợi ý');
  expect(text).toContain('0 kcal dự kiến');
  expect(text).toContain('Cá hấp (150 g)');
  expect(tree.root.findAllByType(Pressable)).toHaveLength(0);
  const yellowCards = tree.root.findAll(n => StyleSheet.flatten(n.props.style)?.borderColor === colors.dashboard.energyBorder);
  expect(yellowCards.length).toBeGreaterThanOrEqual(2);
  const firstText = tree.root.findByProps({ testID: 'wf-meal-timeline-row-1' }).findAllByType(Text).map(t => t.props.children).flat().join(' ');
  expect(firstText).toContain('Bữa sáng');
  const lastText = tree.root.findByProps({ testID: 'wf-meal-timeline-row-0' }).findAllByType(Text).map(t => t.props.children).flat().join(' ');
  expect(lastText).not.toContain('kcal');
});

it('keeps the saved meal title, portion label and known item kcal when the whole meal total is unknown', async () => {
  const day = { meals: [{ mealSlot: 'LUNCH', title: 'Bữa trưa tự chọn', totalsComplete: false, totals: null,
    items: [{ itemId: 'rice', foodName: 'Cơm gạo lứt', quantity: 1, basis: 'SERVING', portionLabel: 'bát nhỏ', computedNutrients: { energyKcal: 120 } }] }] } as NutritionMealPlanDay;
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<MealPlanDayTimeline day={day} />); });
  const text = tree.root.findAllByType(Text).map(t => t.props.children).flat().join(' ');
  expect(text).toContain('Bữa trưa tự chọn');
  expect(text).toContain('Cơm gạo lứt (1 bát nhỏ · 120 kcal)');
  expect(text).not.toContain('0 kcal dự kiến');
  await act(async () => { tree.unmount(); });
});
