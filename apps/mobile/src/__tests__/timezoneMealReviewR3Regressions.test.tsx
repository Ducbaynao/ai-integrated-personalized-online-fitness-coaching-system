import React from 'react';
import renderer from 'react-test-renderer';
import moment from 'moment-timezone';
import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query';
import { TimezoneContextPicker } from '@/components/ui/TimezoneContextPicker';
import { BACKEND_TIMEZONE_CATALOG_SOURCE, BACKEND_ZONE_IDS } from '@/features/shared/backendTimezoneCatalog';
import {
  formatTimezoneDisplay,
  getSupportedTimezoneOptions,
  resolveExistingRecordTimezone,
} from '@/features/shared/timezoneUtils';

// Deterministic delivery: TanStack notifications run synchronously; no timer sleeps anywhere below.
notifyManager.setScheduler((callback) => callback());

let client: QueryClient;
const trees: renderer.ReactTestRenderer[] = [];

function wrap(node: React.ReactElement) {
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}
async function flush() {
  await renderer.act(async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve();
  });
}
async function mount(node: React.ReactElement) {
  let tree!: renderer.ReactTestRenderer;
  await renderer.act(async () => { tree = renderer.create(wrap(node)); });
  trees.push(tree);
  await flush();
  return tree;
}
beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
});

afterEach(async () => {
  while (trees.length) {
    const tree = trees.pop()!;
    await renderer.act(async () => { tree.unmount(); });
  }
  client.clear();
});

describe('R3 TZ1-picker: selectable catalog matches Backend ZoneId membership', () => {
  const backend = new Set(BACKEND_ZONE_IDS);

  it('records the verified Java runtime that produced the Backend catalog', () => {
    expect(BACKEND_TIMEZONE_CATALOG_SOURCE.count).toBe(BACKEND_ZONE_IDS.length);
    expect(BACKEND_TIMEZONE_CATALOG_SOURCE.javaRuntime.startsWith('21.')).toBe(true);
    expect(new Set(BACKEND_ZONE_IDS).size).toBe(BACKEND_ZONE_IDS.length);
  });

  it('offers only IDs accepted by the Backend exact membership check', () => {
    const offered = getSupportedTimezoneOptions().map((option) => option.timezone);
    const rejected = offered.filter((id) => !backend.has(id) || id.length > 64);
    expect(rejected).toEqual([]);
    for (const known of ['EST', 'MST', 'HST', 'ROC', 'GMT+0', 'GMT-0']) expect(offered).not.toContain(known);
  });

  it('keeps every Backend-valid ID that the client can render, including exact aliases', () => {
    const offered = new Set(getSupportedTimezoneOptions().map((option) => option.timezone));
    const renderable = moment.tz.names().filter((id) => backend.has(id) && id.length <= 64);
    expect([...offered].sort()).toEqual([...renderable].sort());
    for (const id of ['Asia/Ho_Chi_Minh', 'Asia/Saigon', 'Pacific/Auckland', 'UTC', 'Etc/UTC', 'GMT', 'Etc/GMT+7',
      'America/Argentina/Buenos_Aires', 'EST5EDT']) {
      expect(offered.has(id)).toBe(true);
    }
  });

  it('never re-adds a Backend-rejected extra as a choice, yet keeps history display and identity', () => {
    const offered = getSupportedTimezoneOptions(['EST', 'GMT+0', 'Asia/Saigon']).map((option) => option.timezone);
    expect(offered).not.toContain('EST');
    expect(offered).not.toContain('GMT+0');
    expect(offered).toContain('Asia/Saigon');
    expect(resolveExistingRecordTimezone('EST')).toBe('EST');
    expect(formatTimezoneDisplay('EST')).not.toContain('EST');
    expect(formatTimezoneDisplay('EST')).not.toBe('Chưa có múi giờ');
  });

  it('friendly search never surfaces a Backend-rejected option', async () => {
    const chosen: string[] = [];
    const tree = await mount(<TimezoneContextPicker value="Asia/Ho_Chi_Minh" expanded onChange={(id) => chosen.push(id)}
      onToggleExpanded={() => undefined} testIDPrefix="r3-zone" />);
    await renderer.act(async () => { tree.root.findByProps({ testID: 'r3-zone-search-input' }).props.onChangeText('greenwich'); });
    const ids = tree.root.findAll((node) => typeof node.props.testID === 'string'
      && node.props.testID.startsWith('r3-zone-option-') && typeof node.props.onPress === 'function')
      .map((node) => node.props.testID.slice('r3-zone-option-'.length));
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => !backend.has(id))).toEqual([]);
    await renderer.act(async () => { tree.root.findByProps({ testID: 'r3-zone-search-input' }).props.onChangeText('Sai Gon'); });
    await renderer.act(async () => { tree.root.findByProps({ testID: 'r3-zone-option-Asia/Saigon' }).props.onPress(); });
    expect(chosen).toEqual(['Asia/Saigon']);
  });
});
