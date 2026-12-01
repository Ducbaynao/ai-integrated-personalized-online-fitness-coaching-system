import React from 'react';
import renderer from 'react-test-renderer';
import { AddMeasurementModal } from '@/features/measurements/components/AddMeasurementModal';
import { CorrectMeasurementModal } from '@/features/measurements/components/CorrectMeasurementModal';
import type { Measurement, MetricDefinition } from '@/types/measurement';

const metrics = [{ code: 'WEIGHT', displayName: 'Cân nặng', valueType: 'NUMERIC', defaultUnitCode: 'KG' }] as MetricDefinition[];
it('keeps the draft on failure and rejects partial numeric text; duplicate press submits once', async () => {
  const submit = jest.fn().mockRejectedValue(new Error('raw server detail'));
  const close = jest.fn(); let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<AddMeasurementModal visible metrics={metrics} isSubmitting={false} isDark={false} onClose={close} onSubmit={submit} />); });
  renderer.act(() => tree.root.findByProps({ testID: 'input-numeric-value' }).props.onChangeText('72kg'));
  await renderer.act(async () => tree.root.findByProps({ testID: 'btn-submit-add' }).props.onPress());
  expect(submit).not.toHaveBeenCalled();
  renderer.act(() => tree.root.findByProps({ testID: 'input-numeric-value' }).props.onChangeText('72,5'));
  await renderer.act(async () => {
    const press = tree.root.findByProps({ testID: 'btn-submit-add' }).props.onPress;
    await Promise.all([press(), press()]);
  });
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ numericValue: 72.5, unitCode: 'KG' }));
  expect(tree.root.findByProps({ testID: 'input-numeric-value' }).props.value).toBe('72,5');
  expect(JSON.stringify(tree.toJSON())).not.toContain('raw server detail');
  expect(close).not.toHaveBeenCalled();
  const retained = tree.root.findByProps({ testID: 'btn-submit-add' }).props.onPress;
  renderer.act(() => tree.unmount()); await retained();
  expect(submit).toHaveBeenCalledTimes(1);
});

it('prefills correction with saved zero and keeps a mandatory reason', async () => {
  const submit = jest.fn(); let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<CorrectMeasurementModal visible measurement={{ id: 'reading', metricCode: 'CUSTOM', numericValue: 0, unitCode: 'COUNT' } as Measurement} isSubmitting={false} isDark={false} onClose={jest.fn()} onSubmit={submit} />); });
  expect(tree.root.findByProps({ testID: 'input-correct-numeric-value' }).props.value).toBe('0');
  await renderer.act(async () => tree.root.findByProps({ testID: 'btn-submit-correct' }).props.onPress());
  expect(submit).not.toHaveBeenCalled();
  renderer.act(() => tree.root.findByProps({ testID: 'input-correct-reason' }).props.onChangeText('Điều chỉnh ghi nhầm'));
  await renderer.act(async () => tree.root.findByProps({ testID: 'btn-submit-correct' }).props.onPress());
  expect(submit).toHaveBeenCalledWith('reading', expect.objectContaining({ numericValue: 0, reason: 'Điều chỉnh ghi nhầm' }));
  renderer.act(() => tree.unmount());
});
