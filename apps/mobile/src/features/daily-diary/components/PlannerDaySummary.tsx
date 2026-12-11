import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatTemplateExerciseMeta, type PlannerDayDraft } from '../plannerDraft';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { hasPlannerContent } from '../monthlyPlanner';
import { MealPlanDayTimeline } from '@/features/chatbot/MealPlanDayTimeline';

export function PlannerDaySummary({
  day,
  restTestID,
}: {
  day: PlannerDayDraft;
  restTestID?: string;
}) {
  if (!hasPlannerContent(day)) {
    return (
      <Text testID={restTestID} style={styles.note}>
        Ngày nghỉ · Chưa có kế hoạch
      </Text>
    );
  }
  return (
    <View style={styles.form}>
      {day.title ? <Text style={styles.title}>{day.title}</Text> : null}
      {day.workoutTime ? <Text style={styles.note}>{`Giờ tập · ${day.workoutTime}`}</Text> : null}
      {day.exercises.map((exercise, index) => {
        const isCustom = (exercise.source ?? (exercise.id ? 'CATALOG' : 'CUSTOM')) === 'CUSTOM';
        const header = `${exercise.name}${
          exercise.variantLabel ? ` (${exercise.variantLabel})` : ''
        }${isCustom ? ' · Bài ngoài thư viện' : ''}${exercise.time ? ` · ${exercise.time}` : ''}`;
        return (
          <View key={exercise.itemId || `${exercise.source ?? 'CATALOG'}-${exercise.id || 'custom'}-${index}`} style={styles.card}>
            <Text style={styles.title}>{header}</Text>
            <Text style={styles.note}>{formatTemplateExerciseMeta(exercise)}</Text>
            {exercise.notes ? <Text style={styles.note}>{exercise.notes}</Text> : null}
          </View>
        );
      })}
      {day.nutritionDay ? <MealPlanDayTimeline day={day.nutritionDay} /> : day.meals.some(meal => meal.food || meal.time || meal.kcal) ? (
        <MealPlanDayTimeline day={{ meals: day.meals.filter(meal => meal.food || meal.time || meal.kcal).map(meal => ({
          mealSlot: '', title: meal.name, time: meal.time || undefined,
          totalsComplete: meal.kcal !== '' && Number.isFinite(Number(meal.kcal)),
          totals: meal.kcal !== '' && Number.isFinite(Number(meal.kcal)) ? { energyKcal: Number(meal.kcal) } : null,
          items: [{ itemId: meal.itemId || '', foodNameQuery: meal.food || 'Chưa có món ăn', quantity: null, basis: '' }],
        })) }} />
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  form: { gap: spacing.md, padding: spacing.sm }, title: { ...typography.h3, color: palette.textPrimary },
  card: { padding: spacing.md, gap: spacing.sm, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.brandSoft },
  note: { ...typography.bodySmall, color: palette.textSecondary },
});
