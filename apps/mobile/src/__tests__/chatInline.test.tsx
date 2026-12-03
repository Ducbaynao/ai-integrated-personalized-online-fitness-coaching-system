import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { TextInput, StyleSheet } from 'react-native';
import { ChatTextEntry } from '@/features/chat/ChatTextEntry';

it('returns to the empty height after a controlled clear without another content-size event', () => {
  let tree!: renderer.ReactTestRenderer;
  const props = { onChange: jest.fn(), onSend: jest.fn(), onEmoji: jest.fn(), locked: false, busy: false };
  act(() => { tree = renderer.create(<ChatTextEntry {...props} value={'one\ntwo\nthree\nfour\nfive\nsix'} />); });
  act(() => tree.root.findByType(TextInput).props.onContentSizeChange({ nativeEvent: { contentSize: { height: 160 } } }));
  expect(StyleSheet.flatten(tree.root.findByType(TextInput).props.style).height).toBe(104);
  act(() => tree.update(<ChatTextEntry {...props} value="" />));
  expect(StyleSheet.flatten(tree.root.findByType(TextInput).props.style).height).toBe(40);
  act(() => tree.unmount());
});
