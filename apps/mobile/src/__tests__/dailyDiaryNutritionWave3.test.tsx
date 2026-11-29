import React from 'react';
import renderer from 'react-test-renderer';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { nutritionApi, type NutritionDay } from '@/features/nutrition/nutritionApi';
import { DayNutritionLogger, type NutritionDraftStore } from '@/features/daily-diary/components/DayNutritionLogger';
import { ApiError } from '@/types/auth';

jest.mock('@tanstack/react-query', () => ({ useQuery: jest.fn(), useQueryClient: jest.fn() }));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/apiClient', () => ({ getAuthSessionBinding: jest.fn() }));
jest.mock('@/features/daily-diary/dailyDiaryQueries', () => ({
  dailyDiaryQueryKeys: { all: ['daily-diary'], dayNutrition: (...args: string[]) => ['day', ...args] },
}));
jest.mock('@/services/coachingApi', () => ({ createCommandKey: () => 'food-key-1' }));
jest.mock('@/design-system/components/AppIcon', () => ({ AppIcon: () => null }));
jest.mock('@/features/nutrition/nutritionApi', () => ({ nutritionApi: { foods: jest.fn(), addItem: jest.fn() } }));

const day: NutritionDay = { studentId: 's1', date: '2026-11-29', timezone: 'Asia/Ho_Chi_Minh',
  version: 0, completeness: 'NOT_LOGGED', noIntakeConfirmed: false, items: [], nutrients: [] };
const props = { studentId: 's1', dateKey: day.date, todayKey: day.date, timezone: day.timezone!,
  day, ready: true, visible: true };
const byId = (tree: renderer.ReactTestRenderer, id: string) => tree.root.findAllByProps({ testID: id })[0];
let store: NutritionDraftStore;
let trees: renderer.ReactTestRenderer[] = [];
function mount(extra = {}) {
  let tree!: renderer.ReactTestRenderer;
  renderer.act(() => { tree = renderer.create(<DayNutritionLogger {...props} draftStore={store} {...extra} />); });
  trees.push(tree);
  return tree;
}
function describeMeal(tree: renderer.ReactTestRenderer, text = 'Phở bò chưa cân') {
  renderer.act(() => byId(tree, 'diary-food-description').props.onChangeText(text));
}
async function save(tree: renderer.ReactTestRenderer) {
  await renderer.act(async () => { await byId(tree, 'diary-food-save').props.onPress(); });
}
beforeEach(() => {
  jest.clearAllMocks();
  store = new Map();
  (useAuth as jest.Mock).mockReturnValue({ user: { id: 's1' }, activeCapability: 'STUDENT' });
  (getAuthSessionBinding as jest.Mock).mockReturnValue({ authEpoch: 1, capabilityEpoch: 1 });
  (useQueryClient as jest.Mock).mockReturnValue({ invalidateQueries: jest.fn().mockResolvedValue(undefined) });
  (useQuery as jest.Mock).mockReturnValue({ data: [{ id: 'f1', name: 'Sữa', servingLabel: '100 ml',
    quantificationStatus: 'LOGGABLE' }], isError: false });
  (nutritionApi.addItem as jest.Mock).mockResolvedValue({ ...day, completeness: 'PARTIAL' });
});
afterEach(() => { renderer.act(() => trees.forEach((t) => t.unmount())); trees = []; });

it('food-only persists unknown quantities with the selected date/timezone and never confirms the day', async () => {
  const tree = mount(); describeMeal(tree); await save(tree);
  expect(nutritionApi.addItem).toHaveBeenCalledTimes(1);
  expect(nutritionApi.addItem).toHaveBeenCalledWith(day.date, {
    timezone: day.timezone, consumedAt: '2026-11-29T05:00:00.000Z', mealType: 'OTHER',
    description: 'Phở bò chưa cân', privateFoodId: null, servings: null, commandKey: 'food-key-1',
  }, expect.objectContaining({ shouldContinue: expect.any(Function) }));
  expect(byId(tree, 'diary-food-status').props.children).toContain('Chưa tự xác nhận đủ ngày');
});
it('blocks double submit synchronously and replays exactly the same body after an unknown result', async () => {
  let reject!: (reason: Error) => void;
  (nutritionApi.addItem as jest.Mock).mockImplementationOnce(() => new Promise((_, no) => { reject = no; }));
  const tree = mount(); describeMeal(tree);
  renderer.act(() => { const press = byId(tree, 'diary-food-save').props.onPress; press(); press(); });
  expect(nutritionApi.addItem).toHaveBeenCalledTimes(1);
  const sent = (nutritionApi.addItem as jest.Mock).mock.calls[0][1];
  await renderer.act(async () => reject(new Error('response lost')));
  describeMeal(tree, 'Không được đổi lệnh đang chưa rõ');
  await save(tree);
  expect((nutritionApi.addItem as jest.Mock).mock.calls[1][1]).toBe(sent);
  expect(sent.description).toBe('Phở bò chưa cân');
});
it('retains pending body and draft across close/reopen in the same session', async () => {
  (nutritionApi.addItem as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  const first = mount(); describeMeal(first); await save(first);
  const body = (nutritionApi.addItem as jest.Mock).mock.calls[0][1];
  renderer.act(() => first.unmount());
  const second = mount(); await save(second);
  expect((nutritionApi.addItem as jest.Mock).mock.calls[1][1]).toBe(body);
});
it.each(['date', 'actor', 'timezone', 'logout'])('an old callback and request continuation cannot send in a changed %s scope', async (change) => {
  const tree = mount(); describeMeal(tree);
  const oldPress = byId(tree, 'diary-food-save').props.onPress;
  if (change === 'logout') (getAuthSessionBinding as jest.Mock).mockReturnValue({ authEpoch: 2, capabilityEpoch: 2 });
  if (change === 'actor') (useAuth as jest.Mock).mockReturnValue({ user: { id: 's2' }, activeCapability: 'STUDENT' });
  renderer.act(() => tree.update(<DayNutritionLogger {...props} draftStore={store}
    dateKey={change === 'date' ? '2026-11-28' : props.dateKey}
    timezone={change === 'timezone' ? 'UTC' : props.timezone} />));
  await renderer.act(async () => { oldPress(); });
  expect(nutritionApi.addItem).not.toHaveBeenCalled();
});
it('ignores a late response after unmount and preserves its uncertain identity', async () => {
  let resolve!: (value: NutritionDay) => void;
  (nutritionApi.addItem as jest.Mock).mockImplementationOnce(() => new Promise((yes) => { resolve = yes; }));
  const tree = mount(); describeMeal(tree);
  renderer.act(() => byId(tree, 'diary-food-save').props.onPress());
  const guard = (nutritionApi.addItem as jest.Mock).mock.calls[0][2];
  renderer.act(() => tree.unmount());
  expect(guard.shouldContinue()).toBe(false);
  await renderer.act(async () => resolve(day));
  expect(store.values().next().value?.pending?.commandKey).toBe('food-key-1');
});
it('uses a real private food serving instead of fabricating kcal', async () => {
  const tree = mount();
  renderer.act(() => byId(tree, 'diary-food-f1').props.onPress());
  renderer.act(() => byId(tree, 'diary-food-servings').props.onChangeText('2,5'));
  await save(tree);
  expect((nutritionApi.addItem as jest.Mock).mock.calls[0][1]).toMatchObject({
    description: null, privateFoodId: 'f1', servings: 2.5,
  });
});
it('a timezone conflict is a definite failure, keeps input and requires ready data before retry', async () => {
  (nutritionApi.addItem as jest.Mock).mockRejectedValueOnce(new ApiError(409, 'timezone conflict'));
  const tree = mount(); describeMeal(tree); await save(tree);
  expect(store.values().next().value?.pending).toBeNull();
  expect(byId(tree, 'diary-food-description').props.value).toBe('Phở bò chưa cân');
  renderer.act(() => tree.update(<DayNutritionLogger {...props} ready={false} draftStore={store} />));
  await save(tree);
  expect(nutritionApi.addItem).toHaveBeenCalledTimes(1);
});
