import type { ChatNotification } from '@/services/chatApi';
import type { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';

export function scheduleNotice(row: ChatNotification) {
  return row.relatedEntityType === 'WORKOUT_SCHEDULE_PROPOSAL' &&
    row.eventType === 'WORKOUT_SCHEDULE_PROPOSAL_PENDING' && !!row.relatedEntityId && !!row.coachingPeriodId;
}

export function scheduleText(row: ChatNotification, proposal: WorkoutScheduleProposal | undefined, actor: string) {
  if (!scheduleNotice(row) || !proposal || proposal.studentId !== actor ||
      proposal.proposalId !== row.relatedEntityId || proposal.coachingPeriodId !== row.coachingPeriodId) return;
  const coach = proposal.trainerDisplayName?.trim() || 'HLV của bạn';
  const plan = proposal.sourcePlanName?.trim();
  const verb = proposal.status === 'PENDING' ? 'vừa đề xuất' : 'đã đề xuất';
  return coach + ' ' + verb + ' lịch tập' + (plan ? ' ' + plan : '');
}

export function connectionNotice(row: ChatNotification) {
  return row.relatedEntityType==='COACHING_REQUEST' && !!row.relatedEntityId &&
    ['COACHING_REQUEST_PENDING','COACHING_REQUEST_ACTIVE'].includes(row.eventType);
}

// REST can observe a commit before (or instead of) the WebSocket. Consume with the
// same seen set as incoming(), even for transitions that do not need a banner.
export function needsConnectionRefresh(rows: ChatNotification[], seen: Set<string>, seeded: boolean, startedAt: number) {
  return rows.some(row => !seen.has(row.id) && !!row.relatedEntityId &&
    (row.relatedEntityType === 'COACHING_REQUEST' || row.relatedEntityType === 'COACHING_RESUME_REQUEST') &&
    (seeded || Date.parse(row.createdAt) >= startedAt));
}

export function connectionLabel(row: ChatNotification) {
  if (row.relatedEntityType!=='COACHING_REQUEST')return row.title;
  switch(row.eventType){
    case 'COACHING_REQUEST_PENDING':return 'Lời mời huấn luyện';
    case 'COACHING_REQUEST_ACTIVE':return 'Lời mời huấn luyện đã được chấp nhận';
    case 'COACHING_REQUEST_REJECTED':return 'Lời mời huấn luyện đã bị từ chối';
    case 'COACHING_REQUEST_WITHDRAWN':return 'Lời mời huấn luyện đã được hủy';
    default:return row.title;
  }
}

export function destination(row: ChatNotification) {
  if(scheduleNotice(row)) return '/workout-schedule-proposals/'+encodeURIComponent(row.relatedEntityId!);
  if(connectionNotice(row)) return '/messages?invitation='+encodeURIComponent(row.relatedEntityId!)+'&invitationType=coaching';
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

export function incoming(rows: ChatNotification[], seen: Set<string>, actor: string, path: string, foreground: boolean, cursor: BannerCursor = {}, startedAt = Infinity) {
  const previous = cursor.newest ?? '';
  return rows.filter(row => {
    const key = orderKey(row);
    if (key > (cursor.newest ?? '')) cursor.newest = key;
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    if (key && key <= previous) return false;
    if(connectionNotice(row) || scheduleNotice(row)) {
      return !row.readAt && destination(row)!==path && (foreground || Date.parse(row.createdAt)>=startedAt);
    }
    return foreground && row.eventType === 'CHAT_MESSAGE' && !row.readAt && row.chat?.unread
      && row.chat.senderId !== actor && destination(row) !== path;
  }).map(row => row.id).reverse();
}
