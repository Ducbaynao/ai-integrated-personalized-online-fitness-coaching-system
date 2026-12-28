import moment from 'moment-timezone';
import type { PlannerTemplate } from '@/services/monthlyPlannerApi';
import { validProposalOffsets } from './proposalTime';

export type Row = { day: string; sessionId?: string; date: string; start: string; end: string };

export function rowKey(row:{day?:string;sessionId?:string}) {
  return row.sessionId ? row.day+'#'+row.sessionId : row.day??'';
}

export function exercisesFor(data:PlannerTemplate['days'][string],id?:string){
  return data.exercises.filter(row=>id ? row.sessionId===id :
    !data.workoutSessions?.some(session=>session.id===row.sessionId))
    .sort((a,b)=>(a.order??0)-(b.order??0));
}

export function templateRows(template: PlannerTemplate, start: string): Row[] {
  const origin = moment.utc(start, 'YYYY-MM-DD', true);
  if (!origin.isValid()) return [];
  return Object.entries(template.days).filter(([, day]) => day.exercises.length > 0).flatMap(([day, data]) => {
    const offset = template.templateKind === 'DATED_RANGE'
      ? moment.utc(day, 'YYYY-MM-DD', true).diff(moment.utc(template.startDate, 'YYYY-MM-DD', true), 'days')
      : Number(day) - 1;
    const date=origin.clone().add(offset,'days').format('DD/MM/YYYY');
    const rows:Row[]=(data.workoutSessions??[]).map(session=>({
      day,date,sessionId:session.id,start:session.start,
      end:moment.utc(session.start,'HH:mm').add(session.durationMinutes,'minutes').format('HH:mm')
    }));
    const legacy=exercisesFor(data);
    if(legacy.length){
      const time=moment.utc(data.workoutTime || legacy[0].time || '18:00','HH:mm',true);
      const clock=time.isValid()?time:moment.utc('18:00','HH:mm');
      rows.push({day,date,start:clock.format('HH:mm'),end:clock.add(1,'hour').format('HH:mm')});
    }
    return rows;
  }).sort((a,b)=>moment.utc(a.date,'DD/MM/YYYY').diff(moment.utc(b.date,'DD/MM/YYYY')) || a.start.localeCompare(b.start));
}

export function templateSlots(rows: Row[], zone: string) {
  return rows.map(row => {
    const date = moment.utc(row.date, 'DD/MM/YYYY', true);
    if (!date.isValid() || row.start === row.end) return null;
    const localStart = date.format('YYYY-MM-DD') + 'T' + row.start;
    const localEnd = date.add(row.end < row.start ? 1 : 0, 'day').format('YYYY-MM-DD') + 'T' + row.end;
    const starts = validProposalOffsets(zone, localStart);
    const ends = validProposalOffsets(zone, localEnd);
    if (starts.length !== 1 || ends.length !== 1 || starts[0].instant >= ends[0].instant) return null;
    return {day: row.day, ...(row.sessionId?{sessionId:row.sessionId}:{}), localStart, localEnd, startUtcOffset: starts[0].offset, endUtcOffset: ends[0].offset};
  });
}
