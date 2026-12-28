import { estimatedKcal } from '../features/chatbot/estimatedEnergy';

const item = { itemId: '1', quantity: 150, aiKcalPer100g: 130, basis: 'GRAM', resolutionStatus: 'CUSTOM_REFERENCE' };
const meal = { items: [item], totalsComplete: false };
it('weights by grams and rounds once per day', () => {
  expect(estimatedKcal([meal])).toBe(195);
  const small = { ...meal, items: [{ ...item, quantity: 1 }] };
  expect(estimatedKcal([small, small])).toBe(3);
});
it('does not turn unknown, edited or verified values into an AI estimate', () => {
  for (const patch of [{ quantity: null }, { aiKcalPer100g: null }, { basis: 'SERVING' },
    { aiKcalPer100g: 901 }, { resolutionStatus: 'NEEDS_RECALCULATION' }]) {
    expect(estimatedKcal([meal, { ...meal, items: [{ ...item, ...patch }] }])).toBeNull();
  }
  expect(estimatedKcal([{ ...meal, totalsComplete: true }])).toBeNull();
  expect(estimatedKcal([])).toBeNull();
});
