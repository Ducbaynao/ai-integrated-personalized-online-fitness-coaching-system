import React from 'react';
import renderer from 'react-test-renderer';
import { DateInputField } from '@/components/ui/DateInputField';
import { DatePickerModal } from '@/components/ui/DatePickerModal';

it('keeps the nested date calendar on the explicitly light Personal surface', () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<DateInputField label="Ngày sinh" value="2000-01-02" onChange={jest.fn()} isDark={false} />); });
  const trigger = tree.root.findByProps({ accessibilityRole: 'button', accessibilityLabel: 'Ngày sinh' });
  renderer.act(() => trigger.props.onPress());
  expect(tree.root.findByType(DatePickerModal).props.isDark).toBe(false);
  renderer.act(() => tree.unmount());
});
