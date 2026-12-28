import type { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';
import type { WorkoutScheduleChangeProposal } from '@/types/workoutScheduleChangeProposal';
import { scheduleSummary } from '../workout-schedule/scheduleSummary';
import { sessionTime } from '../shared/sessionTime';

export const endedLabels = {
  MISSED: 'Hết hiệu lực', SKIPPED: 'Đã bỏ qua', COMPLETED: 'Đã hoàn thành',
  ATTEMPTED: 'Đã tập', RESCHEDULED: 'Đã đổi lịch', CANCELLED: 'Đã hủy',
};

type Event = {key:string; title:string; label:string; at:string; route:string; time:string};

export function proposalHistory(plans: WorkoutScheduleProposal[], changes: WorkoutScheduleChangeProposal[],
  trainer: string, student: string) {
  const rows = new Map<string,Event>();
  const add = (row: Event) => {
    const current = rows.get(row.key);
    if (!current || Date.parse(current.at) < Date.parse(row.at)) rows.set(row.key,row);
  };
  for (const p of changes) {
    if (p.trainerId !== trainer || p.studentId !== student || p.status === 'PENDING') continue;
    const accepted = p.status === 'ACCEPTED';
    const dest = p.destination;
    const next = dest && p.changeType === 'RESCHEDULE' ?
      ' → ' + sessionTime(dest.localStart.slice(0,16)+dest.startUtcOffset,dest.localEnd.slice(0,16)+dest.endUtcOffset) : '';
    add({key:accepted ? 'session-'+p.occurrenceId : 'change-'+p.proposalId,
      title:p.sourceSessionName || p.sourcePlanName || 'Buổi tập',
      label:accepted ? (p.changeType === 'CANCEL' ? 'Đã hủy' : 'Đã đổi lịch') : p.status === 'REJECTED' ? 'Đã từ chối' : 'Đã rút',
      at:p.decidedAt || p.withdrawnAt || p.proposedAt, route:'change-proposals/'+p.proposalId,
      time:scheduleSummary(p.oldPlannedStartAt,p.oldPlannedEndAt,p.oldTimezone)+next});
  }
  for (const p of plans) {
    if (p.trainerId !== trainer || p.studentId !== student || p.status === 'PENDING') continue;
    const route = 'schedule-proposals/'+p.proposalId;
    const title = p.sourcePlanName || 'Giáo án';
    if (p.status !== 'ACCEPTED') {
      add({key:'plan-'+p.proposalId, title, route, at:p.withdrawnAt || p.decidedAt || p.proposedAt,
        label:p.supersededByProposalId ? 'Đã cập nhật' : p.status === 'REJECTED' ? 'Đã từ chối' : 'Đã rút',
        time:p.items.length+' buổi'});
      continue;
    }
    for (const end of p.endedSessions ?? []) {
      const key = 'session-'+end.occurrenceId;
      if (rows.get(key)?.route.startsWith('change-proposals/')) continue;
      const item = p.items.find(i => i.clientItemId === end.clientItemId);
      if (!item) continue;
      add({key, title:item.sourceSessionName || title, label:endedLabels[end.status], at:end.occurredAt,
        route, time:sessionTime(item.localStart.slice(0,16)+item.startUtcOffset,item.localEnd.slice(0,16)+item.endUtcOffset)});
    }
  }
  return Array.from(rows.values()).sort((a,b) => Date.parse(b.at)-Date.parse(a.at) || a.key.localeCompare(b.key));
}
