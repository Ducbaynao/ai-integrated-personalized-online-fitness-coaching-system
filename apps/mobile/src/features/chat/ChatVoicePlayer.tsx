import { ActivityIndicator, Text, View } from '@/design-system/surfaces';
import { MessageSelectionContext, MessageContentAction } from './MessageBubble';
import React, { useCallback, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { contentApi, type Target } from '@/services/chatContentApi';
import { ApiError } from '@/services/apiClient';
import { claimPlayback, localCopy, releaseLocal } from './chatMediaFiles';
import { createVoicePlayback, type PlaybackState, type VoicePlayback } from './chatVoicePlayback';

const initial: PlaybackState = { playing: false, position: 0, duration: 0, ended: false };
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function ChatVoicePlayer({ quoted,preview,target, id, mine = false, draftUri, draftDurationMs }: { quoted?:boolean;preview?:(id:string,uri?:string,label?:string)=>void; target: Target; id: string; mine?: boolean; draftUri?: string; draftDurationMs?: number }) {
  const { channel, thread, live } = target;
  useFocusEffect(useCallback(()=>{
    if(!quoted || !preview || draftUri)return;
    let current=true;
    const controller=new AbortController();
    void contentApi.detail({channel,thread,live:()=>current&&live(),signal:controller.signal},id).then(detail=>{
      if(current && live() && detail.durationMs)preview(id,undefined,'Tin nhắn thoại · '+clock(detail.durationMs/1000));
    }).catch(()=>{});
    return ()=>{current=false;controller.abort();preview(id);};
  },[quoted,preview,draftUri,channel,thread,live,id]));
  const selected = React.useContext(MessageSelectionContext);
  const [state, setState] = useState(initial), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const player = useRef<VoicePlayback | null>(null), resource = useRef(''), request = useRef<AbortController | null>(null);
  const generation = useRef(0), active = useRef(false), pending = useRef(false), unclaim = useRef<(() => void) | null>(null);
  const reset = useCallback(() => {
    generation.current++; request.current?.abort(); request.current = null; pending.current = false;
    unclaim.current?.(); unclaim.current = null;
    player.current?.dispose(); player.current = null;
    if (resource.current) releaseLocal(resource.current); resource.current = '';
    setState(initial); setLoading(false); setError('');
  }, []);
  useFocusEffect(useCallback(() => {
    active.current = !!channel && !!thread && !!(draftUri || id) && live();
    const sub = AppState.addEventListener('change', next => { if (next !== 'active') reset(); });
    return () => { active.current = false; sub.remove(); reset(); };
  }, [channel, thread, id, live, draftUri, reset]));
  const toggle = async () => {
    if (!active.current || !live() || pending.current) return;
    if (state.playing) { player.current?.pause(); return; }
    // Claim before loading: a later tap also cancels this pending read.
    if (!player.current) unclaim.current = claimPlayback(reset);
    const version = generation.current;
    const allowed = () => active.current && live() && version === generation.current;
    const controller = new AbortController(); request.current = controller;
    pending.current = true; setLoading(true); setError('');
    const fail = (cause?: unknown) => {
      if (!allowed()) return;
      reset();
      setError(cause instanceof ApiError && [403, 404, 410].includes(cause.status)
        ? 'Bản ghi không còn khả dụng.' : 'Chưa phát được. Chạm để thử lại.');
    };
    try {
      if (!draftUri) {
        const t = { channel, thread, live: allowed, signal: controller.signal };
        const detail = await contentApi.detail(t, id); // Recheck permission even on resume/replay.
        if (!allowed()) return;
        if (!player.current) {
          const bytes = await contentApi.bytes(t, id);
          if (!allowed()) return;
          resource.current = localCopy(bytes, detail.mime!, id + '-voice');
        }
      }
      if (!allowed()) return;
      if (!player.current) player.current = createVoicePlayback(draftUri || resource.current,
        next => { if (allowed()) setState(next); }, () => fail());
      await player.current.play();
    } catch (cause) { fail(cause); }
    finally { if (allowed()) { pending.current = false; setLoading(false); request.current = null; } }
  };
  const ink = mine ? colors.neutral[0] : colors.brand[700];
  return <MessageContentAction accessibilityRole="button" accessibilityLabel={error ? 'Thử phát lại bản ghi' : state.playing ? 'Tạm dừng bản ghi' : draftUri ? 'Nghe bản nháp' : 'Phát tin nhắn thoại'}
    accessibilityState={{ busy: loading }} onPress={() => void toggle()} style={[s.pill, mine && s.mine, selected && { backgroundColor: mine ? colors.brand[700] : colors.brand[100] }]}>
    {loading ? <ActivityIndicator color={ink} /> : <AppIcon name={state.playing ? 'pause' : 'play'} color={ink} size={22} />}
    <View style={s.content}>
      <Text style={[s.time, { color: ink }]}>{draftUri ? 'Bản nháp · ' : ''}{clock(state.position)} / {state.duration || draftDurationMs ? clock(state.duration || (draftDurationMs || 0) / 1000) : '—:—'}</Text>
      <View accessibilityRole="progressbar" accessibilityLabel="Tiến trình phát" accessibilityValue={{ min: 0, max: state.duration || 1, now: state.position, text: clock(state.position) + " / " + (state.duration ? clock(state.duration) : "chưa rõ thời lượng") }}
        {...(Platform.OS === 'web' ? { 'aria-valuemin': 0, 'aria-valuemax': state.duration || 1, 'aria-valuenow': state.position,
          'aria-valuetext': clock(state.position) + " / " + (state.duration ? clock(state.duration) : "chưa rõ thời lượng") } : {})} style={s.track}>
        <View style={[s.fill, { width: `${state.duration ? Math.min(100, state.position / state.duration * 100) : 0}%`, backgroundColor: ink }]} />
      </View>
      {error ? <Text accessibilityRole="alert" style={[s.error, { color: ink }]}>{error}</Text> : null}
    </View>
  </MessageContentAction>;
}
const s = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, width: 224, maxWidth: '100%', padding: 12, borderRadius: 26, backgroundColor: colors.brand[50] },
  mine: { backgroundColor: colors.brand[500] }, content: { flex: 1, gap: 6, minWidth: 0 },
  time: { ...typography.bodySmall, fontVariant: ['tabular-nums'] }, track: { height: 3, borderRadius: 2, backgroundColor: '#B9A1FF' },
  fill: { height: 3, borderRadius: 2 }, error: { ...typography.bodySmall },
});
