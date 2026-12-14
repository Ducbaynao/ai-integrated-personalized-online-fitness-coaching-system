import { movementLabel, uniqueOptions } from '../filterLabels';
import { useExerciseCatalog } from '../exerciseQueries';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { KeyboardSafeOverlay } from '@/design-system/components/ModalSurface';
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import {
  EXERCISE_FILTER_MAX_VALUES_PER_DIMENSION,
  ExerciseCatalogFilters,
  ExerciseFilterMetadata,
} from '@/types/exercise';
import {
  EXERCISE_DIFFICULTY_LABELS,
  EXERCISE_FILTER_LIMIT_MESSAGE,
} from '../exerciseMessages';

type FilterArrayKey = Exclude<keyof ExerciseCatalogFilters, 'query'>;

interface ExerciseFilterModalProps {
  visible: boolean;
  search?: string;
  filters: ExerciseCatalogFilters;
  metadata?: ExerciseFilterMetadata;
  isLoading: boolean;
  isError: boolean;
  onRetryMetadata: () => void;
  onApply: (filters: ExerciseCatalogFilters) => void;
  onClose: () => void;
  isDark?: boolean;
}

function PreviewCount({draft, search}:{draft: ExerciseCatalogFilters; search:string}) {
  const filters = React.useMemo(() => ({...draft, query:search.trim() || undefined}), [draft,search]);
  const settled = useDebouncedValue(filters,350);
  const result = useExerciseCatalog(settled);
  const total = result.data?.pages[0]?.totalItems;
  return <>{settled !== filters || result.isError || result.isFetching || total == null ? 'Áp dụng bộ lọc' : total === 0 ? 'Không có bài phù hợp' : 'Xem ' + total + ' bài tập'}</>;
}

export function ExerciseFilterModal({
  visible,
  filters, search,
  metadata,
  isLoading,
  isError,
  onRetryMetadata,
  onApply,
  onClose,
  isDark = false,
}: ExerciseFilterModalProps) {
  const colors = getSemanticColors(isDark);
  const [allMuscles, showAllMuscles] = useState(false);
  const [advanced, expand] = useState(false);
  const [draft, setDraft] = useState<ExerciseCatalogFilters>(filters);

  const toggle = (key: FilterArrayKey, value: string) => {
    setDraft((previous) => {
      const current = (previous[key] ?? []) as readonly string[];
      if (current.includes(value)) {
        return { ...previous, [key]: current.filter((item) => item !== value) };
      }
      if (current.length >= EXERCISE_FILTER_MAX_VALUES_PER_DIMENSION) {
        return previous;
      }
      return { ...previous, [key]: [...current, value] };
    });
  };

  const renderSection = (
    title: string,
    key: FilterArrayKey,
    options: { code: string; name: string }[]
  ) => {
    if (!options.length) return null;
    const selectedValues = (draft[key] ?? []) as readonly string[];
    const choices = uniqueOptions(options);
    if (key === 'muscleGroupCodes') {
      const priority = ['Ngực', 'Lưng', 'Vai', 'Chân', 'Bụng', 'Tay'];
      choices.sort((a, b) => Number(priority.includes(b.name)) - Number(priority.includes(a.name)));
    }
    const compact = key === 'muscleGroupCodes' && choices.length > 6;
    const atLimit = selectedValues.length >= EXERCISE_FILTER_MAX_VALUES_PER_DIMENSION;

    return (
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{title}</Text>
        {atLimit && (
          <Text
            testID={`filter-limit-message-${key}`}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={[styles.limitMessage, { color: colors.warningText }]}>
            {EXERCISE_FILTER_LIMIT_MESSAGE}
          </Text>
        )}
        <View style={styles.options}>
          {choices.filter((item, index) => !compact || allMuscles || index < 6 || selectedValues.includes(item.code)).map((option) => {
            const selected = selectedValues.includes(option.code);
            const disabled = atLimit && !selected;
            return (
              <Pressable
                key={option.code}
                testID={`filter-option-${key}-${option.code}`}
                accessibilityRole="checkbox"
                accessibilityLabel={`${title}: ${option.name}`}
                aria-checked={selected}
                accessibilityState={{ checked: selected, disabled }}
                disabled={disabled}
                onPress={() => toggle(key, option.code)}
                style={[
                  styles.option,
                  {
                    backgroundColor: selected
                      ? colors.brandSoft
                      : disabled
                        ? colors.surfaceSubtle
                        : colors.surface,
                    borderColor: selected ? colors.primary : colors.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.optionText,
                    {
                      color: selected
                        ? colors.primary
                        : disabled
                          ? colors.textSecondary
                          : colors.textPrimary,
                    },
                  ]}>
                  {option.name}
                </Text>
              </Pressable>
            );
          })}
          {compact && <Pressable accessibilityRole="button" accessibilityState={{ expanded: allMuscles }}
            style={styles.closeButton} onPress={() => showAllMuscles(value => !value)}>
            <Text style={{ color: colors.primary }}>{allMuscles ? 'Thu gọn nhóm cơ' : 'Tất cả nhóm cơ'}</Text>
          </Pressable>}
        </View>
      </View>
    );
  };

  const hasOverLimit = (Object.keys(draft) as FilterArrayKey[]).some((key) => {
    const value = draft[key];
    return Array.isArray(value) && value.length > EXERCISE_FILTER_MAX_VALUES_PER_DIMENSION;
  });

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardSafeOverlay style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.canvas }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>Bộ lọc bài tập</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đóng bộ lọc"
              accessibilityHint="Đóng mà không áp dụng các thay đổi"
              onPress={onClose}
              style={styles.closeButton}>
              <Text style={[styles.closeText, { color: colors.textPrimary }]}>Đóng</Text>
            </Pressable>
          </View>

          {isLoading && <Text style={[styles.message, { color: colors.textSecondary }]}>Đang tải bộ lọc…</Text>}
          {isError && !metadata && (
            <View style={styles.messageBlock}>
              <Text style={[styles.message, { color: colors.dangerText }]}>Không thể tải lựa chọn bộ lọc.</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại bộ lọc" accessibilityHint="Tải lại các lựa chọn bộ lọc" onPress={onRetryMetadata}>
                <Text style={[styles.link, { color: colors.primary }]}>Thử lại</Text>
              </Pressable>
            </View>
          )}

          {metadata && (
            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={styles.scrollContent}>
              {renderSection('Nhóm cơ', 'muscleGroupCodes', metadata.muscleGroups)}
              {renderSection('Thiết bị', 'equipmentCodes', metadata.equipment)}
              {renderSection(
                'Độ khó',
                'difficulties',
                metadata.difficulties.map((code) => ({ code, name: EXERCISE_DIFFICULTY_LABELS[code] }))
              )}
              {metadata.categories.length + metadata.tags.length + metadata.movementPatterns.length > 0 ? <>
                <Pressable testID="advanced-filters" accessibilityRole="button" accessibilityState={{expanded:advanced}} onPress={() => expand(!advanced)} style={{minHeight:44,justifyContent:'center'}}>
                  <Text style={{color:colors.primary}}>Bộ lọc nâng cao {advanced ? '⌃' : '⌄'}</Text>
                </Pressable>
                {advanced ? <>
              {renderSection('Danh mục', 'categoryCodes', metadata.categories)}
              {renderSection('Nhãn', 'tagCodes', metadata.tags)}
              {renderSection(
                'Kiểu chuyển động',
                'movementPatterns',
                metadata.movementPatterns.map((value) => ({ code: value, name: movementLabel(value) }))
              )}
                </> : null}
              </> : null}
            </ScrollView>
          )}

          <View style={[styles.actions, { borderColor: colors.border }]}>
            <Pressable
              testID="clear-exercise-filters"
              accessibilityRole="button"
              accessibilityLabel="Xóa toàn bộ bộ lọc"
              accessibilityHint="Bỏ toàn bộ lựa chọn đang đánh dấu"
              onPress={() => setDraft({})}
              style={[styles.secondaryButton, { borderColor: colors.primary }]}>
              <Text style={[styles.buttonText, { color: colors.primary }]}>Xóa lọc</Text>
            </Pressable>
            <Pressable
              testID="apply-exercise-filters"
              accessibilityRole="button"
              accessibilityLabel="Áp dụng bộ lọc"
              accessibilityHint="Áp dụng các lựa chọn và đóng bộ lọc"
              accessibilityState={{ disabled: hasOverLimit }}
              disabled={hasOverLimit}
              onPress={() => {
                if (!hasOverLimit) onApply(draft);
              }}
              style={[
                styles.primaryButton,
                { backgroundColor: hasOverLimit ? colors.surfaceSubtle : colors.primary },
              ]}>
              <Text
                style={[
                  styles.buttonText,
                  { color: hasOverLimit ? colors.textSecondary : colors.textOnPrimary },
                ]}>
                {search === undefined ? 'Áp dụng' : <PreviewCount draft={draft} search={search} />}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardSafeOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: spacing.lg },
  title: { ...typography.h2 },
  closeButton: { minHeight: layout.minimumTouchTarget, justifyContent: 'center', paddingHorizontal: spacing.sm },
  closeText: { ...typography.label },
  scrollContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.lg },
  section: { gap: spacing.sm },
  sectionTitle: { ...typography.h3 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  option: { minHeight: layout.minimumTouchTarget, borderWidth: 1, borderRadius: radius.full, justifyContent: 'center', paddingHorizontal: spacing.md },
  optionText: { ...typography.bodySmall, fontFamily: fontFamily.semiBold, fontWeight: '600' },
  limitMessage: { ...typography.bodySmall },
  messageBlock: { padding: spacing.lg, alignItems: 'center', gap: spacing.sm },
  message: { ...typography.bodySmall, textAlign: 'center', padding: spacing.lg },
  link: { ...typography.label, textDecorationLine: 'underline' },
  actions: { flexDirection: 'row', borderTopWidth: 1, padding: spacing.lg, gap: spacing.md },
  secondaryButton: { flex: 1, minHeight: layout.minimumTouchTarget, borderWidth: 1, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  primaryButton: { flex: 1, minHeight: layout.minimumTouchTarget, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  buttonText: { ...typography.label },
});
