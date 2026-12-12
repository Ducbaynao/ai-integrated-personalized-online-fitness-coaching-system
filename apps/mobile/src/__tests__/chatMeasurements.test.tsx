import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChatSharePicker } from '@/features/chat/ChatSharePicker';
import { SharedSnapshotView } from '@/features/chat/SharedSnapshotView';
import { measurementReading } from '@/features/chat/SharedMeasurements';
import { measurementApi } from '@/services/measurementApi';
import { contentApi } from '@/services/chatContentApi';
import { ApiError } from '@/services/apiClient';
import { DatePickerModal } from '@/components/ui/DatePickerModal';

jest.mock('@/services/measurementApi', () => ({ measurementApi: { getMeasurements: jest.fn() } }));
jest.mock('@/services/chatContentApi', () => ({ contentApi: { preview: jest.fn(), share: jest.fn() } }));
const list = measurementApi.getMeasurements as jest.Mock;
const target = { channel: 'SOCIAL' as const, thread: 'thread', live: () => true };
const timezone = 'Asia/Ho_Chi_Minh';
const row = { id: 'a', validationStatus: 'VALID', metricDisplayName: 'Cân nặng', numericValue: 76.6, unitSymbol: 'kg', measuredAt: '2026-12-12T00:30:00Z' };
const page = { content: [row, { ...row, id: 'b', measuredAt: '2026-12-12T02:30:00Z' },
  { ...row, id: 'c', metricDisplayName: 'Vòng eo' }, { ...row, id: 'd', validationStatus: 'REJECTED' }], page: 0, hasMore: false };
const snapshot = { kind: 'METRICS' as const, timezone, sections: [
  { heading: 'Cân nặng', items: ['76,6 · kg', '12/12/2026 07:30 +07:00 · Thiết bị · Measurement'] },
] };
let tree: renderer.ReactTestRenderer;
let cache: QueryClient;
const wait = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
const renderPicker = async () => {
  act(() => { tree = renderer.create(<QueryClientProvider client={cache}><ChatSharePicker kind="METRICS"
    target={target} recipient="Bạn tập" timezone={timezone} done={jest.fn()} onSending={jest.fn()} /></QueryClientProvider>); });
  await wait();
};
const press = async (label: string) => {
  await act(async () => { tree.root.find(n => n.props.onPress && (n.props.label === label || n.props.accessibilityLabel === label)).props.onPress(); });
  await wait();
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
  expect(output()).toContain('07:30');
  expect(output()).toContain('09:30');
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
  for (let i = 0; i < 17; i++) check(i);
  expect(output()).toContain('Chọn tối đa 16 lần đo.');
  await press('Xem trước (16)');
  expect((contentApi.preview as jest.Mock).mock.calls[0][1].measurements).toEqual(['a', ...Array.from({ length: 15 }, (_, i) => String(i))]);
});
