import moment from 'moment-timezone';
import type { DisplayRow } from './proposalSessionDisplay';
import type { PlannerTemplate } from '@/services/monthlyPlannerApi';
import { templateRows, templateSlots, type Row } from './templateSlots';

export const weekdays = ['T2','T3','T4','T5','T6','T7','CN'];
const names = ['Thứ Hai','Thứ Ba','Thứ Tư','Thứ Năm','Thứ Sáu','Thứ Bảy','Chủ nhật'];
const iso = 'YYYY-MM-DD';
const local = 'DD/MM/YYYY';

// Civil dates only. Offsets are resolved by templateSlots after a move.
export function civilDate(value: string) {
  const date = moment.utc(value, local, true);
  return date.isValid() ? date.format(iso) : undefined;
}

export function shiftRows(rows: readonly Row[], from: string, to: string) {
  const delta = moment.utc(to,local,true).diff(moment.utc(from,local,true),'days');
  if (!Number.isFinite(delta) || rows.some(row=>!civilDate(row.date))) return;
  return rows.map(row=>({...row, date:moment.utc(row.date,local,true).add(delta,'days').format(local)}));
}

function plus(date:string, days:number) {
  return moment.utc(date,iso,true).add(days,'days').format(iso);
}

function distance(a:string, b:string) {
  return moment.utc(b,iso,true).diff(moment.utc(a,iso,true),'days');
}

export function proposalDays(now:number, zone:string) {
  const today=moment.tz(now,zone).format(iso);
  return {today,tomorrow:plus(today,1)};
}

type Candidates = ReturnType<typeof templateSlots>;

export function elapsedSession(slots:Candidates, now:number) {
  return slots.findIndex(slot=>slot && Date.parse(slot.localStart+slot.startUtcOffset)<=now);
}

// A missing date represents an untouched calendar. Only an explicit choice can start today.
export function initialDraft(template:PlannerTemplate, date:string|undefined, now:number, zone:string) {
  const {today,tomorrow}=proposalDays(now,zone);
  const origin=date && date>=today && moment.utc(date,iso,true).isValid() ? date : tomorrow;
  const rows=templateRows(template,origin);
  const slots=templateSlots(rows,zone);
  if (origin===today && elapsedSession(slots,now)>=0) {
    const moved=templateRows(template,tomorrow);
    return {origin:tomorrow,rows:moved,slots:templateSlots(moved,zone)};
  }
  return {origin,rows,slots};
}

export function moveDraft(rows:Row[], start:string, next:string, selected?:string) {
  const from=moment.utc(start,iso,true), to=moment.utc(next,iso,true);
  const moved=shiftRows(rows,from.format(local),to.format(local));
  if (!moved) return;
  return {rows:moved,selected:selected ? plus(selected,to.diff(from,'days')) : undefined};
}

export function scheduleIssue(slots:Candidates, now:number) {
  const invalid=slots.indexOf(null);
  if (invalid>=0) return {index:invalid,message:'Kiểm tra ngày và giờ. Hãy chọn khung giờ hợp lệ, không trùng giờ đổi mùa.'};
  const times=slots.filter(slot=>slot!==null).map(slot=>[
    Date.parse(slot.localStart+slot.startUtcOffset), Date.parse(slot.localEnd+slot.endUtcOffset),
  ]);
  const late=times.findIndex(([start])=>start>now+90*86400000);
  if (late>=0) return {index:late,message:'Chọn ngày tập trong 90 ngày tới.'};
  const conflict=times.findIndex(([a,b],i)=>times.slice(i+1).some(([c,d])=>a<d && c<b));
  if (conflict>=0) return {index:conflict,message:'Các buổi tập bị trùng giờ. Hãy chọn lại thời gian.'};
}

export function dateTitle(date:string) {
  const day=moment.utc(date,iso,true);
  return names[day.isoWeekday()-1]+', '+day.format(local);
}

export function firstWeek(start:string, rows:readonly Row[]) {
  const days=new Set(rows.map(row=>civilDate(row.date)));
  return weekdays.map((_,i)=>{
    const date=plus(start,i);
    return {date, label:weekdays[moment.utc(date).isoWeekday()-1], active:days.has(date)};
  });
}

export function sessionTitle(name:string|null|undefined, plan:string|null|undefined, index:number) {
  const title=name?.trim();
  return title && title!==plan?.trim() ? title : 'Buổi '+(index+1);
}

export function cellLabel(sessions:readonly CalendarSession[]) {
  if (!sessions.length) return '';
  if (sessions.length>1) return sessions.length+' buổi';
  const {title,sourceIndex}=sessions[0];
  const short=title.split(/\s+[&+–-]\s+|,/)[0];
  if (short.length<=7) return short;
  const word=short.split(/\s+/)[0];
  return word.length<=6 && !/^(buổi|ngày|thân|toàn|tập)$/i.test(word) ? word : 'Buổi '+(sourceIndex+1);
}

export type CalendarSession = DisplayRow & {title:string; supervised?:boolean};
export type CalendarModel = ReturnType<typeof calendarModel>;

function duration(row:DisplayRow) {
  const {localEnd,endUtcOffset}=row.item;
  if (!localEnd || !endUtcOffset || row.instant==null) return;
  const minutes=moment.parseZone(localEnd+endUtcOffset,moment.ISO_8601,true).diff(row.instant,'minutes');
  if (minutes>0) return minutes;
}

export function compactRange(start:string, endExclusive:string) {
  const last=plus(endExclusive,-1);
  const end=moment.utc(last).format(local);
  if (start===last) return end;
  const format=start.slice(0,4)!==last.slice(0,4)?local:start.slice(0,7)!==last.slice(0,7)?'DD/MM':'DD';
  return moment.utc(start).format(format)+'–'+end;
}

export function calendarModel(rows:readonly DisplayRow[], origin?:string|null, endExclusive?:string|null) {
  const dated=rows.flatMap(row=>row.localDate?[row.localDate]:[]);
  const first=dated[0] ?? '', finalSession=dated.at(-1) ?? '';
  const last=endExclusive && endExclusive>finalSession ? plus(endExclusive,-1) : finalSession;
  const start=origin && first && origin<first ? origin : first;
  const monday=start && moment.utc(start).startOf('isoWeek').format(iso);
  const weeks=monday && last ? Math.floor(distance(monday,last)/7)+1 : 0;
  const span=start && last ? Math.floor(distance(start,last)/7)+1 : 0;
  const full=!!span && dated.length===rows.length;
  // Frequency uses seven-day blocks from the actual origin, independent of grid padding.
  const counts=new Map<number,number>();
  if (full) for (const date of dated) {
    const week=Math.floor(distance(start,date)/7);
    counts.set(week,(counts.get(week) ?? 0)+1);
  }
  const regular=span>1 && counts.size===span && new Set(counts.values()).size===1;
  const count=rows.length+' buổi';
  const frequency=rows.length===1 ? 'Buổi tập đơn' : regular ? span+' tuần · '+counts.get(0)+' buổi/tuần' : count;
  const times=rows.map(duration).filter(n=>n!==undefined);
  const min=Math.min(...times), max=Math.max(...times);
  const length=times.length && times.length===rows.length
    ? (min===max ? String(min) : min+'–'+max)+' phút'+(rows.length>1?'/buổi':'') : undefined;
  const range=endExclusive && start && last ? compactRange(start,plus(last,1)) : start && last ? moment.utc(start).format(local)+(start===last?'':' – '+moment.utc(last).format(local)) : 'Chưa rõ ngày';
  const summary=[count,full && rows.length>1 && span+' tuần'].filter(Boolean).join(' · ');
  return {bounded:!!endExclusive,summary,first,start,last,monday,weeks,range,frequency,length,
    library:[summary,length].filter(Boolean).join(' · '),
    rest:start && first ? distance(start,first) : 0};
}

export function calendarPage(model:CalendarModel, selected:string, list:boolean) {
  const size=list ? 1 : 3;
  const index=Math.floor(distance(model.monday,selected)/(size*7))*size;
  const stop=Math.min(model.weeks,index+size);
  const first=plus(model.monday,index*7);
  const dates=Array.from({length:(stop-index)*7},(_,i)=>plus(first,i));
  return {dates,index,stop,first,last:dates[dates.length-1],
    previous:index>0 ? plus(model.monday,(index-size)*7) : undefined,
    next:stop<model.weeks ? plus(model.monday,stop*7) : undefined};
}

export function nearestDay(rows:readonly DisplayRow[], date?:string) {
  const dates=rows.flatMap(row=>row.localDate?[row.localDate]:[]);
  if (!date) return dates[0];
  return dates.reduce((best,next)=>Math.abs(distance(date,next))<Math.abs(distance(date,best))?next:best,dates[0]);
}
