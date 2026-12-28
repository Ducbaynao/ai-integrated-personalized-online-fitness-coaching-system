import { useQuery } from '@tanstack/react-query';
import { getAuthSessionBinding } from '@/services/apiClient';
import { coachingApi } from '@/services/coachingApi';
import { ChatConversation } from '@/services/chatApi';
import { CoachingRelationship } from '@/types/coaching';
import { queryReadScope, assertQueryReadScope } from '@/features/shared/queryReadScope';

export function conversationRelationship(row: ChatConversation, relationships: CoachingRelationship[], actor: string, role: string) {
  if ((role === 'TRAINER' && row.trainerId !== actor) || (role === 'STUDENT' && row.studentId !== actor)) return undefined;
  return relationships.find(relation => (!relation.periodId || relation.periodId===row.coachingPeriodId) && relation.studentId === row.studentId && relation.trainerId === row.trainerId
    && relation.counterparty.userId === (role === 'TRAINER' ? row.studentId : row.trainerId));
}
export function participantInitials(name: string) {
  return name.trim().split(/\s+/).filter(Boolean).slice(-2).map(part => Array.from(part)[0]).join('').toLocaleUpperCase('vi') || '?';
}
export function participantSearch(value: string) { return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi'); }
export function useChatRelationships(actor: string, role: string) {
  const binding = getAuthSessionBinding();
  return useQuery({ queryKey: ['chat-participants', actor, role, binding.authEpoch, binding.capabilityEpoch], enabled: !!actor && ['STUDENT', 'TRAINER'].includes(role), gcTime: 0,
    queryFn: async ({ signal }) => {
      const scope = queryReadScope(binding, signal);
      const rows: CoachingRelationship[] = [];
      for (let page = 0; ; page++) { assertQueryReadScope(scope); const result = await coachingApi.getRelationships(page, 20, scope, undefined, true); assertQueryReadScope(scope); rows.push(...result.items); if (result.items.length < 20) break; }
      return rows.filter(row => role === 'TRAINER' ? row.trainerId === actor : row.studentId === actor);
    },
  });
}
