import type { AuthSessionBinding } from '@/services/apiClient';
import { coachingApi } from '@/services/coachingApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import type { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';
import { assertQueryReadScope, queryReadScope } from '@/features/shared/queryReadScope';

// The planner and incoming banners must agree about the active coaching period.
export async function readProposalContext(actor: string, binding: AuthSessionBinding, signal?: AbortSignal) {
  const scope = queryReadScope(binding, signal);
  assertQueryReadScope(scope);
  const { relationship: rel, currentPeriod: period } = await coachingApi.getCurrentContext(scope);
  assertQueryReadScope(scope);
  if (rel?.studentId !== actor || rel.status !== 'ACTIVE' || period?.mode !== 'HUMAN_COACH' ||
    period.endedAt || period.relationshipId !== rel.id || period.trainerId !== rel.trainerId) return null;
  return { rel, period };
}

// In the bell, stop as soon as the visible notices are covered. Never issue a
// separate proposal request per notification or join by trainer name or time.
export async function readPlannerProposals(actor: string, binding: AuthSessionBinding, signal?: AbortSignal,
  wanted?: readonly string[]) {
  const scope = queryReadScope(binding, signal);
  const rows: WorkoutScheduleProposal[] = [];
  const missing = wanted && new Set(wanted);
  for (let page = 0; ; page++) {
    assertQueryReadScope(scope);
    const result = await workoutScheduleProposalApi.listMine(page, 20, scope);
    assertQueryReadScope(scope);
    for (const item of result.items) {
      if (item.studentId === actor && (!missing || missing.delete(item.proposalId))) rows.push(item);
    }
    if (missing?.size === 0 || page + 1 >= result.totalPages) return rows;
    if (!result.items.length || !Number.isInteger(result.totalPages)) throw new Error('Thiếu trang đề xuất');
  }
}
