import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { LimitationsChoices } from '@/features/chatbot/LimitationsChoices';

it('combines a suggested limitation with user text and only submits on Continue', async () => {
  const submit = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<LimitationsChoices initial={{}} busy={false} onSubmit={submit} />); });
  expect(tree.root.findByProps({ testID: 'range-limitations-continue' }).props.disabled).toBe(true);
  await act(async () => tree.root.findByProps({ testID: 'inline-chip-lim-knee' }).props.onPress());
  expect(tree.root.findAllByProps({ testID: 'range-limitations-custom' })).toHaveLength(0);
  await act(async () => tree.root.findByProps({ testID: 'range-limitations-other' }).props.onPress());
  await act(async () => tree.root.findByProps({ testID: 'range-limitations-custom' }).props.onChangeText('Đau vai phải\nđau gối nhẹ; Đau vai phải'));
  expect(submit).not.toHaveBeenCalled();
  await act(async () => tree.root.findByProps({ testID: 'range-limitations-continue' }).props.onPress());
  expect(submit).toHaveBeenCalledWith({ limitations: ['đau gối nhẹ', 'Đau vai phải'], noLimitations: false, requireGeneration: true });
  await act(async () => tree.unmount());
});

it('makes no-limitations exclusive and clears it when the user enters a custom limitation', async () => {
  const submit = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<LimitationsChoices initial={{ limitations: ['Đau vai phải'], noLimitations: true }} busy={false} onSubmit={submit} />); });
  expect(tree.root.findByProps({ testID: 'inline-chip-lim-none' }).props.accessibilityState.checked).toBe(false);
  expect(tree.root.findByProps({ testID: 'range-limitations-custom' }).props.value).toBe('Đau vai phải');
  await act(async () => tree.root.findByProps({ testID: 'inline-chip-lim-none' }).props.onPress());
  expect(tree.root.findByProps({ testID: 'range-limitations-custom' }).props.value).toBe('');
  await act(async () => tree.root.findByProps({ testID: 'range-limitations-continue' }).props.onPress());
  expect(submit).toHaveBeenLastCalledWith({ limitations: [], noLimitations: true, requireGeneration: true });
  await act(async () => tree.root.findByProps({ testID: 'range-limitations-custom' }).props.onChangeText('Không nâng tay quá đầu'));
  expect(tree.root.findByProps({ testID: 'inline-chip-lim-none' }).props.accessibilityState.checked).toBe(false);
  await act(async () => tree.root.findByProps({ testID: 'range-limitations-continue' }).props.onPress());
  expect(submit).toHaveBeenLastCalledWith({ limitations: ['Không nâng tay quá đầu'], noLimitations: false, requireGeneration: true });
  await act(async () => tree.unmount());
});

it('preserves custom text during submission and enforces the backend length limit without truncation', async () => {
  const submit = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<LimitationsChoices initial={{}} busy={false} onSubmit={submit} />); });
  const value = 'x'.repeat(65);
  expect(tree.root.findAllByProps({ testID: 'range-limitations-custom' })).toHaveLength(0);
  await act(async () => tree.root.findByProps({ testID: 'range-limitations-other' }).props.onPress());
  await act(async () => tree.root.findByProps({ testID: 'range-limitations-custom' }).props.onChangeText(value));
  await act(async () => tree.root.findByProps({ testID: 'range-limitations-continue' }).props.onPress());
  expect(submit).not.toHaveBeenCalled();
  expect(tree.root.findByProps({ testID: 'range-limitations-custom' }).props.value).toBe(value);
  await act(async () => tree.update(<LimitationsChoices initial={{}} busy onSubmit={submit} />));
  await act(async () => tree.root.findByProps({ testID: 'range-limitations-continue' }).props.onPress());
  expect(submit).not.toHaveBeenCalled();
  expect(tree.root.findByProps({ testID: 'range-limitations-custom' }).props.value).toBe(value);
  expect(tree.root.findByProps({ testID: 'range-limitations-custom' }).props.editable).toBe(false);
  await act(async () => tree.unmount());
});
