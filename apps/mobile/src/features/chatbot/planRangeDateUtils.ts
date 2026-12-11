/**
 * Pure date-only (YYYY-MM-DD) arithmetic for [startDate, endExclusive) ranges.
 * Avoids `new Date(iso)` / UTC conversions so calendar dates never shift across timezones.
 */

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDateParts(iso: string | null | undefined): { year: number; month: number; day: number } | null {
  if (!iso || typeof iso !== 'string') return null;
  const match = ISO_DATE_RE.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) return null;
  return { year, month, day };
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function formatIsoDateParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDaysIso(iso: string | null | undefined, deltaDays: number): string | null {
  const parts = parseIsoDateParts(iso);
  if (!parts) return null;
  let { year, month, day } = parts;
  day += deltaDays;
  while (day > daysInMonth(year, month)) {
    day -= daysInMonth(year, month);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  while (day < 1) {
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
    day += daysInMonth(year, month);
  }
  return formatIsoDateParts(year, month, day);
}

export function enumerateIsoRange(
  startDate: string | null | undefined,
  endExclusive: string | null | undefined,
  maxDays = 366,
): string[] {
  if (!parseIsoDateParts(startDate) || !parseIsoDateParts(endExclusive)) return [];
  if (startDate! >= endExclusive!) return [];
  const out: string[] = [];
  let cur: string | null = startDate!;
  while (cur && cur < endExclusive! && out.length < maxDays) {
    out.push(cur);
    cur = addDaysIso(cur, 1);
  }
  return out;
}

export function inclusiveEndFromExclusive(endExclusive: string | null | undefined): string | null {
  return addDaysIso(endExclusive, -1);
}

export function groupIsoDatesByMonth(dates: string[]): { month: string; dates: string[] }[] {
  const groups: { month: string; dates: string[] }[] = [];
  const byMonth = new Map<string, string[]>();
  for (const d of dates) {
    const month = d.slice(0, 7);
    let arr = byMonth.get(month);
    if (!arr) {
      arr = [];
      byMonth.set(month, arr);
      groups.push({ month, dates: arr });
    }
    arr.push(d);
  }
  return groups;
}

/**
 * Pure date-only weekday index (0 = Monday .. 6 = Sunday) via Sakamoto's algorithm.
 * Zero Date/UTC conversion, safe for any Gregorian year and leap year.
 */
export function isoWeekdayMonZero(year: number, month: number, day: number): number {
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const y = month < 3 ? year - 1 : year;
  const sunZero =
    (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[month - 1] + day) % 7;
  return (sunZero + 6) % 7;
}

export function formatDisplayDateVi(iso: string | null | undefined): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) return iso ? String(iso) : '';
  return `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}/${parts.year}`;
}
