import { AuthSessionBinding, getAuthSessionBinding } from '@/services/apiClient';

/** Captured at render/query-key creation, including retries of a previously mounted query. */
export function queryReadScope(binding: AuthSessionBinding, signal?: AbortSignal) {
  return { ...binding, shouldContinue: () => { const now = getAuthSessionBinding(); return !signal?.aborted && now.authEpoch === binding.authEpoch && now.capabilityEpoch === binding.capabilityEpoch; } };
}
export function assertQueryReadScope(scope: { shouldContinue: () => boolean }) {
  if (!scope.shouldContinue()) { const error = new Error('Phiên đọc dữ liệu đã thay đổi.'); error.name = 'AbortError'; throw error; }
}
