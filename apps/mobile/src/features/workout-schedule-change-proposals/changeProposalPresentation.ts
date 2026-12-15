import { ApiError } from '@/types/auth';
import type { WorkoutScheduleChangeProposalStatus, WorkoutScheduleChangeType } from '@/types/workoutScheduleChangeProposal';
import { formatTrainerScheduleTime } from '@/features/workout-schedule/scheduleDisplay';

export const changeProposalStatusLabels: Record<WorkoutScheduleChangeProposalStatus, string> = {
  PENDING: 'Đang chờ Học viên quyết định',
  ACCEPTED: 'Đã được Học viên chấp nhận',
  REJECTED: 'Đã bị Học viên từ chối',
  WITHDRAWN: 'Đã rút đề xuất',
};

export const studentChangeProposalStatusLabels: Record<WorkoutScheduleChangeProposalStatus, string> = {
  PENDING: 'Đang chờ bạn quyết định',
  ACCEPTED: 'Đã chấp nhận',
  REJECTED: 'Đã từ chối',
  WITHDRAWN: 'Huấn luyện viên đã rút đề xuất',
};

export const changeTypeLabels: Record<WorkoutScheduleChangeType, string> = {
  RESCHEDULE: 'Đề xuất đổi lịch',
  CANCEL: 'Đề xuất hủy buổi tập',
};

export function changeProposalErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Không thể xử lý đề xuất. Vui lòng thử lại.';
  const code = error.errorResponse?.errorCode;
  if (error.status === 0) return 'Không thể kết nối. Vui lòng thử lại.';
  if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (error.status === 403) return 'Bạn không còn quyền thực hiện thao tác này.';
  if (error.status === 404) return 'Không tìm thấy đề xuất hoặc bạn không còn quyền xem.';
  if (error.status >= 500) return 'Máy chủ đang gặp sự cố. Vui lòng thử lại.';
  switch (code) {
    case 'WORKOUT_SCHEDULE_CHANGE_REASON_REQUIRED': return 'Buổi tập đã qua giờ bắt đầu. Hãy nhập lý do hủy.';
    case 'WORKOUT_SCHEDULE_NO_CHANGE': return 'Hãy chọn thời gian khác với lịch hiện tại.';
    case 'WORKOUT_SCHEDULE_DUPLICATE':
    case 'WORKOUT_SCHEDULE_OVERLAP': return 'Khung giờ này trùng với một buổi tập khác.';
    case 'WORKOUT_SCHEDULE_CHANGE_PROPOSAL_STATE_CONFLICT': return 'Đề xuất này đã được xử lý.';
    case 'WORKOUT_SCHEDULE_CHANGE_PROPOSAL_STALE':
    case 'WORKOUT_SCHEDULE_CHANGE_PROPOSAL_VERSION_CONFLICT':
    case 'WORKOUT_SCHEDULE_OCCURRENCE_VERSION_CONFLICT': return 'Lịch tập đã thay đổi. Vui lòng xem lại trước khi xác nhận.';
  }
  if (error.status === 409) return 'Chưa thể cập nhật lịch. Hãy tải lại để kiểm tra.';
  return 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.';
}

export function formatChangeTime(value: string, timezone: string | null) {
  return formatTrainerScheduleTime(value, timezone);
}
