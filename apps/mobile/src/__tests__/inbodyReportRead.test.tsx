import { prepareInbodyPdf } from '@/features/measurements/prepareInbodyPdf';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InbodyScreen } from '@/features/measurements/InbodyScreen';
import { request } from '@/services/apiClient';
import { getLatestInbodyReport, SavedInbodyReport } from '@/services/inbodyReportApi';
import { savedInbodyData } from '@/features/measurements/inbodySavedData';

jest.mock('@/features/measurements/prepareInbodyPdf', () => ({
  prepareInbodyPdf: jest.fn(async () => ({ pages: [[], []], bytes: new Uint8Array([37, 80, 68, 70]), filename: 'preview.pdf' })),
}));
jest.mock('expo-blur', () => ({ BlurView: jest.requireActual('react-native').View }));

let mockFocus: () => unknown;
let mockEpoch = 1;
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useFocusEffect: (callback: () => unknown) => { mockFocus = callback; },
  usePreventRemove: jest.fn(),
}));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner', displayName: 'QA' } }) }));
jest.mock('@/services/apiClient', () => ({ request: jest.fn(), getAuthSessionBinding: () => ({ authEpoch: mockEpoch, capabilityEpoch: 1 }) }));
jest.mock('@/services/measurementApi', () => ({ measurementApi: { getMetricDefinitions: jest.fn().mockResolvedValue([]) } }));
jest.mock('@/features/measurements/exportInbodyPdf', () => ({ exportInbodyPdf: jest.fn().mockResolvedValue('exported') }));

const report: SavedInbodyReport = {
  id: 'confirmed-report', version: 1, savedAt: '2026-12-10T15:00:00Z', history: [],
  fields: { measuredAt: '2026-12-10T09:00', weightKg: '59.1', skeletalMuscleKg: '19.3', bodyFatPercent: '37.5', bmi: '24', fatControlKg: '0', visceralFatLevel: '13' },
};
beforeEach(() => { jest.clearAllMocks(); mockEpoch = 1; });

it('reads the authenticated official report endpoint with session and cancellation guards', async () => {
  (request as jest.Mock).mockResolvedValue(report);
  const abort = new AbortController();
  expect(await getLatestInbodyReport(undefined, abort.signal)).toEqual(report);
  expect(request).toHaveBeenCalledWith('/inbody-reports/latest', expect.objectContaining({ method: 'GET', requiresAuth: true, expectedAuthEpoch: 1, expectedCapabilityEpoch: 1 }));
  const options = (request as jest.Mock).mock.calls[0][1];
  expect(options.shouldContinue()).toBe(true);
  mockEpoch = 2;
  expect(options.shouldContinue()).toBe(false);
  mockEpoch = 1;
  abort.abort();
  expect(options.shouldContinue()).toBe(false);
});

it('uses every confirmed field, retains zero, and leaves absent fields unknown', () => {
  const saved = savedInbodyData('QA', {}, report);
  expect(saved.values.skeletalMuscleKg).toBe(19.3);
  expect(saved.values.bodyFatPercent).toBe(37.5);
  expect(saved.values.bmi).toBe(24);
  expect(saved.values.fatControlKg).toBe(0);
  expect(saved.values.heightCm).toBeNull();
  expect(saved.sources.every(source => source.measuredAt === report.fields.measuredAt)).toBe(true);
});

it('renders confirmed values after reopening/refocusing and exports the official snapshot', async () => {
  let current = report;
  (request as jest.Mock).mockImplementation(async () => current);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<QueryClientProvider client={client}><InbodyScreen /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(tree.root.findByProps({ accessibilityLabel: 'Cơ xương toàn thân' }).props.value).toBe('19,3');
  expect(tree.root.findByProps({ accessibilityLabel: 'Tỷ lệ mỡ cơ thể' }).props.value).toBe('37,5');
  current = { ...report, version: 2, fields: { ...report.fields, skeletalMuscleKg: '20.1' } };
  await act(async () => { mockFocus(); await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(tree.root.findByProps({ accessibilityLabel: 'Cơ xương toàn thân' }).props.value).toBe('20,1');
  await act(async () => tree.root.findByProps({ testID: 'inbody-pdf' }).props.onPress());
  await act(async () => tree.root.findByProps({ testID: 'pdf-download' }).props.onPress());
  expect(prepareInbodyPdf).toHaveBeenCalledWith(expect.objectContaining({ values: expect.objectContaining({ skeletalMuscleKg: 20.1 }) }), expect.any(Function));
  expect((request as jest.Mock).mock.calls.every(([path, options]) => path === '/inbody-reports/latest' && options.method === 'GET')).toBe(true);
  await act(async () => tree.unmount());
  client.clear();
});

it('cancels changes locally, then saves the full version once and exports the receipt', async () => {
  const baseline = {...report, history: [{at:'2026-12-08T09:00', weightKg:'62'}]};
  let finish!: (value: SavedInbodyReport) => void;
  const receipt = new Promise<SavedInbodyReport>(resolve => { finish = resolve; });
  (request as jest.Mock).mockImplementation(async (_, options) => options.method === 'PUT' ? receipt : baseline);
  const client = new QueryClient();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<QueryClientProvider client={client}><InbodyScreen /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  const field = () => tree.root.findByProps({accessibilityLabel:'Tỷ lệ mỡ cơ thể'});
  const button = (testID: string) => tree.root.findByProps({testID}).props;
  const writes = () => (request as jest.Mock).mock.calls.filter(([, options]) => options.method === 'PUT');
  act(() => field().props.onChangeText('25,2'));
  act(() => button('inbody-cancel').onPress());
  act(() => button('inbody-discard').onPress());
  expect(field().props.value).toBe('37,5');
  expect(writes()).toHaveLength(0);
  act(() => field().props.onChangeText('25,2'));
  const save = button('inbody-save').onPress;
  let completion!: Promise<void>;
  act(() => { completion = save(); void save(); });
  expect(writes()).toHaveLength(1);
  const [path, options] = writes()[0];
  expect(path).toBe('/inbody-reports/latest');
  expect(options).toMatchObject({requiresAuth:true, expectedAuthEpoch:1, expectedCapabilityEpoch:1,
    body:{expectedVersion:1, commandKey:expect.any(String),
      fields:{...report.fields,bodyFatPercent:'25,2'}, history:baseline.history}});
  await act(async () => {
    finish({...baseline, fields:options.body.fields, version:2});
    await completion;
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  expect(field().props.value).toBe('25,2');
  expect(tree.root.findAllByProps({testID:'inbody-save'})).toHaveLength(0);
  await act(async () => button('inbody-pdf').onPress());
  await act(async () => tree.root.findByProps({ testID: 'pdf-download' }).props.onPress());
  expect(prepareInbodyPdf).toHaveBeenCalledWith(expect.objectContaining({
    values:expect.objectContaining({bodyFatPercent:25.2}),history:baseline.history,
  }),expect.any(Function));
  act(() => tree.unmount());
  client.clear();
});

it('retains the draft and retries the same receipt after an uncertain save', async () => {
  (request as jest.Mock).mockImplementation(async (_, options) => {
    if (options.method === 'PUT') throw new Error('timeout');
    return report;
  });
  const client = new QueryClient();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<QueryClientProvider client={client}><InbodyScreen /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  const field = () => tree.root.findByProps({accessibilityLabel:'Tỷ lệ mỡ cơ thể'});
  act(() => field().props.onChangeText('21'));
  const save = () => tree.root.findByProps({testID:'inbody-save'}).props.onPress();
  await act(async () => { await save(); });
  expect(field().props.value).toBe('21');
  await act(async () => { await save(); });
  const writes = (request as jest.Mock).mock.calls.filter(([, options]) => options.method === 'PUT');
  expect(writes).toHaveLength(2);
  expect(writes[1][1].body).toEqual(writes[0][1].body);
  mockEpoch++;
  await act(async () => { await save(); });
  expect((request as jest.Mock).mock.calls.filter(([, options]) => options.method === 'PUT')).toHaveLength(2);
  act(() => tree.unmount());
  client.clear();
});

it('round-trips independent regional ratings, clears only the erased mass and preserves legacy ratings', async () => {
  const fields = { ...report.fields, lean_RA: '3.2', leanState_RA: 'normal', fatState_LA: 'under' };
  const baseline = { ...report, fields };
  (request as jest.Mock).mockImplementation(async (_, options) => options.method === 'PUT'
    ? { ...baseline, fields: options.body.fields, version: 2 } : baseline);
  const client = new QueryClient();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<QueryClientProvider client={client}><InbodyScreen /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  const find = (key: string) => tree.root.findByProps({ testID: 'inbody-' + key }).props;
  const tap = (key: string) => act(() => { find(key).onPress(); });
  const type = (key: string, value: string) => act(() => { find(key).onChangeText(value); });
  tap('group-lean');
  expect(find('lean_RA').value).toBe('3,2');
  expect(find('leanState_RA-normal').accessibilityState.selected).toBe(true);
  tap('leanState_RA-normal');
  expect(find('leanState_RA-normal').accessibilityState.selected).toBe(false);
  tap('leanState_RA-over');
  type('lean_RA', '');
  expect(tree.root.findAllByProps({ testID: 'inbody-leanState_RA-over' })).toHaveLength(0);
  type('lean_RA', '3,5');
  expect(find('leanState_RA-over').accessibilityState.selected).toBe(false);
  type('lean_RA', '');
  tap('group-fat');
  expect(find('fatState_LA-under').accessibilityState.selected).toBe(true);
  type('fat_RA', '0');
  tap('fatState_RA-normal');
  tap('fatState_RA-over');
  type('fat_TR', '1,5');
  await act(async () => { await find('save').onPress(); });
  const saved = (request as jest.Mock).mock.calls.find(([, opts]) => opts.method === 'PUT')![1].body.fields;
  expect(saved).toEqual({ ...report.fields, fatState_LA: 'under', fat_RA: '0', fatState_RA: 'over', fat_TR: '1,5' });
  tap('group-lean');
  tap('group-fat');
  expect(find('fatState_RA-over').accessibilityState.selected).toBe(true);
  act(() => tree.unmount());
  client.clear();
});

it('shows both analysis ratings, toggles a saved choice off and saves the other independently', async () => {
  const baseline = { ...report, fields: { ...report.fields, bmiState: 'normal' } };
  (request as jest.Mock).mockImplementation(async (_, options) => options.method === 'PUT'
    ? { ...baseline, fields: options.body.fields, version: 2 } : baseline);
  const client = new QueryClient();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<QueryClientProvider client={client}><InbodyScreen /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  const find = (key: string) => tree.root.findByProps({ testID: 'inbody-' + key }).props;
  const tap = (key: string) => act(() => { find(key).onPress(); });
  tap('group-analysis');
  expect(tree.root.findAllByProps({ label: 'Chưa nhập' })).toHaveLength(0);
  for (const key of ['bmiState', 'pbfState']) {
    for (const option of ['under', 'normal', 'over']) {
      expect(find(key + '-' + option).accessibilityState.selected).toBe(key === 'bmiState' && option === 'normal');
    }
  }
  tap('bmiState-normal');
  tap('pbfState-under');
  tap('pbfState-over');
  expect(find('bmiState-normal').accessibilityState.selected).toBe(false);
  expect(find('pbfState-under').accessibilityState.selected).toBe(false);
  await act(async () => { await find('save').onPress(); });
  const saved = (request as jest.Mock).mock.calls.find(([, opts]) => opts.method === 'PUT')![1].body.fields;
  expect(saved).toEqual({ ...report.fields, pbfState: 'over' });
  act(() => tree.unmount());
  client.clear();
});
