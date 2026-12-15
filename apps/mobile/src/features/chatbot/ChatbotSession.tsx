import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Button, Modal, Text, View } from 'react-native';
import { PickerContext, PhotoReturnCover } from '@/features/chat/ChatPhotoReturn';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { AiConversationSummary, AiConversationTurn } from '@/types/aiAgent';
import { F01KnowledgeQueryResponse } from '@/types/aiKnowledge';

export type ChatbotTurn = {
  id: string;
  turnIndex?: number;
  question: string;
  turn?: AiConversationTurn;
  response?: F01KnowledgeQueryResponse;
  error?: string;
  waiting: boolean;
  operationKey?: string;
  localImageUri?: string;
  localImageMime?: 'image/jpeg' | 'image/png';
  localImageName?: string;
  localImagePurpose?: 'EXERCISE' | 'INBODY';
  mediaId?: string;
  localImageCleanup?: () => void;
  mayBeProcessingOnServer?: boolean;
  conversationId?: string | null;
};

export type ChatbotState = {
  conversation: number;
  conversationId: string | null;
  draft: string;
  turns: ChatbotTurn[];
  turnsCursor: string | null;
  hasMoreTurns: boolean;
  historyItems: AiConversationSummary[];
  historyCursor: string | null;
  hasMoreHistory: boolean;
};

export const initialChatbotState = (): ChatbotState => ({
  conversation: 0,
  conversationId: null,
  draft: '',
  turns: [],
  turnsCursor: null,
  hasMoreTurns: false,
  historyItems: [],
  historyCursor: null,
  hasMoreHistory: false,
});

type Session = { state: ChatbotState; setState: React.Dispatch<React.SetStateAction<ChatbotState>> };
const Context = createContext<Session | null>(null);
/** Owned by authenticated app layout; ephemeral view state never enters localStorage or query persistence. */
export function ChatbotSessionProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth?.();
  const binding = getAuthSessionBinding();
  const scopeKey = [
    auth?.user?.id ?? 'anon',
    auth?.activeCapability ?? 'none',
    binding.authEpoch,
    binding.capabilityEpoch,
  ].join(':');
  const prevScopeRef = useRef(scopeKey);
  const [state, setState] = useState(initialChatbotState);

  useEffect(() => {
    if (prevScopeRef.current !== scopeKey) {
      prevScopeRef.current = scopeKey;
      setState((previous) => {
        previous.turns.forEach((turn) => turn.localImageCleanup?.());
        return initialChatbotState();
      });
    }
  }, [scopeKey]);

  // System pickers background the app. Keep the navigator and its focus
  // effects mounted until authentication or the owning scope actually changes.
  const gate = auth?.privateGate;
  const pending = gate === 'checking';
  const [picking, setPicking] = useState(false);
  const [returning, setReturning] = useState(false);
  // Picker completion and the foreground check can settle in either order.
  const photoReturn = pending && (picking || returning);
  if (returning !== photoReturn) setReturning(photoReturn);
  const shield = gate ? (
    <View style={{ flex: 1, backgroundColor: 'white', justifyContent: 'center', alignItems: 'center' }}>
      <Text>{pending ? 'Đang xác minh phiên…' : gate === 'denied'
        ? 'Không còn quyền truy cập. Hãy đăng nhập lại.' : 'Không thể xác minh phiên. Kiểm tra kết nối.'}</Text>
      {!pending && <Button title="Thử lại" onPress={() => void auth.refreshUser().catch(() => undefined)} />}
      {!pending && <Button title="Đăng xuất" onPress={() => void auth.logout()} />}
    </View>
  ) : null;
  if (gate === 'denied') return shield;
  return <Context.Provider key={scopeKey} value={{ state, setState }}>
    <View style={{ flex: 1, opacity: gate ? 0 : 1 }} pointerEvents={gate ? 'none' : 'auto'}
      accessibilityElementsHidden={!!gate} importantForAccessibility={gate ? 'no-hide-descendants' : 'auto'}>
      <PickerContext.Provider value={setPicking}>{children}</PickerContext.Provider>
    </View>
    {photoReturn ? <PhotoReturnCover /> : gate && <Modal visible animationType="none" onRequestClose={() => undefined}>{shield}</Modal>}
  </Context.Provider>;
}

export const useChatbotSession = () => useContext(Context);
