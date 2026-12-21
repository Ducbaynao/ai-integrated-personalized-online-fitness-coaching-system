import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { generateSavedInbodyPdf } from '@/features/measurements/inbodyPdf';
import { reportFields, savedInbodyData } from '@/features/measurements/inbodySavedData';
import { Measurement } from '@/types/measurement';

it('embeds the actual Vietnamese font and exports saved values plus separate provenance without report inventions', async () => {
  const fontRoot = dirname(require.resolve('@expo-google-fonts/be-vietnam-pro/package.json'));
  const regular = new Uint8Array(readFileSync(join(fontRoot, '400Regular/BeVietnamPro_400Regular.ttf')));
  const bold = new Uint8Array(readFileSync(join(fontRoot, '700Bold/BeVietnamPro_700Bold.ttf')));
  const reading = (code: string, value: number, unit: string) => ({ metricCode: code, numericValue: value, unitCode: unit, validationStatus: 'VALID', measuredAt: '2026-12-01T07:00:00Z', sourceName: 'Tài khoản QA tổng hợp', methodName: 'Cân cá nhân' }) as Measurement;
  const data = savedInbodyData('QA tổng hợp · Nguyễn Ánh Hữu', { WEIGHT: reading('WEIGHT', 62.8, 'KG'), HEIGHT: reading('HEIGHT', 173.5, 'CM'), BODY_FAT_PERCENTAGE: reading('BODY_FAT_PERCENTAGE', 17.2, 'PERCENT') });
  const bytes = await generateSavedInbodyPdf(data, regular, bold);
  const document = await PDFDocument.load(bytes);
  expect(document.getPageCount()).toBe(2); expect(document.getTitle()).toBe('InBody · Số đo đã lưu');
  expect(data.values.skeletalMuscleKg).toBeNull(); expect(data.values.bmrKcal).toBeNull(); expect(data.values.bmi).toBeNull();
  if (process.env.GYMSTAR_PDF_EVIDENCE) writeFileSync(process.env.GYMSTAR_PDF_EVIDENCE, bytes);
});

it('paginates a complete saved report including impedance and eight history readings', async () => {
  const fontRoot = dirname(require.resolve('@expo-google-fonts/be-vietnam-pro/package.json'));
  const regular = new Uint8Array(readFileSync(join(fontRoot, '400Regular/BeVietnamPro_400Regular.ttf')));
  const bold = new Uint8Array(readFileSync(join(fontRoot, '700Bold/BeVietnamPro_700Bold.ttf')));
  const fields = Object.fromEntries(reportFields.filter(field => field.type === 'number').map(field => [field.key, '1']));
  const history = Array.from({ length: 8 }, (_, i) => ({ at: `2026-12-0${i + 1}T09:45`, pbf: '22,5' }));
  const data = savedInbodyData('QA', {}, { id: 'report', version: 1, fields, history, savedAt: null });
  expect(data.history).toEqual(history);
  expect(data.values.imp_20_RA).toBe(1);
  const pdf = await PDFDocument.load(await generateSavedInbodyPdf(data, regular, bold));
  expect(pdf.getPageCount()).toBeGreaterThanOrEqual(3);
});
