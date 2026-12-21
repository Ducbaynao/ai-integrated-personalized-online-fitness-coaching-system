import {homeWeeklyProgress} from '../features/daily-diary/homeWeeklyProgress';
import type {PlannedWorkoutOccurrence as Row} from '@/types/workoutSchedule';

const now=new Date('2026-12-31T10:00:00Z');
const row=(id:number,status:Row['status'],start='2026-12-31T15:00Z',version=1)=>({
  studentId:'s',occurrenceId:String(id),occurrenceVersion:version,status,plannedStartAt:start,availableActions:[],
} as unknown as Row);
const run=(...rows:Row[])=>homeWeeklyProgress('2027-01-01','Asia/Ho_Chi_Minh',now,'s',rows);
const done=[1,2,3].map(i=>row(i,'COMPLETED'));
it('counts tracked sessions only, even on the same date across New Year',()=>{
  expect(run(...done,row(4,'MISSED'),row(5,'SCHEDULED'))).toMatchObject({completed:3,total:5,percent:60});
  expect(run(...done,row(4,'MISSED'),row(5,'COMPLETED'))).toMatchObject({completed:4,total:5,percent:80});
  expect(run(...done.slice(1),row(1,'SKIPPED')).percent).toBe(67);
  expect(run(...done).percent).toBe(100);
  expect(run(row(1,'ATTEMPTED')).percent).toBe(0);
  expect(run().percent).toBeNull();
  expect(homeWeeklyProgress('2026-12-31','UTC',now,'s',[],undefined,true).empty).toContain('theo dõi');
});
it('keeps only current owned versions and excludes cancelled, superseded and moved-out rows',()=>{
  const p=run(...done,row(1,'CANCELLED',undefined,2),row(2,'RESCHEDULED',undefined,3),row(2,'SCHEDULED'),
    row(3,'SCHEDULED','2027-01-03T17:00Z',2),{...row(4,'COMPLETED'),studentId:'other'},row(5,'SCHEDULED','2026-12-27T17:00Z'));
  expect(p.rows.map(x=>x.item.occurrenceId)).toEqual(['5']);
  expect(p.rows[0].label).toBe('Chưa ghi nhận');
});
it('matches only a live execution and never estimates missed, attempted or skipped as remaining',()=>{
  const p=homeWeeklyProgress('2026-12-31','UTC',now,'s',[row(1,'SCHEDULED'),row(2,'ATTEMPTED'),row(3,'SKIPPED')],
    {studentId:'s',status:'IN_PROGRESS',plannedWorkoutId:'1'} as never,true);
  expect(p.rows.map(x=>x.label)).toEqual(['Đang tập','Chưa hoàn thành','Đã bỏ qua']);
  expect(p.notes.join()).not.toContain('Còn');expect(p.total).toBe(3);
});
it('uses local Monday boundaries even in a 167 hour week',()=>{
  const p=homeWeeklyProgress('2027-03-14','America/New_York',now,'s',
    ['2027-03-08T04:59Z','2027-03-08T05:00Z','2027-03-15T03:59Z','2027-03-15T04:00Z'].map((d,i)=>row(i,'SCHEDULED',d)));
  expect(p.rows.map(x=>x.date)).toEqual(['2027-03-08','2027-03-14']);
});
