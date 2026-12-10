import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '@/design-system/tokens/colors';
import { MessageBubble } from '@/features/chat/MessageBubble';

it('has no visible Ngày giờ control and toggles a persistent centered server clock independently of media', () => {
  let tree!: renderer.ReactTestRenderer;
  const open = jest.fn();
  act(() => { tree = renderer.create(<MessageBubble id="m" interactive sentAt="2026-12-10T08:52:00Z" previousSentAt="2026-12-10T08:51:00Z" mine
    style={{ backgroundColor: '#7055DB' }} details={<Text>Đã gửi</Text>}>
    <Pressable accessibilityRole="button" accessibilityLabel="Xem giáo án" onPress={open}><Text>Giáo án</Text></Pressable>
  </MessageBubble>); });
  expect(JSON.stringify(tree.toJSON())).not.toContain('Ngày giờ');
  act(() => tree.root.findByProps({accessibilityLabel:'Xem giáo án'}).props.onPress());
  expect(open).toHaveBeenCalledTimes(1);
  expect(tree.root.findAllByProps({testID:'message-time-m'})).toHaveLength(0);
  act(() => tree.root.findByProps({testID:'message-bubble-m'}).props.onPress());
  expect(JSON.stringify(tree.toJSON())).toContain('15:52');
  expect(tree.root.findByProps({testID:'message-bubble-m'}).props.accessibilityState.expanded).toBe(true);
  act(() => tree.root.findByProps({testID:'message-bubble-m'}).props.onPress());
  expect(tree.root.findAllByProps({testID:'message-time-m'})).toHaveLength(0);
  act(() => tree.unmount());
});

for (const mine of [true, false]) it(`keeps selected ${mine ? 'sent' : 'received'} time across server updates and pagination`, async () => {
  let tree!: renderer.ReactTestRenderer;
  const inspect = jest.fn();
  const render = (previousSentAt: string, body: string) => <MessageBubble id="stable" mine={mine} sentAt="2026-12-10T08:52:00Z" previousSentAt={previousSentAt}
    onInspect={inspect} style={{backgroundColor:'#eee'}} details={null}><Text>{body}</Text></MessageBubble>;
  await act(async () => { tree = renderer.create(render('2026-12-10T08:51:00Z','old')); });
  act(() => tree.root.findByProps({testID:'message-bubble-stable'}).props.onPress());
  for (let i = 0; i < 5; i++) act(() => tree.update(render('2026-12-10T08:51:00Z',`server ${i}`)));
  expect(tree.root.findByProps({testID:'message-time-stable'}).props.children).toBe('15:52');
  expect(tree.root.findByProps({testID:'message-bubble-stable'}).props.accessibilityState.expanded).toBe(true);
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'message-bubble-stable'}).props.style).backgroundColor).toBe(mine ? colors.brand[700] : colors.brand[100]);
  expect(tree.root.findByProps({testID:'message-time-stable'}).props.style.textAlign).toBe('center');
  act(() => tree.update(render('2026-12-10T06:52:00Z','after page')));
  expect(tree.root.findByProps({testID:'message-separator-stable'}).props.children).toBe('15:52');
  expect(tree.root.findAllByProps({testID:'message-time-stable'})).toHaveLength(0);
  expect(tree.root.findByProps({testID:'message-bubble-stable'}).props.accessibilityState.expanded).toBe(true);
  act(() => tree.root.findByProps({testID:'message-bubble-stable'}).props.onPress());
  expect(inspect).toHaveBeenCalledTimes(2);
  expect(tree.root.findByProps({testID:'message-bubble-stable'}).props.accessibilityState.expanded).toBe(false);
  act(() => tree.unmount());
});

it.each([true,false])('respects reduced motion=%s with a short optional gap animation', async reduce => {
  const preference = jest.spyOn(AccessibilityInfo,'isReduceMotionEnabled').mockResolvedValue(reduce);
  const timing = jest.spyOn(Animated,'timing');
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {tree=renderer.create(<MessageBubble id="motion" sentAt="2026-12-10T08:52:00Z" style={{}} details={null}><Text>Hello</Text></MessageBubble>);});
  timing.mockClear();
  act(() => tree.root.findByProps({testID:'message-bubble-motion'}).props.onPress());
  if (reduce) expect(timing).not.toHaveBeenCalled();
  else expect(timing).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({duration:140,useNativeDriver:false}));
  act(() => tree.unmount());
  timing.mockRestore(); preference.mockRestore();
});
