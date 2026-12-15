import { useEffect, useRef, useState } from 'react';
import { Platform, TextInput } from 'react-native';
import { getAuthSessionBinding } from '@/services/apiClient';

type Event = 'APP_STATE' | 'PHOTO_OPEN' | 'PHOTO_PICK_FAILED' | 'PHOTO_RESULT' | 'PHOTO_SEND' | 'PHOTO_SENT' | 'PHOTO_FAILED'
  | 'MOUNT' | 'UNMOUNT' | 'READ' | 'FOCUS_START' | 'FOCUS_CLEANUP' | 'COMPOSER_CLEAR'
  | 'SOCKET_OPEN' | 'SOCKET_CLOSE' | 'SCROLL_END' | 'SCROLL_ANCHOR' | 'SCROLL_REQUEST' | 'SCROLL_INITIAL' | 'SCROLL_INCOMING';
type Kind = 'GROUP' | 'COACHING' | 'COACH_MODAL' | 'SOCIAL' | 'COMPOSER';
export type ChatDiagnosticSnapshot = {
  foreground?: boolean; systemPicker?: boolean; httpStatus?: number;
  rows?: number; pages?: number; fetching?: boolean; pending?: boolean; error?: boolean;
  readable?: boolean; instance?: number; scrollY?: number; focusedInput?: boolean; closeCode?: number;
};
const fields = ['foreground', 'systemPicker', 'httpStatus', 'rows', 'pages', 'fetching', 'pending', 'error', 'readable', 'instance', 'scrollY', 'focusedInput', 'closeCode'] as const;
let nextInstance = 0;
/** Explicit whitelist: never serialize IDs, messages, URIs, tokens, errors or query payloads. */
export function sanitizeChatDiagnostic(input: ChatDiagnosticSnapshot) {
  const output: Record<string, number | boolean> = {};
  for (const key of fields) {
    const value = input[key];
    if (typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) output[key] = value;
  }
  return output;
}
export function emitChatDiagnostic(event: Event, snapshot: ChatDiagnosticSnapshot = {}, kind?: Kind) {
  if (!__DEV__ || process.env.EXPO_PUBLIC_CHAT_DIAGNOSTICS !== '1') return;
  const binding = getAuthSessionBinding();
  const focusedInput = Platform.OS === 'web' && typeof document !== 'undefined'
    ? ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? '')
    : !!TextInput.State.currentlyFocusedInput();
  console.info('[GymStarChatTrace]', JSON.stringify({ platform: Platform.OS, event, kind,
    authEpoch: binding.authEpoch, capabilityEpoch: binding.capabilityEpoch,
    documentStart: Platform.OS === 'web' && typeof performance !== 'undefined' ? performance.timeOrigin : undefined,
    ...sanitizeChatDiagnostic({ ...snapshot, focusedInput }),
  }));
}
export function useChatDiagnosticTrace(kind: Kind, snapshot: ChatDiagnosticSnapshot) {
  const [instance] = useState(() => ++nextInstance);
  const first = useRef(snapshot);
  useEffect(() => {
    emitChatDiagnostic('MOUNT', { ...first.current, instance }, kind);
    return () => emitChatDiagnostic('UNMOUNT', { instance }, kind);
  }, [instance, kind]);
  const { rows, pages, fetching, pending, error, readable } = snapshot;
  useEffect(() => {
    emitChatDiagnostic('READ', { instance, rows, pages, fetching, pending, error, readable }, kind);
  }, [instance, kind, rows, pages, fetching, pending, error, readable]);
}
