import { Pressable, Text, TextInput, View } from '@/design-system/surfaces';
import { AppIcon } from '@/design-system/components/AppIcon';
import React from 'react';
import { StyleSheet } from 'react-native';
import { SemanticColorScheme } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { fontFamily, typography } from '@/design-system/tokens/typography';

interface ActiveFilterChip {
  key: string;
  label: string;
}

interface SearchAndFilterBarProps {
  inputRef?:React.Ref<React.ComponentRef<typeof TextInput>>;
  value: string;
  onChangeText: (value: string) => void;
  onOpenFilters: () => void;
  filtersExpanded: boolean;
  chips: ActiveFilterChip[];
  filterCount?: number;
  onRemoveChip: (key: string) => void;
  colors: SemanticColorScheme;
}

export function SearchAndFilterBar({
  value, inputRef,
  onChangeText,
  onOpenFilters,
  filtersExpanded,
  chips,
  filterCount = chips.length,
  onRemoveChip,
  colors,
}: SearchAndFilterBarProps) {
  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <TextInput ref={inputRef}
          testID="exercise-search-input"
          accessibilityLabel="Tìm kiếm bài tập"
          accessibilityHint="Nhập tên hoặc từ khóa bài tập"
          placeholder="Tìm bài tập hoặc nhóm cơ"
          placeholderTextColor={colors.textSecondary}
          value={value}
          onChangeText={onChangeText}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          style={[
            styles.input,
            { backgroundColor: colors.surface, borderColor: colors.border, color: colors.textPrimary },
          ]}
        />
        {value.length > 0 && (
          <Pressable
            testID="clear-exercise-search"
            accessibilityRole="button"
            accessibilityLabel="Xóa từ khóa tìm kiếm"
            accessibilityHint="Xóa nội dung trong ô tìm kiếm"
            onPress={() => onChangeText('')}
            style={[styles.clearButton, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <Text style={[styles.clearText, { color: colors.textPrimary }]}>×</Text>
          </Pressable>
        )}
        <Pressable
          testID="exercise-filter-button"
          accessibilityRole="button"
          accessibilityLabel="Lọc bài tập"
          accessibilityHint="Lọc theo nhóm cơ và thiết bị"
          accessibilityValue={{text:filterCount + ' điều kiện'}}
          accessibilityState={{ expanded: filtersExpanded }}
          onPress={onOpenFilters}
          style={({ pressed }) => [
            styles.filterButton,
            { backgroundColor: pressed ? colors.primaryPressed : colors.primary },
          ]}>
          <AppIcon name="filter" color={colors.textOnPrimary} />
          {filterCount > 0 && (
            <View style={[styles.countBadge, { backgroundColor: colors.surface }]}>
              <Text style={[styles.countText, { color: colors.primary }]}>{filterCount}</Text>
            </View>
          )}
        </Pressable>
      </View>

      {chips.length > 0 && (
        <View testID="active-filter-chips" style={styles.chips}>
          {chips.map((chip) => (
            <Pressable
              key={chip.key}
              testID={`remove-filter-${chip.key}`}
              accessibilityRole="button"
              accessibilityLabel={`Xóa bộ lọc ${chip.label}`}
              accessibilityHint="Loại bỏ lựa chọn này khỏi bộ lọc"
              onPress={() => onRemoveChip(chip.key)}
              style={[styles.chip, { backgroundColor: colors.brandSoft, borderColor: colors.primary }]}>
              <Text style={[styles.chipText, { color: colors.primary }]}>{chip.label} ×</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  input: {
    ...typography.body,
    flex: 1,
    minHeight: layout.minimumTouchTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  filterButton: {
    minHeight: layout.minimumTouchTarget,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  clearButton: {
    width: layout.minimumTouchTarget,
    minHeight: layout.minimumTouchTarget,
    borderWidth: 1,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearText: { ...typography.h3 },
  filterButtonText: { ...typography.label },
  countBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { ...typography.caption, fontFamily: fontFamily.bold, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: layout.minimumTouchTarget,
    borderWidth: 1,
    borderRadius: radius.full,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  chipText: { ...typography.caption, fontFamily: fontFamily.semiBold, fontWeight: '600' },
});
