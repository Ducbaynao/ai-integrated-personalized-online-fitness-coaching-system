import moment from 'moment-timezone';

export function sessionTime(start: string, end?: string | null) {
  const a = moment.parseZone(start);
  if (!a.isValid()) return 'Chưa rõ giờ tập';
  const day = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][a.day()];
  const label = day + ', ' + a.format('DD/MM/YYYY · HH:mm');
  if (!end) return label;
  const b = moment.parseZone(end);
  if (!b.isValid()) return label;
  const range = b.format(a.format('YYYYMMDD') === b.format('YYYYMMDD') ? 'HH:mm' : 'DD/MM/YYYY · HH:mm');
  const clocks = a.utcOffset() !== b.utcOffset() ? ' (' + a.format('Z') + ' → ' + b.format('Z') + ')' : '';
  return label + ' – ' + range + clocks + ' · ' + b.diff(a, 'minutes') + ' phút';
}

export function zonedSession(start: string, end: string | null, zone: string) {
  return sessionTime(moment.tz(start, zone).format(), end ? moment.tz(end, zone).format() : null);
}
