import { ApiError } from '@/types/auth';
import { monthlyPlannerErrorMessage } from '@/features/daily-diary/monthlyPlannerErrors';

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
