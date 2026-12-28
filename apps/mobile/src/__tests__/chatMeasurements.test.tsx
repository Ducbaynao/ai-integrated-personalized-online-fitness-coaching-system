import { Pressable as SurfacePressable } from '@/design-system/surfaces';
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
const readings = () => tree.root.findAllByType(SurfacePressable).filter(n => n.props.accessibilityRole === 'checkbox' && !!n.props.onPress);
const check = (index: number) => act(() => { readings()[index].props.onPress(); });
const output = () => JSON.stringify(tree.toJSON());
beforeEach(() => {
  jest.clearAllMocks();
  cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  list.mockResolvedValue(page);
  (contentApi.preview as jest.Mock).mockResolvedValue({ snapshot, version: 'v' });
  (contentApi.share as jest.Mock).mockResolvedValue({});
});
afterEach(() => { act(() => tree?.unmount()); cache.clear(); });

it('loads automatically, keeps same-metric readings separate and sends only explicit selection with a single tap', async () => {
  await renderPicker();
  expect(list).toHaveBeenCalledTimes(1);
  expect(output()).not.toMatch(/Người nhận|YYYY-MM-DD|Tải lần đo/);
  expect(output()).not.toContain('07:30');
  expect(output()).toContain('09:30');
  expect(output()).toContain('Vòng eo');
  expand(1);
  expect(output()).toContain('07:30');
  expect(output()).toContain('76,6');
  expect(tree.root.findByProps({ label: 'Gửi số đo' }).props.disabled).toBe(true);
  check(0); check(1); check(1); check(1);
  expect(contentApi.share).not.toHaveBeenCalled();
  expect(output()).not.toMatch(/Xem trước|Xác nhận chia sẻ/);
  (contentApi.share as jest.Mock).mockRejectedValueOnce(new ApiError(429, 'retry'));
  await press('Gửi 2 lần đo');
  expect(contentApi.preview).toHaveBeenCalledWith(expect.any(Object), { kind: 'METRICS', timezone, measurements: ['a', 'b'] });
  expect(contentApi.share).toHaveBeenCalledTimes(1);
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
  act(() => tree.root.findByType(DatePickerModal).props.onConfirm('2024-01-01'));
  await wait();
  expect(output()).toContain('Chưa tải được chỉ số.');
  await press('Thử lại');
  expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ fromDate: '2024-01-01', toDate: '2024-01-01', timezone }), expect.anything());
  expect(tree.root.findByProps({ label: 'Gửi số đo' }).props.disabled).toBe(true);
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

it('limits explicit sharing to 32 and deduplicates only repeated IDs across pages', async () => {
  list.mockResolvedValueOnce({ content: [row], hasMore: true, page: 0 })
    .mockResolvedValueOnce({ content: [row, ...Array.from({ length: 32 }, (_, i) => ({ ...row, id: String(i) }))], hasMore: false, page: 1 });
  await renderPicker();
  expand(32);
  // Each row is keyed by its reading ID. Keep the instance and read its latest handler on every press.
  const choices = readings();
  expect(choices).toHaveLength(33);
  for (const choice of choices) act(() => { choice.props.onPress(); });
  expect(output()).toContain('Chọn tối đa 32 lần đo.');
  await press('Gửi 32 lần đo');
  expect((contentApi.preview as jest.Mock).mock.calls[0][1].measurements).toEqual(['a', ...Array.from({ length: 31 }, (_, i) => String(i))]);
}, 20000);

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

it('selects only latest valid readings across pages, clears all and prevents duplicate submissions', async () => {
  list.mockResolvedValueOnce({ content: [row, { ...row, id: 'old', metricCode: 'BMI', supersededById: 'new' }], page: 0, hasMore: true })
    .mockResolvedValueOnce({ ...page, page: 1 });
  await renderPicker();
  expect(list).toHaveBeenCalledTimes(2);
  await press('Chọn tất cả');
  expect(tree.root.findByProps({testID:'share-scroll'}).findAllByProps({testID:'share-actions'})).toHaveLength(0);
  await press('Bỏ chọn hết');
  expect(tree.root.findByProps({ label: 'Gửi số đo' }).props.disabled).toBe(true);
  await press('Chọn tất cả');
  const send = tree.root.findByProps({testID:'share-actions'}).findByProps({label:'Gửi 2 chỉ số'}).props.onPress;
  await act(async () => { send(); send(); });
  expect(contentApi.share).toHaveBeenCalledTimes(1);
  expect(contentApi.share).toHaveBeenCalledWith(expect.anything(), {kind:'METRICS', timezone, measurements:['b','c']}, 'v', expect.any(String));
});

it('refreshes and clears stale selections after a conflict', async () => {
  await renderPicker();
  await press('Chọn tất cả');
  (contentApi.share as jest.Mock).mockRejectedValueOnce(new ApiError(409, 'stale'));
  await press('Gửi 2 chỉ số');
  expect(list).toHaveBeenCalledTimes(2);
  expect(output()).toContain('Số đo đã thay đổi');
  expect(tree.root.findByProps({ label: 'Gửi số đo' }).props.disabled).toBe(true);
});

it('stops before sharing when the server denies access', async () => {
  await renderPicker();
  await press('Chọn tất cả');
  (contentApi.preview as jest.Mock).mockRejectedValueOnce(new ApiError(403, 'denied'));
  await press('Gửi 2 chỉ số');
  expect(output()).toContain('Không còn quyền chia sẻ');
  expect(output()).not.toContain('Cân nặng');
  expect(contentApi.share).not.toHaveBeenCalled();
});

it('opens the last valid day without preselecting personal data', async () => {
  list.mockResolvedValueOnce({ ...page, content: [] })
    .mockResolvedValueOnce({ ...page, content: [
      { ...row, validationStatus: 'REJECTED' },
      { ...row, measuredAt: '2020-04-01T18:30:00Z' },
    ] });
  await renderPicker();
  await press('Xem lần đo gần nhất');
  expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ fromDate: '2020-04-02', toDate: '2020-04-02' }), expect.anything());
  expect(tree.root.findByProps({ label: 'Gửi số đo' }).props.disabled).toBe(true);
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

it('filters the selection in place and restores all rows when the final choice is removed', async () => {
  await renderPicker();
  check(0);
  await press('Chỉ hiện số đo đã chọn');
  expect(output()).not.toContain('Vòng eo');
  await press('Hiện tất cả số đo');
  expect(output()).toContain('Vòng eo');
  await press('Chỉ hiện số đo đã chọn');
  check(0);
  expect(output()).toContain('Vòng eo');
  expect(tree.root.findByProps({ label: 'Gửi số đo' }).props.disabled).toBe(true);
  expect(contentApi.preview).not.toHaveBeenCalled();
});

it('shows a shared date once and preserves distinct measurement times', () => {
  const second = {heading: 'Cân nặng', items: ['78 · kg', '12/12/2026 15:30 +07:00 · Measurement']};
  act(() => { tree = renderer.create(<SharedMeasurements snapshot={{ ...snapshot, sections: [...snapshot.sections, second] }} />); });
  expect(output().match(/12\/12\/2026/g)).toHaveLength(1);
  expect(output()).toContain('07:30');
  expect(output()).toContain('15:30');
  expect(output()).toContain('lần đo');
});

it('preserves separate dates for older shares with multiple days', () => {
  const second = {heading: 'Vòng eo', items: ['78 · cm', '13/12/2026 15:30 +07:00 · Measurement']};
  act(() => { tree = renderer.create(<SharedMeasurements compact snapshot={{ ...snapshot, sections: [...snapshot.sections, second] }} />); });
  expect(output()).toContain('12/12/2026');
  expect(output()).toContain('13/12/2026');
});

it('shows one empty state when there is no valid history to share', async () => {
  list.mockResolvedValue({ ...page, content: [] });
  await renderPicker();
  await press('Xem lần đo gần nhất');
  expect(output()).toContain('Chưa có số đo hợp lệ để chia sẻ.');
  expect(output()).not.toMatch(/Xem lần đo gần nhất|Chưa có số đo trong ngày/);
});
