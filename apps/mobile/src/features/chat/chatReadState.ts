import { ApiError } from '@/types/auth';

/** A successful read may remain visible during transport/service failure, never authority denial. */
export function chatReadIsUsable(query: { data?: unknown; isError: boolean; error: unknown }) {
  if (!query.isError) return true;
  return query.data !== undefined && query.error instanceof ApiError
    && (query.error.status === 0 || query.error.status === 408 || query.error.status === 429 || query.error.status >= 500);
}
