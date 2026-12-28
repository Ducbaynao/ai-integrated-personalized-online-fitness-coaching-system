import { OTHER_NUTRIENT_LABEL, nutrientCodeLabel, nutrientName } from '@/localization/nutritionLabels';
describe('nutrientCodeLabel', () => {
  it('keeps the agreed wording and catalog unit for every known system code', () => {
    expect(nutrientCodeLabel('B07_ENERGY_KCAL')).toBe('Năng lượng (kcal)');
    expect(nutrientCodeLabel('B07_PROTEIN_G')).toBe('Protein (g)');
    expect(nutrientCodeLabel('B07_CARBOHYDRATE_G')).toBe('Carb (g)');
    expect(nutrientCodeLabel('B07_FAT_G')).toBe('Chất béo (g)');
  });

  it('uses one neutral label for an unrecognised, empty or prototype-named code, never the raw code', () => {
    for (const code of ['CUSTOM_FIBER_G', 'LEGACY_CODE_77', 'b07_energy_kcal', ' B07_ENERGY_KCAL', '', 'constructor', '__proto__', 'toString']) {
      expect(nutrientCodeLabel(code)).toBe(OTHER_NUTRIENT_LABEL);
        expect(typeof nutrientCodeLabel(code)).toBe('string');
    }
    expect(nutrientCodeLabel(undefined)).toBe(OTHER_NUTRIENT_LABEL);
    expect(nutrientCodeLabel(null)).toBe(OTHER_NUTRIENT_LABEL);
  });

  it('does not change how a name-bearing catalog nutrient is shown', () => {
    expect(nutrientName({ code: 'B07_FAT_G', name: 'Fat' })).toBe('Chất béo');
    expect(nutrientName({ code: 'CUSTOM_FIBER_G', name: 'Chất xơ hòa tan' })).toBe('Chất xơ hòa tan');
    expect(nutrientName({ code: 'constructor', name: 'Tên riêng' })).toBe('Tên riêng');
  });
});
