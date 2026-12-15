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
  act(() => current.applyCompleted('2027-02', ['2027-02']));
  expect(current.selectedDay).toBeNull();
  act(() => current.applyCompleted('2027-01', ['2026-12', '2027-01'], '2026-12-31', '2027-01-04', '2027-01-02'));
  expect(current.selectedDay).toBe('2027-01-02');
  expect(current.browse).toEqual({ year: 2027, month: 0 });
  act(() => tree.unmount());
});
