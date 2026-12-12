import { ORDINARY_INSTANT_TIMEZONE, parseExactInstant } from '@/localization/instantDisplay';

/** Initial owner-QA implementation choice, not a rule inferred from the reference app. */
export const MESSAGE_GROUP_GAP_MS = 2 * 60 * 60 * 1000;
export function messageTime(value: unknown, timezone = ORDINARY_INSTANT_TIMEZONE) {
  const instant = parseExactInstant(value);
  if (instant === null) return null;
  try {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date(instant));
    const part = (type: string) => day.find(item => item.type === type)?.value ?? '';
    return { instant, day: `${part('year')}-${part('month')}-${part('day')}`,
      clock: new Intl.DateTimeFormat('vi-VN', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant)),
      date: new Intl.DateTimeFormat('vi-VN', { timeZone: timezone, dateStyle: 'medium' }).format(new Date(instant)),
    };
  } catch { return null; }
}
export function messageSeparator(previous: unknown, current: unknown, timezone = ORDINARY_INSTANT_TIMEZONE) {
  const next = messageTime(current, timezone), before = messageTime(previous, timezone);
  if (!next) return null;
  if (!before || before.day !== next.day) return { kind: 'day' as const, label: next.date };
  if (next.instant - before.instant >= MESSAGE_GROUP_GAP_MS) return { kind: 'time' as const, label: next.clock };
  return null;
}
