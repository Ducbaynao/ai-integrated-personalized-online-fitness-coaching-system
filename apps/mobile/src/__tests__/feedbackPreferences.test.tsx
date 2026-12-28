import React from 'react';
import renderer, {act} from 'react-test-renderer';
import { AccessibilityInfo } from 'react-native';
import * as storage from 'expo-secure-store';
import {changeFeedback, restoreFeedback, useFeedback, useMotion, vibrationEnabled} from '@/design-system/feedback';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => '{"motion":true,"vibration":false}'),
  setItemAsync: jest.fn(async () => undefined),
}));

it('keeps the saved switches in sync, honours OS motion and recovers from a failed write', async () => {
  const os = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  let current!: ReturnType<typeof useFeedback>;
  let motion!: boolean;
  function Probe() {
    current = useFeedback();
    motion = useMotion();
    return null;
  }
  let tree!: renderer.ReactTestRenderer;
  try {
    await act(async () => {
      tree = renderer.create(<Probe />);
      await restoreFeedback();
    });
    expect(current.motion).toBe(true);
    expect(motion).toBe(false);
    expect(vibrationEnabled()).toBe(false);
    await act(async () => { await changeFeedback('motion', false); });
    expect(current.motion).toBe(false);
    jest.mocked(storage.setItemAsync).mockRejectedValueOnce(new Error('write failed'));
    await act(async () => { await changeFeedback('vibration', true); });
    expect(current.error).toBe(true);
    await act(async () => {
      await Promise.all([changeFeedback('motion', false), changeFeedback('motion', true)]);
    });
    expect(current.error).toBe(false);
    expect(current.motion).toBe(true);
    expect(motion).toBe(false);
    expect(storage.setItemAsync).toHaveBeenLastCalledWith('gymstar.feedback.v1', '{"motion":true,"vibration":true}');
  } finally {
    act(() => tree?.unmount());
    os.mockRestore();
  }
});
