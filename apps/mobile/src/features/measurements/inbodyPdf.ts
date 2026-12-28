import { PDFDocument, PDFFont, type RGB, rgb } from 'pdf-lib/cjs/index.js';
import fontkit from '@pdf-lib/fontkit';
import { inbodyGroups } from './inbodySchema';
import { regions, neck, extremities } from './bodyGeometry';
import { reportFields, type SavedInbodyData } from './inbodySavedData';
import { formatInstantVietnam } from '@/localization/instantDisplay';

export type PdfMark =
  | { kind: 'path'; d: string; x: number; y: number; scale: number; color: string }
  | { kind: 'text'; x: number; y: number; size: number; bold: boolean; text: string; color: string }
  | { kind: 'line'; x: number; y: number; x2: number; y2: number; thickness: number; color: string }
  | { kind: 'circle'; x: number; y: number; r: number; color: string }
  | { kind: 'rect'; x: number; y: number; width: number; height: number; color: string };

const cssColor = ({ red, green, blue }: RGB) =>
  '#' + [red, green, blue].map(n => Math.round(n * 255).toString(16).padStart(2, '0')).join('');

// Record the same positioned primitives that are sent to pdf-lib, including overflow pages.
function addPage(document: PDFDocument, bold: PDFFont, pages?: PdfMark[][]) {
  const page = document.addPage([595.28, 841.89]);
  const commands: PdfMark[] = [];
  pages?.push(commands);
  const top = (y: number) => page.getHeight() - y;
  type Point = { x: number; y: number };
  return {
    getHeight: () => page.getHeight(),
    path(d: string, x: number, y: number, scale: number, color: RGB) {
      page.drawSvgPath(d, { x, y: top(y), scale, color });
      if (pages) commands.push({ kind: 'path', d, x, y, scale, color: cssColor(color) });
    },
    drawText(text: string, args: Point & { size: number; font: PDFFont; color: RGB }) {
      page.drawText(text, args);
      const { x, y, size, font, color } = args;
      if (pages) commands.push({ kind: 'text', text, x, y: top(y), size, bold: font === bold, color: cssColor(color) });
    },
    drawLine(args: { start: Point; end: Point; thickness: number; color: RGB }) {
      page.drawLine(args);
      const { start, end, thickness, color } = args;
      if (pages) commands.push({ kind: 'line', x: start.x, y: top(start.y), x2: end.x, y2: top(end.y), thickness, color: cssColor(color) });
    },
    drawCircle(args: Point & { size: number; color: RGB }) {
      page.drawCircle(args);
      if (pages) commands.push({ kind: 'circle', x: args.x, y: top(args.y), r: args.size, color: cssColor(args.color) });
    },
    drawRectangle(args: Point & { width: number; height: number; color: RGB }) {
      page.drawRectangle(args);
      if (pages) commands.push({ kind: 'rect', ...args, y: top(args.y + args.height), color: cssColor(args.color) });
    },
  };
}

/** A4 layout follows the supplied numbered report; only accepted saved values enter it. */
export async function generateSavedInbodyPdf(data: SavedInbodyData, regularBytes: Uint8Array, boldBytes: Uint8Array, pages?: PdfMark[][]): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);
  const regular = await document.embedFont(regularBytes, { subset: true });
  const bold = await document.embedFont(boldBytes, { subset: true });
  document.setTitle('InBody · Số đo đã lưu'); document.setCreator('GymStar');
  const ink = rgb(.13,.12,.24), muted = rgb(.36,.35,.46), violet = rgb(.37,.25,.78);
  const orange = rgb(.68,.29,.1), soft = rgb(.957,.946,1), rule = rgb(.88,.87,.94);
  const sheets: ReturnType<typeof addPage>[] = [];
  let page: ReturnType<typeof addPage>;
  const { values } = data;
  const fields = new Map(reportFields.map(field => [field.key, field]));
  const present = (key: string) => values[key] != null && values[key] !== '';
  const number = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
  const value = (key: string) => {
    const field = fields.get(key), raw = values[key];
    if (typeof raw === 'number') return number(raw) + (field?.unit ? ' ' + field.unit : '');
    return field?.options?.find(([id]) => id === raw)?.[1] ?? String(raw ?? '');
  };
  const text = (content: string, x: number, y: number, size = 11, strong = false, color = ink, width = 525, right = false) => {
    const font = strong ? bold : regular;
    const safe = content.normalize('NFC').replace(/[\r\n\t]+/g, ' ');
    let label = safe;
    if (font.widthOfTextAtSize(label, size) > width) {
      const chars = Array.from(label);
      while (chars.length && font.widthOfTextAtSize(chars.join('') + '…', size) > width) chars.pop();
      label = chars.join('') + '…';
    }
    page.drawText(label, { x: right ? x - font.widthOfTextAtSize(label, size) : x, y: page.getHeight() - y, size, font, color });
  };
  const rect = (x: number, y: number, width: number, height: number, color = soft) =>
    page.drawRectangle({ x, y: page.getHeight() - y - height, width, height, color });
  const line = (x: number, y: number, x2: number, y2 = y, color = rule, thickness = .8) =>
    page.drawLine({ start: { x, y: page.getHeight() - y }, end: { x: x2, y: page.getHeight() - y2 }, color, thickness });
  const dot = (x: number, y: number, color = violet, size = 3) =>
    page.drawCircle({ x, y: page.getHeight() - y, size, color });
  const stamp = (s: string) => s.slice(0,10).split('-').reverse().join('/') + '  ' + s.slice(11,16);
  const start = (title: string) => {
    page = addPage(document, bold, pages);
    sheets.push(page);
    rect(0,0,596,6,violet);
    text('GYMSTAR',34,42,16,true,violet);
    text('InBody',340,42,12,true);
    text(data.history ? (values.measuredAt ? stamp(value('measuredAt')) : 'Phiếu đã xác nhận') : 'Số đo riêng lẻ',561,42,11,false,muted,165,true);
    text(title,34,83,24,true);
    text(data.name || 'GymStar',34,109,12,true,muted,330);
    if (present('heightCm')) text('Chiều cao   ' + value('heightCm'),561,109,11,false,muted,185,true);
  };
  const trends = [
    ['weightKg','weightKg','Cân nặng','kg'],
    ['smmKg','skeletalMuscleKg','Cơ xương','kg'],
    ['pbf','bodyFatPercent','Tỷ lệ mỡ','%'],
  ] as const;
  const history = [...(data.history ?? [])].sort((a,b) => a.at.localeCompare(b.at));
  // Only compare a dated snapshot with earlier observations on this report.
  const series = trends.map(([key, field, label, unit]) => {
    const points = new Map<string,number>();
    const at = String(values.measuredAt ?? '').slice(0,16);
    for (const entry of history) {
      const raw = entry[key]?.trim();
      const n = Number(raw?.replace(',', '.'));
      if (raw && Number.isFinite(n) && (key === 'pbf' ? n >= 0 && n <= 100 : n > 0))
        points.set(entry.at.slice(0,16), n);
    }
    const current = values[field];
    if (at && typeof current === 'number') points.set(at,current);
    const samples = Array.from(points).sort(([a],[b]) => a.localeCompare(b));
    const previous = samples.filter(([time]) => time < at).pop();
    const delta = previous && typeof current === 'number' ? current - previous[1] : null;
    return { label, unit, samples, previous, delta };
  });
  start('Phân tích thành phần cơ thể');
  const primary = ['weightKg','skeletalMuscleKg','bodyFatPercent','score'];
  const keys = [...primary,...reportFields.filter(f => f.type === 'number' && f.group !== 'references' && !primary.includes(f.key)).map(f => f.key)];
  const summary = keys.filter(k => present(k) && !/^(lean_|fat_)/.test(k)).slice(0,4);
  if (summary.length) rect(34,132,527,74);
  summary.forEach((key,i) => {
    const w = 527 / summary.length, x = 34 + w*i;
    if (i) line(x,146,x,192);
    const label = key === 'skeletalMuscleKg' ? 'Cơ xương' : fields.get(key)!.label;
    text(label,x+12,156,10,true,muted,w-20);
    text(value(key),x+12,187,Math.min(21,(w-20)/bold.widthOfTextAtSize(value(key),1)),true,key === 'score' ? violet : ink,w-19);
  });
  const parts = [
    ['RA','Tay phải',371,121,54,false], ['LA','Tay trái',483,121,54,true],
    ['TR','Thân mình',427,166,202,true], ['RL','Chân phải',405,281,351,false],
    ['LL','Chân trái',449,281,351,true],
  ] as const;
  const hasMeasurements = parts.some(([id]) => present('lean_'+id) || present('fat_'+id));
  let y = summary.length ? 244 : 151;
  text('Phân bố theo vùng',34,y,16,true);
  const marker = (x: number, cy: number, lean: boolean) => {
    if (lean) dot(x,cy,violet);
    else page.path('M0 -4 L4 0 L0 4 L-4 0 Z',x,cy,1,orange);
  };
  marker(330,y-4,true);
  text('Khối không mỡ',340,y,11,true,violet);
  marker(492,y-4,false);
  text('Khối mỡ',502,y,11,true,orange);
  const top = y+10, scale = .62, origin = 297.5 - 170*scale;
  const shade = hasMeasurements ? rgb(.59,.51,.85) : rgb(.81,.77,.94);
  const shadow = hasMeasurements ? rgb(.50,.42,.79) : rgb(.73,.68,.90);
  const faint = rgb(.71,.66,.86);
  page!.path('M170 19 C146 19 146 67 170 67 C194 67 194 19 170 19Z',origin,top,scale,shade);
  for (const d of [neck,...regions.map(r => r.d),extremities]) page!.path(d,origin,top,scale,shade);
  // Vector facets stay sharp at the maximum preview zoom.
  page!.path('M170 85L187 85L207 91Q216 97 212 115L205 143H170Z M170 148H204L196 190H170Z M170 195H196L206 223L177 236H170Z M205 230L178 242L183 318Q193 329 206 318L210 262Z M186 342H205L210 373L211 411H196L189 379Q184 362 186 342Z',origin,top,scale,shadow);
  let missing = false;
  for (const [id,label,px,py,level,right] of parts) {
    const lean = 'lean_'+id, fat = 'fat_'+id;
    const empty = !present(lean) && !present(fat);
    const leader = empty ? faint : violet;
    const x = right ? 439 : 34, base = top + level*scale;
    const tx = origin+(px-257)*scale, ty = top+py*scale;
    const elbow = right ? 392 : 203;
    line(right ? 439 : 156,base,elbow,base,leader);
    line(elbow,base,tx,ty,leader);
    dot(tx,ty,empty ? faint : rgb(1,1,1),4.5);
    dot(tx,ty,empty ? rgb(1,1,1) : violet);
    text(label,right ? 561 : x,base-7,12,true,ink,122,right);
    line(x,base,x+122);
    if (empty) {
      missing = true;
      text('—',right ? 561 : x,base+17,12,false,muted,122,right);
      continue;
    }
    const markerX = right
      ? 550 - Math.min(105, Math.max(...[lean,fat].map(k => bold.widthOfTextAtSize(value(k),12))))
      : x+4;
    let row = base+17;
    for (const key of [lean,fat]) {
      const measured = present(key);
      if (!measured) missing = true;
      const color = key === lean ? violet : orange;
      const labelValue = measured ? value(key) : '—';
      marker(markerX,row-4,key === lean);
      text(labelValue,right ? 561 : x+15,row,12,measured,measured ? color : muted,105,right);
      row += 19;
    }
  }
  if (missing) text('—  Chưa có số đo',34,top+284,10,false,muted);
  y += 322;
  const compared = series.filter(s => s.delta !== null);
  const details = ['totalBodyWaterL','proteinKg','mineralsKg','bodyFatMassKg','fatFreeMassKg','bmi','bmrKcal',...keys]
    .filter((k,i,all) => present(k) && !summary.includes(k) && all.indexOf(k) === i && !/^(lean_|fat_)/.test(k))
    .slice(0,6);
  const list = (x: number, title: string, rows: string[][]) => {
    if (!rows.length) return;
    text(title,x,y,14,true);
    rows.forEach(([label,v],i) => {
      const baseline = y+30+i*27;
      text(label,x,baseline,10,false,muted,151);
      text(v,x+248,baseline,10,true,ink,95,true);
      line(x,baseline+8,x+248);
    });
  };
  list(34,'Chỉ số bổ sung',details.map(k => [fields.get(k)!.label,value(k)]));
  if (compared.length) {
    const same = compared.every(s => s.previous![0] === compared[0].previous![0]);
    list(313,'So với lần đo trước',compared.map(s => [
      s.label + (same ? '' : ' · '+stamp(s.previous![0]).slice(0,10)),
      (s.delta! > 0 ? '+' : '') + number(s.delta!) + (s.unit === '%' ? ' điểm %' : ' kg'),
    ]));
    if (same) text(stamp(compared[0].previous![0]),313,y+48+27*compared.length,10,false,muted);
  }
  const graphs = series.filter(s => s.samples.length > 1);
  // Merge by minute so the table and plots use the same observations, including the current one.
  const times = [...new Set(series.flatMap(s => s.samples.map(([at]) => at)))].sort();
  const observations = times.map(at => [stamp(at), ...series.map(s => {
    const item = s.samples.find(([t]) => t === at);
    return item ? number(item[1]) : '—';
  })]);
  if (!hasMeasurements && !compared.length && history.length && observations.length) {
    const latest = observations[observations.length - 1];
    list(313,'Lần đo trên phiếu',[
      ['Ngày giờ',latest[0]],
      ...series.flatMap((s,i) => latest[i+1] === '—' ? [] : [[s.label,latest[i+1]+' '+s.unit]]),
    ]);
  }
  if (!data.history) {
    text('Thời điểm đo từng chỉ số',34,y,16,true);
    data.sources.forEach((s,i) => {
      text(s.label,34,y+39+i*43,12,true);
      text(formatInstantVietnam(s.measuredAt) ?? 'Chưa rõ thời điểm',561,y+39+i*43,12,false,muted,325,true);
      line(34,y+52+i*43,561);
    });
  }
  start('Nguồn số đo đã lưu');
  text(data.history ? 'Phân tích chi tiết  /  Phiếu InBody đã xác nhận' : 'Mỗi chỉ số có nguồn và thời điểm đo riêng.',34,142,12,true,violet);
  let x = 34;
  if (!data.history) {
    data.sources.forEach((s,i) => {
      const top = 179+i*94;
      rect(34,top,527,80);
      text(s.label,48,top+28,13,true);
      text(formatInstantVietnam(s.measuredAt) ?? 'Chưa rõ thời điểm',547,top+28,11,false,muted,260,true);
      text(s.method,48,top+59,11,false,ink,490);
    });
  } else {
    y = 176;
    const advance = () => {
      if (x === 313) { start('Phân tích chi tiết'); x = 34; }
      else x = 313;
      y = 176;
    };
    for (const [group,title] of inbodyGroups) {
      const rows = reportFields.filter(f => f.group === group && present(f.key));
      if (!rows.length) continue;
      if (y + 43 + Math.min(rows.length, 12)*23 > 780) advance();
      const heading = () => {
        rect(x,y,248,26);
        text(group === 'exercise' ? 'Năng lượng trong 30 phút' : title,x+7,y+18,10,true,violet,234);
        y += 46;
      };
      heading();
      for (const f of rows) {
        if (y > 775) { advance(); heading(); }
        const key = f.key, v = key === 'measuredAt' ? stamp(value(key)) : value(key);
        if (f.key === 'device' && bold.widthOfTextAtSize(v,10) > 143) {
          if (y > 730) { advance(); heading(); }
          text(f.label,x,y,10,false,muted);
          const chars = Array.from(v);
          while (chars.length) {
            let count = chars.length;
            while (count > 1 && bold.widthOfTextAtSize(chars.slice(0,count).join(''),10) > 248) count--;
            y += 15;
            text(chars.splice(0,count).join(''),x,y,10,true,ink,248);
          }
          y += 23;
          continue;
        }
        const width = Math.min(143,bold.widthOfTextAtSize(v,10)+3);
        text(f.label,x,y,10,false,ink,240-width);
        text(v,x+248,y,10,true,ink,width,true);
        y += 23;
      }
      y += 6;
    }
    const bars = reportFields.filter(({key}) => present(key) && present('ref_'+key+'_low') && present('ref_'+key+'_high')
      && Number(values['ref_'+key+'_high']) > Number(values['ref_'+key+'_low']));
    if (bars.length) {
      if (y+38+bars.length*54 > 780) advance();
      text('Khoảng tham chiếu trên phiếu',x,y+12,12,true,violet);
      y += 40;
      for (const {key,label} of bars) {
        const low = Number(values['ref_'+key+'_low']), high = Number(values['ref_'+key+'_high']);
        const ratio = (Number(values[key])-low)/(high-low);
        text(label,x,y,10,true,ink,138);
        text(value(key),x+248,y,10,true,ink,100,true);
        rect(x,y+10,248,5,rule); rect(x+80,y+10,88,5,rgb(.68,.59,.94));
        dot(x+Math.max(4,Math.min(244,80+88*ratio)),y+12.5,violet,4);
        text(number(low),x+80,y+30,9,false,muted,76,true);
        text(number(high),x+168,y+30,9,false,muted,76);
        y += 54;
      }
    }
  }
  if (graphs.length) start('Tiến trình đo');
  if (history.length && observations.length) {
    const separate = !graphs.length && (y > 750-observations.length*21 || x > 34);
    if (separate) start('Lịch sử trên phiếu');
    const tableY = graphs.length || separate ? 150 : y+16;
    const positions = [34,244,395,561];
    ['Ngày giờ đo','Cân nặng (kg)','Cơ xương (kg)','Tỷ lệ mỡ (%)'].forEach((s,i) => text(s,positions[i],tableY,10,true,violet,140,i>0));
    observations.forEach((row,i) => {
      const base = tableY+22+i*21;
      row.forEach((s,j) => text(s,positions[j],base,10,false,ink,140,j>0));
      line(34,base+6,561);
    });
    const chartTop = tableY+observations.length*21+44;
    graphs.forEach(({label,unit,samples},idx) => {
      const base = chartTop+idx*140;
      text(label+' ('+unit+')',34,base,13,true);
      const nums = samples.map(([,n]) => n);
      const lo = Math.min(...nums), hi = Math.max(...nums);
      line(34,base+96,561);
      const pts = samples.map(([time,n],i) => ({
        x: 60+475*i/(samples.length-1), y: base+88-(hi===lo ? 24 : 47*(n-lo)/(hi-lo)), time,n,
      }));
      pts.forEach((pt,i) => {
        if (i) line(pts[i-1].x,pts[i-1].y,pt.x,pt.y,violet,2);
        dot(pt.x,pt.y,violet,4);
        text(number(pt.n),pt.x-12,pt.y-11,10,true,violet,48);
        text(stamp(pt.time).slice(0,10),pt.x-23,base+113,8,false,muted,53);
      });
    });
  }
  sheets.forEach((sheet,i) => {
    page = sheet;
    line(34,799,561);
    text('GymStar   /   InBody',34,821,10,true,muted);
    text((i+1)+'   /   '+sheets.length,561,821,10,true,violet,100,true);
  });
  return document.save();
}
