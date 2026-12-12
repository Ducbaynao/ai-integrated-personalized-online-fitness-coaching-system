import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { CoachingRelationship } from '@/types/coaching';
import { chatApi } from '@/services/chatApi';
import { ConversationScreen, ChatDraftStore } from '@/features/chat/ChatScreens';
import { useChatDiagnosticTrace } from '@/features/chat/chatDiagnostics';
import { ConversationHeader, ConversationStatus } from '@/features/chat/ConversationUi';
import { chatReadIsUsable } from '@/features/chat/chatReadState';
import { useDiaryScope } from '../useDiaryScope';
import { coachStyles as styles } from './CoachUi';

export function CoachChatModal({ relationship, periodId, draftStore, onClose }: { relationship: CoachingRelationship; periodId: string; draftStore: ChatDraftStore; onClose: () => void }) {
  const [created, setCreated] = useState<string>();
  const isLive = useDiaryScope(relationship.studentId + ':chat:' + periodId);
  const conversation = useQuery({ queryKey: ['chat', relationship.studentId, 'STUDENT', 'coach-current', periodId], gcTime: 0, queryFn: async () => {
    for (let page = 0; ; page++) {
      if (!isLive()) throw new Error('Phiên hội thoại đã thay đổi.');
      const result = await chatApi.conversations(page);
      const found = result.items.find(row => row.coachingPeriodId === periodId && row.studentId === relationship.studentId && row.trainerId === relationship.trainerId);
      if (found) return found.id;
      if (!result.hasMore) return null;
    }
  } });
  const readable = chatReadIsUsable(conversation);
  useChatDiagnosticTrace('COACH_MODAL', { fetching: conversation.isFetching, pending: conversation.isPending, error: conversation.isError, readable });
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}><View style={styles.backdrop}>
    <Pressable accessibilityRole="button" accessibilityLabel="Đóng chat" style={StyleSheet.absoluteFill} onPress={onClose} />
    <View testID="coach-chat-modal" accessibilityViewIsModal style={[styles.modal, { height: '85%', padding: 0 }]}>
      {conversation.isPending || conversation.isError && !readable ? <ConversationHeader title={relationship.counterparty.displayName} subtitle="Huấn luyện" canCoach={relationship.counterparty.canCoach === true} back={onClose} details={() => undefined} detailsDisabled /> : null}
      {conversation.isPending ? <ConversationStatus busy title="Đang tải hội thoại" /> : conversation.isError && !readable ? <ConversationStatus title="Chưa kiểm tra được hội thoại" message="Không tạo cuộc trò chuyện khác để thay thế." onRetry={() => { void conversation.refetch(); }} /> : <ConversationScreen key={created || conversation.data || 'new'} conversationId={created || conversation.data || undefined} studentId={relationship.studentId} expectedCoachingPeriodId={periodId} coachName={relationship.counterparty.displayName} draftStore={draftStore} onBack={onClose} onConversationCreated={setCreated} />}
    </View>
  </View></Modal>;
}
