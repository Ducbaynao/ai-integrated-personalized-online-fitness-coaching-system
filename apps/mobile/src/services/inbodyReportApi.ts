import { getAuthSessionBinding, request } from './apiClient';

export interface SavedInbodyReport {
  id: string | null;
  version: number;
  fields: Record<string, string>;
  history: { at: string; weightKg?: string; smmKg?: string; pbf?: string }[];
  savedAt: string | null;
}

export async function getLatestInbodyReport(binding = getAuthSessionBinding(), signal?: AbortSignal) {
  const shouldContinue = () => {
    const current = getAuthSessionBinding();
    return !signal?.aborted && current.authEpoch === binding.authEpoch &&
      current.capabilityEpoch === binding.capabilityEpoch;
  };
  return request<SavedInbodyReport>('/inbody-reports/latest', {
    method: 'GET', requiresAuth: true,
    expectedAuthEpoch: binding.authEpoch, expectedCapabilityEpoch: binding.capabilityEpoch,
    shouldContinue, signal,
  });
}

export type SaveInbodyReport = Pick<SavedInbodyReport, 'fields' | 'history'> & {
  expectedVersion: number;
  commandKey: string;
};

export function saveInbodyReport(body: SaveInbodyReport, shouldContinue: () => boolean) {
  const binding = getAuthSessionBinding();
  return request<SavedInbodyReport>('/inbody-reports/latest', {
    method: 'PUT', body, requiresAuth: true,
    expectedAuthEpoch: binding.authEpoch, expectedCapabilityEpoch: binding.capabilityEpoch,
    shouldContinue,
  });
}
