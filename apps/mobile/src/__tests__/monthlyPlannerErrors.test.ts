import { ApiError } from '@/types/auth';
import { monthlyPlannerErrorMessage, plannerOperationErrorMessage } from '@/features/daily-diary/monthlyPlannerErrors';

const response = (errorCode: string, message: string) => ({ errorCode, message, timestamp: '', requestId: 'test', fieldErrors: [] });

it('shows the planner validation reason including its day instead of generic HTTP 400 text', () => {
  const reason = 'Ngày 3: Chọn giờ cho bài tập "Plank".';
  expect(monthlyPlannerErrorMessage(new ApiError(400, 'Thông tin chưa hợp lệ.', response('MONTHLY_PLANNER_400', reason)))).toBe(reason);
});
it('keeps generic messages for unrelated errors, server failures and multiline technical details', () => {
  expect(monthlyPlannerErrorMessage(new ApiError(400, 'Fallback', response('VALIDATION_FAILED', 'raw detail')))).toBe('Fallback');
  expect(monthlyPlannerErrorMessage(new ApiError(500, 'Fallback', response('MONTHLY_PLANNER_500', 'SQL detail')))).toBe('Fallback');
  expect(monthlyPlannerErrorMessage(new ApiError(400, 'Fallback', response('MONTHLY_PLANNER_400', 'Error\nstack trace')))).toBe('Fallback');
});


it('distinguishes missing backend, conflict, connectivity and system error without exposing internals', () => {
  expect(plannerOperationErrorMessage(new ApiError(404, 'Not found', response('NOT_FOUND', 'No route')), 'apply')).toContain('Máy chủ chưa hỗ trợ');
  expect(plannerOperationErrorMessage(new ApiError(409, 'conflict'), 'apply')).toContain('đã thay đổi');
  expect(plannerOperationErrorMessage(new TypeError('network failed'), 'preview')).toContain('Không kết nối');
  const message = plannerOperationErrorMessage(new ApiError(500, 'SQL secret stack'), 'apply');
  expect(message).toContain('Máy chủ gặp lỗi'); expect(message).not.toContain('SQL');
});

it('keeps ownership, account, access and confirmed session conflicts distinct', () => {
  const message = (status: number, code: string, detail = 'raw stack') =>
    plannerOperationErrorMessage(new ApiError(status, 'private', response(code, detail)), 'apply');
  expect(message(409,'MONTHLY_PLANNER_409','Trùng buổi tập lúc 11:00 28/12/2026. Stack')).toBe('Trùng buổi tập lúc 11:00 28/12/2026. Hãy chọn giờ khác.');
  expect(message(404,'MONTHLY_PLANNER_404')).toContain('kho của bạn');
  expect(message(403,'ACCOUNT_SUSPENDED')).toContain('không hoạt động');
  expect(message(403,'ACCESS_DENIED')).toContain('truy cập');
  expect(message(403,'MONTHLY_PLANNER_403')).not.toContain('raw stack');
  expect(message(409,'MONTHLY_PLANNER_409','Trùng buổi đã xác nhận với HLV lúc 10:00 28/12/2026. Stack')).toContain('10:00 28/12/2026');
});
