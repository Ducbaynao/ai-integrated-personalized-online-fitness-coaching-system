import moment from 'moment-timezone';

export function readingTime(value?: string, zone?: string | null, dateOnly = false) {
  if (!value) return '—';
  const timezone = zone && moment.tz.zone(zone) ? zone : 'Asia/Ho_Chi_Minh';
  const reading = moment.tz(value, moment.ISO_8601, true, timezone);
  if (!reading.isValid()) return '—';
  const date = reading.year() === moment.tz(timezone).year() ? 'DD/MM' : 'DD/MM/YYYY';
  return reading.format(!dateOnly && value.includes('T') ? date + ' · HH:mm' : date);
}
