import { prepareInbodyPdf } from '@/features/measurements/prepareInbodyPdf';
import React from 'react';
import renderer from 'react-test-renderer';
import { InbodyScreen } from '@/features/measurements/InbodyScreen';
import { exportInbodyPdf } from '@/features/measurements/exportInbodyPdf';
import { hasExportableMeasurement, savedInbodyData } from '@/features/measurements/inbodySavedData';
import { SavedInbodyExport } from '@/features/measurements/SavedInbodyExport';

jest.mock('@/features/measurements/prepareInbodyPdf', () => ({
  prepareInbodyPdf: jest.fn(async () => ({ pages: [[], []], bytes: new Uint8Array([37, 80, 68, 70]), filename: 'preview.pdf' })),
}));
jest.mock('expo-blur', () => ({ BlurView: jest.requireActual('react-native').View }));

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }), usePreventRemove: jest.fn() }));

jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'synthetic-inbody-owner', displayName: 'Synthetic QA' } }) }));
jest.mock('@/features/measurements/exportInbodyPdf', () => ({ exportInbodyPdf: jest.fn(async () => 'exported') }));
jest.mock('@/features/measurements/useBodySnapshot', () => ({ useBodySnapshot: () => ({ catalog: { isPending: false, isError: false }, queries: [], rows: { BODY_FAT_PERCENTAGE: { metricCode: 'BODY_FAT_PERCENTAGE', numericValue: 17.2, unitCode: 'PERCENT', validationStatus: 'VALID', measuredAt: '2026-12-01T00:00:00Z', methodName: 'Số đo QA đã lưu' } } }) }));

beforeEach(() => jest.clearAllMocks());

it('invalidates retained confirmation when current measurement access/read becomes unavailable', async () => {
  const data = { name: 'Synthetic QA', values: { weightKg: 72 }, sources: [{ label: 'Cân nặng', measuredAt: '2026-12-01T00:00:00Z', method: 'Cân cá nhân' }] };
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<SavedInbodyExport data={data} loading={false} failed={false} />); });
  await renderer.act(async () => tree.root.findByProps({ testID: 'inbody-pdf' }).props.onPress());
  const retained = tree.root.findByProps({ testID: 'pdf-download' }).props.onPress;
  renderer.act(() => tree.update(<SavedInbodyExport data={data} loading={false} failed />));
  await renderer.act(async () => retained());
  expect(exportInbodyPdf).not.toHaveBeenCalled();
  expect(tree.root.findByProps({ testID: 'pdf-download' }).props.disabled).toBe(true);
  renderer.act(() => tree.unmount());
});

it('previews before exporting saved sources even while the visible form contains an unsaved draft', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.onChangeText('10'));
  expect(tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.value).toBe('10');
  await renderer.act(async () => { await tree.root.findByProps({ testID: 'inbody-pdf' }).props.onPress(); });
  expect(exportInbodyPdf).not.toHaveBeenCalled();
  await renderer.act(async () => { await tree.root.findByProps({ testID: 'pdf-download' }).props.onPress(); });
  expect(exportInbodyPdf).toHaveBeenCalledTimes(1);
  expect((prepareInbodyPdf as jest.Mock).mock.calls[0][0].values.bodyFatPercent).toBe(17.2);
  expect((prepareInbodyPdf as jest.Mock).mock.calls[0][0].values.score).toBeNull();
  renderer.act(() => tree.unmount());
});

it('closing the preview invalidates retained actions; retry keeps the saved snapshot and draft', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  const open = () => renderer.act(async () => tree.root.findByProps({ testID: 'inbody-pdf' }).props.onPress());
  await open();
  const oldConfirm = tree.root.findByProps({ testID: 'pdf-download' }).props.onPress;
  renderer.act(() => tree.root.findByProps({ testID: 'pdf-close' }).props.onPress());
  await renderer.act(async () => { await oldConfirm(); });
  expect(exportInbodyPdf).not.toHaveBeenCalled();
  await open();
  (exportInbodyPdf as jest.Mock).mockRejectedValueOnce(new Error('internal path/token must never be shown'));
  await renderer.act(async () => { await tree.root.findByProps({ testID: 'pdf-download' }).props.onPress(); });
  expect(JSON.stringify(tree.toJSON())).not.toContain('internal path/token');
  expect(tree.root.findByProps({ testID: 'pdf-download' })).toBeDefined();
  const first = (exportInbodyPdf as jest.Mock).mock.calls[0][0];
  await renderer.act(async () => { await tree.root.findByProps({ testID: 'pdf-download' }).props.onPress(); });
  expect((exportInbodyPdf as jest.Mock).mock.calls[1][0]).toBe(first);
  expect(tree.root.findByProps({ testID: 'pdf-download' })).toBeDefined();
  renderer.act(() => tree.unmount());
});

it('retained confirm after unmount cannot export', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  await renderer.act(async () => tree.root.findByProps({ testID: 'inbody-pdf' }).props.onPress());
  const confirm = tree.root.findByProps({ testID: 'pdf-download' }).props.onPress;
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
  await renderer.act(async () => tree.root.findByProps({ testID: 'inbody-pdf' }).props.onPress());
  await renderer.act(async () => tree.root.findByProps({ testID: 'pdf-download' }).props.onPress());
  const exported = (prepareInbodyPdf as jest.Mock).mock.calls[0][0];
  expect(exported.values.weightKg).toBeNull();
  expect(exported).not.toHaveProperty('history');
  expect(exported.values.bodyFatPercent).toBe(17.2);
  renderer.act(() => tree.unmount());
});

it('validates on save, reopens invalid fields and clears stale errors', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  const save = () => renderer.act(async () => { await tree.root.findByProps({testID:'inbody-save'}).props.onPress(); });
  const enter = (value:string) => renderer.act(() => tree.root.findByProps({accessibilityLabel:'Tỷ lệ mỡ cơ thể'}).props.onChangeText(value));
  expect(tree.root.findAllByProps({label:'Kiểm tra thông tin'})).toHaveLength(0);
  enter('   ');
  await save();
  expect(JSON.stringify(tree.toJSON())).not.toContain('Thông tin nhập hợp lệ');
  enter('120');
  renderer.act(() => tree.root.findByProps({accessibilityLabel:'Lịch sử thành phần cơ thể'}).props.onPress());
  await save();
  expect(JSON.stringify(tree.toJSON())).toContain('giá trị chưa hợp lệ');
  enter('20,5');
  expect(JSON.stringify(tree.toJSON())).not.toContain('giá trị chưa hợp lệ');
  expect(tree.root.findAllByProps({label:'Kiểm tra thông tin'})).toHaveLength(0);
  renderer.act(() => tree.unmount());
});

it('points a standalone history error to its row even when collapsed', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  const history = () => renderer.act(() => tree.root.findByProps({accessibilityLabel:'Lịch sử thành phần cơ thể'}).props.onPress());
  history();
  renderer.act(() => tree.root.findByProps({label:'+ Thêm lần đo vào bản nhập'}).props.onPress());
  renderer.act(() => tree.root.findByProps({accessibilityLabel:'Lần 1 · Cân nặng (kg)'}).props.onChangeText('68'));
  history();
  await renderer.act(async () => { await tree.root.findByProps({testID:'inbody-save'}).props.onPress(); });
  expect(JSON.stringify(tree.toJSON())).toContain('Lần 1: chọn đủ ngày giờ đo hợp lệ.');
  renderer.act(() => tree.root.findByProps({label:'Bỏ dòng bản nhập 1'}).props.onPress());
  expect(JSON.stringify(tree.toJSON())).not.toContain('chọn đủ ngày giờ đo hợp lệ');
  renderer.act(() => tree.unmount());
});

it('requires a saved measurement, including a real zero or a historical reading, before export', () => {
  const saved = (fields: Record<string,string>, history: { at: string; pbf?: string }[] = []) =>
    savedInbodyData('QA', {}, { id: '1', version: 1, savedAt: null, fields, history });
  const metadata = saved({ device: 'QA', measuredAt: '2026-12-10T12:00', bmiState: 'under', ref_weightKg_low: '50' });
  expect(hasExportableMeasurement(metadata)).toBe(false);
  expect(hasExportableMeasurement(saved({ weightKg: '0' }))).toBe(false);
  expect(hasExportableMeasurement(saved({ bodyFatPercent: '0' }))).toBe(true);
  expect(hasExportableMeasurement(saved({}, [{at:'2026-12-10T12:00'}]))).toBe(false);
  expect(hasExportableMeasurement(saved({}, [{at:'2026-12-10T12:00', pbf:'15,5'}]))).toBe(true);
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<SavedInbodyExport data={metadata} loading={false} failed={false} dirty />); });
  const button = tree.root.findByProps({ testID: 'inbody-pdf' });
  expect(button.props.disabled).toBe(true);
  renderer.act(() => button.props.onPress());
  expect(tree.root.findAllByProps({testID:'pdf-download'})).toHaveLength(0);
  renderer.act(() => tree.unmount());
});

it('displays all pages and shares exactly the prepared bytes without regenerating the PDF', async () => {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  const button = (id: string) => tree.root.findByProps({ testID: id }).props;
  const tap = (label: string) => renderer.act(() => {
    tree.root.findByProps({ accessibilityLabel: label }).props.onPress();
  });
  await renderer.act(async () => button('inbody-pdf').onPress());
  tap('Phóng to');
  expect(button('pdf-zoom').children).toEqual([150, '%']);
  tap('Trang sau');
  expect(tree.root.findByProps({ accessibilityLabel: 'Trang sau' }).props.disabled).toBe(true);
  expect(button('pdf-zoom').children).toEqual([100, '%']);
  await renderer.act(async () => button('pdf-share').onPress());
  await renderer.act(async () => button('pdf-download').onPress());
  expect(prepareInbodyPdf).toHaveBeenCalledTimes(1);
  const [share, download] = (exportInbodyPdf as jest.Mock).mock.calls;
  expect(share[2]).toBe('share');
  expect(download[2]).toBe('download');
  expect(share[0]).toBe(download[0]);
  renderer.act(() => tree.unmount());
});

it('discards a pending preview on close and never exports it', async () => {
  let resolve!: (value: unknown) => void;
  (prepareInbodyPdf as jest.Mock).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<InbodyScreen />); });
  renderer.act(() => tree.root.findByProps({ testID: 'inbody-pdf' }).props.onPress());
  expect(tree.root.findByProps({ testID: 'pdf-share' }).props.disabled).toBe(true);
  renderer.act(() => tree.root.findByProps({ testID: 'pdf-close' }).props.onPress());
  await renderer.act(async () => resolve({ pages: [[]], bytes: new Uint8Array([1]) }));
  expect(tree.root.findAllByProps({ testID: 'pdf-viewport' })).toHaveLength(0);
  expect(exportInbodyPdf).not.toHaveBeenCalled();
  renderer.act(() => tree.unmount());
});
