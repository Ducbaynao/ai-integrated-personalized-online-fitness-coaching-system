import moment from 'moment-timezone';
import { getAuthSessionBinding } from '@/services/apiClient';
import { monthlyPlannerApi, type PlannerDays } from '@/services/monthlyPlannerApi';
import { workoutExecutionApi } from '@/services/workoutExecutionApi';
import { workoutScheduleApi } from '@/services/workoutScheduleApi';
import type { WorkoutExecutionSummary } from '@/types/workoutExecution';
import type { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import { assertQueryReadScope, queryReadScope } from '../shared/queryReadScope';
import { buildMonthDayBuckets, getMonthQueryBounds } from './dailyDiaryCalendar';
import { hasPlannerContent } from './monthlyPlanner';

export type ObservedDay = { date: string; version: number };
export type PlannerCheck = { source: ObservedDay; target?: {date:string; version?:number} };
export class PlannerCheckError extends Error {}
export const changedMessage='Lịch đã thay đổi. Hãy tải lại và chọn lại ngày.';
export const unavailableMessage='Chưa kiểm tra được lịch và lịch sử tập. Hãy thử lại.';

type Page<T>={items:T[]; page:number; size:number; totalItems:number; totalPages:number};
function checkPage<T>(result:Page<T>, page:number, size:number, total?:number) {
  const count=result.totalItems;
  if (!Number.isSafeInteger(count) || count<0 || (total!==undefined && count!==total) ||
      result.page!==page || result.size!==size || result.totalPages!==Math.ceil(count/size) ||
      result.items.length!==Math.min(size,count-page*size)) throw new PlannerCheckError(unavailableMessage);
}

// GET /workout-executions is ordered by performed_start_at DESC, id. Seek to the
// first overlapping page instead of assuming that the most recent 250 cover a month.
function historyReader(signal?:AbortSignal) {
  // Share pages only inside one verification. Another confirmation must read again.
  const requests=new Map<number,ReturnType<typeof workoutExecutionApi.history>>();
  return (index:number,size:number)=>{
    const cached=requests.get(index);
    if (cached) return cached;
    const request=workoutExecutionApi.history(index,size,undefined,signal);
    requests.set(index,request);
    return request;
  };
}

export async function plannerHistory(actor:string, zone:string, first:string, last:string, signal?:AbortSignal,
  fetchPage=historyReader(signal)) {
  const scope=queryReadScope(getAuthSessionBinding(),signal);
  const start=moment.tz(first,zone).startOf('day').valueOf();
  const end=moment.tz(last,zone).add(1,'day').startOf('day').valueOf();
  const size=50;
  let total:number|undefined;
  const timestamp=(row:WorkoutExecutionSummary)=>Date.parse(row.performedStartedAt);
  async function read(index:number) {
    assertQueryReadScope(scope);
    const page=await fetchPage(index,size);
    assertQueryReadScope(scope);
    checkPage(page,index,size,total);
    total=page.totalItems;
    if (page.items.some((row,i)=>row.studentId!==actor || !row.executionId || !Number.isFinite(timestamp(row)) ||
      (i>0 && timestamp(row)>timestamp(page.items[i-1])))) throw new PlannerCheckError(unavailableMessage);
    return page.items;
  }
  const newest=await read(0);
  if (!newest.length || timestamp(newest[0])<start) return [];
  const count=Math.ceil(total!/size);
  let low=0,high=count;
  if (timestamp(newest[newest.length-1])>=end) {
    low=1;
    while(low<high) {
      const mid=Math.floor((low+high)/2);
      const rows=await read(mid);
      if (timestamp(rows[rows.length-1])>=end) low=mid+1;
      else high=mid;
    }
  }
  const found:WorkoutExecutionSummary[]=[];
  let previous=Infinity;
  for(let i=low;i<count;i++){
    const rows=await read(i);
    if (timestamp(rows[0])>previous) throw new PlannerCheckError(unavailableMessage);
    for(const row of rows){
      previous=timestamp(row);
      if (previous<start) return found;
      if (previous<end) found.push(row);
    }
  }
  return found;
}

export async function plannerSchedule(fromIso:string, untilIso:string, actor:string, student:string|undefined,
  scope:ReturnType<typeof queryReadScope>) {
  const rows:PlannedWorkoutOccurrence[]=[];
  for(let page=0,total:number|undefined;;page++){
    assertQueryReadScope(scope);
    const response=await (student ? workoutScheduleApi.listForTrainer(student,fromIso,untilIso,page,100,scope)
      : workoutScheduleApi.list(fromIso,untilIso,page,100,scope));
    assertQueryReadScope(scope);
    checkPage(response,page,100,total);
    total=response.totalItems;
    if (response.items.some(row=>row.studentId!==(student??actor) || !Number.isFinite(Date.parse(row.plannedStartAt)))) {
      throw new PlannerCheckError(unavailableMessage);
    }
    rows.push(...response.items);
    if(page+1>=response.totalPages) break;
  }
  return rows;
}

export function plannerBuckets(year:number, index:number, zone:string, rows:PlannedWorkoutOccurrence[],
  executions:WorkoutExecutionSummary[], days?:PlannerDays) {
  const buckets=buildMonthDayBuckets(year,index,rows,executions,zone,true);
  for(const bucket of Object.values(buckets)){
    const day=days?.[Number(bucket.dateKey.slice(-2))];
    if(day && hasPlannerContent(day)) bucket.hasPlanned=true;
  }
  return buckets;
}

export async function readCalendarMonth(month:string, zone:string, actor:string, student?:string,
  signal?:AbortSignal, dates?:string[], fetchPage=historyReader(signal)) {
  const scope=queryReadScope(getAuthSessionBinding(),signal);
  const year=Number(month.slice(0,4)), index=Number(month.slice(5))-1;
  const {fromIso,untilIso,fromDate,toDate}=getMonthQueryBounds(year,index,zone);
  const data=await (student ? monthlyPlannerApi.studentWorkouts(student,month,scope) : monthlyPlannerApi.month(month,scope));
  assertQueryReadScope(scope);
  if (data.month!==month || !Number.isSafeInteger(data.version)) throw new PlannerCheckError(changedMessage);
  const rows=await plannerSchedule(fromIso,untilIso,actor,student,scope);
  // WORKOUT_PLAN does not imply WORKOUT_HISTORY. Never substitute the trainer's own history.
  const range=dates?.slice().sort();
  const executions=student?[]:await plannerHistory(actor,zone,range?.[0]??fromDate,range?.at(-1)??toDate,signal,fetchPage);
  assertQueryReadScope(scope);
  const buckets=plannerBuckets(year,index,zone,rows,executions,data.days);
  return {data,buckets};
}

export async function verifyPlannerDays(check:PlannerCheck, actor:string, zone:string, blocked:ReadonlySet<string>,
  signal?:AbortSignal) {
  const {source,target}=check;
  const days=target?[source,target]:[source];
  const keys=[...new Set(days.map(d=>d.date.slice(0,7)))];
  const fetchPage=historyReader(signal);
  const results=await Promise.all(keys.map(month=>readCalendarMonth(month,zone,actor,undefined,signal,
    days.map(d=>d.date).filter(date=>date.startsWith(month)),fetchPage)));
  for(const {date,version} of days){
    const {data,buckets}=results[keys.indexOf(date.slice(0,7))];
    if (version!==undefined && version!==data.version) throw new PlannerCheckError(changedMessage);
    if(!buckets[date]) throw new PlannerCheckError(changedMessage);
    if(blocked.has(date)) {
      throw new PlannerCheckError('Ngày này đang có bản nháp. Hãy lưu hoặc bỏ nháp trước.');
    }
  }
  return results[results.length-1];
}
