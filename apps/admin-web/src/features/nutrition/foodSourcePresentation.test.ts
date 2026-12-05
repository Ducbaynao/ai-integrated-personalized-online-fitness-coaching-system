import { expect, it } from 'vitest'
import { foodSourcePresentation } from './foodSourcePresentation.ts'
const source = { name: 'Rice', sourceName: 'USDA FoodData Central', sourceRelease: '2026', sourceRecordVersion: '1', sourceUrl: 'https://fdc.nal.usda.gov/food-details/123/nutrients', fdcId: 123, dataType: 'Foundation', sourceDate: '2026-12-04' }
it('never attributes explicit synthetic data to USDA, including metadata contradicting the name', () => {
  expect(foodSourcePresentation({ ...source, sourceRelease: 'QA-ONLY-SYNTHETIC-NOT-USDA' }).status).toBe('SYNTHETIC')
  expect(foodSourcePresentation({ ...source, name: 'SYNTHETIC NOT USDA' }).label).not.toBe('USDA FoodData Central')
})
it('distinguishes declaration, missing metadata and conflicts without claiming verification', () => {
  expect(foodSourcePresentation(source).status).toBe('DECLARED')
  expect(foodSourcePresentation({ ...source, sourceName: '' }).status).toBe('MISSING')
  expect(foodSourcePresentation({ ...source, sourceUrl: 'https://example.invalid/123' }).status).toBe('CONFLICT')
})
