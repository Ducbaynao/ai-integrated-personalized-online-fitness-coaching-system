import { ORDINARY_INSTANT_TIMEZONE, parseExactInstant } from '@/localization/instantDisplay';


export const MESSAGE_GROUP_GAP_MS = 15 * 60 * 1000;
// Reuse the expensive locale formatters across history pages.
function buildFormatters(timeZone:string){
  return {
    day:new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}),
    clock:new Intl.DateTimeFormat('vi-VN',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),
    date:new Intl.DateTimeFormat('vi-VN',{timeZone,dateStyle:'medium'})
  };
}
const formatters=new Map<string,ReturnType<typeof buildFormatters>>();
export function messageTime(value: unknown, timezone = ORDINARY_INSTANT_TIMEZONE) {
  const instant = parseExactInstant(value);
  if (instant === null) return null;
  try {
    let fmt=formatters.get(timezone);
    if(!fmt){
      fmt=buildFormatters(timezone);
      if(formatters.size>=8)formatters.clear();
      formatters.set(timezone,fmt);
    }
    const day=fmt.day.formatToParts(instant);
    const part = (type: string) => day.find(item => item.type === type)?.value ?? '';
    return { instant, day: `${part('year')}-${part('month')}-${part('day')}`,
      clock:fmt.clock.format(instant),date:fmt.date.format(instant),
    };
  } catch { return null; }
}
export function messageSeparator(previous: unknown, current: unknown, timezone = ORDINARY_INSTANT_TIMEZONE) {
  const next = messageTime(current, timezone), before = messageTime(previous, timezone);
  if (!next) return null;
  if (!before || before.day !== next.day) return { kind: 'day' as const, label: (next.day===messageTime(new Date().toISOString(),timezone)?.day?'Hôm nay':next.date)+' · '+next.clock };
  if (next.instant - before.instant >= MESSAGE_GROUP_GAP_MS) return { kind: 'time' as const, label: next.clock };
  return null;
}

export function inboxTime(value: unknown, now = new Date()) {
  const msg = messageTime(value), today = messageTime(now.toISOString());
  if (!msg || !today) return '';
  if (msg.day === today.day) return msg.clock;
  if (Date.parse(today.day) - Date.parse(msg.day) === 86400000) return 'Hôm qua';
  const [year, month, day] = msg.day.split('-');
  return day + '/' + month + (today.day.startsWith(year) ? '' : '/' + year);
}
