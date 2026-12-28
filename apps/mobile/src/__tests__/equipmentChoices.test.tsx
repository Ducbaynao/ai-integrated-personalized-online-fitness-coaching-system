import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { EquipmentChoices } from '@/features/chatbot/EquipmentChoices';
import { rangeCommandError, invalidGeneratedRange } from '@/features/chatbot/rangeClarification';

it('submits all suggested equipment together with the catalog cable-machine code', async () => {
  const submit = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<EquipmentChoices initial={{}} busy={false} onSubmit={submit} />); });
  for (const id of ['db', 'BARBELL', 'BENCH', 'CABLE_MACHINE', 'band']) {
    await act(async () => tree.root.findByProps({ testID: `inline-chip-eq-${id}` }).props.onPress());
  }
  expect(submit).not.toHaveBeenCalled();
  await act(async () => tree.root.findByProps({ testID: 'range-equipment-continue' }).props.onPress());
  expect(submit).toHaveBeenCalledWith({ equipment: ['DUMBBELL', 'BARBELL', 'BENCH', 'CABLE_MACHINE', 'RESISTANCE_BAND'], bodyweightOnly: false, allowBodyweight: true });
  expect(rangeCommandError('WF22_MISSING_REQUIRED_EQUIPMENT')).toContain('cần dụng cụ khác');
  await act(async () => tree.unmount());
});

it('collects multiple selections and custom equipment before one explicit submission', async () => {
  const submit = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<EquipmentChoices initial={{}} busy={false} onSubmit={submit} />); });
  expect(tree.root.findByProps({ testID: 'range-equipment-continue' }).props.disabled).toBe(true);
  await act(async () => tree.root.findByProps({ testID: 'inline-chip-eq-db' }).props.onPress());
  await act(async () => tree.root.findByProps({ testID: 'inline-chip-eq-BENCH' }).props.onPress());
  expect(tree.root.findAllByProps({ testID: 'range-equipment-custom' })).toHaveLength(0);
  await act(async () => tree.root.findByProps({ testID: 'range-equipment-other' }).props.onPress());
  await act(async () => tree.root.findByProps({ testID: 'range-equipment-custom' }).props.onChangeText('TRX, trx, kettlebell'));
  expect(submit).not.toHaveBeenCalled();
  expect(tree.root.findByProps({ testID: 'inline-chip-eq-db' }).props.accessibilityState.checked).toBe(true);
  await act(async () => tree.root.findByProps({ testID: 'range-equipment-continue' }).props.onPress());
  expect(submit).toHaveBeenCalledWith({ equipment: ['DUMBBELL', 'BENCH', 'TRX', 'KETTLEBELL'], bodyweightOnly: false, allowBodyweight: true });
  await act(async () => tree.root.findByProps({ testID: 'inline-chip-eq-bw' }).props.onPress());
  expect(tree.root.findByProps({ testID: 'inline-chip-eq-db' }).props.accessibilityState.checked).toBe(false);
  expect(tree.root.findByProps({ testID: 'range-equipment-custom' }).props.value).toBe('');
  await act(async () => tree.root.findByProps({ testID: 'range-equipment-continue' }).props.onPress());
  expect(submit).toHaveBeenLastCalledWith({ equipment: [], bodyweightOnly: true, allowBodyweight: true });
  await act(async () => tree.unmount());
});

it('preserves inputs while busy and rejects an overlong equipment name', async () => {
  const submit = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<EquipmentChoices initial={{ equipment: ['DUMBBELL'] }} busy={false} onSubmit={submit} />); });
  expect(tree.root.findAllByProps({ testID: 'range-equipment-custom' })).toHaveLength(0);
  await act(async () => tree.root.findByProps({ testID: 'range-equipment-other' }).props.onPress());
  await act(async () => tree.root.findByProps({ testID: 'range-equipment-custom' }).props.onChangeText('x'.repeat(65)));
  await act(async () => tree.root.findByProps({ testID: 'range-equipment-continue' }).props.onPress());
  expect(submit).not.toHaveBeenCalled();
  await act(async () => tree.update(<EquipmentChoices initial={{}} busy onSubmit={submit} />));
  expect(tree.root.findByProps({ testID: 'range-equipment-custom' }).props.value).toBe('x'.repeat(65));
  expect(tree.root.findByProps({ testID: 'range-equipment-continue' }).props.disabled).toBe(true);
  await act(async () => tree.unmount());
});

it('retries a rejected generated plan with a fresh key, preserving uncertain transport outcomes', () => {
  for (const code of ['WF_GENERATOR_OUTPUT_INVALID', 'WF_PROVIDER_INVALID_OUTPUT']) {
    expect(invalidGeneratedRange(code)).toBe(true);
    expect(rangeCommandError(code)).toContain('giữ bản nháp');
  }
  expect(invalidGeneratedRange(undefined)).toBe(false);
  expect(invalidGeneratedRange('WF_REVISION_CONFLICT')).toBe(false);
});
