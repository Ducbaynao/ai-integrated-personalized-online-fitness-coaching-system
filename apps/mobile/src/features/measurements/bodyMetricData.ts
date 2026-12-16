import { Measurement, MetricDefinition } from '@/types/measurement';

export const bodyMetrics = [
  { code: 'CHEST_CIRCUMFERENCE', label: 'Vòng ngực', unit: 'CM', symbol: 'cm', side: 'left', top: 12 },
  { code: 'WAIST_CIRCUMFERENCE', label: 'Vòng eo', unit: 'CM', symbol: 'cm', side: 'left', top: 31 },
  { code: 'FOREARM_CIRCUMFERENCE', label: 'Cẳng tay', unit: 'CM', symbol: 'cm', side: 'left', top: 43 },
  { code: 'THIGH_CIRCUMFERENCE', label: 'Vòng đùi', unit: 'CM', symbol: 'cm', side: 'left', top: 54 },
  { code: 'ARM_CIRCUMFERENCE', label: 'Vòng tay', unit: 'CM', symbol: 'cm', side: 'right', top: 13 },
  { code: 'HIP_CIRCUMFERENCE', label: 'Vòng mông', unit: 'CM', symbol: 'cm', side: 'right', top: 39 },
  { code: 'CALF_CIRCUMFERENCE', label: 'Bắp chân', unit: 'CM', symbol: 'cm', side: 'right', top: 71 },
  { code: 'HEIGHT', label: 'Chiều cao', unit: 'CM', symbol: 'cm', side: 'right', top: 0 },
  { code: 'WEIGHT', label: 'Cân nặng', unit: 'KG', symbol: 'kg', side: 'left', top: 0 },
] as const;
export function validMetricValue(row: Measurement | undefined, unit: string): number | null {
  if (!row || row.supersededById || row.validationStatus !== 'VALID' || row.numericValue == null || !Number.isFinite(row.numericValue)) return null;
  const value = row.numericValue;
  if (row.unitCode === unit) return value;
  if (unit === 'KG' && (row.unitCode === 'G' || row.unitCode === 'B07_GRAM')) return value / 1000;
  if (unit === 'KG' && row.unitCode === 'LB') return value * 0.45359237;
  if (unit === 'CM' && row.unitCode === 'M') return value * 100;
  return null;
}
export function parseBodyMetric(text: string, metric: MetricDefinition): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^[0-9]+(?:\.[0-9]+)?$/.test(clean)) return null;
  const value = Number(clean);
  if (!Number.isFinite(value) || (metric.validMin != null && value < metric.validMin) || (metric.validMax != null && value > metric.validMax)) return null;
  return value;
}
export function bodyValueLabel(value: number | null) { return value == null ? '—' : value.toLocaleString('vi-VN', { maximumFractionDigits: 1 }); }
