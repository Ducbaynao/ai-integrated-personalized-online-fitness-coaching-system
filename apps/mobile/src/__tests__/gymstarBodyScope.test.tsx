import { prepareInbodyPdf } from '@/features/measurements/prepareInbodyPdf';
import { readingTime } from '@/features/measurements/readingTime';
import React from 'react';
import { Text } from 'react-native';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BodyMap, computeBmi } from '@/features/measurements/BodyMap';
import { MeasurementsScreen } from '@/features/measurements/MeasurementsScreen';
import { StudentTabShellProvider } from '@/features/daily-diary/StudentTabShellContext';
import { measurementApi } from '@/services/measurementApi';
import { MetricRuler } from '@/features/measurements/MetricRuler';
import { latestValidMeasurement } from '@/features/measurements/useBodySnapshot';
import { exportInbodyPdf } from '@/features/measurements/exportInbodyPdf';

jest.mock('@/features/measurements/prepareInbodyPdf', () => ({
  prepareInbodyPdf: jest.fn(async () => ({ pages: [[], []], bytes: new Uint8Array([37, 80, 68, 70]), filename: 'preview.pdf' })),
}));
jest.mock('expo-blur', () => ({ BlurView: jest.requireActual('react-native').View }));
const mockBodyPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockBodyPush }) }));
jest.mock('@/features/measurements/exportInbodyPdf', () => ({ exportInbodyPdf: jest.fn(async () => 'exported') }));
const mockBinding = { authEpoch: 1, capabilityEpoch: 1 };
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ ...mockBinding }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'synthetic-body-owner', capabilities: { hasStudentProfile: true } }, activeCapability: 'STUDENT' }) }));
jest.mock('@/services/measurementApi', () => ({ measurementApi: { recordMeasurement: jest.fn(), getMeasurements: jest.fn(), deleteMeasurement: jest.fn() } }));
jest.mock('@/features/measurements/BodyFigure', () => ({ BodyFigure: () => null }));
jest.mock('@/features/measurements/useBodySnapshot', () => ({ ...jest.requireActual('@/features/measurements/useBodySnapshot'), useBodySnapshot: () => ({
  catalog: { isPending: false, isError: false }, definitions: [{ code: 'WEIGHT', valueType: 'NUMERIC', defaultUnitCode: 'KG', validMin: 20, validMax: 500 }, { code: 'HEIGHT', valueType: 'NUMERIC', defaultUnitCode: 'CM', validMin: 50, validMax: 260 }], queries: [{ isPending: false, isError: false }, { isPending: false, isError: false }], rows: { WEIGHT: { id: 'meas-weight-1', metricCode: 'WEIGHT', numericValue: 72, unitCode: 'KG', validationStatus: 'VALID', measuredAt: '2026-12-01T00:00:00Z', sourceName: 'Student manual entry' } }, value: (code: string) => (code === 'WEIGHT' ? 72 : null), prefix: ['body-snapshot', 'synthetic-body-owner', 1, 1],
}) }));
it('settles a single write after leaving the retained tab and does not leave the returning owner busy', async () => {
  let resolve!: (value: unknown) => void;
  (measurementApi.recordMeasurement as jest.Mock).mockReturnValue(new Promise(done => { resolve = done; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  function Surface({ active }: { active: 'profile' | 'home' }) { return <QueryClientProvider client={client}><StudentTabShellProvider activeTab={active} navigateToTab={jest.fn()}><BodyMap /></StudentTabShellProvider></QueryClientProvider>; }
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(<Surface active="profile" />); });
  renderer.act(() => tree.root.findAllByType(MetricRuler).find(node => !node.props.vertical)!.props.onCommit(72));
  expect(measurementApi.recordMeasurement).not.toHaveBeenCalled();
  renderer.act(() => tree.root.findAllByType(MetricRuler).find(node => !node.props.vertical)!.props.onCommit(72.1));
  expect(tree.root.findAllByProps({label:'Lưu số đo'})).toHaveLength(0);
  expect(measurementApi.recordMeasurement).toHaveBeenCalledWith(expect.objectContaining({numericValue:72.1,unitCode:'KG'}),expect.anything());
  renderer.act(() => tree.update(<Surface active="home" />));
  await renderer.act(async () => { resolve({}); await Promise.resolve(); });
  renderer.act(() => tree.update(<Surface active="profile" />));
  expect(measurementApi.recordMeasurement).toHaveBeenCalledTimes(1);
  expect(tree.root.findByProps({ testID: 'weight-ruler' }).props.accessibilityState.disabled).toBe(false);
  renderer.act(() => tree.unmount()); client.clear();
});

it('renders locked single-metric journal in strict read-only mode with scoped empty state', async () => {
  (measurementApi.getMetricDefinitions as jest.Mock) = jest.fn().mockResolvedValue([
    { code: 'CALF_CIRCUMFERENCE', displayName: 'Calf Circumference', valueType: 'NUMERIC', defaultUnitCode: 'CM', defaultUnitSymbol: 'cm', isActive: true },
  ]);
  (measurementApi.getMeasurements as jest.Mock).mockResolvedValue({ content: [], hasMore: false });
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => {
    tree = renderer.create(<MeasurementsScreen initialMetricCode="CALF_CIRCUMFERENCE" metricLocked />);
  });
  expect(measurementApi.getMeasurements).toHaveBeenCalledWith(
    expect.objectContaining({ metricCode: 'CALF_CIRCUMFERENCE' }),
    expect.any(Object),
  );
  const texts = tree.root.findAllByType(Text).map(n => Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children ?? '')).join(' ');
  expect(texts).toContain('Nhật ký bắp chân');
  expect(texts).toContain('Chưa có nhật ký số đo này');
  expect(tree.root.findAllByProps({ testID: 'add-measurement-btn' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'filter-all' })).toHaveLength(0);
  renderer.act(() => tree.unmount());
});
it('does not request another history page or retry under a new session', async () => {
  (measurementApi.getMeasurements as jest.Mock).mockClear();
  let resolve!: (value: unknown) => void;
  (measurementApi.getMeasurements as jest.Mock).mockReturnValue(new Promise(done => { resolve = done; }));
  const captured = { ...mockBinding };
  const result = latestValidMeasurement('WEIGHT', captured);
  const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
  mockBinding.authEpoch += 1;
  resolve({ content: [{ metricCode: 'WEIGHT', validationStatus: 'SUSPECT', numericValue: 72 }], hasMore: true });
  await rejected;
  expect(measurementApi.getMeasurements).toHaveBeenCalledTimes(1);
  await expect(latestValidMeasurement('WEIGHT', captured)).rejects.toMatchObject({ name: 'AbortError' });
  expect(measurementApi.getMeasurements).toHaveBeenCalledTimes(1);
});

it('a failed release writes once, restores the server reading and never claims success', async () => {
  (measurementApi.recordMeasurement as jest.Mock).mockClear().mockRejectedValueOnce(new Error('synthetic timeout'));
  const client = new QueryClient(); let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(<QueryClientProvider client={client}><BodyMap /></QueryClientProvider>); });
  const ruler = () => tree.root.findByProps({ testID: 'weight-ruler' });
  const weightHandlers = () => tree.root.findAllByProps({ testID: 'gesture-detector' }).find(d => d.findAllByProps({ testID: 'weight-ruler' }).length > 0)!.props.__gesture.__handlers;
  renderer.act(() => { weightHandlers().onStart(); weightHandlers().onUpdate({ translationX: -16, translationY: 0 }); });
  expect(ruler().props.accessibilityValue.now).toBe(73);
  expect(measurementApi.recordMeasurement).not.toHaveBeenCalled();
  await renderer.act(async () => { weightHandlers().onEnd({ translationX: -16, translationY: 0 }, true); weightHandlers().onEnd({ translationX: -16, translationY: 0 }, true); });
  expect(tree.root.findAllByProps({label:'Lưu số đo'})).toHaveLength(0);
  expect(measurementApi.recordMeasurement).toHaveBeenCalledTimes(1);
  expect(ruler().props.accessibilityValue.text).toBe('72 kg');
  expect(JSON.stringify(tree.toJSON())).toContain('Chưa xác định được kết quả lưu');
  expect(ruler().props.accessibilityState.disabled).toBe(true);
  renderer.act(() => tree.unmount()); client.clear();
});

it('renders locked single-metric journal in strict read-only mode with scoped empty state', async () => {
  (measurementApi.getMetricDefinitions as jest.Mock) = jest.fn().mockResolvedValue([
    { code: 'CALF_CIRCUMFERENCE', displayName: 'Calf Circumference', valueType: 'NUMERIC', defaultUnitCode: 'CM', defaultUnitSymbol: 'cm', isActive: true },
  ]);
  (measurementApi.getMeasurements as jest.Mock).mockResolvedValue({ content: [], hasMore: false });
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => {
    tree = renderer.create(<MeasurementsScreen initialMetricCode="CALF_CIRCUMFERENCE" metricLocked />);
  });
  expect(measurementApi.getMeasurements).toHaveBeenCalledWith(
    expect.objectContaining({ metricCode: 'CALF_CIRCUMFERENCE' }),
    expect.any(Object),
  );
  const texts = tree.root.findAllByType(Text).map(n => Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children ?? '')).join(' ');
  expect(texts).toContain('Nhật ký bắp chân');
  expect(texts).toContain('Chưa có nhật ký số đo này');
  expect(tree.root.findAllByProps({ testID: 'add-measurement-btn' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'filter-all' })).toHaveLength(0);
  renderer.act(() => tree.unmount());
});

it('supports accessible PDF confirmation without overriding a normal InBody tap', async () => {
  const client = new QueryClient(); let tree!: renderer.ReactTestRenderer;
  (measurementApi.recordMeasurement as jest.Mock).mockClear();
  await renderer.act(async () => { tree = renderer.create(<QueryClientProvider client={client}><BodyMap /></QueryClientProvider>); });
  const button = tree.root.findByProps({ accessibilityLabel: 'InBody' });
  expect(button.props.onLongPress).toBeUndefined();
  await renderer.act(async () => tree.root.findByProps({testID:'inbody-slide-export'}).props.onPress());
  expect(mockBodyPush).not.toHaveBeenCalled();
  expect(exportInbodyPdf).not.toHaveBeenCalled();
  await renderer.act(async () => tree.root.findByProps({ testID: 'pdf-download' }).props.onPress());
  expect((prepareInbodyPdf as jest.Mock).mock.calls[0][0].values.weightKg).toBe(72);
  expect(measurementApi.recordMeasurement).not.toHaveBeenCalled();
  renderer.act(() => tree.root.findByProps({testID:'pdf-close'}).props.onPress());
  renderer.act(() => { const next = tree.root.findByProps({ accessibilityLabel: 'InBody' }); next.props.onPressIn(); next.props.onPress(); });
  expect(mockBodyPush).toHaveBeenCalledWith('/inbody');
  expect(tree.root.findAllByProps({ testID: 'body-bmi-value' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'body-history' })).toHaveLength(0);
  expect(computeBmi(65, 170)?.toFixed(1)).toBe('22.5');
  expect(computeBmi(null, 170)).toBeNull();
  expect(computeBmi(65, 0)).toBeNull();
  renderer.act(() => tree.unmount()); client.clear();
});

it('renders locked single-metric journal in strict read-only mode with scoped empty state', async () => {
  (measurementApi.getMetricDefinitions as jest.Mock) = jest.fn().mockResolvedValue([
    { code: 'CALF_CIRCUMFERENCE', displayName: 'Calf Circumference', valueType: 'NUMERIC', defaultUnitCode: 'CM', defaultUnitSymbol: 'cm', isActive: true },
  ]);
  (measurementApi.getMeasurements as jest.Mock).mockResolvedValue({ content: [], hasMore: false });
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => {
    tree = renderer.create(<MeasurementsScreen initialMetricCode="CALF_CIRCUMFERENCE" metricLocked />);
  });
  expect(measurementApi.getMeasurements).toHaveBeenCalledWith(
    expect.objectContaining({ metricCode: 'CALF_CIRCUMFERENCE' }),
    expect.any(Object),
  );
  const texts = tree.root.findAllByType(Text).map(n => Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children ?? '')).join(' ');
  expect(texts).toContain('Nhật ký bắp chân');
  expect(texts).toContain('Chưa có nhật ký số đo này');
  expect(tree.root.findAllByProps({ testID: 'add-measurement-btn' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'filter-all' })).toHaveLength(0);
  renderer.act(() => tree.unmount());
});

it('streamlines the measurement sheet, shows metric history inline, and confirms single-record deletion', async () => {
  mockBodyPush.mockClear();
  (measurementApi.deleteMeasurement as jest.Mock).mockClear().mockResolvedValue({ id: 'meas-weight-1', validationStatus: 'REJECTED' });
  const client = new QueryClient(); let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(<QueryClientProvider client={client}><BodyMap /></QueryClientProvider>); });
  renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Nhập chính xác Cân nặng' }).props.onPress());

  const sheetTexts = tree.root.findAllByType(Text).map(n => Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children ?? '')).join(' ');
  expect(sheetTexts).not.toContain('Ghi số đo mới');
  expect(sheetTexts).not.toContain('Student manual entry');
  expect(sheetTexts).toContain('Đã lưu gần nhất:');

  // Delete confirmation flow
  renderer.act(() => tree.root.findByProps({ testID: 'body-delete' }).props.onPress());
  const confirmBox = tree.root.findByProps({ testID: 'body-delete-confirm' });
  const confirmText = confirmBox.findAllByType(Text).map(n => String(n.props.children ?? '')).join(' ');
  expect(confirmText).toContain('Cân nặng');
  expect(confirmText).toContain('72 kg');

  // Cancel leaves DB untouched
  renderer.act(() => tree.root.findByProps({ testID: 'body-delete-cancel' }).props.onPress());
  expect(measurementApi.deleteMeasurement).not.toHaveBeenCalled();

  // Confirm calls deleteMeasurement once for that record
  renderer.act(() => tree.root.findByProps({ testID: 'body-delete' }).props.onPress());
  await renderer.act(async () => tree.root.findByProps({ testID: 'body-delete-confirm-btn' }).props.onPress());
  expect(measurementApi.deleteMeasurement).toHaveBeenCalledTimes(1);
  expect(measurementApi.deleteMeasurement).toHaveBeenCalledWith('meas-weight-1', expect.objectContaining({ authEpoch: mockBinding.authEpoch, capabilityEpoch: mockBinding.capabilityEpoch }));

  renderer.act(() => tree.root.findByProps({ accessibilityLabel: 'Nhập chính xác Cân nặng' }).props.onPress());
  expect(tree.root.findByProps({testID:'body-journal'})).toBeTruthy();
  expect(mockBodyPush).not.toHaveBeenCalledWith('/measurements?metricCode=WEIGHT&lockedMetric=1');
  renderer.act(() => tree.unmount()); client.clear();
});

it('renders locked single-metric journal in strict read-only mode with scoped empty state', async () => {
  (measurementApi.getMetricDefinitions as jest.Mock) = jest.fn().mockResolvedValue([
    { code: 'CALF_CIRCUMFERENCE', displayName: 'Calf Circumference', valueType: 'NUMERIC', defaultUnitCode: 'CM', defaultUnitSymbol: 'cm', isActive: true },
  ]);
  (measurementApi.getMeasurements as jest.Mock).mockResolvedValue({ content: [], hasMore: false });
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => {
    tree = renderer.create(<MeasurementsScreen initialMetricCode="CALF_CIRCUMFERENCE" metricLocked />);
  });
  expect(measurementApi.getMeasurements).toHaveBeenCalledWith(
    expect.objectContaining({ metricCode: 'CALF_CIRCUMFERENCE' }),
    expect.any(Object),
  );
  const texts = tree.root.findAllByType(Text).map(n => Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children ?? '')).join(' ');
  expect(texts).toContain('Nhật ký bắp chân');
  expect(texts).toContain('Chưa có nhật ký số đo này');
  expect(tree.root.findAllByProps({ testID: 'add-measurement-btn' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'filter-all' })).toHaveLength(0);
  renderer.act(() => tree.unmount());
});


it.each([73,72])('explicitly logging %s kg on a new date must append a measurement',async value=>{
 const write=measurementApi.recordMeasurement as jest.Mock;
 write.mockClear().mockResolvedValueOnce({});
 const client = new QueryClient(); let tree!: renderer.ReactTestRenderer;
 await renderer.act(async () => {tree=renderer.create(<QueryClientProvider client={client}><BodyMap /></QueryClientProvider>);});
 renderer.act(()=>tree.root.findAllByProps({accessibilityLabel:'Nhập chính xác Cân nặng'})[0].props.onPress());
 const input=()=>tree.root.findAllByProps({placeholder:'Nhập số đo'})[0];
 renderer.act(()=>input().props.onChangeText(String(value)));
 await renderer.act(async()=>{input().props.onSubmitEditing()});
 expect(tree.root.findAllByProps({label:'Lưu số đo'})).toHaveLength(0);
 renderer.act(()=>tree.unmount());client.clear();
 expect(write).toHaveBeenCalledTimes(1);
});

it('opens a metric directly on the figure without changing measurements', async () => {
  const client = new QueryClient();
  let tree!: renderer.ReactTestRenderer;
  (measurementApi.recordMeasurement as jest.Mock).mockClear();
  await renderer.act(async () => { tree = renderer.create(<QueryClientProvider client={client}><BodyMap /></QueryClientProvider>); });
  expect(tree.root.findAllByType(MetricRuler)).toHaveLength(2);
  expect(tree.root.findAllByProps({testID:'body-add'})).toHaveLength(0);
  renderer.act(() => tree.root.findByProps({testID:'body-region-WAIST_CIRCUMFERENCE'}).props.onPress());
  expect(tree.root.findByProps({testID:'body-journal'})).toBeTruthy();
  expect(measurementApi.recordMeasurement).not.toHaveBeenCalled();
  renderer.act(() => tree.unmount());
  client.clear();
});

it('uses the account day for both the summary and the InBody timestamp', () => {
  const instant = '2026-12-19T20:56:00Z';
  expect(readingTime(instant, 'UTC', true)).toMatch(/^19\/12/);
  expect(readingTime(instant, 'Asia/Ho_Chi_Minh', true)).toMatch(/^20\/12/);
  expect(readingTime(instant, 'UTC')).toContain(readingTime(instant, 'UTC', true));
});
