import React from 'react';
import renderer from 'react-test-renderer';
import { useCalendarMove } from '@/features/daily-diary/components/useCalendarMove';
import { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
let movement: ReturnType<typeof useCalendarMove>;
const onMonth = jest.fn(); const onDrop = jest.fn(); const onActive = jest.fn();
function Harness({ month = '2026-12', context = 'student' }: { month?: string; context?: string }) { const current = useCalendarMove(context, month, onMonth, onDrop, onActive); React.useLayoutEffect(() => { movement = current; }); return null; }
const event = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y } } as any);
describe('Calendar hold, edge and cancellation ownership', () => {
  let tree: renderer.ReactTestRenderer;
  beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); renderer.act(() => { tree = renderer.create(<Harness />); });
    movement.attachGrid({ measureInWindow: (fn: any) => fn(0, 0, 350, 300) } as any);
    movement.attachCell('2027-01-02', { measureInWindow: (fn: any) => fn(150, 100, 50, 50) } as any);
  });
  afterEach(() => { renderer.act(() => tree.unmount()); jest.useRealTimers(); });
  const start = () => renderer.act(() => movement.cellProps('2026-12-31', [{ occurrenceId: 'one' }, { occurrenceId: 'two' }] as PlannedWorkoutOccurrence[]).onTouchStart!(event(20, 120)));
  it('does not activate before 400ms or after movement over 10px', () => {
    start(); renderer.act(() => jest.advanceTimersByTime(399)); expect(movement.drag).toBeNull();
    renderer.act(() => movement.cellProps('', []).onTouchMove!(event(31, 120))); renderer.act(() => jest.advanceTimersByTime(1)); expect(movement.drag).toBeNull();
    expect(onDrop).not.toHaveBeenCalled();
  });
  it('proposes the original multiple occurrences only on valid drop and suppresses the following tap', () => {
    start(); renderer.act(() => jest.advanceTimersByTime(400)); expect(movement.drag?.day).toBe('2026-12-31');
    renderer.act(() => movement.cellProps('', []).onTouchEnd!(event(170, 120)));
    expect(onDrop).toHaveBeenCalledWith([{ occurrenceId: 'one' }, { occurrenceId: 'two' }], '2027-01-02');
    const select = jest.fn(); movement.select('2027-01-02', select); expect(select).not.toHaveBeenCalled();
  });
  it('repeats edge turns every 700ms while preserving source and cancels timers on pointer cancel', () => {
    start(); renderer.act(() => jest.advanceTimersByTime(400));
    renderer.act(() => movement.cellProps('', []).onTouchMove!(event(345, 120)));
    renderer.act(() => jest.advanceTimersByTime(699)); expect(onMonth).not.toHaveBeenCalled();
    renderer.act(() => jest.advanceTimersByTime(1)); expect(onMonth).toHaveBeenCalledWith(1);
    renderer.act(() => tree.update(<Harness month="2027-01" />)); expect(movement.drag?.items).toHaveLength(2);
    renderer.act(() => jest.advanceTimersByTime(700)); expect(onMonth).toHaveBeenCalledTimes(2);
    renderer.act(() => movement.cellProps('', []).onTouchCancel!()); renderer.act(() => jest.advanceTimersByTime(2100)); expect(onMonth).toHaveBeenCalledTimes(2); expect(onDrop).not.toHaveBeenCalled();
  });
  it('cancels an unactivated hold on manual month change and clears active gesture on actor change/unmount', () => {
    start(); renderer.act(() => tree.update(<Harness month="2027-01" />)); renderer.act(() => jest.advanceTimersByTime(400)); expect(movement.drag).toBeNull();
    start(); renderer.act(() => jest.advanceTimersByTime(400)); renderer.act(() => tree.update(<Harness context="other" />)); expect(onActive).toHaveBeenLastCalledWith(false);
    renderer.act(() => jest.advanceTimersByTime(2100)); expect(onDrop).not.toHaveBeenCalled();
  });
  it('remeasures cells after the next month finishes loading before allowing a drop', () => {
    start(); renderer.act(() => jest.advanceTimersByTime(400));
    renderer.act(() => movement.cellProps('', []).onTouchMove!(event(345, 120)));
    renderer.act(() => jest.advanceTimersByTime(700));
    movement.attachGrid(null); movement.attachCell('2027-01-02', null);
    renderer.act(() => tree.update(<Harness month="2027-01" />));
    movement.attachGrid({ measureInWindow: (fn: any) => fn(0, 0, 350, 300) } as any);
    movement.attachCell('2027-01-03', { measureInWindow: (fn: any) => fn(150, 150, 50, 50) } as any);
    movement.measureGrid();
    renderer.act(() => movement.cellProps('', []).onTouchEnd!(event(170, 170)));
    expect(onDrop).toHaveBeenCalledWith([{ occurrenceId: 'one' }, { occurrenceId: 'two' }], '2027-01-03');
  });

});
