import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { CoachingRelationship } from '@/types/coaching';
import { chatApi } from '@/services/chatApi';
import { ConversationScreen, ChatDraftStore } from '@/features/chat/ChatScreens';
import { useChatDiagnosticTrace } from '@/features/chat/chatDiagnostics';
import { chatReadIsUsable } from '@/features/chat/chatReadState';
import { useDiaryScope } from '../useDiaryScope';
import { AppButton } from '@/design-system/components/AppButton';
import { coachStyles as styles, coachPalette as palette } from './CoachUi';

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
      {conversation.isPending ? <ActivityIndicator color={palette.primary} /> : conversation.isError && !readable ? <View style={{ padding: 18, gap: 12 }}><Text style={styles.error}>Chưa kiểm tra được hội thoại. Không tạo cuộc trò chuyện khác để thay thế.</Text><AppButton isDark={false} label="Thử lại hội thoại" onPress={() => { void conversation.refetch(); }} /></View> : <ConversationScreen key={created || conversation.data || 'new'} conversationId={created || conversation.data || undefined} studentId={relationship.studentId} expectedCoachingPeriodId={periodId} coachName={relationship.counterparty.displayName} draftStore={draftStore} onBack={onClose} onConversationCreated={setCreated} />}
    </View>
  </View></Modal>;
}
