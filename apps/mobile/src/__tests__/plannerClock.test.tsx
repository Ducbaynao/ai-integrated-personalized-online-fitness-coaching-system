import React from 'react';
import { AppState } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { usePlannerClock } from '@/features/daily-diary/usePlannerClock';

jest.mock('expo-router', () => ({ useFocusEffect: function useFocusEffect(effect: () => void) { jest.requireActual('react').useEffect(effect, [effect]); } }));

it('ticks at the minute boundary, pauses in background and catches up on foreground', () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-31T16:59:59.500Z'));
  const remove = jest.fn();
  const listener = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove });
  let time = '';
  let tree: renderer.ReactTestRenderer | undefined;
  function Clock() {
    time = usePlannerClock().toISOString();
    return null;
  }
  try {
    act(() => { tree = renderer.create(<Clock />); });
    const change = listener.mock.calls[0][1];
    act(() => { jest.advanceTimersByTime(500); });
    expect(time).toBe('2026-12-31T17:00:00.000Z');
    act(() => change('background'));
    act(() => { jest.advanceTimersByTime(120000); });
    expect(time).toBe('2026-12-31T17:00:00.000Z');
    act(() => change('active'));
    expect(time).toBe('2026-12-31T17:02:00.000Z');
  } finally {
    act(() => tree?.unmount());
    listener.mockRestore();
    jest.useRealTimers();
  }
  expect(remove).toHaveBeenCalled();
});
