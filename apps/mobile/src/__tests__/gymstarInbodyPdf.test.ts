import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { generateSavedInbodyPdf, type PdfMark } from '@/features/measurements/inbodyPdf';
import { reportFields, savedInbodyData } from '@/features/measurements/inbodySavedData';
import { Measurement } from '@/types/measurement';

// Legend diamonds are also vector paths. Only the body uses the shared scaled coordinates.
const shapes = (marks: PdfMark[]) => marks.filter(m => m.kind === 'path').filter(m => m.scale !== 1);

it('embeds the actual Vietnamese font and exports saved values plus separate provenance without report inventions', async () => {
  const fontRoot = dirname(require.resolve('@expo-google-fonts/be-vietnam-pro/package.json'));
  const regular = new Uint8Array(readFileSync(join(fontRoot, '400Regular/BeVietnamPro_400Regular.ttf')));
  const bold = new Uint8Array(readFileSync(join(fontRoot, '700Bold/BeVietnamPro_700Bold.ttf')));
  const reading = (code: string, value: number, unit: string) => ({ metricCode: code, numericValue: value, unitCode: unit, validationStatus: 'VALID', measuredAt: '2026-12-01T07:00:00Z', sourceName: 'Tài khoản QA tổng hợp', methodName: 'Cân cá nhân' }) as Measurement;
  const data = savedInbodyData('QA tổng hợp · Nguyễn Ánh Hữu', { WEIGHT: reading('WEIGHT', 62.8, 'KG'), HEIGHT: reading('HEIGHT', 173.5, 'CM'), BODY_FAT_PERCENTAGE: reading('BODY_FAT_PERCENTAGE', 17.2, 'PERCENT') });
  const preview: PdfMark[][] = [];
  const bytes = await generateSavedInbodyPdf(data, regular, bold, preview);
  const figure = shapes(preview[0]);
  expect(figure.length).toBeGreaterThan(0);
  const heading = preview[0].find(m => m.kind === 'text' && m.text === 'Thời điểm đo từng chỉ số');
  expect(heading!.y).toBeGreaterThan(figure[0].y + 440 * figure[0].scale);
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
  const pages: PdfMark[][] = [];
  const pdf = await PDFDocument.load(await generateSavedInbodyPdf(data, regular, bold, pages));
  expect(pages.length).toBe(pdf.getPageCount());
  expect(pages[0]).toContainEqual(expect.objectContaining({ kind: 'text', text: 'InBody' }));
  expect(pages[1]).toContainEqual(expect.objectContaining({ kind: 'text', text: 'Nguồn số đo đã lưu' }));
  expect(pdf.getPageCount()).toBeGreaterThanOrEqual(3);
});

it('renders segment paths, measured comparisons, ranges and a dated progression without filling missing regions', async () => {
  const root = dirname(require.resolve('@expo-google-fonts/be-vietnam-pro/package.json'));
  const regular = readFileSync(join(root,'400Regular/BeVietnamPro_400Regular.ttf'));
  const bold = readFileSync(join(root,'700Bold/BeVietnamPro_700Bold.ttf'));
  const fields = { measuredAt:'2026-12-22T08:30', heightCm:'172', weightKg:'68.8', score:'78',
    skeletalMuscleKg:'30.6', bodyFatPercent:'19.8', totalBodyWaterL:'40.4', proteinKg:'10.9',
    mineralsKg:'3.9', bodyFatMassKg:'13.6', bmi:'23.3', bmrKcal:'1562', ref_weightKg_low:'58', ref_weightKg_high:'74',
    lean_RA:'3.2', lean_LA:'3.1', lean_TR:'25.4', lean_RL:'9.2', lean_LL:'9.1',
    fat_RA:'0.7', fat_LA:'0.7', fat_TR:'6.8', fat_RL:'2.5', bmiState:'normal' };
  const history = ['11','09','10'].map((month,i) => ({
    at:'2026-'+month+'-22T08:30',weightKg:['69.4','71','70'][i], smmKg:['30.3','29','30'][i],pbf:['20.6','22','21'][i],
  }));
  const data = savedInbodyData('Minh Anh',{}, {id:'qa',version:1,fields,history,savedAt:null});
  const pages: PdfMark[][] = [];
  const bytes = await generateSavedInbodyPdf(data,regular,bold,pages);
  const labels = pages.map(p => p.flatMap(m => m.kind === 'text' ? [m.text] : []));
  expect(pages[0].some(m => m.kind === 'path')).toBe(true);
  expect(labels[0]).toEqual(expect.arrayContaining(['-0,6 kg','+0,3 kg','-0,8 điểm %']));
  expect(labels[1]).toContain('Bình thường');
  expect(labels[2]).toContain('Tiến trình đo');
  expect(labels[2].filter(label => label === '68,8')).toHaveLength(2);
  const sparse: typeof pages = [];
  await generateSavedInbodyPdf(savedInbodyData('QA',{}, {
    id:'sparse',version:1,fields:{weightKg:'63',measuredAt:'2026-12-22T08:30'},
    history:[{at:'2026-12-22T08:30',weightKg:'63'}], savedAt:null,
  }),regular,bold,sparse);
  expect(sparse).toHaveLength(2);
  expect(shapes(sparse[0]).map(m => m.d)).toEqual(shapes(pages[0]).map(m => m.d));
  expect(shapes(sparse[0])[0].color).not.toEqual(shapes(pages[0])[0].color);
  const regionLabels = ['Tay phải','Tay trái','Thân mình','Chân phải','Chân trái','Khối không mỡ','Khối mỡ'];
  const sparseLabels = sparse[0].flatMap(m => m.kind === 'text' ? [m.text] : []);
  expect(sparseLabels).toEqual(expect.arrayContaining(regionLabels));
  expect(sparseLabels.filter(s => s === '—')).toHaveLength(5);
  expect(sparseLabels.filter(s => s === '—  Chưa có số đo')).toHaveLength(1);
  expect(sparseLabels).not.toContain('Chưa có số đo từng vùng');
  expect(labels[0].filter(s => s === '—')).toHaveLength(1);
  const partial: typeof pages = [];
  await generateSavedInbodyPdf(savedInbodyData('QA',{}, {
    id:'partial', version:1, fields:{lean_RA:'3.2',fat_TR:'0'}, history:[], savedAt:null,
  }),regular,bold,partial);
  const partialLabels = partial[0].flatMap(m => m.kind === 'text' ? [m.text] : []);
  expect(partialLabels).toEqual(expect.arrayContaining([...regionLabels,'3,2 kg','0 kg']));
  expect(partialLabels.filter(s => s === '—')).toHaveLength(5);
  const full: typeof pages = [];
  await generateSavedInbodyPdf(savedInbodyData('QA',{}, {
    id:'full',version:1,fields:{...fields,fat_LL:'2.4'},history:[],savedAt:null,
  }),regular,bold,full);
  const fullLabels = full[0].flatMap(m => m.kind === 'text' ? [m.text] : []);
  expect(fullLabels).toEqual(expect.arrayContaining([...regionLabels,'2,4 kg']));
  expect(fullLabels.some(s => s.startsWith('—'))).toBe(false);
  expect(sparse.flat().some(m => m.kind === 'text' && ['Điểm InBody','Tiến trình đo'].includes(m.text))).toBe(false);
  expect(sparse[0].some(m => m.kind === 'text' && m.text === 'So với lần đo trước')).toBe(false);
  expect(pages[0].filter(m => m.kind === 'text' && m.text === '2,5 kg')).toHaveLength(1);
  if (process.env.GYMSTAR_SAMPLE_PDF) writeFileSync(process.env.GYMSTAR_SAMPLE_PDF,bytes);
});
