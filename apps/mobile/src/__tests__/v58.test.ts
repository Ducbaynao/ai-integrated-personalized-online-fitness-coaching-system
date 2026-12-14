import { formatProposalInstant } from '@/features/workout-schedule-proposals/proposalPresentation';
import { resolveDestination, validateScheduleDestination } from '@/features/workout-schedule/scheduleChange';
import { sessionTime } from '@/features/shared/sessionTime';
import { refreshOnRoute } from '@/features/shared/useCoachingRefresh';

const draft = { timezone: 'Asia/Ho_Chi_Minh', localStart: '2026-12-31T23:45', localEnd: '2027-01-01T00:30', startUtcOffset: '', endUtcOffset: '' };

it('derives both offsets across New Year and keeps local dates', () => {
  expect(resolveDestination(draft)).toMatchObject({startUtcOffset: '+07:00', endUtcOffset: '+07:00'});
  expect(sessionTime(draft.localStart + '+07:00', draft.localEnd + '+07:00')).toContain('01/01/2027 · 00:30 · 45 phút');
  expect(validateScheduleDestination({...draft, localStart: 'T12:30'})).toContain('ngày bắt đầu');
});

it('leaves ambiguous times for selection', () => {
  expect(resolveDestination({...draft, timezone: 'America/New_York', localStart: '2026-11-01T01:30'}).startUtcOffset).toBe('');
});

it('refreshes schedules without polling retired appointments or unrelated chat', () => {
  expect(refreshOnRoute('/appointments/123', ['appointments', 'actor', 'month'])).toBe(false);
  expect(refreshOnRoute('/appointments/123', ['appointments', 'actor', 'detail'])).toBe(false);
  expect(refreshOnRoute('/personalize', ['workout-schedule-proposals'])).toBe(true);
  expect(refreshOnRoute('/chat/123', ['appointments'])).toBe(false);
  expect(refreshOnRoute('/workouts/schedule', ['workout-schedule-proposals'])).toBe(true);
});

it('preserves historical offsets for seasonal zones without cluttering Vietnam time', () => {
  expect(formatProposalInstant('2026-07-01T12:00:00Z', 'Asia/Ho_Chi_Minh')).not.toContain('UTC+');
  expect(formatProposalInstant('2026-01-01T12:00:00Z', 'Pacific/Auckland')).toContain('UTC+13:00');
});
