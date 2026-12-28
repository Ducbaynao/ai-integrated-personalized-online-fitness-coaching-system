import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ChatIntro } from '@/features/chatbot/ChatIntro';

test('only offers the InBody photo starter to an enabled student', async () => {
  const onChoose = jest.fn();
  const intro = (student: boolean, inbody: boolean) =>
    <ChatIntro student={student} inbody={inbody} onChoose={onChoose} />;
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(intro(true, false)); });
  const starter = { accessibilityLabel: 'Phân tích phiếu InBody' };
  expect(tree.root.findAllByProps(starter)).toHaveLength(0);
  await act(async () => tree.update(intro(false, true)));
  expect(tree.root.findAllByProps(starter)).toHaveLength(0);
  await act(async () => tree.update(intro(true, true)));
  await act(async () => tree.root.findByProps(starter).props.onPress());
  expect(onChoose).toHaveBeenCalledWith(expect.stringContaining('InBody'), true);
  await act(async () => tree.unmount());
});
