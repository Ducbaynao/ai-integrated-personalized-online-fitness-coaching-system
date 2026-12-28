import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import { ApiError } from '@/types/auth';
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { getAuthSessionBinding, subscribeAuthSession } from '@/services/apiClient';
import { loadExerciseImage, releaseExerciseImage } from '@/services/exerciseImageApi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { typography } from '@/design-system/tokens/typography';

interface Props {
  exerciseId: string;
  name: string;
  mediaId?: string;
  available?: boolean;
  compact?: boolean;
  miniature?: React.ReactNode;
  tile?: boolean;
  isDark?: boolean;
}
const sessionKey = () => {
  const binding = getAuthSessionBinding();
  return `${binding.authEpoch}:${binding.capabilityEpoch}`;
};

export function ExerciseImage({ exerciseId, name, mediaId, miniature, available = true, compact = false, tile = false, isDark = false }: Props) {
  const colors = getSemanticColors(isDark);
  const session = useSyncExternalStore(subscribeAuthSession, sessionKey, sessionKey);
  const [attempt, retry] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const [result, setResult] = useState<{ key: string; uri?: string; missing?: boolean; error?: boolean }>({ key: '' });
  const key = `${exerciseId}:${mediaId ?? 'thumbnail'}:${session}:${attempt}:${foreground}`;
  const current = result.key === key ? result : undefined;
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => subscription?.remove();
  }, []);
  useEffect(() => {
    if (!available || !foreground) return;
    let mounted = true;
    let local: string | undefined;
    const abort = new AbortController();
    const live = () => mounted && sessionKey() === session;
    void loadExerciseImage(exerciseId, mediaId, live, abort.signal).then(uri => {
      if (!live()) { releaseExerciseImage(uri); return; }
      local = uri;
      setResult({ key, uri });
    }).catch(error => {
      if (live()) setResult(error instanceof ApiError && error.status === 404 ? {key, missing:true} : {key, error:true});
    });
    return () => { mounted = false; abort.abort(); if (local) releaseExerciseImage(local); };
  }, [available, foreground, exerciseId, mediaId, session, attempt, key]);

  if(miniature && (!foreground || !available || !current?.uri || current.error))return <>{miniature}</>;
  return (
    <View testID={`exercise-image-${mediaId ?? exerciseId}`} style={[
      styles.frame, compact ? styles.compact : tile ? styles.tile : !available || current?.missing || current?.error ? styles.missing : styles.large,
      { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
      !!miniature && {width:46,height:46},
    ]}>
      {available && foreground && current?.uri && !current.error ? (
        <Image source={{ uri: current.uri }} style={[StyleSheet.absoluteFill, tile && styles.tileInset]} contentFit="contain"
          cachePolicy="none" recyclingKey={key} accessible accessibilityLabel={`Ảnh minh họa ${name}`}
          onError={() => setResult({ key, error: true })} />
      ) : !available || current?.missing ? (
        <Text style={[styles.copy, { color: colors.textSecondary }]}>Chưa có ảnh minh họa</Text>
      ) : current?.error ? (
        compact ? <Text style={[styles.copy, { color: colors.textSecondary }]}>Không tải được ảnh</Text> :
        <Pressable accessibilityRole="button" accessibilityLabel={`Thử tải lại ảnh ${name}`}
          onPress={() => retry(value => value + 1)} style={styles.retry}>
          <Text style={[styles.copy, { color: colors.textSecondary }]}>Không tải được ảnh</Text>
          <Text style={[styles.copy, { color: colors.primary }]}>Thử lại</Text>
        </Pressable>
      ) : <ActivityIndicator accessibilityLabel={`Đang tải ảnh ${name}`} color={colors.primary} />}
    </View>
  );
}
const styles = StyleSheet.create({
  frame: { borderWidth: 1, borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  compact: { width: layout.minimumTouchTarget * 2, height: layout.minimumTouchTarget * 2 },
  missing: { width: '100%', minHeight: 64, paddingVertical: spacing.sm },
  large: { width: '100%', aspectRatio: 1.2 },
  tile: { width: '100%', aspectRatio: 1.12, borderWidth: 0, borderRadius: 0 },
  tileInset: { margin: spacing.sm },
  copy: { ...typography.caption, textAlign: 'center', padding: spacing.xs },
  retry: { minHeight: layout.minimumTouchTarget, minWidth: layout.minimumTouchTarget, padding: spacing.md },
});
