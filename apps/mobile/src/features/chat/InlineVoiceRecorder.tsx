import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import React, { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { AppState, Platform, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { RecordingPresets, useAudioRecorder } from 'expo-audio';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { contentApi, type Target } from '@/services/chatContentApi';
import { claimPlayback, stopPlayback } from './chatMediaFiles';
import { InlineVoiceSession } from './inlineVoiceSession';
import { prepareVoiceCapture } from './voiceCapture';
import { ChatVoicePlayer } from './ChatVoicePlayer';

export function useInlineVoice(target: Target, refresh: () => void) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const { channel, thread, live } = target;
  const session = useMemo(() => new InlineVoiceSession({
    live, prepare: allowed => prepareVoiceCapture(recorder, allowed),
    upload: (draft, signal, allowed) => contentApi.media({ channel, thread, live: allowed, signal }, draft),
    sent: refresh, claim: claimPlayback, stopPlayback,
  }), [channel, thread, live, recorder, refresh]);
  const state = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  useFocusEffect(useCallback(() => {
    session.activate();
    const sub = AppState.addEventListener('change', next => { if (next === 'background') void session.cancel(); });
    const blur = () => {
      const phase = session.snapshot().phase;
      if (['starting', 'recording', 'paused', 'stopping'].includes(phase)) void session.cancel('Đã dừng microphone khi rời ứng dụng.');
      else stopPlayback();
    };
    const hidden = () => { if (document.visibilityState === 'hidden') blur(); };
    const web = Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined' && typeof window.addEventListener === 'function';
    if (web) { window.addEventListener('blur', blur); document.addEventListener('visibilitychange', hidden); }
    return () => {
      sub.remove(); session.deactivate();
      if (web) { window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', hidden); }
    };
  }, [session]));
  return { session, state };
}

/** Keep this node mounted while holding, even when its toolbar is visually covered. */
export function InlineMicrophone({ session, disabled, hidden }: { session: InlineVoiceSession; disabled: boolean; hidden: boolean }) {
  const down = useRef(false), held = useRef(false), suppress = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clearTimer = () => { if (timer.current) clearTimeout(timer.current); timer.current = undefined; };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const cancel = () => {
    clearTimer(); down.current = false; suppress.current = true;
    if (held.current) { held.current = false; void session.cancel(); }
  };
  const hold = () => { if (!down.current || disabled) return; held.current = true; suppress.current = true; session.start('hold'); };
  const release = () => {
    clearTimer(); down.current = false;
    if (held.current) { held.current = false; session.releaseHold(); }
  };
  const web = Platform.OS === 'web' ? {
    tabIndex: hidden ? -1 as const : 0 as const,
    onPointerDown: (event: Parameters<NonNullable<React.ComponentProps<typeof Pressable>['onPointerDown']>>[0]) => {
      const pointer = event as unknown as { button?: number; pointerId?: number; nativeEvent?: { button?: number; pointerId?: number }; currentTarget: HTMLElement };
      if (disabled || (pointer.button ?? pointer.nativeEvent?.button) !== 0) return;
      down.current = true; held.current = false; suppress.current = false;
      pointer.currentTarget.setPointerCapture?.(pointer.pointerId ?? pointer.nativeEvent?.pointerId ?? 0);
      clearTimer(); timer.current = setTimeout(hold, 350);
    },
    onPointerUp: release,
    onPointerCancel: cancel,
    onLostPointerCapture: () => { if (down.current) cancel(); },
    onContextMenu: (event: React.SyntheticEvent) => event.preventDefault(),
  } : {
    delayLongPress: 350,
    onPressIn: () => { down.current = true; held.current = false; suppress.current = false; },
    onLongPress: hold, onPressOut: release, onTouchCancel: cancel,
  };
  return <Pressable accessibilityRole="button" accessibilityLabel="Ghi tin nhắn âm thanh"
    accessibilityHint="Chạm hoặc Enter để ghi liên tục. Giữ rồi thả để nghe nháp, không tự gửi."
    disabled={disabled} {...web} onBlur={cancel}
    onPress={event => {
      if (Platform.OS === 'web' && (event.nativeEvent as unknown as { detail?: number }).detail === 0) {
        suppress.current = false; session.start('tap'); return;
      }
      if (suppress.current) { suppress.current = false; return; }
      session.start('tap');
    }} style={s.tool}><AppIcon name="microphone" color={colors.brand[500]} /></Pressable>;
}

const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
export function InlineVoiceRecorder({ voice, target }: { voice: ReturnType<typeof useInlineVoice>; target: Target }) {
  const { state, session } = voice;
  const waiting = ['starting', 'canceling', 'stopping', 'uploading'].includes(state.phase);
  const capturing = ['recording', 'paused'].includes(state.phase);
  return <View testID="inline-recorder" style={s.wrapper}>
    <View style={s.row}>
      <Pressable accessibilityRole="button" accessibilityLabel="Xóa bản ghi âm" disabled={state.phase === 'canceling'} onPress={() => void session.cancel()} style={s.tool}>
        <AppIcon name="trash" color={colors.brand[600]} />
      </Pressable>
      <View style={s.center}>
        {state.draft && state.phase !== 'uploading' ? <ChatVoicePlayer key={state.draft.key} target={target} id={state.draft.key} draftUri={state.draft.uri} draftDurationMs={state.draft.durationMs} /> :
          <View style={s.pill}>
            {capturing ? <Pressable accessibilityRole="button" accessibilityLabel={state.phase === 'paused' ? 'Tiếp tục ghi âm' : 'Tạm dừng ghi âm'} onPress={session.togglePause} style={s.tool}>
              <AppIcon name={state.phase === 'paused' ? 'microphone' : 'pause'} color={colors.brand[600]} size={22} />
            </Pressable> : <View style={s.tool}>{waiting ? <ActivityIndicator color={colors.brand[600]} /> : <AppIcon name="microphone" color={colors.brand[600]} />}</View>}
            <View style={s.status}>
              <Text style={s.time}>{capturing ? `${state.phase === 'recording' ? '● ' : 'Ⅱ '}${clock(state.durationMs)}` : state.phase === 'starting' ? 'Xin quyền micro…' : state.phase === 'canceling' ? 'Đang hủy…' : state.phase === 'stopping' ? 'Đang lưu…' : state.phase === 'uploading' ? 'Đang gửi…' : 'Thử lại'}</Text>
              {capturing ? <View accessibilityLabel="Thời lượng đã ghi" style={s.track}><View style={[s.fill, { width: `${Math.min(100, state.durationMs / 1200)}%` }]} /></View> : null}
            </View>
            {capturing ? <Pressable accessibilityRole="button" accessibilityLabel="Dừng và nghe nháp" onPress={() => void session.preview()} style={s.tool}><AppIcon name="check" color={colors.brand[600]} size={22} /></Pressable> :
              state.phase === 'error' ? <Pressable accessibilityRole="button" accessibilityLabel="Thử ghi âm lại" onPress={() => session.start()} style={s.tool}><AppIcon name="refresh" color={colors.brand[600]} /></Pressable> : null}
          </View>}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={state.retry ? 'Thử gửi lại bản ghi' : 'Gửi bản ghi âm'} accessibilityState={{ busy: state.phase === 'uploading', disabled: waiting || state.phase === 'error' }}
        disabled={waiting || state.phase === 'error'} onPress={() => void session.send()} style={s.tool}>
        {state.phase === 'uploading' ? <ActivityIndicator color={colors.brand[500]} /> : <AppIcon name="send" color={colors.brand[500]} />}
      </Pressable>
    </View>
    {state.phase === 'preview' ? <Text style={s.hint}>Bản nháp · Nghe lại, gửi hoặc xóa</Text> : null}
    {capturing ? <Text style={s.hint}>Tối đa 120 giây · ✓ để nghe nháp</Text> : null}
    {state.error ? <Text accessibilityRole="alert" style={s.error}>{state.error}</Text> : null}
  </View>;
}
const s = StyleSheet.create({
  wrapper: { backgroundColor: colors.neutral[0], borderTopWidth: 1, borderColor: colors.neutral[200], padding: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 }, tool: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, minWidth: 0, alignItems: 'center' }, pill: { width: '100%', minHeight: 52, flexDirection: 'row', alignItems: 'center', borderRadius: 26, backgroundColor: colors.brand[50] },
  status: { flex: 1, minWidth: 0, gap: 5 }, time: { ...typography.bodySmall, color: colors.brand[700], fontVariant: ['tabular-nums'] },
  track: { height: 3, borderRadius: 2, backgroundColor: colors.brand[100] }, fill: { height: 3, backgroundColor: colors.brand[500], borderRadius: 2 },
  hint: { ...typography.bodySmall, color: colors.neutral[500], paddingHorizontal: 8, paddingTop: 4 }, error: { ...typography.bodySmall, color: colors.danger[700], padding: 8 },
});
