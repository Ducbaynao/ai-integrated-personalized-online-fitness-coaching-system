import { request } from '@/services/apiClient';
import {
  AiConversationDetail,
  AiConversationSummary,
  AiConversationTurn,
} from '@/types/aiAgent';

export const aiAgentApi = {
  createConversation(params?: {
    actorRole?: 'STUDENT' | 'TRAINER' | 'ADMIN';
    subjectId?: string;
    title?: string;
  }): Promise<AiConversationSummary> {
    return request<AiConversationSummary>('/ai/conversations', {
      method: 'POST',
      body: params ?? {},
    });
  },

  listConversations(signal?: AbortSignal): Promise<AiConversationSummary[]> {
    return request<AiConversationSummary[]>('/ai/conversations', {
      method: 'GET',
      signal,
    });
  },

  getConversation(conversationId: string, signal?: AbortSignal): Promise<AiConversationDetail> {
    return request<AiConversationDetail>(`/ai/conversations/${conversationId}`, {
      method: 'GET',
      signal,
    });
  },

  sendTurn(
    conversationId: string,
    message: string,
    signal?: AbortSignal,
    options?: { turnId?: string; operationKey?: string },
  ): Promise<AiConversationTurn> {
    return request<AiConversationTurn>(`/ai/conversations/${conversationId}/turns`, {
      method: 'POST',
      body: {
        message,
        turnId: options?.turnId,
        operationKey: options?.operationKey,
      },
      signal,
    });
  },

  cancelTurn(conversationId: string, turnId: string): Promise<AiConversationTurn> {
    return request<AiConversationTurn>(
      `/ai/conversations/${conversationId}/turns/${turnId}/cancel`,
      { method: 'POST' },
    );
  },
};
