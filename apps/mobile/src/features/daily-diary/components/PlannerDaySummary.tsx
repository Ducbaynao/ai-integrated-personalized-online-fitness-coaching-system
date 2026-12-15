import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatTemplateExerciseMeta, readOnlyTimeline, richPlannerMeal, type TemplateTimelineEntry, type PlannerDayDraft, formatPlannedKcal } from '../plannerDraft';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { spacing } from '@/design-system/tokens/spacing';
import { hasPlannerContent } from '../monthlyPlanner';
import { MealPlanMealContent, TimelineRow } from '@/features/chatbot/MealPlanDayTimeline';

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
  const entries = readOnlyTimeline(day);
  return <View style={styles.form}>
    {day.title && day.title.length <= 64 ? <Text numberOfLines={2} style={styles.title}>{day.title}</Text> : null}
    <View testID={day.meals.length ? 'wf-meal-day-timeline' : 'planner-day-timeline'}>
      {entries.map((item, index) => <PlannerEvent key={item.kind + item.itemId} day={day} item={item} last={index === entries.length - 1} />)}
    </View>
  </View>;
}

function ExerciseNotes({ notes }: { notes: string }) {
  const [expanded, setExpanded] = React.useState(false);
  if (notes.length <= 100 && !notes.includes('\n')) return <Text style={styles.note}>{notes}</Text>;
  return <Pressable accessibilityRole="button" accessibilityState={{expanded}} style={{minHeight:44}} onPress={() => setExpanded(!expanded)}>
    <Text numberOfLines={expanded ? undefined : 3} style={styles.note}>{notes}</Text>
    <Text style={{color:palette.primary}}>{expanded ? 'Thu gọn' : 'Xem thêm'}</Text>
  </Pressable>;
}

export function PlannerEvent({ day, item, last }: { day: PlannerDayDraft; item: TemplateTimelineEntry; last: boolean }) {
  if (item.kind === 'exercise') {
    const exercise = item.exercise;
    const custom = (exercise.source ?? (exercise.id ? 'CATALOG' : 'CUSTOM')) === 'CUSTOM';
    const header = exercise.name + (exercise.variantLabel ? ` (${exercise.variantLabel})` : '') + (custom ? ' · Bài ngoài thư viện' : '');
    return <TimelineRow hideTag workout time={item.time} last={last} testID={`planner-exercise-${item.itemId}`}>
      <Text style={styles.title}>{header}</Text>
      <Text style={styles.note}>{formatTemplateExerciseMeta(exercise)}</Text>
      {exercise.notes ? <ExerciseNotes notes={exercise.notes} /> : null}
    </TimelineRow>;
  }
  const rich = richPlannerMeal(day, item.itemId);
  return <TimelineRow time={item.time} suggested={!item.meal.time && !!item.time} last={last}
    testID={`wf-meal-timeline-row-${day.meals.indexOf(item.meal)}`}>
    {rich ? <MealPlanMealContent meal={rich} findings={day.nutritionDay?.findings} /> : <>
      <Text style={styles.title}>{item.meal.name}</Text>
      <Text style={styles.note}>{item.meal.food || 'Chưa có món ăn'}</Text>
      {item.meal.kcal ? <Text style={styles.note}>{formatPlannedKcal(item.meal.kcal)} kcal dự kiến</Text> : null}
    </>}
  </TimelineRow>;
}
const styles = StyleSheet.create({
  form: { gap: spacing.md, padding: spacing.sm }, title: { ...typography.h3, color: palette.textPrimary },
  note: { ...typography.bodySmall, color: palette.textSecondary },
});
