import { PlannedWorkoutOccurrence, WorkoutScheduleChangeDestination } from '@/types/workoutSchedule';
import { validProposalOffsets } from '@/features/workout-schedule-proposals/proposalTime';

/** Preserve the recorded wall time, overnight span and timezone; never use the diary timezone to rewrite it. */
export function destinationOnDay(item: PlannedWorkoutOccurrence, day: string): WorkoutScheduleChangeDestination | null {
  if (!item.localStart || !item.localEnd || !item.timezone || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const sourceStart = Date.parse(item.localStart.slice(0, 10) + 'T00:00:00Z');
  const sourceEnd = Date.parse(item.localEnd.slice(0, 10) + 'T00:00:00Z');
  const span = (sourceEnd - sourceStart) / 86400000;
  if (!Number.isInteger(span) || span < 0) return null;
  const target = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(target) || new Date(target).toISOString().slice(0, 10) !== day) return null;
  const endDay = new Date(target + span * 86400000).toISOString().slice(0, 10);
  const localStart = day + item.localStart.slice(10, 16);
  const localEnd = endDay + item.localEnd.slice(10, 16);
  const starts = validProposalOffsets(item.timezone, localStart); const ends = validProposalOffsets(item.timezone, localEnd);
  return { timezone: item.timezone, localStart, localEnd, startUtcOffset: starts.length === 1 ? starts[0].offset : '', endUtcOffset: ends.length === 1 ? ends[0].offset : '' };
}
