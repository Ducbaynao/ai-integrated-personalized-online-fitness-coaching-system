import moment from 'moment-timezone';
import {proposalSessionDisplay} from '@/features/workout-schedule-proposals/proposalSessionDisplay';
import {calendarModel,calendarPage,cellLabel,elapsedSession,firstWeek,moveDraft,nearestDay,proposalDays,scheduleIssue,shiftRows} from '@/features/workout-schedule-proposals/proposalCalendarModel';
import {templateSlots} from '@/features/workout-schedule-proposals/templateSlots';

const rows=(n:number)=>Array.from({length:n},(_,i)=>({
  day:'key-'+i,date:moment.utc('2026-12-28').add(7*Math.floor(i/3)+i%3*2,'days').format('DD/MM/YYYY'),
  start:'18:00',end:'19:00',
}));
const display=(n:number)=>proposalSessionDisplay(templateSlots(rows(n),'Asia/Ho_Chi_Minh').map(s=>s!)).ordered;

it.each([1,3,9,18])('uses actual dates, minutes and populated weeks for %i sessions',n=>{
  const model=calendarModel(display(n));
  expect(model.weeks).toBe(Math.ceil(n/3));
  expect(model.length).toBe(n===1?'60 phút':'60 phút/buổi');
  expect(model.frequency).toBe(n===1?'Buổi tập đơn':n===3?'3 buổi':n/3+' tuần · 3 buổi/tuần');
  const page=calendarPage(model,model.first,false);
  expect(page.dates).toHaveLength(Math.min(3,model.weeks)*7);
  expect(page.dates[6]).toBe('2027-01-03');
  if(n===3) expect(model.range).toBe('28/12/2026 – 01/01/2027');
  if(n===18){
    expect(page.next).toBe('2027-01-18');
    expect(calendarPage(model,page.next!,false).previous).toBe('2026-12-28');
    expect(calendarPage(model,page.next!,true).dates).toHaveLength(7);
  }
});

it('keeps the real start and empty weeks without claiming uniform frequency',()=>{
  const all=display(9);
  const model=calendarModel([...all.slice(0,3),...all.slice(6)],'2026-12-27');
  expect(model.rest).toBe(1);
  expect(model.frequency).toBe('6 buổi');
  expect(firstWeek('2026-12-27',rows(3)).map(day=>day.active)).toEqual([false,true,false,true,false,true,false]);
  expect(nearestDay(all,'2026-12-31')).toBe('2026-12-30');
});

it('preserves keys, order, removed sessions, local changes and overnight duration across DST',()=>{
  const source=Object.freeze([
    Object.freeze({day:'b',date:'08/03/2027',start:'23:42',end:'00:31'}),
    Object.freeze({day:'a',date:'06/03/2027',start:'11:02',end:'12:00'}),
  ]);
  const moved=shiftRows(source,'05/03/2027','12/03/2027')!;
  expect(moved).toEqual([{...source[0],date:'15/03/2027'},{...source[1],date:'13/03/2027'}]);
  const slots=templateSlots(moved,'America/New_York').map(s=>s!);
  expect(slots.map(s=>s.startUtcOffset)).toEqual(['-04:00','-05:00']);
  const view=proposalSessionDisplay(slots).ordered;
  expect(view.map(row=>row.key)).toEqual(['a','b']);
  expect(calendarModel(view).length).toBe('49–58 phút/buổi');
  expect(shiftRows(source,'05/03/2027','')).toBeUndefined();
});

it('labels multiple sessions without inferring a muscle group',()=>{
  const one={...display(1)[0],title:'Ngực & tay sau'};
  expect(cellLabel([one])).toBe('Ngực');
  expect(cellLabel([{...one,title:'Thân trên'}])).toBe('Buổi 1');
  expect(cellLabel([one,{...one,key:'b'}])).toBe('2 buổi');
});

it('keeps both rest edges across a year with one workout and excludes calendar padding',()=>{
  const rows=proposalSessionDisplay([{localStart:'2027-01-01T10:00',localEnd:'2027-01-01T11:00',
    startUtcOffset:'+07:00',endUtcOffset:'+07:00'}]).ordered;
  const model=calendarModel(rows,'2026-12-30','2027-01-03');
  expect(model).toMatchObject({first:'2027-01-01',start:'2026-12-30',last:'2027-01-02',range:'30/12/2026–02/01/2027'});
  expect(calendarPage(model,model.first,false).first).toBe('2026-12-28');
  expect(calendarModel(rows).last).toBe('2027-01-01');
});

describe('proposal start in the schedule timezone',()=>{
  const now=Date.parse('2026-12-19T00:30:00+07:00');
  it('uses the proposal day instead of the device day across month and year boundaries',()=>{
    expect(proposalDays(now,'Asia/Ho_Chi_Minh')).toEqual({today:'2026-12-19',tomorrow:'2026-12-20'});
    expect(proposalDays(now,'America/New_York')).toEqual({today:'2026-12-18',tomorrow:'2026-12-19'});
    expect(proposalDays(Date.parse('2026-12-31T23:59:59+07:00'),'Asia/Ho_Chi_Minh').tomorrow).toBe('2027-01-01');
  });
  it('detects an earlier second slot even with an invalid slot and two workouts on one day',()=>{
    const slots=templateSlots(['10:00','00:30','00:01'].map((start,i)=>({
      day:String(i),date:'19/12/2026',start,end:'11:00',
    })),'Asia/Ho_Chi_Minh');
    expect(elapsedSession([null,...slots],now)).toBe(2);
    expect(elapsedSession(slots,now-1)).toBe(2);
    expect(elapsedSession(slots.slice(0,1),now)).toBe(-1);
    expect(scheduleIssue(slots,now)?.message).toContain('trùng giờ');
  });
  it('does not treat a DST gap as elapsed, keeps the focused rest day and round-trips without drift',()=>{
    const rows=[{day:'2',date:'07/03/2027',start:'02:30',end:'03:30'}];
    const moved=moveDraft(rows,'2027-03-06','2027-03-13','2027-03-06')!;
    expect(moved.selected).toBe('2027-03-13');
    const slots=templateSlots(moved.rows,'America/New_York');
    expect(elapsedSession(slots,Date.parse('2027-03-14T15:00:00Z'))).toBe(-1);
    expect(scheduleIssue(slots,now)?.message).toContain('đổi mùa');
    expect(moveDraft(moved.rows,'2027-03-13','2027-03-06')?.rows).toEqual(rows);
    expect(scheduleIssue(templateSlots(rows,'America/New_York'),Date.parse('2026-12-01T00:00:00Z'))?.message).toContain('90 ngày');
  });
});
