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
  if ((error.status === 404 && code !== 'MONTHLY_PLANNER_404') || error.status === 405) {
    return 'Máy chủ chưa hỗ trợ thao tác này. Cần cập nhật Backend trước khi áp dụng.';
  }
  if (error.status === 409) return 'Lịch hoặc giáo án đã thay đổi. Kiểm tra lại phạm vi trước khi xác nhận.';
  if (error.status === 401) return 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.';
  if (error.status === 403) return 'Tài khoản hiện không có quyền áp dụng giáo án này.';
  if (error.status >= 500) return phase === 'preview'
    ? 'Máy chủ chưa kiểm tra được lịch. Hãy thử lại sau.'
    : 'Máy chủ gặp lỗi. Chưa xác định thao tác đã hoàn tất; hãy Thử lại cùng thao tác.';
  return monthlyPlannerErrorMessage(error);
}
