import { coachConnectionState, coachProposalDates } from '@/features/daily-diary/coachWave5Data';
import { destinationOnDay } from '@/features/daily-diary/coach/rescheduleDay';
import { CoachingOutcome } from '@/types/coaching';
import { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';
const context = { relationship: { id: 'rel', studentId: 'student', trainerId: 'trainer', status: 'ACTIVE' }, currentPeriod: { id: 'period', relationshipId: 'rel', trainerId: 'trainer', mode: 'HUMAN_COACH', endedAt: null } } as CoachingOutcome;
describe('Wave 5 authoritative connection and recorded schedule context', () => {
  it('requires a matching effective human period, not an active relationship alone', () => {
    expect(coachConnectionState(context, 'student')).toBe('ACTIVE');
    expect(coachConnectionState({ ...context, currentPeriod: null }, 'student')).toBe('PERIOD_REQUIRED');
    expect(coachConnectionState({ ...context, currentPeriod: { ...context.currentPeriod!, trainerId: 'other' } }, 'student')).toBe('PERIOD_REQUIRED');
    expect(coachConnectionState({ ...context, currentPeriod: { ...context.currentPeriod!, endedAt: '2026-01-01T00:00:00Z' } }, 'student')).toBe('PERIOD_REQUIRED');
    expect(coachConnectionState(context, 'other')).toBe('UNAVAILABLE');
  });
  it('distinguishes pending, paused and ended and keeps proposal dates across the year boundary', () => {
    expect(coachConnectionState({ ...context, relationship: { ...context.relationship!, status: 'PENDING' } }, 'student')).toBe('PENDING');
    expect(coachConnectionState({ ...context, relationship: { ...context.relationship!, status: 'PAUSED' } }, 'student')).toBe('PAUSED');
    expect(coachConnectionState({ ...context, relationship: { ...context.relationship!, status: 'ENDED' } }, 'student')).toBe('NONE');
    const proposal = { items: [{ localStart: '2027-01-01T09:00' }, { localStart: '2026-12-31T09:00' }, { localStart: '2027-01-01T10:00' }, { localStart: 'invalid' }] } as WorkoutScheduleProposal;
    expect(coachProposalDates(proposal)).toEqual(['2026-12-31', '2027-01-01']);
  });
  it('preserves wall times, timezone and overnight span instead of moving actual logs', () => {
    const item = { localStart: '2026-12-31T23:30:00', localEnd: '2027-01-01T00:30:00', timezone: 'Asia/Ho_Chi_Minh' } as PlannedWorkoutOccurrence;
    expect(destinationOnDay(item, '2027-01-30')).toEqual({ localStart: '2027-01-30T23:30', localEnd: '2027-01-31T00:30', timezone: 'Asia/Ho_Chi_Minh', startUtcOffset: '+07:00', endUtcOffset: '+07:00' });
    expect(destinationOnDay({ ...item, timezone: null }, '2027-01-30')).toBeNull();
  });
  it('requires explicit selection for repeated DST times and preserves nonexistent times for validation', () => {
    const item = { localStart: '2026-10-31T01:30', localEnd: '2026-10-31T02:30', timezone: 'America/New_York' } as PlannedWorkoutOccurrence;
    expect(destinationOnDay(item, '2026-11-01')?.startUtcOffset).toBe('');
    expect(destinationOnDay(item, '2026-11-01')?.endUtcOffset).toBe('-05:00');
  });
});
