import { reconcileConnections } from './connectionData';
import { emitChatDiagnostic } from './chatDiagnostics';
import { AppState, Platform } from 'react-native';
import { getAuthSessionBinding } from '@/services/apiClient';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL } from '@/config/env';
import { tokenStorage } from '@/services/storage';

export type InboxSignal = 'ready' | 'marks' | 'offline';

/** Best-effort invalidation only. The REST read remains authoritative after reconnect. */
export function useChatUpdates(actor: string, role: string, conversationId?: string, onInbox?: (signal: InboxSignal) => void) {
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
      if (!disposed) {
        setPresence({ identity, ids: [] });
        if (!conversationId) onInbox?.('offline');
      }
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
      const watchHeartbeat = () => {
        if (stale) clearTimeout(stale);
        stale = setTimeout(() => {
          if (!currentLive()) return;
          clearPresence();
          current.close();
        }, 45000);
      };
      socket.onopen = () => {
        if (!currentLive()) return;
        emitChatDiagnostic('SOCKET_OPEN');
        if (!conversationId) reconcileConnections(cache,actor);
        socket?.send(JSON.stringify(conversationId
          ? { type: 'SUBSCRIBE', conversationId } : { type: 'SUBSCRIBE_INBOX' }));
        void cache.invalidateQueries({ queryKey: ['chat', actor, role] });
        void cache.invalidateQueries({ queryKey: ['social', actor] });
        watchHeartbeat();
        current.send(JSON.stringify({ type: 'PRESENCE' }));
        heartbeat = setInterval(() => { if (currentLive()) current.send(JSON.stringify({ type: 'PRESENCE' })); }, 15000);
      };
      socket.onmessage = event => {
        if (!currentLive()) return;
        try {
          const signal = JSON.parse(String(event.data));
          if (!conversationId && signal.type === 'SUBSCRIBED') onInbox?.('ready');
          if (!conversationId && signal.type === 'MARKS_UPDATED') onInbox?.('marks');
          if (signal.type === 'PRESENCE' && Array.isArray(signal.onlineUserIds) && signal.onlineUserIds.every((id: unknown) => typeof id === 'string')) {
            setPresence({ identity, ids: signal.onlineUserIds });
            watchHeartbeat();
          }
          if (signal.type === 'COACHING_UPDATED') reconcileConnections(cache,actor);
          if (signal.type === 'INBOX_UPDATED') {
            // A withdrawal or replacement can invalidate a visible banner.
            void cache.invalidateQueries({queryKey:['schedule-notice',actor,binding.authEpoch,binding.capabilityEpoch]});
          }
          if (signal.type === 'INBOX_UPDATED' || (!conversationId && signal.type === 'SUBSCRIBED')) {
            // Catch commits between the first REST request and the subscription acknowledgement.
            void cache.invalidateQueries({queryKey:['planner-proposals',actor,binding.authEpoch,binding.capabilityEpoch]});
          }
          if (signal.type === 'SOCIAL_UPDATED') {
            void cache.invalidateQueries({ queryKey: ['social', actor] });
            void cache.invalidateQueries({ queryKey: ['chat',actor,role] });
          }
          if (signal.type === 'INBOX_UPDATED' || signal.type === 'SOCIAL_UPDATED' ||
            (!conversationId && signal.type === 'SUBSCRIBED')) {
            void cache.invalidateQueries({ queryKey: ['chat', actor, role, 'notifications'] });
          }
          if (signal.type === 'CHAT_UPDATED' && (!conversationId || signal.conversationId === conversationId) && !refresh) {
            refresh = setTimeout(() => {
              refresh = null;
              if (!currentLive()) return;
              void cache.invalidateQueries({ queryKey: ['chat', actor, role] }, { cancelRefetch: false });
              // A conversation can be created by the peer while the empty composer is open.
              void cache.invalidateQueries({
                predicate: q => q.queryKey[0]==='period-thread' && q.queryKey[2]===actor && q.state.data===null,
              }, { cancelRefetch: false });
            }, 250);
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
  }, [actor, role, conversationId, cache, binding.authEpoch, binding.capabilityEpoch, identity, onInbox]);
  return presence.identity === identity ? presence.ids : [];
}
