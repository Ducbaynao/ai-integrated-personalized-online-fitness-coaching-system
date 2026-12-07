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
