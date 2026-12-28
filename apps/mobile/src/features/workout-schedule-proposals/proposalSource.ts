import { ApiError } from '@/types/auth';
import type { PermissionSummary } from '@/types/coaching';
import type { WorkoutPlanVersionSummary } from '@/types/workoutPlan';
import type { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';

// A sealed template is historical even while its schedule is still pending.
// The proposal and its exercise prescriptions have separate read permissions.
export function isPrivateProposalSource(
  summary: PermissionSummary | undefined, error: unknown, cached?: WorkoutPlanVersionSummary,
) {
  const history = summary?.items.find(item => item.dataScope === 'WORKOUT_PLAN_HISTORY');
  if (!history) return false;
  const restricted = history.state !== 'ALLOWED';
  if (error) {
    return error instanceof ApiError && error.status === 404 &&
      error.errorResponse?.errorCode === 'WORKOUT_PLAN_NOT_FOUND' &&
      (restricted || !!history.historyFrom || !!history.historyUntil);
  }
  if (cached?.readContext !== 'HISTORICAL') return false;
  const at = Date.parse(cached.effectiveFrom);
  return restricted || !!history.historyFrom && at < Date.parse(history.historyFrom) ||
    !!history.historyUntil && at >= Date.parse(history.historyUntil);
}

export function samePendingSource(before: WorkoutScheduleProposal, current: WorkoutScheduleProposal | undefined) {
  return current?.status === 'PENDING' && !current.supersededByProposalId &&
    current.proposalId === before.proposalId && current.proposalVersion === before.proposalVersion &&
    current.studentId === before.studentId && current.trainerId === before.trainerId &&
    current.coachingPeriodId === before.coachingPeriodId && current.timezone === before.timezone &&
    current.planId === before.planId && current.sourcePlanVersionId === before.sourcePlanVersionId &&
    current.sourcePlanVersionNumber === before.sourcePlanVersionNumber &&
    current.observedPlanAggregateVersion === before.observedPlanAggregateVersion &&
    current.items.length === before.items.length && before.items.every(item => current.items.some(next =>
      next.clientItemId === item.clientItemId && next.planSessionId === item.planSessionId &&
      next.weekNumber === item.weekNumber && next.dayNumber === item.dayNumber &&
      next.sequenceNumber === item.sequenceNumber && next.appointmentId === item.appointmentId));
}
