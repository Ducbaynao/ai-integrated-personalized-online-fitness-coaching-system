import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChatSharePicker } from '@/features/chat/ChatSharePicker';
import { SharedSnapshotView } from '@/features/chat/SharedSnapshotView';
import { sharedMetricLabel } from '@/localization/progressLabels';
import { measurementReading, SharedMeasurements } from '@/features/chat/SharedMeasurements';
import { measurementApi } from '@/services/measurementApi';
import { contentApi } from '@/services/chatContentApi';
import { ApiError } from '@/services/apiClient';
import { DatePickerModal } from '@/components/ui/DatePickerModal';

jest.mock('@/services/measurementApi', () => ({ measurementApi: { getMeasurements: jest.fn() } }));
jest.mock('@/services/chatContentApi', () => ({ contentApi: { preview: jest.fn(), share: jest.fn() } }));
const list = measurementApi.getMeasurements as jest.Mock;
const target = { channel: 'SOCIAL' as const, thread: 'thread', live: () => true };
const timezone = 'Asia/Ho_Chi_Minh';
const row = { id: 'a', metricCode: 'WEIGHT', validationStatus: 'VALID', metricDisplayName: 'Cân nặng', numericValue: 76.6, unitSymbol: 'kg', measuredAt: '2026-12-12T00:30:00Z' };
const page = { content: [row, { ...row, id: 'b', measuredAt: '2026-12-12T02:30:00Z' },
  { ...row, id: 'c', metricCode: 'WAIST_CIRCUMFERENCE', measuredAt: '2026-12-12T03:30:00Z', metricDisplayName: 'Vòng eo' }, { ...row, id: 'd', validationStatus: 'REJECTED' }], page: 0, hasMore: false };
const snapshot = { kind: 'METRICS' as const, timezone, sections: [
  { heading: 'Cân nặng', items: ['76,6 · kg', '12/12/2026 07:30 +07:00 · Thiết bị · Measurement'] },
] };
let tree: renderer.ReactTestRenderer;
let cache: QueryClient;
const wait = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
const renderPicker = async (hasStudentProfile = true) => {
  act(() => { tree = renderer.create(<QueryClientProvider client={cache}><ChatSharePicker kind="METRICS" hasStudentProfile={hasStudentProfile}
    target={target} recipient="Bạn tập" timezone={timezone} done={jest.fn()} onSending={jest.fn()} /></QueryClientProvider>); });
  await wait();
};
const press = async (label: string) => {
  await act(async () => { tree.root.find(n => n.props.onPress && (n.props.label === label || n.props.accessibilityLabel === label)).props.onPress(); });
  await wait();
};
const expand = (count: number) => {
  const button = tree.root.find(n => !!n.props.onPress && n.props.accessibilityState?.expanded === false && typeof n.type !== 'string');
  expect(JSON.stringify(button.props.children.props.children)).toContain(`Xem ${count} lần đo khác`);
  act(() => button.props.onPress());
};
const check = (index: number) => act(() => {
  tree.root.findAll(n => n.props.accessibilityRole === 'checkbox' && !!n.props.onPress && typeof n.type !== 'string')[index].props.onPress();
});
const output = () => JSON.stringify(tree.toJSON());
beforeEach(() => {
  jest.clearAllMocks();
  cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  list.mockResolvedValue(page);
  (contentApi.preview as jest.Mock).mockResolvedValue({ snapshot, version: 'v' });
  (contentApi.share as jest.Mock).mockResolvedValue({});
});
afterEach(() => { act(() => tree?.unmount()); cache.clear(); });

it('loads automatically, keeps same-metric readings separate and sends only explicit selection after confirmation', async () => {
  await renderPicker();
  expect(list).toHaveBeenCalledTimes(1);
  expect(output()).not.toMatch(/Người nhận|YYYY-MM-DD|Tải lần đo/);
  expect(output()).not.toContain('07:30');
  expect(output()).toContain('09:30');
  expect(output()).toContain('Vòng eo');
  expand(1);
  expect(output()).toContain('07:30');
  expect(output()).toContain('76,6');
  expect(tree.root.findByProps({ label: 'Xem trước' }).props.disabled).toBe(true);
  check(0); check(1); check(1); check(1);
  expect(contentApi.share).not.toHaveBeenCalled();
  await press('Xem trước (2)');
  expect(contentApi.preview).toHaveBeenCalledWith(expect.any(Object), { kind: 'METRICS', timezone, measurements: ['a', 'b'] });
  expect(output()).not.toMatch(/Vòng eo|Measurement/);
  expect(contentApi.share).not.toHaveBeenCalled();
  (contentApi.share as jest.Mock).mockRejectedValueOnce(new ApiError(429, 'retry'));
  await press('Xác nhận chia sẻ');
  await press('Thử gửi lại');
  const calls = (contentApi.share as jest.Mock).mock.calls;
  expect(calls[0][1].measurements).toEqual(['a','b']);
  expect(calls[1].slice(1)).toEqual(calls[0].slice(1));
});

it('ignores stale responses, changes day by calendar and clears selection even on empty or failed days', async () => {
  let resolve!: (p: typeof page) => void;
  list.mockReturnValueOnce(new Promise(r => { resolve = r; })).mockResolvedValueOnce({ ...page, content: [] });
  await renderPicker();
  await press('Ngày trước');
  await act(async () => { resolve(page); });
  await wait();
  expect(output()).toContain('Chưa có số đo trong ngày.');
  expect(output()).not.toContain('Cân nặng');
  await press('Ngày sau');
  check(0);
  list.mockRejectedValueOnce(new ApiError(503, 'offline'));
  act(() => { tree.root.find(n => n.props.accessibilityLabel?.startsWith('Chọn ngày đo,') && !!n.props.onPress).props.onPress(); });
  act(() => tree.root.findByType(DatePickerModal).props.onConfirm('2027-01-01'));
  await wait();
  expect(output()).toContain('Chưa tải được chỉ số.');
  await press('Thử lại');
  expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ fromDate: '2027-01-01', toDate: '2027-01-01', timezone }), expect.anything());
  expect(tree.root.findByProps({ label: 'Xem trước' }).props.disabled).toBe(true);
  expect(contentApi.preview).not.toHaveBeenCalled();
});

it('uses only frozen data for reopened metrics and keeps missing data unknown', () => {
  act(() => { tree = renderer.create(<SharedSnapshotView snapshot={snapshot} />); });
  expect(output()).toContain('76,6');
  expect(output()).toContain('07:30');
  expect(output()).not.toContain('Measurement');
  expect(list).not.toHaveBeenCalled();
  expect(measurementReading({ ...row, numericValue: null } as never, timezone).value).toBe('—');
});

it('limits explicit sharing to 16 and deduplicates only repeated IDs across pages', async () => {
  list.mockResolvedValueOnce({ content: [row], hasMore: true, page: 0 })
    .mockResolvedValueOnce({ content: [row, ...Array.from({ length: 16 }, (_, i) => ({ ...row, id: String(i) }))], hasMore: false, page: 1 });
  await renderPicker();
  await press('Xem thêm');
  expand(16);
  for (let i = 0; i < 17; i++) check(i);
  expect(output()).toContain('Chọn tối đa 16 lần đo.');
  await press('Xem trước (16)');
  expect((contentApi.preview as jest.Mock).mock.calls[0][1].measurements).toEqual(['a', ...Array.from({ length: 15 }, (_, i) => String(i))]);
});

it('localizes every V56/V79 metric in live rows and frozen headings without changing custom labels', () => {
  const pairs = [
    ['Weight','Cân nặng'], ['Height','Chiều cao'], ['Body Mass Index','Chỉ số BMI'],
    ['Body Fat Percentage','Tỷ lệ mỡ cơ thể'], ['Muscle Mass','Khối lượng cơ'],
    ['Body Water Percentage','Tỷ lệ nước cơ thể'], ['Protein Percentage','Tỷ lệ protein'],
    ['Visceral Fat','Mỡ nội tạng'], ['Bone Mass','Khối lượng xương'], ['Waist Circumference','Vòng eo'],
    ['Chest Circumference','Vòng ngực'], ['Hip Circumference','Vòng mông'], ['Arm Circumference','Vòng tay'],
    ['Thigh Circumference','Vòng đùi'], ['Strength Load','Mức tạ sức mạnh'], ['Resting Heart Rate','Nhịp tim khi nghỉ'],
    ['Calf Circumference','Bắp chân'], ['Forearm Circumference','Cẳng tay'],
  ];
  for (const [name, label] of pairs) {
    expect(sharedMetricLabel(undefined, name)).toBe(label);
    const code = name === 'Body Mass Index' ? 'BMI' : name.toUpperCase().replace(/ /g, '_');
    expect(sharedMetricLabel(code, 'ignored')).toBe(label);
  }
  expect(sharedMetricLabel(undefined, 'INTERNAL_KEY')).toBe('Chỉ số cơ thể');
  expect(sharedMetricLabel(undefined, 'Vòng cổ')).toBe('Vòng cổ');
  const frozen = { ...snapshot, sections: [{ ...snapshot.sections[0], heading: 'Weight' }] };
  act(() => { tree = renderer.create(<SharedMeasurements compact snapshot={frozen} />); });
  expect(output()).toContain('Cân nặng');
  expect(output()).not.toMatch(/\bWeight\b/);
  expect(frozen.sections[0].heading).toBe('Weight');
});

it('keeps actions outside long lists and caps explicit selections at 16', async () => {
  list.mockResolvedValueOnce({ ...page, content: Array.from({ length: 20 }, (_, i) =>
    ({ ...row, metricCode: 'WEIGHT', metricDisplayName: 'Weight', id: String(i) })) });
  await renderPicker();
  expand(19);
  for (let i = 0; i < 17; i++) check(i);
  expect(output()).toContain('Chọn tối đa 16');
  expect(output()).not.toMatch(/\bWeight\b/);
  expect(tree.root.findByProps({testID:'share-scroll'}).findAllByProps({testID:'share-actions'})).toHaveLength(0);
  await press('Xem trước (16)');
  expect(tree.root.findByProps({testID:'share-actions'}).findByProps({label:'Xác nhận chia sẻ'})).toBeDefined();
  expect(contentApi.share).not.toHaveBeenCalled();
});

it('does not query personal measurements without a student profile', async () => {
  await renderPicker(false);
  expect(output()).toContain('Hoàn thiện hồ sơ cá nhân');
  expect(list).not.toHaveBeenCalled();
  expect(output()).not.toContain('Thử lại');
});

it('counts only readings still hidden after collapse and restores expansion on deselection', async () => {
  await renderPicker();
  expand(1);
  check(0);
  act(() => tree.root.find(n => !!n.props.onPress && n.props.accessibilityState?.expanded === true && typeof n.type !== 'string').props.onPress());
  expect(output()).toContain('07:30');
  expect(output()).not.toContain('lần đo khác');
  check(0);
  expect(output()).not.toContain('07:30');
  expand(1);
});
