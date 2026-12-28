import { AuthSessionBinding, getAuthSessionBinding, downloadAuthenticated, request } from '@/services/apiClient';

export type ChatPage<T> = { items: T[]; page: number; size: number; hasMore: boolean; nextCursor?: string | null };
export type ChatConversation = {
  lastMessage?: string | null; lastMessageAt?: string | null; unread?: number;
  id: string; coachingPeriodId: string; studentId: string; trainerId: string;
  createdAt: string; updatedAt: string; sendAllowed: boolean; counterpartyCanCoach?: boolean; counterpartyName?: string | null;
};
export type Dialogue = { peer:string; id:string; socialId:string|null; sources:string[]; lastMessage:string|null; lastMessageAt:string|null; unread:number };
export type ChatMessage = {
  social?: boolean;
  replyToMessageId?: string | null;
  id: string; conversationId: string; senderId: string; body: string;
  status: 'SENT' | 'DELIVERED' | 'READ'; sentAt: string;
  receiptAllowed?: boolean; deliveredAt: string | null; readAt: string | null;
  contentKind?: import('./chatContentApi').Kind | null; revoked?: boolean;
  attachmentId: string | null; attachmentName: string | null;
  attachmentContentType: string | null; attachmentSize: number | null;
  linkedResourceType: ChatLinkedResourceType | null;
  linkedResourceId: string | null; linkedResourceParentId: string | null;
  linkedResourceAvailable: boolean;
};
export type ChatLinkedResourceType = 'WORKOUT_PLAN_VERSION' | 'PLANNED_WORKOUT' | 'APPOINTMENT';
export type ChatLinkedResource = { type: ChatLinkedResourceType; resourceId: string; parentId: string | null };
export type SendChatLinkedResource = ChatLinkedResource & { commandKey: string; expectedCoachingPeriodId?: string };
export type ChatNotification = {
  chat?: {conversationId: string; channel: 'COACHING' | 'SOCIAL'; senderId: string; senderName: string; preview: string; unread: boolean} | null;
  id: string; eventType: string; title: string; body: string;
  messageId: string | null; relatedEntityType: string | null; relatedEntityId: string | null;
  coachingPeriodId: string | null; createdAt: string; readAt: string | null;
};
export type SendChatBody = { replyToMessageId?: string; body: string; commandKey: string; expectedCoachingPeriodId?: string };
export type ChatScope = AuthSessionBinding & { shouldContinue: () => boolean };
const options = (scope?: ChatScope) => scope ? { expectedAuthEpoch: scope.authEpoch, expectedCapabilityEpoch: scope.capabilityEpoch, shouldContinue: scope.shouldContinue } : {};
function assertScope(scope: ChatScope) {
  const now = getAuthSessionBinding();
  if (!scope.shouldContinue() || now.authEpoch !== scope.authEpoch || now.capabilityEpoch !== scope.capabilityEpoch) throw new Error('Phiên hội thoại đã thay đổi.');
}

export type InboxMark = { conversationId: string; pinned: boolean; needsReply: boolean };
export const chatApi = {
  dialogues(scope:ChatScope) { return request<Dialogue[]>('/chat/dialogues',options(scope)); },
  marks(scope: ChatScope, signal: AbortSignal) {
    return request<InboxMark[]>('/chat/marks', { ...options(scope), signal });
  },
  setMark(id: string, body: { pinned?: boolean; needsReply?: boolean; importOnly?: boolean }, scope: ChatScope) {
    return request<InboxMark>('/chat/marks/' + encodeURIComponent(id), { method: 'PUT', body, ...options(scope) });
  },
  openCurrent(student: string, period: string, scope: ChatScope) {
    return request<ChatConversation>(`/chat/students/${encodeURIComponent(student)}/conversation?expectedCoachingPeriodId=${encodeURIComponent(period)}`, {method:'POST',...options(scope)});
  },
  conversations(page = 0, scope?: ChatScope, cursor?: string | null) {
    const suffix = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    return request<ChatPage<ChatConversation>>(`/chat/conversations?page=${page}&size=20${suffix}`, options(scope));
  },
  conversation(id: string) {
    return request<ChatConversation>(`/chat/conversations/${encodeURIComponent(id)}`);
  },
  async messages(id: string, page = 0, cursor?: string | null, scope?:ChatScope) {
    const suffix = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    const result = await request<ChatPage<ChatMessage> & {socialId?:string}>(`/chat/dialogues/${encodeURIComponent(id)}/messages?page=${page}&size=30${suffix}`,options(scope));
    return {...result,items:result.items.map(row=>({...row,social:!!result.socialId && row.conversationId===result.socialId}))};
  },
  send(studentId: string, body: SendChatBody, scope?: ChatScope) {
    return request<ChatMessage>(`/chat/students/${encodeURIComponent(studentId)}/messages`, { method: 'POST', body, ...options(scope) });
  },
  sendLinked(studentId: string, body: SendChatLinkedResource, scope?: ChatScope) {
    return request<ChatMessage>(`/chat/students/${encodeURIComponent(studentId)}/linked-resources`,
      { method: 'POST', body, ...options(scope) });
  },
  openLinked(messageId: string) {
    return request<ChatLinkedResource>(`/chat/messages/${encodeURIComponent(messageId)}/linked-resource`);
  },
  async sendAttachment(studentId: string, file: { uri: string; name: string; mimeType: string; size: number }, commandKey: string, expectedCoachingPeriodId?: string, providedScope?: ChatScope) {
    const scope = providedScope ?? { ...getAuthSessionBinding(), shouldContinue: () => true };
    assertScope(scope);
    const body = new FormData();
    if (expectedCoachingPeriodId) body.append('expectedCoachingPeriodId', expectedCoachingPeriodId);
    body.append('commandKey', commandKey);
    // Expo's fetch converts Blob/File bytes, but rejects React Native's legacy { uri } form part.
    const localResponse = await fetch(file.uri);
    if (!localResponse.ok) throw new Error('Không thể đọc tệp đính kèm đã chọn.');
    assertScope(scope);
    const localBlob = await localResponse.blob();
    assertScope(scope);
    body.append('file', localBlob.slice(0, localBlob.size, file.mimeType), file.name);
    return request<ChatMessage>(`/chat/students/${encodeURIComponent(studentId)}/attachments`, { method: 'POST', body, ...options(scope) });
  },
  attachmentContent(id: string) {
    return downloadAuthenticated(`/chat/attachments/${encodeURIComponent(id)}/content`);
  },
  receipt(messageId: string, kind: 'DELIVERED' | 'READ', scope?: ChatScope) {
    return request<ChatMessage>(`/chat/messages/${encodeURIComponent(messageId)}/receipts`, {
      method: 'POST', body: { kind }, ...options(scope),
    });
  },
  notifications(page = 0, unreadOnly = false) {
    return request<ChatPage<ChatNotification> & { unreadCount?: number }>(
      `/notifications/me?page=${page}&size=20${unreadOnly ? '&unreadOnly=true' : ''}`);
  },
  readAllNotifications(through: string) {
    return request<number>('/notifications/me/read-all?through='+encodeURIComponent(through),{method:'POST'});
  },
  readNotification(id: string) {
    return request<ChatNotification>(`/notifications/me/${encodeURIComponent(id)}/read`, { method: 'POST' });
  },
};
