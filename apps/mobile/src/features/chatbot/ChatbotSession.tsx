import React, { createContext, useContext, useState } from 'react';
import { F01KnowledgeQueryResponse } from '@/types/aiKnowledge';
export type ChatbotTurn = { id: string; question: string; response?: F01KnowledgeQueryResponse; error?: string; waiting: boolean };
export type ChatbotState = { conversation: number; draft: string; turns: ChatbotTurn[] };
const initial = (): ChatbotState => ({ conversation: 0, draft: '', turns: [] });
type Session = { state: ChatbotState; setState: React.Dispatch<React.SetStateAction<ChatbotState>> };
const Context = createContext<Session | null>(null);
/** Owned by authenticated app layout; ephemeral state never enters localStorage or query persistence. */
export function ChatbotSessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState(initial); return <Context.Provider value={{ state, setState }}>{children}</Context.Provider>;
}
export const useChatbotSession = () => useContext(Context);
