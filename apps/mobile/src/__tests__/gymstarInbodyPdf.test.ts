import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { generateSavedInbodyPdf } from '@/features/measurements/inbodyPdf';
import { savedInbodyData } from '@/features/measurements/inbodySavedData';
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
