import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ExperienceProvider } from '@/features/experience/ExperienceProvider';
import { ExperienceCard } from '@/features/experience/ExperienceCard';
import { RankCelebration } from '@/features/experience/RankCelebration';
import { request } from '@/services/apiClient';
import type { Rank, Experience, RankUp } from '@/services/experienceApi';

let mockGate: string | null = null;
jest.mock('@/hooks/use-color-scheme', () => ({
  __esModule: true, useColorScheme: jest.fn(() => 'light'),
}));
jest.mock('@/features/auth/AuthContext', () => ({ useAuth: () => ({ privateGate: mockGate }) }));
jest.mock('@/services/apiClient', () => ({ request: jest.fn() }));
jest.mock('@/design-system/components/AppIcon', () => ({ AppIcon: () => null }));

const ranks: Rank[] = [
  { code: 'BRONZE', name: 'Đồng', minExp: 0 }, { code: 'SILVER', name: 'Bạc', minExp: 100 },
  { code: 'GOLD', name: 'Vàng', minExp: 300 }, { code: 'PLATINUM', name: 'Bạch kim', minExp: 600 },
  { code: 'DIAMOND', name: 'Kim cương', minExp: 1200 }, { code: 'LEGEND', name: 'Huyền thoại', minExp: 2400 },
];
const binding = { authEpoch: 3, capabilityEpoch: 7 };
let client: QueryClient;
let tree: renderer.ReactTestRenderer;
let summary: Experience;
let events: RankUp[];
const api = request as jest.Mock;
const screen = (actorId?: string) => (
  <QueryClientProvider client={client}>
    <ExperienceProvider key={actorId} actorId={actorId} binding={binding}>
      <ExperienceCard />
    </ExperienceProvider>
  </QueryClientProvider>
);

async function flush() {
  for (let i = 0; i < 4; i++) await act(async () => { await jest.advanceTimersByTimeAsync(5); });
}
async function mount(actor?: string) {
  await act(async () => { tree = renderer.create(screen(actor)); });
  await flush();
}
const card = () => tree.root.findByProps({ testID: 'experience-card' }).props;
const ack = () => tree.root.findByProps({ testID: 'rank-ack' }).props.onPress;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-21T16:59:59Z'));
  mockGate = null;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  summary = {
    totalExp: 290, currentRank: ranks[1], nextRank: ranks[2], remainingExp: 10, expPerDay: 10,
    pendingExp: 10, today: '2026-12-21', timezone: 'Asia/Ho_Chi_Minh', nextRolloverAt: '2026-12-21T17:00:00Z',
  };
  events = [];
  api.mockReset().mockImplementation(async (path: string) => {
    if (path === '/me/experience') return summary;
    if (path === '/me/experience/ranks') return ranks;
    if (path === '/me/experience/rank-ups') return events;
    if (path.endsWith('/acknowledgement')) { events = []; return; }
    throw new Error('Unexpected request ' + path);
  });
});

afterEach(() => {
  act(() => tree.unmount());
  client.clear();
  jest.useRealTimers();
});

it('keeps queued EXP separate, labels all six ranks and refreshes after a check-in change', async () => {
  await mount('a');
  expect(card().accessibilityLabel).toContain('Hạng Bạc, 290 / 300 EXP. Còn 10 EXP lên Vàng. Chờ +10 EXP');
  act(() => card().onPress());
  await flush();
  const text = JSON.stringify(tree.toJSON());
  for (const rank of ranks) expect(text).toContain(rank.name + ', ');
  expect(text).toContain('Đồng, Đã đạt, 0 EXP');
  expect(text).toContain('Bạc, Hạng hiện tại, 100 EXP');
  expect(text).toContain('Huyền thoại, Chưa mở khóa, 2400 EXP');
  summary = { ...summary, pendingExp: 0 };
  await act(async () => { await client.invalidateQueries({ queryKey: ['experience', 'a', 3, 7] }); });
  await flush();
  expect(card().accessibilityLabel).not.toContain('Chờ');
  expect(card().accessibilityLabel).toContain('290 / 300');
});

it('renders the dark sheet with a highlighted current rank and a reachable close button', async () => {
  (useColorScheme as jest.Mock).mockReturnValue('dark');
  await mount('a');
  act(() => card().onPress());
  await flush();
  const sheet = tree.root.findByProps({ role: 'dialog', accessibilityLabel: 'Hạng GymStar' });
  expect(sheet.props.style.backgroundColor).toBe('#262334');
  const current = tree.root.findByProps({ accessibilityLabel: 'Bạc, Hạng hiện tại, 100 EXP' });
  expect(current.props.style[1].borderColor).toBe('#b8a7ff');
  act(() => tree.root.findByProps({ accessibilityLabel: 'Đóng Hạng GymStar' }).props.onPress());
  expect(tree.root.findAllByProps({ role: 'dialog' })).toHaveLength(0);
  (useColorScheme as jest.Mock).mockReturnValue('light');
});

it('reconciles at server midnight, shows the event once, and guards concurrent acknowledgement', async () => {
  await mount('a');
  expect(tree.root.findAllByType(RankCelebration)).toHaveLength(0);
  summary = { ...summary, totalExp: 300, currentRank: ranks[2], nextRank: ranks[3], remainingExp: 300,
    pendingExp: 0, today: '2026-12-22', nextRolloverAt: '2026-12-22T17:00:00Z' };
  events = [{ id: 'award', rank: ranks[2], day: '2026-12-21', earnedAt: '2026-12-21T17:00:00Z' }];
  await act(async () => { await jest.advanceTimersByTimeAsync(1600); });
  await flush();
  expect(card().accessibilityLabel).toContain('Hạng Vàng, 300 / 600 EXP');
  expect(tree.root.findAllByType(RankCelebration)).toHaveLength(1);
  const confirm = ack();
  await act(async () => { await Promise.all([confirm(), confirm()]); });
  await flush();
  expect(api.mock.calls.filter(([, opts]) => opts.method === 'POST')).toEqual([
    ['/me/experience/rank-ups/award/acknowledgement', { expectedAuthEpoch: 3, expectedCapabilityEpoch: 7, method: 'POST' }],
  ]);
  expect(tree.root.findAllByType(RankCelebration)).toHaveLength(0);
});

it('shows an unacknowledged event at login, retries failed acknowledgements and handles maximum rank', async () => {
  summary = { ...summary, totalExp: 2410, currentRank: ranks[5], nextRank: null, remainingExp: null };
  events = [{ id: 'last', rank: ranks[5], day: '2026-12-20', earnedAt: '2026-12-20T17:00:00Z' }];
  await mount('a');
  expect(card().accessibilityLabel).toContain('Hạng Huyền thoại, 2410 EXP. Đã đạt hạng cao nhất');
  api.mockRejectedValueOnce(new Error('network'));
  await act(async () => { await ack()(); });
  expect(JSON.stringify(tree.toJSON())).toContain('Thử lại');
  await act(async () => { await ack()(); });
  await flush();
  expect(tree.root.findAllByType(RankCelebration)).toHaveLength(0);
});

it('disables requests without a student profile, refetches after verified resume and isolates accounts', async () => {
  await mount();
  expect(api).not.toHaveBeenCalled();
  act(() => tree.update(screen('a')));
  await flush();
  expect(card().accessibilityLabel).toContain('290 / 300');
  mockGate = 'checking';
  act(() => tree.update(screen('a')));
  expect(tree.root.findAllByProps({ testID: 'experience-card' })).toHaveLength(0);
  mockGate = null;
  summary = { ...summary, pendingExp: 0 };
  act(() => tree.update(screen('a')));
  await flush();
  expect(card().accessibilityLabel).not.toContain('Chờ');
  summary = { ...summary, totalExp: 0, currentRank: ranks[0], nextRank: ranks[1], remainingExp: 100 };
  act(() => tree.update(screen('b')));
  await flush();
  expect(card().accessibilityLabel).toContain('Hạng Đồng, 0 / 100 EXP');
  expect(client.getQueryData(['experience', 'b', 3, 7, 'summary'])).toEqual(summary);
});
