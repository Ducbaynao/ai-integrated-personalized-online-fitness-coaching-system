import { Pressable, View } from '@/design-system/surfaces';
import { ModalChat } from '@/features/chat/ModalChat';
import React, { useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { StyleSheet } from 'react-native';
import { useAuth } from '@/features/auth/AuthContext';
import { GalleryReturn } from '@/features/chat/ChatPhotoReturn';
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
  const { privateGate } = useAuth();
  const [created, setCreated] = useState<string>();
  const [holdingDraft, setHoldingDraft] = useState(false);
  const isLive = useDiaryScope(relationship.studentId + ':chat:' + periodId);
  const conversation = useQuery({ queryKey: ['chat', relationship.studentId, 'STUDENT', 'coach-current', periodId], gcTime: 0, enabled: !privateGate, queryFn: async () => {
    let cursor: string | null = null;
    for (let page = 0; ; page++) {
      if (!isLive()) throw new Error('Phiên hội thoại đã thay đổi.');
      const result = await chatApi.conversations(page, undefined, cursor);
      const found = result.items.find(row => row.coachingPeriodId === periodId && row.studentId === relationship.studentId && row.trainerId === relationship.trainerId);
      if (found) return found.id;
      if (!result.hasMore) return null;
      cursor = result.nextCursor ?? null;
    }
  } });
  const readable = chatReadIsUsable(conversation);
  useChatDiagnosticTrace('COACH_MODAL', { fetching: conversation.isFetching, pending: conversation.isPending, error: conversation.isError, readable });
  // A refetch may discover the new ID after only the first upload. Switching
  // ConversationScreen keys at that point would dispose the rest of the batch.
  const threadId = holdingDraft ? undefined : created ?? conversation.data ?? undefined;
  const {setPath, banner} = React.useContext(ModalChat);
  React.useLayoutEffect(() => {
    setPath('/chat/' + (threadId ?? created ?? conversation.data ?? 'new'));
    return () => setPath('');
  }, [setPath, threadId, created, conversation.data]);
  const waiting = conversation.isPending || (conversation.isError && !readable);
  const returning = React.useContext(GalleryReturn);
  const hidden = !!privateGate && !returning;
  const close = () => { if (!hidden) onClose(); };

  // A native Modal is a separate window. The navigator's cover is behind it.
  return <Modal visible transparent animationType="fade" onRequestClose={close}>
    <View style={styles.backdrop}>
      <Pressable accessibilityRole="button" accessibilityLabel="Đóng chat" disabled={hidden}
        style={StyleSheet.absoluteFill} onPress={close} />
      <View testID="coach-chat-modal" accessibilityViewIsModal style={[styles.modal, { height: '85%', padding: 0 }]}>
        <View testID="coach-chat-content" style={{ flex: 1, opacity: hidden ? 0 : 1 }}
          pointerEvents={hidden ? 'none' : 'auto'} accessibilityElementsHidden={hidden}
          importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}>
          {waiting && <ConversationHeader title={relationship.counterparty.displayName} subtitle="Huấn luyện"
            canCoach={relationship.counterparty.canCoach === true} back={close} details={() => undefined} detailsDisabled />}
          {conversation.isPending ? <ConversationStatus busy title="Đang tải hội thoại" />
            : conversation.isError && !readable ? <ConversationStatus title="Chưa kiểm tra được hội thoại"
              message="Không tạo cuộc trò chuyện khác để thay thế." onRetry={() => { void conversation.refetch(); }} />
            : <ConversationScreen key={threadId ?? 'new'} conversationId={threadId}
              studentId={relationship.studentId} expectedCoachingPeriodId={periodId}
              coachName={relationship.counterparty.displayName} draftStore={draftStore}
              onBack={close} onConversationCreated={setCreated} onPhotoDraftChange={setHoldingDraft} />}
        </View>
        {hidden && <ConversationStatus title="Đang kiểm tra phiên" />}
      </View>
      {!privateGate && banner(close)}
    </View>
  </Modal>;
}
