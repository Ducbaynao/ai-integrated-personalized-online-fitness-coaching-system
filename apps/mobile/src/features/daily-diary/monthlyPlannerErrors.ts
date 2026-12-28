import { ApiError } from '@/types/auth';

/** Only display validation copy from the planner's explicit, user-facing error boundary. */
export function monthlyPlannerErrorMessage(error: ApiError): string {
  const response = error.errorResponse;
  if (error.status >= 400 && error.status < 500 && response?.errorCode === `MONTHLY_PLANNER_${error.status}`) {
    const message = response.message?.trim();
    if (message && message.length <= 500 && !/[\r\n]/.test(message)) return message;
  }
  return error.message;
}


export function plannerOperationErrorMessage(error: unknown, phase: 'preview' | 'apply'): string {
  if (!(error instanceof ApiError)) return phase === 'preview'
    ? 'Không kết nối được máy chủ để kiểm tra lịch. Hãy thử lại.'
    : 'Mất kết nối. Chưa xác định đã áp dụng hay chưa; hãy Thử lại cùng thao tác.';
  const code = error.errorResponse?.errorCode;
  if (code === 'WORKOUT_SCHEDULE_COPY_FAILED') return 'Không thể lưu bản sao. Lịch cũ vẫn được giữ nguyên.';
  if (code === 'WORKOUT_SCHEDULE_DUPLICATE') return 'Buổi này đã được lên lịch. Chọn ngày bắt đầu khác.';
  if (code === 'WORKOUT_SCHEDULE_PREVIEW_STALE') return 'Lịch đã thay đổi. Xem lại trước khi áp dụng.';
  if (phase === 'preview' && (code === 'VALIDATION_FAILED' || code === 'WORKOUT_SCHEDULE_VALIDATION_FAILED'))
    return 'Chọn ngày khác để tất cả buổi tập nằm trong 90 ngày tới.';
  if ((error.status === 404 && code !== 'MONTHLY_PLANNER_404') || error.status === 405) {
    return 'Máy chủ chưa hỗ trợ thao tác này. Cần cập nhật Backend trước khi áp dụng.';
  }
  if (error.status === 404) return 'Không tìm thấy giáo án trong kho của bạn. Hãy mở lại kho.';
  if (error.status === 409 && code === 'MONTHLY_PLANNER_409') {
    const conflict = error.errorResponse?.message?.match(/^Trùng buổi đã xác nhận với HLV lúc (\d{2}:\d{2} \d{2}\/\d{2}\/\d{4})\./);
    if (conflict) return 'Trùng buổi với HLV lúc ' + conflict[1] + '. Hãy đổi giờ hoặc hủy buổi trước khi áp dụng.';
    const overlap = error.errorResponse?.message?.match(/^Trùng buổi tập lúc (\d{2}:\d{2} \d{2}\/\d{2}\/\d{4})\./);
    if (overlap) return 'Trùng buổi tập lúc ' + overlap[1] + '. Hãy chọn giờ khác.';
  }
  if (error.status === 409) return 'Lịch hoặc giáo án đã thay đổi. Kiểm tra lại phạm vi trước khi xác nhận.';
  if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.';
  if (error.status === 403) {
    if (code === 'ACCOUNT_UNAVAILABLE' || code === 'ACCOUNT_SUSPENDED') return 'Tài khoản hiện không hoạt động.';
    if (code === 'MONTHLY_PLANNER_403') return 'Tài khoản chưa thể dùng lịch cá nhân. Hãy kiểm tra trạng thái hồ sơ.';
    return 'Bạn không có quyền truy cập lịch này.';
  }
  if (error.status >= 500) return phase === 'preview'
    ? 'Máy chủ chưa kiểm tra được lịch. Hãy thử lại sau.'
    : 'Máy chủ gặp lỗi. Chưa xác định thao tác đã hoàn tất; hãy Thử lại cùng thao tác.';
  return code === 'MONTHLY_PLANNER_400' || code === 'MONTHLY_PLANNER_422'
    ? monthlyPlannerErrorMessage(error) : 'Không thể cập nhật lịch. Hãy kiểm tra dữ liệu và thử lại.';
}
