import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Pressable, Text } from 'react-native';
import { MessageBubble } from '@/features/chat/MessageBubble';
it('keeps the snapshot action outside the timestamp button and preserves both actions', () => {
  let tree!: renderer.ReactTestRenderer;
  const open = jest.fn();
  act(() => { tree = renderer.create(<MessageBubble id="plan" interactive style={{}} details={<Text>Ngày gửi</Text>}>
    <Pressable accessibilityRole="button" accessibilityLabel="Xem lịch" onPress={open}><Text>Lịch chia sẻ</Text></Pressable>
  </MessageBubble>); });
  const action = tree.root.findByProps({ accessibilityLabel: 'Xem lịch' });
  let parent = action.parent;
  while (parent) { expect(parent.props.accessibilityRole).not.toBe('button'); parent = parent.parent; }
  act(() => action.props.onPress()); expect(open).toHaveBeenCalledTimes(1);
  act(() => tree.root.findByProps({ testID: 'message-bubble-plan' }).props.onPress());
  expect(JSON.stringify(tree.toJSON())).toContain('Ngày gửi');
  act(() => tree.unmount());
});
