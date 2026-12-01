import React from 'react';
import renderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BodyMap } from '@/features/measurements/BodyMap';
import { StudentTabShellProvider } from '@/features/daily-diary/StudentTabShellContext';
import { measurementApi } from '@/services/measurementApi';
import { MetricRuler } from '@/features/measurements/MetricRuler';
import { latestValidMeasurement } from '@/features/measurements/useBodySnapshot';
const mockBinding = { authEpoch: 1, capabilityEpoch: 1 };
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ ...mockBinding }) }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'synthetic-body-owner', capabilities: { hasStudentProfile: true } }, activeCapability: 'STUDENT' }) }));
jest.mock('@/services/measurementApi', () => ({ measurementApi: { recordMeasurement: jest.fn(), getMeasurements: jest.fn() } }));
jest.mock('@/features/measurements/BodyFigure', () => ({ BodyFigure: () => null }));
jest.mock('@/features/measurements/useBodySnapshot', () => ({ ...jest.requireActual('@/features/measurements/useBodySnapshot'), useBodySnapshot: () => ({
  catalog: { isPending: false, isError: false }, definitions: [{ code: 'WEIGHT', valueType: 'NUMERIC', defaultUnitCode: 'KG', validMin: 20, validMax: 500 }, { code: 'HEIGHT', valueType: 'NUMERIC', defaultUnitCode: 'CM', validMin: 50, validMax: 260 }], queries: [{ isPending: false, isError: false }, { isPending: false, isError: false }], rows: {}, value: () => null, prefix: ['body-snapshot', 'synthetic-body-owner', 1, 1],
}) }));
it('settles a single write after leaving the retained tab and does not leave the returning owner busy', async () => {
  let resolve!: (value: unknown) => void;
  (measurementApi.recordMeasurement as jest.Mock).mockReturnValue(new Promise(done => { resolve = done; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  function Surface({ active }: { active: 'profile' | 'home' }) { return <QueryClientProvider client={client}><StudentTabShellProvider activeTab={active} navigateToTab={jest.fn()}><BodyMap /></StudentTabShellProvider></QueryClientProvider>; }
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(<Surface active="profile" />); });
  renderer.act(() => tree.root.findAllByType(MetricRuler).find(node => !node.props.vertical)!.props.onCommit(72));
  renderer.act(() => tree.update(<Surface active="home" />));
  await renderer.act(async () => { resolve({}); await Promise.resolve(); });
  renderer.act(() => tree.update(<Surface active="profile" />));
  expect(measurementApi.recordMeasurement).toHaveBeenCalledTimes(1);
  expect(tree.root.findByProps({ testID: 'weight-ruler' }).props.accessibilityState.disabled).toBe(false);
  renderer.act(() => tree.unmount()); client.clear();
});
it('does not request another history page or retry under a new session', async () => {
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
