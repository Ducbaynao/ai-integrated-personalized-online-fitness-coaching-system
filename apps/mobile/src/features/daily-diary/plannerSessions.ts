import type { PlannerDayDraft, PlannerExercise, WorkoutSession } from './plannerDraft';

export const minutes=(clock:string)=>Number(clock.slice(0,2))*60+Number(clock.slice(3));
export const clockText=(value:number)=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
export const endClock=(session:WorkoutSession)=>clockText(minutes(session.start)+session.durationMinutes);
export function workoutGroups(day:PlannerDayDraft) {
  const metadata=new Map(day.workoutSessions?.map(s=>[s.id,s]));
  const groups=new Map<string,{key:string;time:string;order:number;session?:WorkoutSession;exercises:PlannerExercise[]}>();
  day.exercises.forEach((row,i)=>{
    const session=metadata.get(row.sessionId ?? '');
    const key=row.sessionId ? 'session:'+row.sessionId : 'row:'+(row.itemId || i);
    const group=groups.get(key) ?? {key,time:session?.start || row.time || day.workoutTime || '',
      order:row.order ?? i,session,exercises:[] as PlannerExercise[]};
    group.exercises.push(row);
    group.order=Math.min(group.order,row.order??i);
    groups.set(key,group);
  });
  return [...groups.values()].map(group=>({...group,exercises:group.exercises.sort((a,b)=>(a.order??0)-(b.order??0))}));
}
export function overlappingSession(day:PlannerDayDraft,next:WorkoutSession) {
  const start=minutes(next.start);
  return day.workoutSessions?.find(s=>s.id!==next.id && minutes(s.start)<start+next.durationMinutes &&
    start<minutes(s.start)+s.durationMinutes);
}
export function sessionProblem(day:PlannerDayDraft) {
  if (day.exercises.length>40 || day.meals.length>10) return 'Mỗi ngày tối đa 40 bài tập và 10 bữa ăn.';
  const ids=new Set<string>();
  for (const row of [...day.exercises,...day.meals]) {
    if (!row.itemId) continue;
    if (ids.has(row.itemId)) return 'Dòng bị lặp.';
    ids.add(row.itemId);
  }
  const groups=new Set<string>();
  for (const s of day.workoutSessions ?? []) {
    if (!/^[a-zA-Z0-9_:.~-]{1,128}$/.test(s.id) || groups.has(s.id)) return 'Mã buổi tập không hợp lệ.';
    groups.add(s.id);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.start) || !Number.isInteger(s.durationMinutes) || s.durationMinutes<=0)
      return 'Kiểm tra giờ và thời lượng buổi tập.';
    if (minutes(s.start)+s.durationMinutes>1440) return 'Buổi tập vượt quá ngày đã chọn';
    const rows=day.exercises.filter(e=>e.sessionId===s.id);
    if (!rows.length) return 'Chọn bài tập cho buổi.';
    if (rows.some(e=>!e.itemId || e.time!==s.start)) return 'Bài tập không khớp buổi tập.';
    if (rows.some(e=>!e.sets.trim() || !e.count.trim())) return 'Nhập số hiệp và số lần hoặc giây.';
    const clash=overlappingSession(day,s);
    if (clash) return 'Trùng buổi '+clash.start+'–'+endClock(clash);
  }
  return null;
}

export function copySession(day:PlannerDayDraft, target:PlannerDayDraft, id:string, start:string, makeId:()=>string) {
  const session=day.workoutSessions?.find(s=>s.id===id);
  if (!session) return;
  const nextId=makeId();
  const order=Math.max(-1,...target.exercises.map(e=>e.order??0),...target.meals.map(m=>m.order??0))+1;
  return {...target,workoutSessions:[...target.workoutSessions??[],{...session,id:nextId,start}],
    exercises:[...target.exercises,...day.exercises.filter(e=>e.sessionId===id).sort((a,b)=>(a.order??0)-(b.order??0)).map((e,i)=>({...e,
      itemId:makeId(),sessionId:nextId,time:start,order:order+i}))]};
}

/** Only a copy receives new identities. Linked nutrition records keep their source IDs. */
export function duplicatePlannerDay(day:PlannerDayDraft,makeId:()=>string):PlannerDayDraft {
  const ids=new Map(day.workoutSessions?.map(session=>[session.id,makeId()]));
  return {
    ...day,
    ...(day.workoutSessions?{workoutSessions:day.workoutSessions.map(s=>({...s,id:ids.get(s.id)!}))}:{}),
    exercises:day.exercises.map(row=>row.sessionId && ids.has(row.sessionId)
      ?{...row,itemId:makeId(),sessionId:ids.get(row.sessionId)}:{...row}),
    meals:day.meals.map(meal=>meal.items
      ?{...meal,itemId:makeId(),items:meal.items.map(food=>({...food,id:makeId()}))}:{...meal}),
  };
}
