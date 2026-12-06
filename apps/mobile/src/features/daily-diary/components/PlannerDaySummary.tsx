import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatTemplateExerciseMeta, type PlannerDayDraft } from '../plannerDraft';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { spacing } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { hasPlannerContent } from '../monthlyPlanner';

export function PlannerDaySummary({ day }: { day: PlannerDayDraft }) {
  if (!hasPlannerContent(day)) return <Text style={styles.note}>Ngày nghỉ · Chưa có kế hoạch</Text>;
  return <View style={styles.form}>
    {day.title ? <Text style={styles.title}>{day.title}</Text> : null}
    {day.workoutTime ? <Text style={styles.note}>Giờ tập · {day.workoutTime}</Text> : null}
    {day.exercises.map((exercise, index) => <View key={`${exercise.source ?? 'CATALOG'}-${exercise.id || 'custom'}-${index}`} style={styles.card}>
      <Text style={styles.title}>{exercise.name}{exercise.time ? ` · ${exercise.time}` : ''}</Text>
      <Text style={styles.note}>{formatTemplateExerciseMeta(exercise)}</Text>
    </View>)}
    {day.meals.filter(meal => meal.food || meal.time || meal.kcal).map((meal, index) => <View key={index} style={styles.card}>
      <Text style={styles.title}>{meal.name}{meal.time ? ` · ${meal.time}` : ''}</Text>
      <Text style={styles.note}>{meal.food || 'Chưa có món ăn'}{meal.kcal ? ` · ${meal.kcal} kcal dự kiến` : ''}</Text>
    </View>)}
  </View>;
}
const styles = StyleSheet.create({
  form: { gap: spacing.md, padding: spacing.sm }, title: { ...typography.h3, color: palette.textPrimary },
  card: { padding: spacing.md, gap: spacing.sm, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.brandSoft },
  note: { ...typography.bodySmall, color: palette.textSecondary },
});
