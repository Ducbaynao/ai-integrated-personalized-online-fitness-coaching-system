import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib/cjs/index.js';
import fontkit from '@pdf-lib/fontkit';
import { inbodyFields } from './inbodySchema';
import { reportFields, type SavedInbodyData } from './inbodySavedData';
import { formatInstantVietnam } from '@/localization/instantDisplay';

/** A4 layout follows the supplied numbered report; only accepted saved values enter it. */
export async function generateSavedInbodyPdf(data: SavedInbodyData, regularBytes: Uint8Array, boldBytes: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  const regular = await document.embedFont(regularBytes, { subset: true });
  const bold = await document.embedFont(boldBytes, { subset: true });
  document.setTitle('InBody · Số đo đã lưu'); document.setCreator('GymStar');
  const page = document.addPage([595.28, 841.89]);
  const mm = (value: number) => value * 72 / 25.4;
  const ink = rgb(0.19, 0.22, 0.24), gray = rgb(0.45, 0.48, 0.52), red = rgb(0.65, 0.05, 0.19);
  const text = (value: string, x: number, y: number, size = 7, strong = false, right = false, color = ink) => {
    const font = strong ? bold : regular;
    const safe = value.normalize('NFC').replace(/[\r\n\t]+/g, ' ');
    page.drawText(safe, { x: mm(x) - (right ? font.widthOfTextAtSize(safe, size) : 0), y: page.getHeight() - mm(y), size, font, color });
  };
  const line = (x: number, y: number, width: number, color = gray) => page.drawLine({ start: { x: mm(x), y: page.getHeight() - mm(y) }, end: { x: mm(x + width), y: page.getHeight() - mm(y) }, thickness: 0.4, color });
  const block = (number: number, title: string, x: number, y: number, width: number) => { page.drawCircle({ x: mm(x + 2), y: page.getHeight() - mm(y - 1), size: mm(2), color: red }); text(String(number), x + 1.2, y - 0.3, 5, true, false, rgb(1, 1, 1)); text(title, x + 6, y, 7.5, true); line(x, y + 2, width); };
  const value = (key: string, unit = '') => { const raw = data.values[key]; return typeof raw === 'number' && Number.isFinite(raw) ? raw.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + (unit ? ` ${unit}` : '') : typeof raw === 'string' && raw.trim() ? raw : '—'; };
  const row = (label: string, key: string, x: number, y: number, width: number, unit = '') => { text(label, x + 1, y, 6.2); text(value(key, unit), x + width - 1, y, 6.8, false, true); };
  const figure = (cx: number, top: number) => {
    const fill = rgb(0.87, 0.89, 0.91);
    page.drawCircle({ x: mm(cx), y: page.getHeight() - mm(top + 4), size: mm(3), color: fill });
    for (const [x, y, width, height] of [[cx - 4, top + 8, 8, 16], [cx - 10, top + 9, 4, 18], [cx + 6, top + 9, 4, 18], [cx - 5, top + 24, 4, 23], [cx + 1, top + 24, 4, 23]]) page.drawRectangle({ x: mm(x), y: page.getHeight() - mm(y + height), width: mm(width), height: mm(height), color: fill });
  };
  text('InBody', 10, 19, 23, true, false, red); text('BODY COMPOSITION REPORT', 11, 24, 6.3); text('GYMSTAR', 200, 14, 13, true, true);
  text(data.history ? 'Phiếu InBody đã lưu' : 'Số đo đã lưu · Các chỉ số có thời điểm riêng', 200, 21, 5.6, false, true); line(10, 27, 190, red);
  let infoX = 10;
  for (const [label, content, width] of [['Họ và tên', data.name || '—', 61], ['Chiều cao', value('heightCm', 'cm'), 25], ['Tuổi', '—', 16], ['Giới tính', '—', 25], ['Ngày giờ đo phiếu', value('measuredAt').replace('T', ' '), 63]] as [string, string, number][]) {
    text(label, infoX + 1, 32, 5.6); text(fitPdfText(content, regular, 6.3, mm(width - 2)), infoX + 1, 38, 6.3);
    if (infoX > 10) page.drawLine({ start: { x: mm(infoX), y: page.getHeight() - mm(29) }, end: { x: mm(infoX), y: page.getHeight() - mm(41) }, thickness: 0.3, color: gray });
    infoX += width;
  }
  line(10, 42, 190);
  const lx = 10, lw = 121, rx = 136, rw = 64;
  block(1, 'Thành phần cơ thể', lx, 49, lw);
  [['Nước toàn phần', 'totalBodyWaterL', 'L'], ['Protein', 'proteinKg', 'kg'], ['Khoáng chất', 'mineralsKg', 'kg'], ['Khối lượng mỡ', 'bodyFatMassKg', 'kg'], ['Cân nặng', 'weightKg', 'kg']].forEach(([label, key, unit], i) => row(label, key, lx, 56 + i * 6.6, lw, unit));
  block(2, 'Phân tích cơ và mỡ', lx, 94, lw);
  [['Cân nặng', 'weightKg', 'kg'], ['Cơ xương (SMM)', 'skeletalMuscleKg', 'kg'], ['Khối lượng mỡ', 'bodyFatMassKg', 'kg']].forEach(([label, key, unit], i) => row(label, key, lx, 103 + i * 9, lw, unit));
  block(3, 'Phân tích béo phì', lx, 135, lw); row('BMI đã lưu', 'bmi', lx, 144, lw, 'kg/m²'); row('Tỷ lệ mỡ cơ thể', 'bodyFatPercent', lx, 153, lw, '%');
  for (const [i, title] of ['Khối không mỡ từng vùng', 'Khối mỡ từng vùng'].entries()) {
    const x = lx + i * 62.5; block(4 + i, title, x, 167, 58.5); figure(x + 29, 174);
    for (const [part, px, py] of [['RA', x + 7, 188], ['LA', x + 42, 188], ['TR', x + 25, 207], ['RL', x + 7, 221], ['LL', x + 42, 221]] as [string, number, number][]) text(value((i ? 'fat_' : 'lean_') + part, 'kg'), px, py, 6);
  }
  block(6, 'Lịch sử thành phần cơ thể', lx, 236, lw);
  if (data.history?.length) {
    const positions = [lx + 1, lx + 38, lx + 67, lx + 95];
    ['Ngày giờ đo', 'Cân nặng (kg)', 'Cơ xương (kg)', 'Tỷ lệ mỡ (%)'].forEach((label, i) => text(label, positions[i], 243, 6, true));
    data.history.slice(0, 8).forEach((entry, index) => {
      [entry.at.replace('T', ' '), entry.weightKg, entry.smmKg, entry.pbf].forEach((item, i) => {
        text(fitPdfText(item?.replace('.', ',') || '—', regular, 6, mm(25)), positions[i], 248 + index * 5, 6);
      });
    });
  } else text('Chưa có lịch sử trên phiếu.', lx + 1, 244, 6.2);
  block(8, 'Điểm InBody', rx, 49, rw); text(value('score'), rx + 30, 65, 23, true); text('/100 · Chỉ hiển thị khi có nguồn', rx + 1, 74, 5.8);
  block(9, 'Kiểm soát cân nặng', rx, 89, rw); [['Cân nặng mục tiêu', 'targetWeightKg'], ['Điều chỉnh cân nặng', 'weightControlKg'], ['Điều chỉnh mỡ', 'fatControlKg'], ['Điều chỉnh cơ', 'muscleControlKg']].forEach(([label, key], i) => row(label, key, rx, 97 + i * 5.2, rw, 'kg'));
  block(10, 'Đánh giá béo phì', rx, 121, rw); row('Đánh giá BMI', 'bmiState', rx, 129, rw); row('Đánh giá tỷ lệ mỡ', 'pbfState', rx, 135, rw);
  block(11, 'Tỷ lệ eo / hông', rx, 146, rw); text(value('waistHipRatio'), rx + 2, 155, 11, true);
  block(12, 'Mỡ nội tạng', rx, 164, rw); text(value('visceralFatLevel'), rx + 2, 173, 10, true);
  block(13, 'Chỉ số nghiên cứu', rx, 182, rw); [['Khối không mỡ', 'fatFreeMassKg', 'kg'], ['BMR', 'bmrKcal', 'kcal'], ['Mức béo phì', 'obesityDegree', '%'], ['SMI', 'smi', 'kg/m²'], ['Năng lượng khuyến nghị', 'recommendedKcal', 'kcal']].forEach(([label, key, unit], i) => row(label, key, rx, 190 + i * 5, rw, unit));
  text('Calo hoạt động / 30 phút', rx, 220, 7, true);
  inbodyFields.filter(field => field.group === 'exercise').forEach((field, i) => { const x = rx + Math.floor(i / 10) * 32; text(field.label, x, 226 + (i % 10) * 2.7, 4.8); text(value(field.key), x + 30, 226 + (i % 10) * 2.7, 4.8, false, true); });
  block(14, 'Trở kháng điện (Ohm)', rx, 258, rw);
  const parts = ['RA', 'LA', 'TR', 'RL', 'LL'];
  ['kHz', ...parts].forEach((label, i) => text(label, rx + i * 10.8, 267, 5.3, true));
  [20, 100].forEach((frequency, i) => {
    text(String(frequency), rx, 274 + i * 5, 5.3);
    parts.forEach((part, j) => text(value(`imp_${frequency}_${part}`), rx + (j + 1) * 10.8, 274 + i * 5, 5.3));
  });
  line(10, 288, 190, red); text('Dữ liệu đã lưu · Dấu gạch là chưa có nguồn · Không tự tính điểm, BMR hoặc chuẩn đánh giá', 10, 293, 5.1);
  // Separate source page avoids pretending independently timed records were one InBody test.
  let sources = document.addPage([595.28, 841.89]);
  drawSourceText(sources, bold, 'Nguồn số đo đã lưu', 40, 790, 14);
  drawSourceText(sources, regular, fitPdfText('Họ và tên: ' + data.name, regular, 8, 515), 40, 766, 8);
  let y = 738;
  if (data.history) {
    // A saved report can contain more fields than fit on a single A4 page.
    drawSourceText(sources, regular, 'Phiếu InBody đã lưu · ' + value('measuredAt').replace('T', ' '), 40, y, 9);
    y -= 24;
    for (const field of reportFields) {
      if (data.values[field.key] == null) continue;
      if (y < 45) {
        sources = document.addPage([595.28, 841.89]);
        y = 790;
      }
      const label = field.label + ' · ' + value(field.key, field.unit);
      drawSourceText(sources, regular, fitPdfText(label, regular, 9, 515), 40, y, 9);
      y -= 17;
    }
  } else {
    for (const source of data.sources) {
      drawSourceText(sources, regular, fitPdfText(`${source.label} · ${formatInstantVietnam(source.measuredAt) ?? 'Chưa rõ thời điểm'} · ${source.method}`, regular, 9, 515), 40, y, 9);
      y -= 24;
    }
    drawSourceText(sources, regular, 'Mỗi chỉ số có nguồn và thời điểm đo riêng.', 40, y - 12, 8);
  }
  return document.save();
}
function fitPdfText(value: string, font: PDFFont, size: number, width: number) { let result = value.normalize('NFC').replace(/[\r\n\t]+/g, ' '); while (result && font.widthOfTextAtSize(result, size) > width) result = Array.from(result).slice(0, -1).join(''); return result === value ? result : result + '…'; }
function drawSourceText(page: PDFPage, font: PDFFont, text: string, x: number, y: number, size: number) { page.drawText(text, { x, y, font, size, color: rgb(0.19, 0.22, 0.24) }); }
