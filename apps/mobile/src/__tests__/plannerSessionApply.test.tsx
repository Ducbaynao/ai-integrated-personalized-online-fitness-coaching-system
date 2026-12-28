import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { PlannerSessionProvider, usePlannerSession } from '@/features/daily-diary/PlannerSession';
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', timezone: 'Asia/Ho_Chi_Minh' } }) }));

it('browses the committed month without opening a day sheet after Apply', () => {
  let current!: NonNullable<ReturnType<typeof usePlannerSession>>;
  function Probe() { current = usePlannerSession()!; return null; }
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<PlannerSessionProvider><Probe /></PlannerSessionProvider>); });
  act(() => current.applyCompleted('2027-01', ['2027-01'], '2027-01-15'));
  expect(current.appliedAt).toBeTruthy();
  expect(current.browse).toEqual({ year: 2027, month: 0 });
  expect(current.selectedDay).toBeNull(); expect(current.editing).toBe(false);
  const key=(day:string)=>JSON.stringify(['owner','STUDENT',1,1,'owner',day]);
  act(()=>current.setDrafts({[key('2027-03-30')]:{} as never,[key('2027-03-31')]:{} as never}));
  act(()=>current.setDraftBases({[key('2027-03-30')]:'a',[key('2027-03-31')]:'b'}));
  act(()=>current.applyCompleted('2027-03',['2027-03']));
  expect(current.draftBases).toEqual({[key('2027-03-31')]:'b'});
  expect(Object.keys(current.drafts)).toEqual([key('2027-03-31')]);
  act(() => current.applyCompleted('2027-02', ['2027-02']));
  expect(current.selectedDay).toBeNull();
  act(() => current.applyCompleted('2027-01', ['2026-12', '2027-01'], '2026-12-31', '2027-01-04', '2027-01-02'));
  expect(current.focusDay).toBe('2027-01-02');
  expect(current.selectedDay).toBeNull();
  expect(current.editing).toBe(false);
  expect(current.appliedAt).toBeTruthy();
  expect(current.browse).toEqual({ year: 2027, month: 0 });
  act(() => tree.unmount());
});
