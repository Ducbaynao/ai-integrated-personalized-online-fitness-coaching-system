import React from 'react';
import renderer from 'react-test-renderer';
import { InbodyScreen } from '@/features/measurements/InbodyScreen';
import { exportInbodyPdf } from '@/features/measurements/exportInbodyPdf';
import { SavedInbodyExport } from '@/features/measurements/SavedInbodyExport';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }), usePreventRemove: jest.fn() }));

jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'synthetic-inbody-owner', displayName: 'Synthetic QA' } }) }));
jest.mock('@/features/measurements/exportInbodyPdf', () => ({ exportInbodyPdf: jest.fn(async () => 'exported') }));
jest.mock('@/features/measurements/useBodySnapshot', () => ({ useBodySnapshot: () => ({ catalog: { isPending: false, isError: false }, queries: [], rows: { BODY_FAT_PERCENTAGE: { metricCode: 'BODY_FAT_PERCENTAGE', numericValue: 17.2, unitCode: 'PERCENT', validationStatus: 'VALID', measuredAt: '2026-12-01T00:00:00Z', methodName: 'Số đo QA đã lưu' } } }) }));

beforeEach(() => jest.clearAllMocks());

it('invalidates retained confirmation when current measurement access/read becomes unavailable', async () => {
  const data = { name: 'Synthetic QA', values: { weightKg: 72 }, sources: [{ label: 'Cân nặng', measuredAt: '2026-12-01T00:00:00Z', method: 'Cân cá nhân' }] };
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<SavedInbodyExport data={data} loading={false} failed={false} />); });
  renderer.act(() => tree.root.findByProps({ label: 'Xuất PDF từ số đo đã lưu' }).props.onPress());
  const retained = tree.root.findByProps({ label: 'Xác nhận xuất PDF' }).props.onPress;
  renderer.act(() => tree.update(<SavedInbodyExport data={data} loading={false} failed />));
  await renderer.act(async () => retained());
  expect(exportInbodyPdf).not.toHaveBeenCalled();
  expect(tree.root.findByProps({ label: 'Xác nhận xuất PDF' }).props.disabled).toBe(true);
  renderer.act(() => tree.unmount());
});

it('requires confirmation and exports saved sources even while the visible form contains an unsaved draft', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.onChangeText('10'));
  expect(tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.value).toBe('10');
  await renderer.act(async () => { await tree.root.findByProps({ label: 'Xuất PDF từ số đo đã lưu' }).props.onPress(); });
  expect(exportInbodyPdf).not.toHaveBeenCalled();
  await renderer.act(async () => { await tree.root.findByProps({ label: 'Xác nhận xuất PDF' }).props.onPress(); });
  expect(exportInbodyPdf).toHaveBeenCalledTimes(1);
  expect((exportInbodyPdf as jest.Mock).mock.calls[0][0].values.bodyFatPercent).toBe(17.2);
  expect((exportInbodyPdf as jest.Mock).mock.calls[0][0].values.score).toBeNull();
  renderer.act(() => tree.unmount());
});

it('cancel invalidates retained confirmation; retry keeps the saved snapshot and draft', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  const open = () => renderer.act(() => tree.root.findByProps({ label: 'Xuất PDF từ số đo đã lưu' }).props.onPress());
  open();
  const oldConfirm = tree.root.findByProps({ label: 'Xác nhận xuất PDF' }).props.onPress;
  renderer.act(() => tree.root.findByProps({ label: 'Hủy' }).props.onPress());
  await renderer.act(async () => { await oldConfirm(); });
  expect(exportInbodyPdf).not.toHaveBeenCalled();
  open();
  (exportInbodyPdf as jest.Mock).mockRejectedValueOnce(new Error('internal path/token must never be shown'));
  await renderer.act(async () => { await tree.root.findByProps({ label: 'Xác nhận xuất PDF' }).props.onPress(); });
  expect(JSON.stringify(tree.toJSON())).not.toContain('internal path/token');
  expect(tree.root.findByProps({ label: 'Thử xuất lại' })).toBeDefined();
  const first = (exportInbodyPdf as jest.Mock).mock.calls[0][0];
  await renderer.act(async () => { await tree.root.findByProps({ label: 'Thử xuất lại' }).props.onPress(); });
  expect((exportInbodyPdf as jest.Mock).mock.calls[1][0]).toBe(first);
  expect(tree.root.findAllByProps({ label: 'Thử xuất lại' })).toHaveLength(0);
  renderer.act(() => tree.unmount());
});

it('retained confirm after unmount cannot export', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  renderer.act(() => tree.root.findByProps({ label: 'Xuất PDF từ số đo đã lưu' }).props.onPress());
  const confirm = tree.root.findByProps({ label: 'Xác nhận xuất PDF' }).props.onPress;
  renderer.act(() => tree.unmount());
  await confirm();
  expect(exportInbodyPdf).not.toHaveBeenCalled();
});

it('keeps draft history out of saved-source PDF and caps the history editor at eight rows', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  const history = tree.root.findByProps({ accessibilityLabel: 'Lịch sử thành phần cơ thể' });
  renderer.act(() => history.props.onPress());
  for (let i = 0; i < 8; i++) renderer.act(() => tree.root.findByProps({ label: '+ Thêm lần đo vào bản nhập' }).props.onPress());
  expect(tree.root.findByProps({ label: '+ Thêm lần đo vào bản nhập' }).props.disabled).toBe(true);
  renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Lần 1 · Cân nặng (kg)' }).props.onChangeText('99'));
  renderer.act(() => tree.root.findByProps({ label: 'Xuất PDF từ số đo đã lưu' }).props.onPress());
  await renderer.act(async () => tree.root.findByProps({ label: 'Xác nhận xuất PDF' }).props.onPress());
  const exported = (exportInbodyPdf as jest.Mock).mock.calls[0][0];
  expect(exported.values.weightKg).toBeNull();
  expect(exported).not.toHaveProperty('history');
  expect(exported.values.bodyFatPercent).toBe(17.2);
  renderer.act(() => tree.unmount());
});

it('checks only new input, reopens invalid fields and clears stale results', () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  const check = () => renderer.act(() => tree.root.findByProps({label:'Kiểm tra thông tin'}).props.onPress());
  const enter = (value:string) => renderer.act(() => tree.root.findByProps({accessibilityLabel:'Tỷ lệ mỡ cơ thể'}).props.onChangeText(value));
  check();
  expect(JSON.stringify(tree.toJSON())).not.toContain('Thông tin nhập hợp lệ');
  enter('   ');
  check();
  expect(JSON.stringify(tree.toJSON())).not.toContain('Thông tin nhập hợp lệ');
  enter('120');
  renderer.act(() => tree.root.findByProps({accessibilityLabel:'Lịch sử thành phần cơ thể'}).props.onPress());
  check();
  expect(JSON.stringify(tree.toJSON())).toContain('giá trị chưa hợp lệ');
  enter('20,5');
  expect(JSON.stringify(tree.toJSON())).not.toContain('giá trị chưa hợp lệ');
  check();
  expect(JSON.stringify(tree.toJSON())).toContain('Thông tin nhập hợp lệ');
  renderer.act(() => tree.unmount());
});

it('points a standalone history error to its row even when collapsed', () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  const history = () => renderer.act(() => tree.root.findByProps({accessibilityLabel:'Lịch sử thành phần cơ thể'}).props.onPress());
  history();
  renderer.act(() => tree.root.findByProps({label:'+ Thêm lần đo vào bản nhập'}).props.onPress());
  renderer.act(() => tree.root.findByProps({accessibilityLabel:'Lần 1 · Cân nặng (kg)'}).props.onChangeText('68'));
  history();
  renderer.act(() => tree.root.findByProps({label:'Kiểm tra thông tin'}).props.onPress());
  expect(JSON.stringify(tree.toJSON())).toContain('Lần 1: chọn đủ ngày giờ đo hợp lệ.');
  renderer.act(() => tree.root.findByProps({label:'Bỏ dòng bản nhập 1'}).props.onPress());
  expect(JSON.stringify(tree.toJSON())).not.toContain('chọn đủ ngày giờ đo hợp lệ');
  renderer.act(() => tree.unmount());
});
