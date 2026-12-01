import React from 'react';
import renderer from 'react-test-renderer';
import { InbodyScreen } from '@/features/measurements/InbodyScreen';
import { exportInbodyPdf } from '@/features/measurements/exportInbodyPdf';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }), usePreventRemove: jest.fn() }));

jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'synthetic-inbody-owner', displayName: 'Synthetic QA' } }) }));
jest.mock('@/features/measurements/exportInbodyPdf', () => ({ exportInbodyPdf: jest.fn(async () => 'exported') }));
jest.mock('@/features/measurements/useBodySnapshot', () => ({ useBodySnapshot: () => ({ catalog: { isPending: false, isError: false }, queries: [], rows: { BODY_FAT_PERCENTAGE: { metricCode: 'BODY_FAT_PERCENTAGE', numericValue: 17.2, unitCode: 'PERCENT', validationStatus: 'VALID', measuredAt: '2026-12-01T00:00:00Z', methodName: 'Số đo QA đã lưu' } } }) }));

it('exports saved sources even while the visible form contains an unsaved draft', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.onChangeText('10'));
  expect(tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.value).toBe('10');
  await renderer.act(async () => { await tree.root.findByProps({ label: 'Xuất PDF từ số đo đã lưu' }).props.onPress(); });
  expect(exportInbodyPdf).toHaveBeenCalledTimes(1);
  expect((exportInbodyPdf as jest.Mock).mock.calls[0][0].values.bodyFatPercent).toBe(17.2);
  expect((exportInbodyPdf as jest.Mock).mock.calls[0][0].values.score).toBeNull();
  renderer.act(() => tree.unmount());
});
