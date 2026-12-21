import moment from 'moment-timezone';
import { createCommandKey } from '@/services/coachingApi';
import type { PlannerCalendarChange, PlannerMonth } from '@/services/monthlyPlannerApi';
import { emptyTemplatePlannerDay, nextPlannerOrder, type PlannerDayDraft } from './plannerDraft';
import { duplicatePlannerDay } from './plannerSessions';
import { hasPlannerContent } from './monthlyPlanner';

// Date-only arithmetic never passes through the device time zone.
export const advanceDate = (date: string, delta: number, week: boolean) =>
  moment.utc(date).add(delta, week ? 'weeks' : 'months').format('YYYY-MM-DD');

export function weekOf(date: string) {
  const first = moment.utc(date).startOf('isoWeek');
  return Array.from({length: 7}, (_, index) => first.clone().add(index,'days').format('YYYY-MM-DD'));
}

export function dayHeading(date: string,today?:string) {
  const day = moment.utc(date);
  return (['Thứ hai','Thứ ba','Thứ tư','Thứ năm','Thứ sáu','Thứ bảy','Chủ nhật'][day.isoWeekday()-1]) + ', ' + day.format(today?.slice(0,4)===date.slice(0,4)?'DD/MM':'DD/MM/YYYY');
}

export function addExercises(day: PlannerDayDraft, items: {id: string; name: string}[]): PlannerDayDraft {
  const order = nextPlannerOrder(day);
  return {...day, exercises: [...day.exercises, ...items.map(({id,name},i) => ({
    id, name, source: 'CATALOG' as const, itemId: createCommandKey(), order: order+i,
    sets:'', kind:'reps' as const, count:'', load:'', time:'',
  }))]};
}

export function moveDay(from: PlannerMonth, source: number, to: PlannerMonth, target: number, copy: boolean): PlannerCalendarChange[] {
  const original = from.days[source], other = to.days[target];
  if (!original || !hasPlannerContent(original) || (from.month === to.month && source === target)) return [];
  const dest: PlannerCalendarChange = {month: to.month, expectedVersion: to.version, days: {...to.days, [target]: copy ? duplicatePlannerDay(original,createCommandKey) : original}};
  if (copy) return [dest];
  const replacement = other && hasPlannerContent(other) ? other : emptyTemplatePlannerDay();
  if (from.month === to.month) {
    dest.days[source] = replacement;
    return [dest];
  }
  return [{month: from.month, expectedVersion: from.version, days: {...from.days, [source]: replacement}}, dest];
}

export const shortDay=(date:string)=>moment.utc(date).format('DD/MM');

export function moveNotice(from:string,to:string,copy:boolean,swap:boolean){
  return (copy?'Sao chép ':swap?'Hoán đổi ':'Chuyển ')+shortDay(from)+(swap && !copy?' ↔ ':' → ')+shortDay(to);
}
