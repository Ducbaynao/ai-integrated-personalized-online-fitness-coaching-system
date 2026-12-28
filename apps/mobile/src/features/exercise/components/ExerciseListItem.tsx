import { ChangeCue } from '@/design-system/ChangeCue';
import { Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';
import { ExerciseDetailScreen } from '../ExerciseDetailScreen';
import { ExerciseImage } from './ExerciseImage';
import { Modal, StyleSheet } from 'react-native';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { typography } from '@/design-system/tokens/typography';
import { ExerciseCatalogItem } from '@/types/exercise';

interface ExerciseListItemProps {
  exercise: ExerciseCatalogItem;
  isDark?: boolean;
  onPress?: () => void;
  order?:number;
  mode?: 'browse' | 'single-select' | 'multi-select';
  selected?: boolean;
  disabled?: boolean;
}

export function ExerciseListItem({
  exercise, order,
  isDark = false,
  onPress,
  mode = 'browse',
  selected = false,
  disabled = false,
}: ExerciseListItemProps) {
  const [detail,setDetail]=React.useState(false);
  const colors = getSemanticColors(isDark);
  const muscles = exercise.primaryMuscles.map((item) => item.name).join(', ');
  const equipment = exercise.equipment.map((item) => item.name).join(', ');
  const isSelectionMode = mode !== 'browse';
  const selectionCopy = disabled ? 'Bài tập này đã được thêm.' : selected ? 'Đã chọn.' : '';

  return (
    <Pressable
      testID={`exercise-row-${exercise.id}`}
      accessibilityRole={mode === 'multi-select' ? 'checkbox' : isSelectionMode ? 'radio' : 'button'}
      accessibilityLabel={`${exercise.name}. Nhóm cơ chính: ${muscles || 'chưa xác định'}. Thiết bị: ${equipment || 'không yêu cầu'}. ${exercise.mediaAvailable ? 'Có nội dung hướng dẫn.' : 'Chưa có nội dung hướng dẫn.'} ${selectionCopy}`.trim()}
      accessibilityHint={isSelectionMode ? 'Chọn bài tập này' : 'Mở chi tiết bài tập'}
      aria-checked={isSelectionMode ? selected : undefined}
      accessibilityState={isSelectionMode ? { checked: selected, disabled } : undefined}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.card,
        {
          backgroundColor: selected ? colors.brandSoft : colors.surface,
          borderColor: selected ? colors.primary : colors.border,
          opacity: disabled ? 0.6 : 1,
        },
      ]}>
      <Pressable accessibilityRole="button" style={{minHeight:44,minWidth:44}}
        onPress={event=>{if(isSelectionMode){event.stopPropagation();setDetail(true);}else{event.stopPropagation();onPress?.();}}}
        testID={`exercise-media-${exercise.id}`} accessibilityLabel={exercise.mediaAvailable ? 'Bài tập có nội dung hướng dẫn' : 'Bài tập chưa có nội dung hướng dẫn'}>
        <ExerciseImage exerciseId={exercise.id} name={exercise.name} available={exercise.mediaAvailable} compact isDark={isDark} />
      </Pressable>
      {detail && <Modal visible onRequestClose={()=>setDetail(false)}>
        <ExerciseDetailScreen exerciseId={exercise.id} closeDetail={()=>setDetail(false)}/>
      </Modal>}
      <View style={styles.content}>
        <Text numberOfLines={2} style={[styles.title, { color: colors.textPrimary }]}>{exercise.name}</Text>
        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={2}>
          {muscles || 'Chưa xác định nhóm cơ'}
        </Text>
        <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={2}>
          {equipment || 'Không yêu cầu thiết bị'}
        </Text>
        <View style={styles.badges}>
          {isSelectionMode && selected && !disabled && (
            <ChangeCue value={selected} enter kind="select"><Text style={[styles.badge, { backgroundColor: colors.primary, color: colors.textOnPrimary }]}>{order?order+' · ':''}Đã chọn</Text></ChangeCue>
          )}
          {isSelectionMode && disabled && (
            <Text style={[styles.badge, { backgroundColor: colors.surfaceSubtle, color: colors.textSecondary }]}>Đã được thêm</Text>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: layout.minimumTouchTarget,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    flexDirection: 'row',
    gap: spacing.md,
  },
  content: { flex: 1, justifyContent: 'center' },
  title: { ...typography.h3, marginBottom: spacing.xs },
  meta: { ...typography.bodySmall, marginBottom: spacing.xxs },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs },
  badge: { ...typography.caption, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs },
});
