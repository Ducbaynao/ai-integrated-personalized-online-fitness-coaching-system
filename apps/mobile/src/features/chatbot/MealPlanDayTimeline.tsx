import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { typography } from '@/design-system/tokens/typography';
import type { NutritionMealPlanItem, NutritionMealPlanMeal } from '@/types/aiAgent';

type TimelineMeal = Omit<NutritionMealPlanMeal, 'items' | 'totals'> & {
  time?: string;
  totals: { energyKcal?: number | null } | null;
  items: (Omit<NutritionMealPlanItem, 'quantity'> & { quantity: number | null })[];
};

const slots: Record<string, { label: string; suggestedTime: string }> = {
  BREAKFAST: { label: 'Bữa sáng', suggestedTime: '07:00' },
  LUNCH: { label: 'Bữa trưa', suggestedTime: '12:00' },
  SNACK: { label: 'Bữa phụ', suggestedTime: '15:30' },
  DINNER: { label: 'Bữa tối', suggestedTime: '19:30' },
};

/** Read-only equivalent of PlannerDayEditor's meal timeline. Never writes schedule times or intake. */
export function MealPlanDayTimeline({ day }: { day?: { meals: TimelineMeal[] } }) {
  if (!day?.meals?.length) return <Text style={styles.meta}>Chưa có thực đơn cho ngày này.</Text>;
  const rows = day.meals.map((meal, index) => {
    const storedTime = (meal as typeof meal & { time?: string }).time;
    const hasTime = typeof storedTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(storedTime);
    return { meal, index, suggested: !hasTime, time: hasTime ? storedTime : slots[meal.mealSlot]?.suggestedTime ?? '' };
  }).sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || a.index - b.index);
  return (
    <View testID="wf-meal-day-timeline" style={styles.timeline}>
      {rows.some(row => row.suggested) ? <Text style={styles.timeHint}>Giờ ăn gợi ý</Text> : null}
      {rows.map(({ meal, index, time }, position) => {
        const last = position === rows.length - 1;
        const kcal = meal.totalsComplete ? meal.totals?.energyKcal : null;
        const foods = meal.items.map(item => {
          const unit = ({ GRAM: 'g', MILLILITRE: 'ml', SERVING: item.portionLabel || 'khẩu phần' } as Record<string, string>)[item.basis] ?? item.basis;
          const kcal = item.computedNutrients?.energyKcal;
          const portion = item.quantity == null ? 'Chưa rõ khẩu phần' : `${item.quantity} ${unit}`;
          return `${item.catalogFoodName || item.foodName || item.foodNameQuery || 'Món ăn'} (${portion}${kcal != null ? ` · ${kcal} kcal` : ''})`;
        }).join(', ');
        return (
          <View key={`${meal.mealSlot}-${index}`} testID={`wf-meal-timeline-row-${index}`} style={styles.row}>
            <View style={styles.rail}>
              <Text style={styles.time}>{time || '—'}</Text>
              <View style={styles.dot} />
              {!last ? <View style={styles.line} /> : null}
            </View>
            <View style={[styles.card, last && styles.lastCard]}>
              <View style={styles.tag}>
                <AppIcon name="nutrition" size={14} color={colors.dashboard.energyText} />
                <Text style={styles.tagText}>Bữa ăn</Text>
              </View>
              <Text style={styles.title}>{meal.title || slots[meal.mealSlot]?.label || 'Bữa ăn'}</Text>
              <Text style={styles.meta}>{foods}{kcal != null ? ` · ${kcal} kcal dự kiến` : ''}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  timeline: { paddingTop: spacing.xs },
  timeHint: { ...typography.caption, color: palette.textSecondary, marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
  rail: { width: 64, alignItems: 'center', paddingTop: spacing.xs },
  time: { ...typography.caption, fontWeight: '600', color: colors.neutral[900], marginBottom: spacing.xs },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand[600], borderWidth: 2, borderColor: colors.neutral[0] },
  line: { flex: 1, width: 2, backgroundColor: colors.dashboard.timelineBorder, marginTop: spacing.xs },
  card: { flex: 1, minWidth: 0, padding: spacing.md, gap: spacing.xs, borderRadius: 15,
    borderWidth: 1, borderColor: colors.dashboard.energyBorder, backgroundColor: colors.neutral[0], marginBottom: spacing.md },
  lastCard: { marginBottom: 0 },
  tag: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    backgroundColor: colors.dashboard.energySoft, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radius.sm },
  tagText: { ...typography.caption, color: colors.dashboard.energyText },
  title: { ...typography.label, fontSize: 15, color: palette.textPrimary },
  meta: { ...typography.bodySmall, color: palette.textSecondary },
});
