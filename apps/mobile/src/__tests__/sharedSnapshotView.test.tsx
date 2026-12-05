import React from 'react';
import renderer,{act} from 'react-test-renderer';
import { SharedSnapshotView,snapshotDays,snapshotSummary } from '@/features/chat/SharedSnapshotView';
import type {Snapshot} from '@/services/chatContentApi';
const old:Snapshot={kind:'PLAN',timezone:'Asia/Ho_Chi_Minh',sections:[
 {heading:'2026-12-03 · Lịch tập',items:['17:30 · QA · Chân và hông','Squat · Squat · 3 hiệp · 8–12 lần · 0 kg']},
 {heading:'2026-12-03 · Bữa ăn',items:['07:00 · Bữa sáng · Bánh mì · Chưa có kcal','19:00 · Bữa tối · Cơm · Chưa có kcal']}]};
it('renders old immutable snapshot in chronological order without losing rep range, zero load or inventing calories',()=>{
 let t!:renderer.ReactTestRenderer;act(()=>{t=renderer.create(<SharedSnapshotView snapshot={old}/>);});
 const text=JSON.stringify(t.toJSON());
 expect(text.indexOf('07:00')).toBeLessThan(text.indexOf('17:30'));expect(text.indexOf('17:30')).toBeLessThan(text.indexOf('19:00'));
 expect(text).toContain('QA · Chân và hông');expect(text).toContain('8–12 lần');expect(text).toContain('0 kg');expect(text).not.toContain('0 kcal');expect(text).not.toContain('Squat · Squat');
 expect(snapshotSummary(old)).toContain('1 buổi · 2 bữa');act(()=>t.unmount());
});
it('prefers v2 structured snapshot and keeps unknown time last without a fabricated time',()=>{
 const snapshot:Snapshot={...old,version:2,days:[{date:'2026-12-03',items:[{kind:'WORKOUT',time:null,title:'Chưa rõ giờ',lines:[]},{kind:'MEAL',time:'12:00',title:'Bữa trưa',lines:[]}]}]};
 expect(snapshotDays(snapshot)).toBe(snapshot.days);
 let t!:renderer.ReactTestRenderer;act(()=>{t=renderer.create(<SharedSnapshotView snapshot={snapshot}/>);});
 const text=JSON.stringify(t.toJSON());expect(text.indexOf('12:00')).toBeLessThan(text.indexOf('TẬP LUYỆN'));
 expect(text).toContain('Chưa rõ giờ');expect(text).not.toContain('17:30');act(()=>t.unmount());
});
