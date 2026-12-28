import {rowKey} from './templateSlots';
import moment from 'moment-timezone';

type Slot = {
  localStart?: string; localEnd?: string; startUtcOffset?: string; endUtcOffset?: string;
  clientItemId?: string; day?: string; sessionId?:string;
};

function parse(local?: string, offset?: string) {
  if (!local || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):\d\d(?::\d\d(?:\.\d+)?)?$/.test(local) ||
      !offset || !/^(?:Z|[+-](?:(?:0\d|1[0-7]):[0-5]\d|18:00))$/.test(offset)) return;
  const time = moment.parseZone(local + offset, moment.ISO_8601, true);
  if (time.isValid()) return time;
}

// Decorate a copy. sourceIndex always addresses the original command or server row.
export function proposalSessionDisplay<T extends Slot>(items: readonly T[], viewerZone?: string | null) {
  const zone = viewerZone && moment.tz.zone(viewerZone) ? viewerZone : undefined;
  const ordered = items.map((item, sourceIndex) => {
    const start = parse(item.localStart, item.startUtcOffset);
    const end = parse(item.localEnd, item.endUtcOffset);
    const date = start?.format('DD/MM/YYYY');
    const calendar = zone ? start?.clone().tz(zone) : start;
    const calendarDate = calendar?.format('YYYY-MM-DD');
    const offsetChange = start && end && start.utcOffset() !== end.utcOffset();
    const overnight = date !== end?.format('DD/MM/YYYY');
    const time = !start ? 'Chưa rõ giờ tập' : start.format('HH:mm') + ' – ' +
      (end?.isAfter(start) ? end.format(overnight ? 'DD/MM/YYYY · HH:mm' : 'HH:mm') +
        (offsetChange ? ' (' + start.format('Z') + ' → ' + end.format('Z') + ')' : '') : 'Chưa rõ giờ kết thúc');
    return {
      item, sourceIndex, key: item.clientItemId || rowKey(item), instant: start?.valueOf(),
      date, calendarDate, localDate: start?.format('YYYY-MM-DD'), month: start?.format('M · YYYY'),
      time, label: date ? date + ' · ' + time : time,
      viewer: calendarDate !== start?.format('YYYY-MM-DD') ? calendar?.format('DD/MM/YYYY · HH:mm') : undefined,
    };
  }).sort((a,b) => (a.instant ?? Infinity) - (b.instant ?? Infinity) ||
    a.key.localeCompare(b.key) || a.sourceIndex - b.sourceIndex);
  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  const range = !first?.date || !last?.date ? 'Chưa đủ ngày tập' : ordered.length === 1 ? first.label :
    first.date === last.date ? first.date : first.date + ' – ' + last.date;
  return { ordered, first, last, range };
}

export type DisplayRow = ReturnType<typeof proposalSessionDisplay>['ordered'][number];
