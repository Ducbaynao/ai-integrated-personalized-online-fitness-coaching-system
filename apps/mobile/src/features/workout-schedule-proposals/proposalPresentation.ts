import moment from 'moment-timezone';
import { validProposalOffsets } from './proposalTime';
import { ApiError } from '@/types/auth';
import type { WorkoutScheduleProposalStatus } from '@/types/workoutScheduleProposal';
import { formatTimezoneDisplay } from '@/features/shared/timezoneUtils';

export const proposalStatusLabels: Record<WorkoutScheduleProposalStatus, string> = {
  PENDING: 'Đang chờ bạn quyết định',
  ACCEPTED: 'Đã chấp nhận',
  REJECTED: 'Đã từ chối',
  WITHDRAWN: 'Huấn luyện viên đã rút đề xuất',
};

export const trainerProposalStatusLabels: Record<WorkoutScheduleProposalStatus, string> = {
  ...proposalStatusLabels,
  PENDING: 'Đang chờ học viên quyết định',
  WITHDRAWN: 'Đã rút đề xuất',
};

export function formatProposalLocal(value: string, offset: string, timezone: string): string {
  const local = value.slice(0, 16);
  const [date, time] = local.split('T');
  if (!date || !time) return 'Chưa rõ thời gian';
  const repeated = validProposalOffsets(timezone, local).length > 1;
  return `${time} · ${date.split('-').reverse().join('/')}${repeated ? ' (UTC' + offset + ')' : ''} · ${formatTimezoneDisplay(timezone)}`;
}

export function formatProposalInstant(value: string, timezone: string): string {
  try {
    const event = moment.tz(value, timezone);
    const yearStart = event.clone().startOf('year').valueOf();
    const yearEnd = event.clone().endOf('year').valueOf();
    const changesOffset = moment.tz.zone(timezone)?.untils.some(at => at >= yearStart && at <= yearEnd);
    const label = formatTimezoneDisplay(timezone, 'Chưa có múi giờ', changesOffset ? value : undefined);
    return `${new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone }).format(new Date(value))} · ${label}`;
  } catch {
    return `${new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value))} · UTC`;
  }
}

export function proposalErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Đã xảy ra lỗi. Vui lòng thử lại.';
  if (error.status === 0) return 'Không có kết nối mạng. Hãy kiểm tra kết nối rồi thử lại cùng yêu cầu.';
  if (error.status === 403 || error.status === 404)
    return 'Đề xuất không tồn tại hoặc bạn không còn quyền xem.';
  switch (error.errorResponse?.errorCode) {
    case 'WORKOUT_SCHEDULE_PREVIEW_STALE':
    case 'WORKOUT_SCHEDULE_REPLACEMENT_CONFIRMATION_REQUIRED': return 'Lịch đã thay đổi';
    case 'WORKOUT_SCHEDULE_COPY_FAILED': return 'Chưa thể lưu lịch cũ';
    case 'WORKOUT_SCHEDULE_INVALID_RANGE': return 'Khoảng ngày không hợp lệ. Hãy kiểm tra ngày và múi giờ.';
    case 'WORKOUT_SCHEDULE_APPOINTMENT_NOT_QUALIFYING': return 'Lịch hẹn đã thay đổi.';
    case 'WORKOUT_SCHEDULE_DAY_LOCKED': return 'Hãy kiểm tra lại thời gian của buổi tập.';
    case 'WORKOUT_SCHEDULE_EXISTING_END_UNKNOWN': return 'Thiếu giờ kết thúc của buổi đã lên lịch.';
  }
  if (error.status === 409) return 'Đề xuất hoặc lịch tập đã thay đổi. Hãy xem dữ liệu mới và quyết định lại.';
  if (error.status >= 500) return 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.';
  return 'Không thể xử lý đề xuất này. Vui lòng kiểm tra và thử lại.';
}
