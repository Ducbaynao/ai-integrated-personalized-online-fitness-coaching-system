import React from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {plannerLibraryApi} from '@/services/plannerLibraryApi';
import {duplicateName} from '@/features/daily-diary/components/TemplateNameWarning';
import { SavePlannerTemplateButton } from '@/features/daily-diary/components/SavePlannerTemplateButton';
import { monthlyPlannerApi } from '@/services/monthlyPlannerApi';
import { plannerCalendarBuckets } from '@/features/daily-diary/monthlyPlanner';
import type { PlannerDays } from '@/services/monthlyPlannerApi';

jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ activeCapability: 'STUDENT', user: { id: 'owner' } }) }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }) }));
let mockSequence = 0;
jest.mock('@/services/coachingApi', () => ({ createCommandKey: () => `quick-${++mockSequence}` }));
jest.mock('@/services/plannerLibraryApi', () => ({ plannerLibraryApi: { list: jest.fn(async()=>[]) } }));
jest.mock('@/services/monthlyPlannerApi', () => ({ monthlyPlannerApi: { saveTemplate: jest.fn(), saveCalendars: jest.fn(), apply: jest.fn() } }));
const day = { title: '', workoutTime: '', exercises: [
  { id: '', itemId: 'ex', name: 'Squat', source: 'CUSTOM' as const, time: '08:00', sets: '', kind: 'reps' as const, count: '', load: '', order: 0 },
], meals: [] };
const days: PlannerDays = { '2': day, '31': day };
const ref = (x: number, y: number, width: number, height: number) => ({ current: { measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => callback(x, y, width, height) } }) as any;
let tree: renderer.ReactTestRenderer;
let client: QueryClient;
let flightChanged: jest.Mock;
function mount() {
  act(() => { tree = renderer.create(<QueryClientProvider client={client}>
    <SavePlannerTemplateButton days={days} month="2026-12" disabled={false}
      calendar={{ year: 2026, monthIndex: 11, today: '2026-12-05', selected: '', buckets: plannerCalendarBuckets(days, 2026, 11), loading: false, error: false, onRetry: jest.fn(), onMonth: jest.fn(), onSelect: jest.fn() }}
      calendarRef={ref(10, 100, 340, 350)} libraryRef={ref(310, 10, 44, 44)} containerRef={ref(0, 0, 360, 700)} onFlightChange={flightChanged} />
  </QueryClientProvider>); });
}
function open(name = 'Tháng mới') {
  act(() => tree.root.findByProps({ label: 'Lưu vào kho' }).props.onPress());
  act(() => tree.root.findByProps({ accessibilityLabel: 'Tên giáo án' }).props.onChangeText(name));
}
async function confirm(label = 'Xác nhận lưu') {
  await act(async () => { tree.root.findByProps({ label }).props.onPress(); await new Promise(resolve => setTimeout(resolve, 0)); });
}
beforeEach(() => {
  jest.clearAllMocks(); mockSequence = 0; flightChanged = jest.fn();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  (monthlyPlannerApi.saveTemplate as jest.Mock).mockImplementation(async (id, body) => ({ id, ...body, version: 1 }));
});
afterEach(() => { if (tree) act(() => tree.unmount()); client.clear(); jest.restoreAllMocks(); });

it('offers the next unused name within the length limit and excludes the template being edited',()=>{
  const name='a'.repeat(155)+'🏋️123';
  expect(duplicateName([{name,id:'x'}],name,'x')).toBeNull();
  expect(duplicateName([{name,id:'x'}],name)?.suggestion).toBe('a'.repeat(155)+' (2)');
  expect(duplicateName([{name:'Lịch tập',id:'x'}],'Lich tap')).toBeNull();
  expect(duplicateName([{name:'Tháng (2)',id:'x'}],'Tháng (2)')?.suggestion).toBe('Tháng (3)');
});
it('checks a quick snapshot before assigning its save identity and allows editing the suggestion',async()=>{
  (plannerLibraryApi.list as jest.Mock).mockResolvedValueOnce([{id:'a',name:'Lịch cũ'},{id:'b',name:'Lịch cũ (2)'}]);
  mount();open('Lịch cũ');await confirm();
  expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
  await act(async()=>tree.root.findByProps({testID:'duplicate-rename'}).props.onPress());
  expect(tree.root.findByProps({accessibilityLabel:'Tên giáo án'}).props.value).toBe('Lịch cũ (3)');
  await confirm();
  expect(monthlyPlannerApi.saveTemplate).toHaveBeenCalledWith(expect.any(String),expect.objectContaining({name:'Lịch cũ (3)',expectedVersion:0}));
});
it('does not send a write or freeze the draft after an unavailable name check',async()=>{
  (plannerLibraryApi.list as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  mount();open();await confirm();
  expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
  expect(tree.root.findByProps({accessibilityLabel:'Tên giáo án'}).props.editable).toBe(true);
  await confirm();
  expect(monthlyPlannerApi.saveTemplate).toHaveBeenCalledTimes(1);
});
it('requires a name and confirmation, saves an independent 1–30 snapshot, and never applies it to the current month', async () => {
  mount(); open('');
  await confirm();
  expect(monthlyPlannerApi.saveTemplate).not.toHaveBeenCalled();
  act(() => tree.root.findByProps({ accessibilityLabel: 'Tên giáo án' }).props.onChangeText(' Giáo án tháng '));
  await confirm();
  const body = (monthlyPlannerApi.saveTemplate as jest.Mock).mock.calls[0][1];
  expect(body.name).toBe('Giáo án tháng');
  expect(body.expectedVersion).toBe(0);
  expect(body.days['2']).toEqual(day);
  expect(body.days['2']).not.toBe(day);
  expect(body.days['31']).toBeUndefined();
  expect(monthlyPlannerApi.saveCalendars).not.toHaveBeenCalled();
  expect(monthlyPlannerApi.apply).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ testID: 'quick-template-flight' })).toHaveLength(0);
  expect(flightChanged).not.toHaveBeenCalledWith(true);
});
it('retries the same template identity and command after an uncertain response without playing a success animation', async () => {
  (monthlyPlannerApi.saveTemplate as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  mount(); open(); await confirm();
  const first = (monthlyPlannerApi.saveTemplate as jest.Mock).mock.calls[0];
  expect(tree.root.findByProps({ accessibilityLabel: 'Tên giáo án' }).props.editable).toBe(false);
  expect(flightChanged).not.toHaveBeenCalledWith(true);
  await confirm('Thử lại');
  expect((monthlyPlannerApi.saveTemplate as jest.Mock).mock.calls[1]).toEqual(first);
});
it('plays the calendar shrink-and-fly only after a successful save and restores the original calendar when finished', async () => {
  (AccessibilityInfo.isReduceMotionEnabled as jest.Mock).mockResolvedValue(false);
  let finished!: (result: { finished: boolean }) => void;
  jest.spyOn(Animated, 'timing').mockImplementation(() => ({ start: callback => { finished = callback!; }, stop: jest.fn(), reset: jest.fn() }));
  let resolveSave!: (value: unknown) => void;
  (monthlyPlannerApi.saveTemplate as jest.Mock).mockReturnValueOnce(new Promise(resolve => { resolveSave = resolve; }));
  mount(); open(); await confirm();
  expect(flightChanged).not.toHaveBeenCalledWith(true);
  await act(async () => { resolveSave({ id: 'saved', name: 'Tháng mới', version: 1, days }); await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(flightChanged).toHaveBeenCalledWith(true);
  expect(tree.root.findByProps({ testID: 'quick-template-flight' })).toBeTruthy();
  act(() => finished({ finished: true }));
  expect(flightChanged).toHaveBeenLastCalledWith(false);
  expect(tree.root.findAllByProps({ testID: 'quick-template-flight' })).toHaveLength(0);
});
it('does not animate or invalidate the library from a response that arrives after unmount', async () => {
  let resolveSave!: (value: unknown) => void;
  const invalidate = jest.spyOn(client, 'invalidateQueries');
  (monthlyPlannerApi.saveTemplate as jest.Mock).mockReturnValueOnce(new Promise(resolve => { resolveSave = resolve; }));
  mount(); open(); await confirm();
  act(() => tree.unmount());
  await act(async () => { resolveSave({ id: 'saved' }); await new Promise(resolve => setTimeout(resolve, 0)); });
  expect(invalidate).not.toHaveBeenCalled();
  expect(flightChanged).not.toHaveBeenCalledWith(true);
});
