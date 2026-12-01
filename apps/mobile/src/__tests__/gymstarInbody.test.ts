import { personalAge } from '@/features/student/personalProfileData';
import { inbodyFields } from '@/features/measurements/inbodySchema';
import { savedInbodyData, validateInbodyDraft, validateInbodyHistory } from '@/features/measurements/inbodySavedData';
import { parseBodyMetric, validMetricValue } from '@/features/measurements/bodyMetricData';
import { Measurement, MetricDefinition } from '@/types/measurement';

it('validates optional draft history without inventing times, weights or SMM', () => {
  const row = { at: '2028-02-29T12:00', weightKg: '72,5', smmKg: '', pbf: '0' };
  expect(validateInbodyHistory([row])).toBeNull();
  expect(validateInbodyHistory([{ ...row, at: '2026-02-30T12:00' }])).not.toBeNull();
  expect(validateInbodyHistory([{ ...row, at: '' }])).not.toBeNull();
  expect(validateInbodyHistory([{ ...row, smmKg: '0' }])).not.toBeNull();
  expect(validateInbodyHistory([{ ...row, pbf: '101' }])).not.toBeNull();
  expect(validateInbodyHistory(Array.from({ length: 9 }, () => row))).not.toBeNull();
});

it('retains the full schema while keeping muscle mass, percentages and unknown values distinct', () => {
  expect(inbodyFields).toHaveLength(92); expect(new Set(inbodyFields.map(field => field.key)).size).toBe(92);
  const row = { validationStatus: 'VALID', numericValue: 60, unitCode: 'KG', measuredAt: '2026-12-01T00:00:00Z' } as Measurement;
  const data = savedInbodyData('Synthetic QA', { WEIGHT: row, MUSCLE_MASS: row, PROTEIN_PERCENTAGE: { ...row, unitCode: 'PERCENT' } });
  expect(data.values.weightKg).toBe(60); expect(data.values.skeletalMuscleKg).toBeNull(); expect(data.values.proteinKg).toBeNull(); expect(data.values.score).toBeNull(); expect(data.values.bmrKcal).toBeNull();
  expect(validMetricValue({ ...row, numericValue: null }, 'KG')).toBeNull(); expect(validMetricValue({ ...row, validationStatus: 'SUSPECT' }, 'KG')).toBeNull(); expect(validMetricValue({ ...row, unitCode: 'LB' }, 'KG')).toBeCloseTo(27.2155);
  expect(parseBodyMetric('', { validMin: 20 } as MetricDefinition)).toBeNull(); expect(parseBodyMetric('0', { validMin: 20 } as MetricDefinition)).toBeNull();
});
it('validates signed controls, ranges, unknown and device values without inventing report data', () => {
  expect(validateInbodyDraft({ weightControlKg: '-2,5', skeletalMuscleKg: '30', bodyFatPercent: '' })).toBeNull();
  expect(validateInbodyDraft({ bodyFatPercent: '101' })).not.toBeNull();
  expect(validateInbodyDraft({ measuredAt: '2026-02-30T12:00' })).not.toBeNull();
  expect(validateInbodyDraft({ measuredAt: '2028-02-29T12:00' })).toBeNull();
  expect(validateInbodyDraft({ ref_weightKg_low: '80', ref_weightKg_high: '60' })).not.toBeNull();
});


it('shows age from calendar dates without changing the stored birth date or inventing a missing age', () => {
  expect(personalAge('1995-12-02', '2026-12-01')).toBe(30);
  expect(personalAge('1995-12-01', '2026-12-01')).toBe(31);
  expect(personalAge('', '2026-12-01')).toBeNull();
  expect(personalAge('2026-12-02', '2026-12-01')).toBeNull();
  expect(personalAge('2026-02-30', '2026-12-01')).toBeNull();
});
