import { emitChatDiagnostic } from './chatDiagnostics';
import { AppState, Platform } from 'react-native';
import { getAuthSessionBinding } from '@/services/apiClient';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL } from '@/config/env';
import { tokenStorage } from '@/services/storage';

/** Best-effort invalidation only. The REST read remains authoritative after reconnect. */
export function useChatUpdates(actor: string, role: string, conversationId?: string) {
  const cache = useQueryClient();
  const binding = getAuthSessionBinding();
  const identity = `${actor}:${role}:${binding.authEpoch}:${binding.capabilityEpoch}`;
  const [presence, setPresence] = useState<{ identity: string; ids: string[] }>({ identity, ids: [] });
  useEffect(() => {
    if (!actor) return;
    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnect: ReturnType<typeof setTimeout> | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let stale: ReturnType<typeof setTimeout> | null = null;
    let connecting = false;
    let refresh: ReturnType<typeof setTimeout> | null = null;
    let foreground = AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
      && (Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState !== 'hidden');
    const clearPresence = () => {
      if (heartbeat) clearInterval(heartbeat);
      if (stale) clearTimeout(stale);
      heartbeat = null; stale = null;
      if (!disposed) setPresence({ identity, ids: [] });
    };
    const live = () => !disposed && foreground && getAuthSessionBinding().authEpoch === binding.authEpoch && getAuthSessionBinding().capabilityEpoch === binding.capabilityEpoch;
    const connect = async () => {
      if (!live() || connecting || socket) return;
      connecting = true;
      const token = await tokenStorage.getAccessToken();
      connecting = false;
      if (!live() || !token) return;
      const url = `${API_BASE_URL.replace(/^http/, 'ws')}/chat/updates`;
      // React Native supports request headers on its native WebSocket constructor.
      const NativeWebSocket = WebSocket as unknown as new (url: string, protocols: string[],
        options: { headers: Record<string, string> }) => WebSocket;
      socket = Platform.OS === 'web' ? new WebSocket(url, ['fitness-chat.v1', `auth.bearer.${token}`]) : new NativeWebSocket(url, ['fitness-chat.v1'], { headers: { Authorization: `Bearer ${token}` } });
      const current = socket;
      const currentLive = () => live() && socket === current;
      socket.onopen = () => {
        if (!currentLive()) return;
        emitChatDiagnostic('SOCKET_OPEN');
        socket?.send(JSON.stringify(conversationId
          ? { type: 'SUBSCRIBE', conversationId } : { type: 'SUBSCRIBE_INBOX' }));
        void cache.invalidateQueries({ queryKey: ['chat', actor, role] });
        void cache.invalidateQueries({ queryKey: ['social', actor] });
        current.send(JSON.stringify({ type: 'PRESENCE' }));
        heartbeat = setInterval(() => { if (currentLive()) current.send(JSON.stringify({ type: 'PRESENCE' })); }, 15000);
      };
      socket.onmessage = event => {
        if (!currentLive()) return;
        try {
          const signal = JSON.parse(String(event.data));
          if (signal.type === 'PRESENCE' && Array.isArray(signal.onlineUserIds) && signal.onlineUserIds.every((id: unknown) => typeof id === 'string')) {
            setPresence({ identity, ids: signal.onlineUserIds });
            if (stale) clearTimeout(stale);
            stale = setTimeout(() => { if (currentLive()) setPresence({ identity, ids: [] }); }, 45000);
          }
          if (signal.type === 'INBOX_UPDATED') void cache.invalidateQueries({queryKey:['planner-proposals',actor]});
          if (signal.type === 'SOCIAL_UPDATED') void cache.invalidateQueries({ queryKey: ['social', actor] });
          if (signal.type === 'INBOX_UPDATED' || signal.type === 'SOCIAL_UPDATED') void cache.invalidateQueries({ queryKey: ['chat', actor, role, 'notifications'] });
          if (signal.type === 'CHAT_UPDATED' && (!conversationId || signal.conversationId === conversationId) && !refresh) {
            refresh = setTimeout(() => {
              refresh = null;
              if (currentLive()) void cache.invalidateQueries({ queryKey: ['chat', actor, role] }, { cancelRefetch: false });
            }, 1500);
          }
        } catch { /* An invalid hint cannot become authoritative data. */ }
      };
      socket.onclose = event => {
        emitChatDiagnostic('SOCKET_CLOSE', { closeCode: event.code });
        if (socket !== current) return;
        socket = null;
        clearPresence();
        if (live()) {
          if (event.code === 1008 && event.reason !== 'TOKEN_EXPIRED') {
            cache.removeQueries({ queryKey: ['chat', actor, role] });
            cache.removeQueries({ queryKey: ['social', actor] });
          } else {
            void cache.invalidateQueries({ queryKey: ['chat', actor, role] });
            void cache.invalidateQueries({ queryKey: ['social', actor] });
            reconnect = setTimeout(() => void connect(), 5000);
          }
        }
      };
      current.onerror = () => current.close();
    };
    const changeForeground = (active: boolean) => {
      foreground = active;
      if (!active) {
        if (reconnect) clearTimeout(reconnect);
        reconnect = null;
        const current = socket; socket = null;
        clearPresence(); current?.close();
      } else void connect();
    };
    const appListener = AppState.addEventListener('change', state => changeForeground(state === 'active'
      && (Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState !== 'hidden')));
    const visibility = () => changeForeground(document.visibilityState !== 'hidden');
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.addEventListener('visibilitychange', visibility);
    void connect();
    return () => {
      disposed = true;
      if (refresh) clearTimeout(refresh);
      if (reconnect) clearTimeout(reconnect);
      clearPresence();
      appListener.remove();
      if (Platform.OS === 'web' && typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibility);
      socket?.close();
    };
  }, [actor, role, conversationId, cache, binding.authEpoch, binding.capabilityEpoch, identity]);
  return presence.identity === identity ? presence.ids : [];
}
