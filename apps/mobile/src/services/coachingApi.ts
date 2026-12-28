import { AuthSessionBinding, request } from '@/services/apiClient';
import {
  CoachingOutcome,
  CoachingPeriod,
  CoachingQrIdentity,
  CoachingQrProfilePreview,
  CoachingQrRole,
  CoachingRelationship,
  CoachingStatusEvent,
  DataAccessLevel,
  DataScope,
  Page,
  PermissionSummary,
  RelationshipAction,
  ResumeAction,
  SharingDecision,
  SharingGrantInput,
  StudentLookup,
  TrainerDirectoryItem,
} from '@/types/coaching';

export const COACHING_PAGE_SIZE = 20;
export interface CoachingRequestScope extends AuthSessionBinding { shouldContinue: () => boolean }
const requestScope = (scope?: CoachingRequestScope) => scope ? {
  expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch,
  shouldContinue: scope.shouldContinue,
} : {};
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeCoachingId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return UUID_PATTERN.test(normalized) ? normalized : null;
}

export function createCommandKey(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    const value = character === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function pageQuery(page: number, size: number): string {
  return `page=${page}&size=${size}`;
}

export type FriendOptions = {
  userId: string;
  trainer: boolean;
  student: boolean;
  state: 'READY' | 'UNAVAILABLE' | 'ASSIGNED' | 'PENDING' | 'ACTIVE' | 'PAUSED';
  relationshipId?: string | null;
  direction?: 'INCOMING' | 'OUTGOING' | null;
};

export const coachingApi = {
  friendOptions(peer: string, role: CoachingQrRole, scope: CoachingRequestScope) {
    return request<FriendOptions>(`/coaching/friends/${encodeURIComponent(peer)}?role=${role}`,
      { method: 'GET', ...requestScope(scope) });
  },
  getCurrentContext(scope?: CoachingRequestScope) {
    return request<CoachingOutcome>('/coaching/relationships/me/current', { method: 'GET', ...requestScope(scope) });
  },
  getPeriods(page = 0, size = COACHING_PAGE_SIZE, scope?: CoachingRequestScope) {
    return request<Page<CoachingPeriod>>(`/coaching/periods/me?${pageQuery(page, size)}`, { method: 'GET', ...requestScope(scope) });
  },
  startSelfDirected(commandKey: string, scope?: CoachingRequestScope) {
    return request<CoachingOutcome>('/coaching/periods/self-directed', { method: 'POST', body: { commandKey }, ...requestScope(scope) });
  },
  getTrainers(query = '', page = 0, size = COACHING_PAGE_SIZE) {
    const params = new URLSearchParams({ query: query.trim(), page: String(page), size: String(size) });
    return request<Page<TrainerDirectoryItem>>(`/coaching/trainers?${params}`, { method: 'GET' });
  },
  lookupStudent(email: string) {
    return request<StudentLookup>(`/coaching/students/lookup?email=${encodeURIComponent(email.trim())}`, { method: 'GET' });
  },
  getRelationships(page = 0, size = COACHING_PAGE_SIZE, scope?: CoachingRequestScope, studentName?: string, contacts = false) {
    const search = studentName?.trim() ? '&studentName=' + encodeURIComponent(studentName.trim()) : '';
    return request<Page<CoachingRelationship>>(`/coaching/relationships/me?${pageQuery(page, size)}${search}${contacts ? '&contacts=true' : ''}`, { method: 'GET', ...requestScope(scope) });
  },
  getPending(direction: 'INCOMING' | 'OUTGOING', page = 0, size = COACHING_PAGE_SIZE, scope?: CoachingRequestScope) {
    return request<Page<CoachingRelationship>>(`/coaching/relationships/me/pending?direction=${direction}&${pageQuery(page, size)}`, { method: 'GET', ...requestScope(scope) });
  },
  counterpartyProfile(relationshipId: string, scope?: CoachingRequestScope) {
    return request<{ displayName: string | null; role: CoachingQrRole; trainerSummary: import('@/types/coaching').CoachingQrTrainerSummary | null }>(`/coaching/relationships/${encodeURIComponent(relationshipId)}/counterparty-profile`, { method: 'GET', ...requestScope(scope) });
  },
  getRelationship(relationshipId: string, scope?: CoachingRequestScope) {
    return request<CoachingOutcome>(`/coaching/relationships/${relationshipId}`, { method: 'GET', ...requestScope(scope) });
  },
  getRelationshipHistory(relationshipId: string, page = 0, size = COACHING_PAGE_SIZE) {
    return request<Page<CoachingStatusEvent>>(`/coaching/relationships/${relationshipId}/history?${pageQuery(page, size)}`, { method: 'GET' });
  },
  requestTrainer(trainerId: string, commandKey = createCommandKey(), scope?: CoachingRequestScope & { fromFriend?: boolean }) {
    return request<CoachingOutcome>('/coaching/relationships/requests', { method: 'POST', body: { counterpartyId: trainerId, commandKey, ...(scope?.fromFriend ? { fromFriend: true } : {}) }, ...requestScope(scope) });
  },
  inviteStudent(studentId: string, commandKey = createCommandKey(), scope?: CoachingRequestScope & { fromFriend?: boolean }) {
    return request<CoachingOutcome>('/coaching/relationships/invitations', { method: 'POST', body: { counterpartyId: studentId, commandKey, ...(scope?.fromFriend ? { fromFriend: true } : {}) }, ...requestScope(scope) });
  },
  relationshipAction(relationshipId: string, action: RelationshipAction, expectedVersion: number, reason?: string, commandKey = createCommandKey(), scope?: CoachingRequestScope) {
    return request<CoachingOutcome>(`/coaching/relationships/${relationshipId}/${action}`, { method: 'POST', body: { expectedVersion, commandKey, ...(reason?.trim() ? { reason: reason.trim() } : {}) }, ...requestScope(scope) });
  },
  requestResume(relationshipId: string, expectedVersion: number, reason?: string, commandKey = createCommandKey(), scope?: CoachingRequestScope) {
    return request<CoachingOutcome>(`/coaching/relationships/${relationshipId}/resume-requests`, { method: 'POST', body: { expectedVersion, commandKey, ...(reason?.trim() ? { reason: reason.trim() } : {}) }, ...requestScope(scope) });
  },
  resumeAction(relationshipId: string, resumeRequestId: string, action: ResumeAction, expectedRelationshipVersion: number, expectedRequestVersion: number, commandKey = createCommandKey(), scope?: CoachingRequestScope) {
    return request<CoachingOutcome>(`/coaching/relationships/${relationshipId}/resume-requests/${resumeRequestId}/${action}`, { method: 'POST', body: { expectedRelationshipVersion, expectedRequestVersion, commandKey }, ...requestScope(scope) });
  },
  getSharingSummary(relationshipId: string, scope?: CoachingRequestScope) {
    return request<PermissionSummary>(`/coaching/relationships/${relationshipId}/sharing-permissions/summary`, { method: 'GET', ...requestScope(scope) });
  },
  setSharing(relationshipId: string, input: SharingGrantInput, commandKey = createCommandKey()) {
    return request(`/coaching/relationships/${relationshipId}/sharing-permissions`, { method: 'POST', body: { ...input, commandKey } });
  },
  revokeSharing(relationshipId: string, permissionId: string, expectedPermissionVersion: number, reason?: string, commandKey = createCommandKey()) {
    return request(`/coaching/relationships/${relationshipId}/sharing-permissions/${permissionId}/revoke`, { method: 'POST', body: { expectedPermissionVersion, commandKey, ...(reason?.trim() ? { reason: reason.trim() } : {}) } });
  },
  getMyQr(role: CoachingQrRole, scope?: CoachingRequestScope) {
    return request<CoachingQrIdentity>(`/coaching/qr/me?role=${encodeURIComponent(role)}`, { method: 'GET', ...requestScope(scope) });
  },
  issueMyQr(role: CoachingQrRole, scope?: CoachingRequestScope) {
    return request<CoachingQrIdentity>('/coaching/qr/me', { method: 'POST', body: { role }, ...requestScope(scope) });
  },
  rotateMyQr(role: CoachingQrRole, expectedVersion: number, commandKey = createCommandKey(), scope?: CoachingRequestScope) {
    return request<CoachingQrIdentity>('/coaching/qr/me/rotate', { method: 'POST', body: { role, expectedVersion, commandKey }, ...requestScope(scope) });
  },
  resolveQr(publicCode: string, expectedTargetRole: CoachingQrRole, payloadVersion = 1) {
    return request<CoachingQrProfilePreview>('/coaching/qr/resolve', { method: 'POST', body: { publicCode, expectedTargetRole, payloadVersion } });
  },
};

export const accessLevels: DataAccessLevel[] = ['VIEW', 'CONTRIBUTE', 'MANAGE'];
export const sharingDecisions: SharingDecision[] = ['ALLOW', 'DENY'];
export const dataScopes: DataScope[] = ['WORKOUT_PLAN', 'WORKOUT_HISTORY', 'WORKOUT_PLAN_HISTORY', 'BODY_METRICS', 'NUTRITION_LOGS', 'NUTRITION_GOAL', 'AI_RECOMMENDATIONS'];
