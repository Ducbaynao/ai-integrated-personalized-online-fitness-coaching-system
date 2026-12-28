import { Pressable, Text, View } from '@/design-system/surfaces';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { ExerciseDetail } from '@/types/exercise';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { ExerciseImage } from './ExerciseImage';

export function ExerciseImageGallery({ detail, isDark = false }: { detail: ExerciseDetail; isDark?: boolean }) {
  const colors = getSemanticColors(isDark);
  const [selected, select] = useState(0);
  const seen = new Set<string>();
  const images = [...detail.variations].sort((a, b) => Number(b.defaultVariation) - Number(a.defaultVariation))
    .flatMap(variation => [...variation.media].sort((a, b) => a.sortOrder - b.sortOrder)
      .map(media => ({ ...media, variationName: variation.name })))
    .filter(media => {
      if (!media.available || !['image/png', 'image/jpeg'].includes(media.contentType ?? '') ||
        !['THUMBNAIL', 'DEMO_IMAGE'].includes(media.purpose) || seen.has(media.mediaId)) return false;
      seen.add(media.mediaId);
      return true;
    });
  const index = Math.min(selected, Math.max(0, images.length - 1));
  const image = images[index];
  return (
    <View testID="exercise-detail-media" style={styles.container}>
      <ExerciseImage key={`${detail.id}:${image?.mediaId ?? 'empty'}`} exerciseId={detail.id} name={detail.name}
        mediaId={image?.mediaId} available={Boolean(image)} isDark={isDark} />
      {image && <Text style={[styles.caption, { color: colors.textSecondary }]}>{image.variationName}</Text>}
      {images.length > 1 && <View style={styles.controls}>
        <Pressable accessibilityRole="button" accessibilityLabel="Ảnh trước" disabled={index === 0}
          accessibilityState={{ disabled: index === 0 }} onPress={() => select(index - 1)} style={styles.button}>
          <Text style={[styles.label, { color: index === 0 ? colors.textSecondary : colors.primary }]}>‹ Trước</Text>
        </Pressable>
        <Text accessibilityLiveRegion="polite" style={[styles.caption, { color: colors.textSecondary }]}>
          Ảnh {index + 1}/{images.length}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Ảnh tiếp theo" disabled={index === images.length - 1}
          accessibilityState={{ disabled: index === images.length - 1 }} onPress={() => select(index + 1)} style={styles.button}>
          <Text style={[styles.label, { color: index === images.length - 1 ? colors.textSecondary : colors.primary }]}>Sau ›</Text>
        </Pressable>
      </View>}
    </View>
  );
}
const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  caption: { ...typography.bodySmall, textAlign: 'center' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  button: { minHeight: layout.minimumTouchTarget, minWidth: layout.minimumTouchTarget, justifyContent: 'center', paddingHorizontal: spacing.md },
  label: { ...typography.label },
});
