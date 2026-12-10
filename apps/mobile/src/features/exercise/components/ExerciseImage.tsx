import React, { useCallback, useState } from 'react';
import { ActivityIndicator, AppState, Image, Pressable, StyleSheet, Text, View, type DimensionValue } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { downloadAuthenticated, getAuthSessionBinding } from '@/services/apiClient';
import { createLocalAvatarUri, releaseAvatarUri } from '@/services/userProfileMediaApi';

/** Authenticated binary reads reuse the existing Web blob / Expo cache adapter. */
export function ExerciseImage({ exerciseId, mediaId, large = false, label, frameWidth, frameHeight }: {
  exerciseId: string; mediaId?: string; large?: boolean; label: string; frameWidth?: DimensionValue; frameHeight?: DimensionValue;
}) {
  const [state, setState] = useState<{ path: string; attempt?: number; uri?: string; failed?: boolean }>({ path: '' });
  const [retry, setRetry] = useState(0);
  const path = mediaId ? `/exercises/${exerciseId}/media/${mediaId}/content` : `/exercises/${exerciseId}/thumbnail`;
  useFocusEffect(useCallback(() => {
    let live = true;
    let uri: string | undefined;
    const abort = new AbortController();
    const binding = getAuthSessionBinding();
    const current = () => {
      const now = getAuthSessionBinding();
      return live && binding.authEpoch === now.authEpoch && binding.capabilityEpoch === now.capabilityEpoch;
    };
    setState({ path, attempt: retry });
    downloadAuthenticated(path, false, current, abort.signal).then(bytes => {
      if (!current()) return;
      uri = createLocalAvatarUri(bytes, mediaId ?? exerciseId);
      if (!current()) { releaseAvatarUri(uri); return; }
      setState({ path, attempt: retry, uri });
    }).catch(() => { if (current()) setState({ path, attempt: retry, failed: true }); });
    const clear = () => { live = false; abort.abort(); releaseAvatarUri(uri); setState({ path, attempt: retry }); };
    const listener = AppState.addEventListener('change', value => { if (value !== 'active') clear(); else setRetry(value => value + 1); });
    return () => { clear(); listener.remove(); };
  }, [path, mediaId, exerciseId, retry]));
  const shown = state.path === path && state.attempt === retry ? state : { path };
  return <View style={[styles.frame, large ? styles.large : styles.thumbnail,
    frameWidth != null ? { width: frameWidth } : null, frameHeight != null ? { height: frameHeight } : null]}>
    {shown.uri ? <Image source={{ uri: shown.uri }} resizeMode="contain" accessibilityLabel={label}
      style={styles.image} onError={() => { releaseAvatarUri(shown.uri); setState({ path, attempt: retry, failed: true }); }} />
      : shown.failed ? <Pressable accessibilityRole="button" accessibilityLabel={`Thử tải lại ảnh ${label}`}
        onPress={() => setRetry(value => value + 1)} style={styles.retry}><Text style={styles.text}>Tải lại ảnh</Text></Pressable>
      : <ActivityIndicator accessibilityLabel="Đang tải ảnh bài tập" color="#7055DB" />}
  </View>;
}
const styles = StyleSheet.create({
  frame: { backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', borderRadius: 12, overflow: 'hidden' },
  thumbnail: { width: 88, height: 100 }, large: { width: '100%', height: 340 },
  image: { width: '100%', height: '100%' }, retry: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  text: { color: '#7055DB', textAlign: 'center' },
});
