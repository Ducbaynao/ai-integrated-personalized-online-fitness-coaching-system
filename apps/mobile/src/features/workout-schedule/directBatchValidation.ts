import { splitLocalDateTime } from '../shared/dateInputUtils';
import moment from 'moment-timezone';
import type { WorkoutSession } from '@/types/workoutPlan';
import { isInSessionWeek, isMonday, validProposalOffsets } from '@/features/workout-schedule-proposals/proposalTime';

export interface DirectBatchEntry {
  session: WorkoutSession;
  localStart: string;
  localEnd: string;
  startOffset: string;
  endOffset: string;
  appointmentId?: string;
}

const DAY = 86_400_000;

export function moveSessionDate(date: string, start: string, end: string) {
  const previous = splitLocalDateTime(start);
  const finish = splitLocalDateTime(end);
  return {
    start: previous.time ? date + 'T' + previous.time : date,
    end: previous.date && previous.date === finish.date
      ? date + (finish.time ? 'T' + finish.time : '') : end,
  };
}

// A calendar date is a civil day, independent of the device offset.
export function calendarSession(date: string | undefined, session?: Pick<WorkoutSession, 'weekNumber' | 'dayNumber'>) {
  const day = moment.utc(date ?? '', 'YYYY-MM-DD', true);
  if (!day.isValid()) return null;
  const monday = day.startOf('isoWeek');
  const anchor = monday.clone().subtract((session?.weekNumber ?? 1) - 1, 'weeks').format('YYYY-MM-DD');
  const suggested = monday.add((session?.dayNumber ?? 1) - 1, 'days').format('YYYY-MM-DD');
  return { anchor, suggested };
}

export function suggestedSessionDate(anchor: string, session: WorkoutSession): string | null {
  if (!isMonday(anchor)) return null;
  return moment(anchor, 'YYYY-MM-DD', true).add(session.weekNumber - 1, 'weeks').add(session.dayNumber - 1, 'days').format('YYYY-MM-DD');
}

export function validateDirectBatch(anchor: string, timezone: string, entries: DirectBatchEntry[], now?: number): string | null {
  if (!timezone || !isMonday(anchor) || entries.length === 0)
    return 'Chọn khung giờ, ngày thứ Hai đầu tuần và ít nhất một buổi tập.';
  const sessions = new Set<string>();
  const intervals: { from: number; until: number }[] = [];
  for (const entry of entries) {
    const { session } = entry;
    if (sessions.has(session.id)) return 'Một buổi chỉ được chọn một lần trong cùng đợt lịch.';
    sessions.add(session.id);
    if (session.supervisionRequirement === 'COACH_REQUIRED' && !entry.appointmentId)
      return `Buổi ${session.name} cần chọn lịch hẹn huấn luyện đã xác nhận.`;
    if (!['SELF_ALLOWED', 'COACH_PREFERRED', 'COACH_REQUIRED'].includes(session.supervisionRequirement))
      return `Buổi ${session.name} chưa được hỗ trợ để tự lên lịch.`;
    if (session.supervisionRequirement !== 'COACH_REQUIRED' && entry.appointmentId)
      return `Buổi ${session.name} không cần liên kết lịch hẹn huấn luyện.`;
    if (!isInSessionWeek(anchor, session.weekNumber, entry.localStart))
      return `Ngày bắt đầu của ${session.name} phải nằm trong tuần ${session.weekNumber} tính từ thứ Hai đã chọn.`;
    const start = validProposalOffsets(timezone, entry.localStart).find((choice) => choice.offset === entry.startOffset);
    const end = validProposalOffsets(timezone, entry.localEnd).find((choice) => choice.offset === entry.endOffset);
    if (!start || !end) return `Chọn thời gian và UTC offset hợp lệ cho ${session.name}; giờ DST không tồn tại không thể dùng.`;
    if (end.instant <= start.instant) return `Giờ kết thúc của ${session.name} phải sau giờ bắt đầu.`;
    if (now !== undefined && (start.instant <= now || start.instant > now + 90 * DAY))
      return `Giờ bắt đầu của ${session.name} phải ở tương lai và không quá 90 ngày (máy chủ sẽ kiểm tra lại).`;
    if (intervals.some((other) => start.instant < other.until && other.from < end.instant))
      return 'Các buổi trong cùng đợt lịch không được chồng thời gian.';
    intervals.push({ from: start.instant, until: end.instant });
  }
  return null;
}
