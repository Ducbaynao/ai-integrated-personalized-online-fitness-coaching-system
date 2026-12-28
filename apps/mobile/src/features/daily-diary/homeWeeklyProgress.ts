import moment from 'moment-timezone';
import type { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import type { WorkoutExecutionSummary } from '@/types/workoutExecution';
import { weekOf } from './plannerDates';
import { isActivePlannedStatus } from './dailyDiaryCalendar';

const labels={COMPLETED:'Đã tập',MISSED:'Bỏ lỡ',SKIPPED:'Đã bỏ qua',ATTEMPTED:'Chưa hoàn thành',
  running:'Đang tập',future:'Sắp tới',ready:'Chưa tập',unknown:'Chưa ghi nhận'};

export function homeWeeklyProgress(day:string, zone:string, now:Date, actor:string,
  occurrences:PlannedWorkoutOccurrence[], current?:WorkoutExecutionSummary, personal=false) {
  const dates=weekOf(day);
  const byId=new Map<string,PlannedWorkoutOccurrence>();
  for (const item of occurrences) {
    if (!item.occurrenceId || item.studentId!==actor) continue;
    const old=byId.get(item.occurrenceId);
    if (!old || old.occurrenceVersion<=item.occurrenceVersion) byId.set(item.occurrenceId,item);
  }
  const rows=[...byId.values()].flatMap(item=>{
    const start=moment(item.plannedStartAt).tz(zone);
    const date=start.format('YYYY-MM-DD');
    if (!isActivePlannedStatus(item.status) || !dates.includes(date)) return [];
    const running=current?.studentId===actor && current.status==='IN_PROGRESS' && current.plannedWorkoutId===item.occurrenceId;
    const status=item.status==='SCHEDULED' ? running ? 'running' :
      start.isAfter(now) ? 'future' : item.plannedEndAt && moment(item.plannedEndAt).isAfter(now) ? 'ready' : 'unknown'
      : item.status==='CANCELLED' || item.status==='RESCHEDULED' ? 'unknown' : item.status;
    return [{item,date,time:start.format('HH:mm'),at:start.valueOf(),status,label:labels[status],
      name:item.sessionSummary?.name || item.planSummary?.planName || 'Buổi tập'}];
  }).sort((a,b)=>a.at-b.at || a.item.occurrenceId.localeCompare(b.item.occurrenceId));
  const total=rows.length;
  const count=(status:string)=>rows.filter(row=>row.status===status).length;
  const completed=count('COMPLETED');
  const ratio=total ? completed/total : null;
  const notes=Object.entries(labels).flatMap(([key,label])=>{
    const n=count(key);
    if (!n || key==='COMPLETED' || key==='ready') return [];
    if (key==='future') return ['Còn '+n+' buổi'];
    if (key==='running') return [label];
    return [label+' '+n+' buổi'];
  });
  if (count('ready')) notes.push('Chưa tập '+count('ready')+' buổi');
  return {dates,rows,total,completed,ratio,notes,personal,percent:ratio==null?null:Math.round(100*completed/total),
    empty:personal?'Chưa có buổi được theo dõi':'Chưa có buổi tập trong tuần này'};
}
export type WeeklyProgress=ReturnType<typeof homeWeeklyProgress>;
export type WeekRow=WeeklyProgress['rows'][number];
