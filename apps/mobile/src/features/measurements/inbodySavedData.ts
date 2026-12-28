import { Measurement } from '@/types/measurement';
import { validMetricValue } from './bodyMetricData';
import { inbodyFields, type InbodyField } from './inbodySchema';
import type { SavedInbodyReport } from '@/services/inbodyReportApi';

export type SavedInbodyData = { name: string; history?: SavedInbodyReport['history']; values: Record<string, number | string | null>; sources: { label: string; measuredAt: string; method: string }[] };
// The report API includes these two header fields in addition to the form schema.
export const reportFields: InbodyField[] = [...inbodyFields,
  { key: 'weightKg', group: 'meta', label: 'Cân nặng', type: 'number', unit: 'kg', positive: true },
  { key: 'heightCm', group: 'meta', label: 'Chiều cao', type: 'number', unit: 'cm', positive: true },
];
/** Explicit identities only. MASS, fat-free mass and SMM are never aliases. */
export function savedInbodyData(name: string, rows: Record<string, Measurement | undefined>, report?: SavedInbodyReport | null): SavedInbodyData {
  const values: Record<string, number | string | null> = Object.fromEntries(reportFields.map(field => [field.key, null]));
  // A confirmed report is one complete snapshot. Do not fill its missing fields
  // from measurements taken at unrelated times or from an unaccepted AI draft.
  if (report?.id && report.version > 0) {
    const sources: SavedInbodyData['sources'] = [];
    for (const field of reportFields) {
      const raw = report.fields[field.key]?.trim();
      if (!raw) continue;
      if (field.type === 'number') {
        const numeric = Number(raw.replace(',', '.'));
        if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(raw) || !Number.isFinite(numeric) ||
          (field.positive && numeric <= 0) || validateInbodyDraft({ [field.key]: raw })) continue;
        values[field.key] = numeric;
      } else {
        values[field.key] = raw;
      }
      sources.push({ label: field.label, measuredAt: report.fields.measuredAt || '', method: 'Phiếu InBody đã xác nhận' });
    }
    if (!sources.length && report.history.length) {
      sources.push({label: 'Lịch sử thành phần cơ thể', measuredAt: '', method: 'Phiếu InBody đã xác nhận'});
    }
    return { name, values, sources, history: report.history };
  }
  const mapping = [
    ['weightKg', 'WEIGHT', 'KG', 'Cân nặng'], ['heightCm', 'HEIGHT', 'CM', 'Chiều cao'],
    ['bodyFatPercent', 'BODY_FAT_PERCENTAGE', 'PERCENT', 'Tỷ lệ mỡ'], ['bmi', 'BMI', 'SCORE', 'BMI đã lưu'],
  ];
  const sources: SavedInbodyData['sources'] = [];
  for (const [key, code, unit, label] of mapping) {
    values[key] = validMetricValue(rows[code], unit);
    const row = rows[code];
    if (row && values[key] !== null) sources.push({ label, measuredAt: row.measuredAt, method: row.methodName || row.sourceName || 'Chưa rõ nguồn' });
  }
  return { name, values, sources };
}
// Metadata, reference ranges, activity estimates and ratings are not body measurements.
export function hasExportableMeasurement(data: SavedInbodyData): boolean {
  if (!data.sources.length) return false;
  if (reportFields.some(field => {
    if (field.type !== 'number' || field.group === 'references' || field.group === 'exercise') return false;
    const value = data.values[field.key];
    return typeof value === 'number' && Number.isFinite(value) &&
      !validateInbodyDraft({ [field.key]: String(value) });
  })) return true;
  return data.history?.some(({ at, weightKg = '', smmKg = '', pbf = '' }) =>
    !!(weightKg.trim() || smmKg.trim() || pbf.trim()) &&
    !historyIssue([{ at, weightKg, smmKg, pbf }])
  ) ?? false;
}

type Issue = { group: string; key: string; message: string };

export function validateInbodyDraft(values: Record<string, string>): string | null {
  return fieldIssue(values)?.message ?? null;
}

function fieldIssue(values: Record<string, string>): Issue | null {
  for (const field of reportFields) {
    const issue = (message: string) => ({ group: field.group, key: field.key, message });
    const value = values[field.key]?.trim();
    if (!value) continue;
    if (field.type === 'number') {
      const number = Number(value.replace(',', '.'));
      if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(value) || !Number.isFinite(number) || (!field.signed && number < 0) || (field.positive && number <= 0) || (field.max != null && number > field.max)) return issue(`${field.label}: giá trị chưa hợp lệ.`);
    } else if (field.type === 'select' && !field.options?.some(option => option[0] === value)) return issue(`${field.label}: chọn trong danh sách.`);
    else if (field.type === 'datetime-local') { const parsed = new Date(value); if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.getFullYear() !== Number(value.slice(0, 4)) || parsed.getMonth() + 1 !== Number(value.slice(5, 7)) || parsed.getDate() !== Number(value.slice(8, 10)) || parsed.getHours() !== Number(value.slice(11, 13)) || parsed.getMinutes() !== Number(value.slice(14, 16))) return issue(`${field.label}: nhập ngày giờ hợp lệ theo dạng YYYY-MM-DDTHH:mm.`); }
    else if (value.length > (field.maxLength ?? 100)) return issue(`${field.label}: nội dung quá dài.`);
  }
  for (const field of inbodyFields.filter(field => field.key.startsWith('ref_') && field.key.endsWith('_low'))) {
    const lower = values[field.key], upper = values[field.key.replace(/_low$/, '_high')];
    if (lower?.trim() && upper?.trim() && Number(lower.replace(',', '.')) > Number(upper.replace(',', '.'))) return { group: field.group, key: field.key, message: 'Khoảng tham chiếu thấp không được lớn hơn khoảng cao.' };
  }
  return null;
}

export type InbodyHistoryDraft = { at: string; weightKg: string; smmKg: string; pbf: string };
/** Report history stays separate from the individual measurement journal. */
export function validateInbodyHistory(rows: InbodyHistoryDraft[]): string | null {
  return historyIssue(rows)?.message ?? null;
}

function historyIssue(rows: InbodyHistoryDraft[]): Issue | null {
  if (rows.length > 8) return { group: 'history', key: '0-at', message: 'Lịch sử bản nhập tối đa 8 lần đo.' };
  for (const [index, row] of rows.entries()) {
    if (!Object.values(row).some(value => value.trim())) continue;
    if (!row.at.trim() || validateInbodyDraft({ measuredAt: row.at })) return { group: 'history', key: index + '-at', message: `Lần ${index + 1}: chọn đủ ngày giờ đo hợp lệ.` };
    for (const [key, value] of Object.entries(row)) {
      if (key === 'at' || !value.trim()) continue;
      const number = Number(value.replace(',', '.'));
      if (!/^[+]?\d+(?:[.,]\d+)?$/.test(value.trim()) || !Number.isFinite(number) || (key === 'pbf' ? number < 0 || number > 100 : number <= 0))
        return { group: 'history', key: index + '-' + key, message: `Lần ${index + 1}: kiểm tra số đo và đơn vị.` };
    }
  }
  return null;
}

export function checkInbodyInput(fields: Record<string, string>, history: InbodyHistoryDraft[]): Issue | null {
  const issue = fieldIssue(fields) ?? historyIssue(history);
  if (issue) return issue;
  if (!Object.values(fields).some(value => value.trim()) &&
      !history.some(row => Object.values(row).some(value => value.trim()))) {
    return { group: '', key: '', message: 'Nhập ít nhất một thông tin trước khi lưu.' };
  }
  return null;
}
