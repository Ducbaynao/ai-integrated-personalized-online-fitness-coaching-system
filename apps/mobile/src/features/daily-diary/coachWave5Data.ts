import type { CoachingOutcome } from '@/types/coaching';
import type { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';
import { parseDateOnly } from '@/features/shared/dateInputUtils';

export type CoachConnectionState = 'NONE' | 'PENDING' | 'PAUSED' | 'ACTIVE' | 'PERIOD_REQUIRED' | 'UNAVAILABLE';

/** Relationship, invitation and effective authority are separate server-owned states. */
export function coachConnectionState(context: CoachingOutcome | undefined, studentId: string): CoachConnectionState {
  const relationship = context?.relationship;
  if (!relationship || ['ENDED', 'REJECTED', 'CANCELLED'].includes(relationship.status)) return 'NONE';
  if (relationship.studentId !== studentId) return 'UNAVAILABLE';
  if (relationship.status === 'PENDING') return 'PENDING';
  if (relationship.status === 'PAUSED') return 'PAUSED';
  const period = context?.currentPeriod;
  return period?.mode === 'HUMAN_COACH' && period.relationshipId === relationship.id
    && period.trainerId === relationship.trainerId && !period.endedAt ? 'ACTIVE' : 'PERIOD_REQUIRED';
}

/** Calendar dates keep the proposal timezone; they are never derived from actual workout logs. */
export function coachProposalDates(proposal: WorkoutScheduleProposal): string[] {
  return [...new Set(proposal.items.map(item => item.localStart.slice(0, 10)).filter(day => parseDateOnly(day) !== null))].sort();
}
