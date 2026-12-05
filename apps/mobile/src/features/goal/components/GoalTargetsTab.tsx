import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { GoalTarget } from '@/types/goal';
import { metricLabel, unitTypeLabel, withUnit } from '@/localization/progressLabels';

interface GoalTargetsTabProps {
  targets: GoalTarget[];
  isDark: boolean;
}

export function GoalTargetsTab({ targets, isDark }: GoalTargetsTabProps) {
  const themeColors = getSemanticColors(isDark);

  if (targets.length === 0) {
    return (
      <View
        testID="empty-targets-card"
        style={[
          styles.emptyCard,
          {
            backgroundColor: themeColors.surface,
            borderColor: themeColors.border,
          },
        ]}>
        <Text style={[styles.emptyTitle, { color: themeColors.textPrimary }]}>
          Không có mục tiêu có thể đo lường được
        </Text>
        <Text style={[styles.emptySubtitle, { color: themeColors.textSecondary }]}>
          Mục tiêu này chưa có chỉ tiêu đo lường.
        </Text>
      </View>
    );
  }

  const unitContext = (target: GoalTarget) => ({ metricCode: target.metricCode, symbol: target.unitSymbol });

  const formatTargetValue = (target: GoalTarget): string => {
    if (target.targetValue !== null && target.targetValue !== undefined) {
      return withUnit(target.targetValue, target.unitCode, unitContext(target));
    }
    if (
      target.targetMinValue !== null &&
      target.targetMinValue !== undefined &&
      target.targetMaxValue !== null &&
      target.targetMaxValue !== undefined
    ) {
      return withUnit(`${target.targetMinValue} – ${target.targetMaxValue}`, target.unitCode, unitContext(target));
    }
    if (target.targetMinValue !== null && target.targetMinValue !== undefined) {
      return withUnit(`≥ ${target.targetMinValue}`, target.unitCode, unitContext(target));
    }
    if (target.targetMaxValue !== null && target.targetMaxValue !== undefined) {
      return withUnit(`≤ ${target.targetMaxValue}`, target.unitCode, unitContext(target));
    }
    return 'Chưa rõ';
  };

  const formatStartValue = (target: GoalTarget): string => {
    if (target.startValue !== null && target.startValue !== undefined) {
      return withUnit(target.startValue, target.unitCode, unitContext(target));
    }
    return 'Chưa ghi nhận';
  };

  return (
    <View style={styles.container}>
      {targets.map((target) => (
        <View
          key={target.id}
          testID={`target-card-${target.id}`}
          style={[
            styles.card,
            {
              backgroundColor: themeColors.surface,
              borderColor: themeColors.border,
            },
          ]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.metricName, { color: themeColors.textPrimary }]}>
              {metricLabel(target.metricCode, target.metricDisplayName)}
            </Text>
            {unitTypeLabel(target.unitCode, unitContext(target)) ? (
              <View
                testID={`target-unit-${target.id}`}
                style={[
                  styles.unitBadge,
                  { backgroundColor: themeColors.surfaceSubtle },
                ]}>
                <Text style={[styles.unitText, { color: themeColors.textSecondary }]}>
                  {unitTypeLabel(target.unitCode, unitContext(target))}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.grid}>
            <View style={styles.gridItem}>
              <Text style={[styles.metaLabel, { color: themeColors.textSecondary }]}>
                Thông tin ban đầu
              </Text>
              <Text style={[styles.metaValue, { color: themeColors.textPrimary }]}>
                {formatStartValue(target)}
              </Text>
            </View>

            <View style={styles.gridItem}>
              <Text style={[styles.metaLabel, { color: themeColors.textSecondary }]}>
                Chỉ tiêu mục tiêu
              </Text>
              <Text
                style={[
                  styles.metaValue,
                  { color: themeColors.primary, fontFamily: fontFamily.bold, fontWeight: '700' },
                ]}>
                {formatTargetValue(target)}
              </Text>
            </View>
          </View>

          {target.targetRepetitions !== null && target.targetRepetitions !== undefined && (
            <View style={styles.row}>
              <Text style={[styles.metaLabel, { color: themeColors.textSecondary }]}>
                Số lần lặp mục tiêu:
              </Text>
              <Text style={[styles.rowValue, { color: themeColors.textPrimary }]}>
                {target.targetRepetitions} lần
              </Text>
            </View>
          )}

          {target.targetDate && (
            <View style={styles.row}>
              <Text style={[styles.metaLabel, { color: themeColors.textSecondary }]}>
                Ngày mục tiêu:
              </Text>
              <Text style={[styles.rowValue, { color: themeColors.textPrimary }]}>
                {target.targetDate}
              </Text>
            </View>
          )}

          {target.notes && (
            <Text style={[styles.notes, { color: themeColors.textSecondary }]}>
              Lưu ý: {target.notes}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  card: {
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    gap: spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  metricName: {
    ...typography.h3,
    flex: 1,
  },
  unitBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.sm,
  },
  unitText: {
    ...typography.caption,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
  },
  grid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#E1E5EC',
  },
  gridItem: {
    flex: 1,
    gap: 2,
  },
  metaLabel: {
    ...typography.caption,
  },
  metaValue: {
    ...typography.body,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowValue: {
    ...typography.bodySmall,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
  },
  notes: {
    ...typography.bodySmall,
    fontFamily: fontFamily.regularItalic, fontWeight: '400', fontStyle: 'italic',
    marginTop: spacing.xxs,
  },
  emptyCard: {
    borderRadius: radius.lg,
    padding: spacing.xl,
    borderWidth: 1,
    alignItems: 'center',
    gap: spacing.xs,
  },
  emptyTitle: {
    ...typography.h3,
  },
  emptySubtitle: {
    ...typography.bodySmall,
    textAlign: 'center',
  },
});
