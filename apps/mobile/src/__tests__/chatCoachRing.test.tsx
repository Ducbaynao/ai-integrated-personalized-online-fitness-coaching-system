import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Image, StyleSheet } from 'react-native';
import { LinearGradient, Stop, Circle } from 'react-native-svg';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import { colors } from '@/design-system/tokens/colors';

it('uses continuous closed gradients with unique references for both photos and initials, only when eligible', () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<>
    <ChatAvatar name="HLV" />
    <ChatAvatar name="A" size={38} canCoach />
    <ChatAvatar name="B" canCoach source={{ uri: 'file:///avatar.jpg' }} />
  </>); });
  const gradients = tree.root.findAllByType(LinearGradient);
  const paths = tree.root.findAllByType(Circle);
  expect(gradients).toHaveLength(2);
  expect(new Set(gradients.map(g => g.props.id)).size).toBe(2);
  const { blue, sky, soft, mist, lavender } = colors.coachRing;
  gradients.forEach((g, i) => {
    expect(g.findAllByType(Stop).map(stop => stop.props.stopColor)).toEqual([blue, blue, sky, soft, mist, lavender]);
    expect(g.props.x2).toBeGreaterThan(g.props.x1);
    expect(g.props.y2).toBeLessThan(g.props.y1);
    expect(paths[i].props.stroke).toBe(`url(#${g.props.id})`);
  });
  const avatars = tree.root.findAllByType(ChatAvatar);
  expect(avatars[0].findAllByProps({ testID: 'chat-coach-ring' })).toHaveLength(0);
  expect(StyleSheet.flatten(avatars[1].findByProps({ testID: 'chat-avatar' }).props.style).width).toBe(38);
  act(() => avatars[2].findByType(Image).props.onError());
  expect(tree.root.findAllByType(Image)).toHaveLength(0);
  expect(tree.root.findAllByType(LinearGradient)).toHaveLength(2);
  act(() => tree.unmount());
});
