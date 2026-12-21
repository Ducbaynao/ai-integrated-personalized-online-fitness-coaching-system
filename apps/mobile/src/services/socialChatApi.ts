import { getAuthSessionBinding, request } from './apiClient';
export interface SocialPerson { id: string; displayName: string; canCoach?: boolean }
export type Identification = {
  person: SocialPerson; action: 'INVITE' | 'REQUEST' | 'FRIEND'; relationshipId?: string | null;
  connection?: { status: 'PENDING'|'ACTIVE'|'PAUSED'|'READY'|'ASSIGNED'|'UNAVAILABLE'|'NOT_ACCEPTING';
    direction?: 'INCOMING'|'OUTGOING'|null; version?:number|null; canSend:boolean } | null;
};
export interface SocialConnection { id: string; person: SocialPerson; status: string; incoming: boolean; blockedByMe: boolean; version: number }
export interface SocialThread { id: string; kind: 'DIRECT' | 'GROUP'; title: string; members: SocialPerson[]; sendAllowed: boolean; updatedAt: string; lastMessageAt?: string | null; lastMessage: string | null; unread: number }
export interface SocialMessage { source?:import('./chatApi').ChatMessage; replyToMessageId?: string | null; contentKind?: import('./chatContentApi').Kind | null; revoked?: boolean; id: string; senderId: string | null; senderName: string; body: string; sentAt: string; readCount: number; recipientCount: number }
export interface SocialPage<T> { items: T[]; page: number; hasMore: boolean; nextCursor?: string | null }
function options(live: () => boolean) { const b = getAuthSessionBinding(); return { expectedAuthEpoch: b.authEpoch, expectedCapabilityEpoch: b.capabilityEpoch, shouldContinue: live }; }
function read<T>(path: string, live: () => boolean) { return request<T>('/social-chat' + path, options(live)); }
function write<T>(path: string, body: unknown, live: () => boolean) { return request<T>('/social-chat' + path, { ...options(live), method: 'POST', body, retryOn401: false }); }
export const socialChatApi = {
  people: (query: string, live: () => boolean) => read<SocialPerson[]>('/people?query=' + encodeURIComponent(query), live),
  connections: (live: () => boolean) => read<SocialConnection[]>('/connections', live),
  request: (body: { userId: string; commandKey: string }, live: () => boolean) => write<SocialConnection>('/connections', body, live),
  decide: (id: string, body: { action: string; expectedVersion: number; commandKey: string }, live: () => boolean) => write<SocialConnection>(`/connections/${id}/decision`, body, live),
  qr: (live: () => boolean) => write<{ publicCode: string; qrUri: string }>('/qr', {}, live),
  profile: (id: string, live: () => boolean) => read<SocialPerson & { dateOfBirth: string | null; trainingExperienceMonths: number | null }>('/friends/' + id, live),
  identify: (raw: string, live: () => boolean) => write<Identification>('/qr/identify', {raw}, live),
  resolve: (raw: string, live: () => boolean) => write<SocialPerson>('/qr/resolve', { raw }, live),
  threads: (pageOrParams: number | { page?: number; cursor?: string | null }, live: () => boolean) => {
    const page = typeof pageOrParams === 'number' ? pageOrParams : (pageOrParams.page ?? 0);
    const cursor = typeof pageOrParams === 'number' ? null : (pageOrParams.cursor ?? null);
    return read<SocialPage<SocialThread>>('/threads?page=' + page + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), live);
  },
  thread: (id: string, live: () => boolean) => read<SocialThread>('/threads/' + id, live),
  open: (body: { userId: string; commandKey: string }, live: () => boolean) => write<SocialThread>('/threads/direct', body, live),
  messages: (id: string, cursor: string | null, live: () => boolean) => read<SocialPage<SocialMessage> & {nextCursor: string | null}>(`/threads/${id}/messages` + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), live),
  send: (id: string, body: { body: string; commandKey: string; replyToMessageId?: string }, live: () => boolean) => write<SocialMessage>(`/threads/${id}/messages`, body, live),
  markRead: (id: string, live: () => boolean, through: string) => write<{ read: boolean }>(`/threads/${id}/read?through=${encodeURIComponent(through)}`, {}, live),
  leave: (id: string, commandKey: string, live: () => boolean) => write<{ left: boolean }>(`/threads/${id}/leave`, {commandKey}, live),
};
