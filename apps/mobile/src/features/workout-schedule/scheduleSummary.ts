import moment from 'moment-timezone';

export function scheduleSummary(from: string, until: string | null, zone: string | null) {
  if (!zone || !moment.tz.zone(zone)) return 'Chưa xác định múi giờ · ' + moment.utc(from).format('DD/MM/YYYY HH:mm [UTC]');
  const start = moment(from).tz(zone);
  const end = until ? moment(until).tz(zone) : null;
  if (!start.isValid() || (end && !end.isValid())) return 'Chưa rõ thời gian';
  const shift = end && start.utcOffset() !== end.utcOffset();
  const first = start.format('DD/MM/YYYY · HH:mm') + (shift ? start.format(' [UTC]Z') : '');
  if (!end) return first;
  return first + ' – ' + end.format(start.isSame(end, 'day') ? 'HH:mm' : 'DD/MM/YYYY HH:mm')
    + (shift ? end.format(' [UTC]Z') : '') + ' · ' + end.diff(start, 'minutes') + ' phút';
}

export function localRange(start: string, end: string) {
  return moment.utc(start).format('DD/MM/YYYY · HH:mm') + ' – ' +
    moment.utc(end).format(start.slice(0, 10) === end.slice(0, 10) ? 'HH:mm' : 'DD/MM/YYYY HH:mm');
}

export function weeklySlot(start: string, end: string) {
  const day = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][moment.utc(start).day()];
  return day + ' · ' + localRange(start, end).split(' · ')[1];
}
