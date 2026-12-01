import React from 'react';
import renderer from 'react-test-renderer';
import { WorkoutButton } from '@/features/workout-plan/components/WorkoutUi';
import { CoachingButton } from '@/features/coaching/components/CoachingUi';
import { ExecutionButton } from '@/features/workout-execution/components/WorkoutExecutionUi';

it.each([WorkoutButton, CoachingButton, ExecutionButton])('prevents a busy supplemental action from sending another command', Button => {
  const action = jest.fn(); let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<Button label="Xác nhận thao tác" busy onPress={action} />); });
  const press = tree.root.findByProps({ accessibilityRole: 'button' });
  expect(press.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
  renderer.act(() => press.props.onPress());
  expect(action).not.toHaveBeenCalled();
  renderer.act(() => tree.update(<Button label="Xác nhận thao tác" onPress={action} />));
  renderer.act(() => tree.root.findByProps({ accessibilityRole: 'button' }).props.onPress());
  expect(action).toHaveBeenCalledTimes(1);
  renderer.act(() => tree.unmount());
});
