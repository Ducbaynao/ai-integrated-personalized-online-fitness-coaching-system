import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import React, { useEffect, useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { localCopy, releaseLocal } from '@/features/chat/chatMediaFiles';
import { aiAgentApi, detectAllowedImageMagicMime } from '@/services/aiAgentApi';

export interface ChatbotTurnImageProps {
  mediaId?: string | null;
  mediaPurpose?: 'EXERCISE' | 'INBODY';
  localUri?: string;
  authScopeKey: string;
  onPressImage: (uri: string) => void;
}

type FetchState = {
  key: string;
  status: 'loading' | 'loaded' | 'error';
  uri: string | null;
};

export function ChatbotTurnImage({
  mediaId,
  mediaPurpose = 'EXERCISE',
  localUri,
  authScopeKey,
  onPressImage,
}: ChatbotTurnImageProps) {
  const [brokenLocalUri, setBrokenLocalUri] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [aspectRatio, setAspectRatio] = useState(4 / 3);
  const [fetchState, setFetchState] = useState<FetchState | null>(null);

  const effectiveLocalUri = localUri && brokenLocalUri !== localUri ? localUri : null;
  const fetchKey = !effectiveLocalUri && mediaId ? `${authScopeKey}:${mediaPurpose}:${mediaId}:${retryCount}` : null;

  useEffect(() => {
    if (!fetchKey || !mediaId) {
      return;
    }

    let cancelled = false;
    let createdUri = '';
    const abort = new AbortController();
    const isCurrent = () => !cancelled && !abort.signal.aborted;

    void (async () => {
      if (isCurrent()) {
        setFetchState({ key: fetchKey, status: 'loading', uri: null });
      }
      try {
        const bytes =
          mediaPurpose === 'INBODY'
            ? await aiAgentApi.downloadInbodyImageBytes(mediaId, isCurrent, abort.signal)
            : await aiAgentApi.downloadExerciseImageBytes(mediaId, isCurrent, abort.signal);
        if (!isCurrent()) return;
        const mime = detectAllowedImageMagicMime(bytes) ?? 'image/jpeg';
        createdUri = localCopy(bytes, mime, `ai-${mediaId}-${retryCount}`);
        if (!isCurrent()) {
          releaseLocal(createdUri);
          createdUri = '';
          return;
        }
        setFetchState({ key: fetchKey, status: 'loaded', uri: createdUri });
      } catch (err) {
        if (!isCurrent()) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setFetchState({ key: fetchKey, status: 'error', uri: null });
      }
    })();

    return () => {
      cancelled = true;
      abort.abort();
      if (createdUri) {
        releaseLocal(createdUri);
      }
    };
  }, [fetchKey, mediaId, mediaPurpose, retryCount]);

  const currentFetch = fetchKey && fetchState?.key === fetchKey ? fetchState : null;
  const activeUri = effectiveLocalUri ?? (currentFetch?.status === 'loaded' ? currentFetch.uri : null);
  const isLoading = Boolean(fetchKey) && (!currentFetch || currentFetch.status === 'loading');
  const isError = Boolean(fetchKey) && currentFetch?.status === 'error';

  const handleImageLoad = (event: {
    nativeEvent?: { source?: { width?: number; height?: number } };
  }) => {
    const source = event.nativeEvent?.source;
    if (source?.width && source?.height) {
      const ratio = source.width / source.height;
      setAspectRatio(Math.min(2.2, Math.max(0.55, ratio)));
    }
  };

  if (isLoading && !activeUri) {
    return (
      <View style={styles.stateBox} testID="chatbot-turn-image-loading">
        <ActivityIndicator color={palette.primary} />
        <Text style={styles.stateText}>Đang tải ảnh...</Text>
      </View>
    );
  }

  if (isError && !activeUri) {
    return (
      <View style={styles.stateBox} testID="chatbot-turn-image-error">
        <Text style={styles.stateText}>Không tải được ảnh đã gửi.</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Thử tải lại ảnh"
          onPress={() => setRetryCount((value) => value + 1)}
          style={styles.retryBtn}
        >
          <Text style={styles.retryText}>Thử lại</Text>
        </Pressable>
      </View>
    );
  }

  if (!activeUri) {
    return null;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        mediaPurpose === 'INBODY' ? 'Xem ảnh phiếu InBody kích thước lớn' : 'Xem ảnh bài tập kích thước lớn'
      }
      onPress={() => onPressImage(activeUri)}
      style={styles.imagePressable}
    >
      <Image
        source={{ uri: activeUri }}
        resizeMode="contain"
        onLoad={handleImageLoad}
        onError={() => {
          if (effectiveLocalUri) {
            setBrokenLocalUri(effectiveLocalUri);
          } else if (fetchKey) {
            setFetchState({ key: fetchKey, status: 'error', uri: null });
          }
        }}
        style={[styles.image, { aspectRatio }]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  imagePressable: {
    alignSelf: 'flex-end',
    maxWidth: 240,
    width: '100%',
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: palette.surfaceSubtle,
  },
  image: {
    width: '100%',
    maxWidth: 240,
    maxHeight: 240,
    borderRadius: radius.md,
  },
  stateBox: {
    alignSelf: 'flex-end',
    minWidth: 160,
    maxWidth: 240,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    alignItems: 'center',
    gap: spacing.xs,
  },
  stateText: {
    ...typography.caption,
    color: palette.textSecondary,
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  retryText: {
    ...typography.caption,
    fontFamily: fontFamily.medium, fontWeight: '500',
    color: palette.primary,
  },
});
