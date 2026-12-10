import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ExerciseDetail } from '@/types/exercise';
import { ExerciseImage } from './ExerciseImage';

export function ExerciseGallery({ detail }: { detail: ExerciseDetail }) {
  const [index, setIndex] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const viewport = useWindowDimensions();
  const imageWidth = Math.max(240, viewport.width - 32) * (zoomed ? 2 : 1);
  const images = detail.variations.flatMap(variation => [...variation.media]
    .filter(image => image.available && ['image/jpeg', 'image/png'].includes(image.contentType ?? ''))
    .sort((a, b) => a.sortOrder - b.sortOrder));
  const selected = images[Math.min(index, images.length - 1)];
  if (!selected) return <View testID="exercise-detail-media" accessible accessibilityLabel="Bài tập chưa có nội dung hướng dẫn"><Text>Chưa có nội dung hướng dẫn</Text></View>;
  const frame = (full = false) => <ExerciseImage key={selected.mediaId} exerciseId={detail.id} mediaId={selected.mediaId}
    label={`${detail.name}, ảnh ${index + 1} / ${images.length}`} large
    frameWidth={full ? imageWidth : undefined} frameHeight={full ? imageWidth : undefined} />;
  const controls = <View style={styles.controls}>
    <Pressable accessibilityRole="button" accessibilityLabel="Ảnh trước" disabled={index <= 0}
      onPress={() => setIndex(value => Math.max(0, value - 1))} style={styles.button}><Text style={styles.link}>‹ Trước</Text></Pressable>
    <Text>{index + 1} / {images.length}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Ảnh tiếp theo" disabled={index >= images.length - 1}
      onPress={() => setIndex(value => Math.min(images.length - 1, value + 1))} style={styles.button}><Text style={styles.link}>Tiếp ›</Text></Pressable>
  </View>;
  return <View testID="exercise-detail-media" style={styles.gallery}>
    <Pressable accessibilityRole="button" accessibilityLabel="Xem ảnh lớn" onPress={() => { setZoomed(false); setExpanded(true); }}>{!expanded && frame()}</Pressable>
    {controls}
    <Modal visible={expanded} onRequestClose={() => setExpanded(false)} animationType="slide">
      <SafeAreaView style={styles.modal}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng ảnh lớn" onPress={() => setExpanded(false)} style={styles.button}><Text style={styles.link}>Đóng</Text></Pressable>
        <Text accessibilityRole="header" style={styles.title}>{detail.name}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={zoomed ? 'Thu nhỏ ảnh' : 'Phóng to ảnh'}
          onPress={() => setZoomed(value => !value)} style={styles.button}><Text style={styles.link}>{zoomed ? 'Thu nhỏ' : 'Phóng to'}</Text></Pressable>
        <ScrollView horizontal contentContainerStyle={styles.zoom}>
          <ScrollView style={{ width: imageWidth }} contentContainerStyle={styles.zoom} maximumZoomScale={3} minimumZoomScale={1}>{expanded && frame(true)}</ScrollView>
        </ScrollView>
        {controls}
      </SafeAreaView>
    </Modal>
  </View>;
}
const styles = StyleSheet.create({
  gallery: { gap: 8, backgroundColor: '#FFFFFF', borderRadius: 16, padding: 8 },
  modal: { flex: 1, backgroundColor: '#FFFFFF', padding: 16 }, zoom: { flexGrow: 1, justifyContent: 'center' },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  button: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' },
  link: { color: '#7055DB', fontSize: 14 }, title: { color: '#25223A', fontSize: 18, fontWeight: '700' },
});
