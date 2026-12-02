import { Platform } from 'react-native';
import { getAuthSessionBinding } from '@/services/apiClient';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL } from '@/config/env';
import { tokenStorage } from '@/services/storage';

/** Best-effort invalidation only. The REST read remains authoritative after reconnect. */
export function useChatUpdates(actor: string, role: string, conversationId?: string) {
  const cache = useQueryClient();
  const binding = getAuthSessionBinding();
  useEffect(() => {
    if (!actor) return;
    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnect: ReturnType<typeof setTimeout> | null = null;
    const live = () => !disposed && getAuthSessionBinding().authEpoch === binding.authEpoch && getAuthSessionBinding().capabilityEpoch === binding.capabilityEpoch;
    const connect = async () => {
      const token = await tokenStorage.getAccessToken();
      if (!live() || !token) return;
      const url = `${API_BASE_URL.replace(/^http/, 'ws')}/chat/updates`;
      // React Native supports request headers on its native WebSocket constructor.
      const NativeWebSocket = WebSocket as unknown as new (url: string, protocols: string[],
        options: { headers: Record<string, string> }) => WebSocket;
      socket = Platform.OS === 'web' ? new WebSocket(url, ['fitness-chat.v1', `auth.bearer.${token}`]) : new NativeWebSocket(url, ['fitness-chat.v1'], { headers: { Authorization: `Bearer ${token}` } });
      socket.onopen = () => {
        if (!live()) return;
        socket?.send(JSON.stringify(conversationId
          ? { type: 'SUBSCRIBE', conversationId } : { type: 'SUBSCRIBE_INBOX' }));
        void cache.invalidateQueries({ queryKey: ['chat', actor, role] });
        void cache.invalidateQueries({ queryKey: ['social', actor] });
      };
      socket.onmessage = event => {
        if (!live()) return;
        try {
          const signal = JSON.parse(String(event.data));
          if (signal.type === 'SOCIAL_UPDATED') void cache.invalidateQueries({ queryKey: ['social', actor] });
          if (signal.type === 'CHAT_UPDATED' && (!conversationId || signal.conversationId === conversationId))
            void cache.invalidateQueries({ queryKey: ['chat', actor, role] });
        } catch { /* An invalid hint cannot become authoritative data. */ }
      };
      socket.onclose = event => {
        if (live()) {
          if (event.code === 1008) {
            cache.removeQueries({ queryKey: ['chat', actor, role] });
            cache.removeQueries({ queryKey: ['social', actor] });
          } else {
            void cache.invalidateQueries({ queryKey: ['chat', actor, role] });
            reconnect = setTimeout(() => void connect(), 5000);
          }
        }
      };
      socket.onerror = () => socket?.close();
    };
    void connect();
    return () => {
      disposed = true;
      if (reconnect) clearTimeout(reconnect);
      socket?.close();
    };
  }, [actor, role, conversationId, cache, binding.authEpoch, binding.capabilityEpoch]);
}
