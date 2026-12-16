import type { ChatNotification } from '@/services/chatApi';

export function destination(row: ChatNotification) {
  const chat = row.chat;
  return chat ? `/${chat.channel === 'SOCIAL' ? 'social-chat' : 'chat'}/${chat.conversationId}` : '';
}

export function bannerPath(route: string, modal: string, periodThread?: string) {
  return modal || (route === '/chat/new' && periodThread ? '/chat/' + periodThread : route);
}

export type BannerCursor = { newest?: string };
function orderKey(row: ChatNotification) {
  const ms = Date.parse(row.createdAt);
  if (!Number.isFinite(ms)) return '';
  const fraction = (row.createdAt.match(/\.(\d+)/)?.[1] ?? '').padEnd(9,'0').slice(3,9);
  return String(ms).padStart(15,'0') + fraction + row.id;
}

export function incoming(rows: ChatNotification[], seen: Set<string>, actor: string, path: string, foreground: boolean, cursor: BannerCursor = {}) {
  const previous = cursor.newest ?? '';
  return rows.filter(row => {
    const key = orderKey(row);
    if (key > (cursor.newest ?? '')) cursor.newest = key;
    if (key && key <= previous) return false;
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return foreground && row.eventType === 'CHAT_MESSAGE' && !row.readAt && row.chat?.unread
      && row.chat.senderId !== actor && destination(row) !== path;
  }).map(row => row.id).reverse();
}
