import { ChangeCue } from '@/design-system/ChangeCue';
import { Pressable, Text, View } from '@/design-system/surfaces';
import {plannerColors as c} from './plannerColors';
import React from 'react';
import { StyleSheet } from 'react-native';
import { AppIcon } from '@/design-system/components/AppIcon';
import { endClock } from '../plannerSessions';
import { templateExerciseStats, compareTimelineEntries, type PlannerExercise, type WorkoutSession, formatTemplateExerciseMeta, readOnlyTimeline, displayPlannerMeal, type TemplateTimelineEntry, type PlannerDayDraft, formatPlannedKcal } from '../plannerDraft';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { spacing } from '@/design-system/tokens/spacing';
import { hasPlannerContent } from '../monthlyPlanner';
import { DashboardPhase, MealPlanMealContent, TimelineRow } from '@/features/chatbot/MealPlanDayTimeline';

export function PlannerDaySummary({
  day,
  restTestID,
  compact = false,
  library = false,
}: {
  day: PlannerDayDraft;
  restTestID?: string;
  compact?: boolean;
  library?: boolean;
}) {
  if (!hasPlannerContent(day)) {
    return (
      <Text testID={restTestID} style={styles.note}>
        Ngày nghỉ · Chưa có kế hoạch
      </Text>
    );
  }
  const timeline = readOnlyTimeline(day);
  // A saved session can have different per-exercise clocks. Place it once at its actual start.
  const entries = library ? timeline.map(item => item.kind === 'exercise' && item.session
    ? { ...item, time: item.session.start || item.time } : item).sort(compareTimelineEntries) : timeline;
  return <View style={compact?styles.compact:styles.form}>
    {day.title && day.title.length <= 64 ? <Text numberOfLines={2} style={compact?styles.heading:styles.title}>{day.title}</Text> : null}
    <View testID={day.meals.length ? 'wf-meal-day-timeline' : 'planner-day-timeline'}>
      {entries.map((item, index) => {
        const last = index === entries.length - 1;
        if (library && item.kind === 'exercise') {
          return <LibraryWorkoutRow key={'exercise-' + item.itemId} last={last}
            testID={item.session ? 'planner-session-' + item.session.id : 'planner-exercise-' + item.itemId}
            time={item.time} session={item.session} exercises={item.exercises ?? [item.exercise]} />;
        }
        return <PlannerEvent compact={compact} key={item.kind + item.itemId} day={day} item={item} last={last} />;
      })}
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

export function LibraryWorkoutRow({ time, session, exercises, heading, last, testID }: {
  time: string; session?: WorkoutSession; exercises: PlannerExercise[]; heading?: string; last: boolean; testID: string;
}) {
  const grouped = !!session || !!heading;
  return <TimelineRow hideTag workout time={time} endTime={session ? endClock(session) : undefined} last={last} testID={testID}>
    <View style={styles.workoutHead}>
      <AppIcon name="workout" size={16} color={c.violet} />
      <Text style={styles.workoutLabel}>{heading ?? (session ? 'Buổi tập' : 'Bài tập')}</Text>
    </View>
    {grouped && <Text style={styles.quantity}>
      {[session && session.durationMinutes + ' phút', exercises.length + ' bài'].filter(Boolean).join(' · ')}
    </Text>}
    {exercises.map((exercise, index) => {
      const stats = templateExerciseStats(exercise);
      const custom = (exercise.source ?? (exercise.id ? 'CATALOG' : 'CUSTOM')) === 'CUSTOM';
      return <View key={exercise.itemId ?? index} style={[styles.workoutItem, grouped && styles.grouped]}>
        {grouped && <View style={styles.number}><Text style={styles.numberLabel}>{index + 1}</Text></View>}
        <View style={styles.exerciseBody}>
          <Text style={styles.exerciseName}>{[exercise.name, exercise.variantLabel].filter(Boolean).join(' · ')}</Text>
          {custom && !grouped && <Text style={styles.detail}>Bài ngoài thư viện</Text>}
          {stats.length > 0 && <View style={styles.stats}>
            {stats.map((part, i) => <Text key={i} style={styles.stat}>{part}</Text>)}
          </View>}
          {!!exercise.notes && <ExerciseNotes notes={exercise.notes} />}
        </View>
      </View>;
    })}
  </TimelineRow>;
}

export function PlannerEvent({ day, item, last, compact }: { compact?: boolean; day: PlannerDayDraft; item: TemplateTimelineEntry; last: boolean }) {
  const phase = React.useContext(DashboardPhase);
  if (item.kind === 'exercise') {
    if (item.session && item.exercises) {
      const content = <View style={{ gap: 6 }}>
        <Text style={styles.title}>Buổi tập · {phase ? '' : item.time + ' · '}{item.session.durationMinutes} phút</Text>
        {item.exercises.map((row, index) => <ChangeCue key={row.itemId ?? index} value={JSON.stringify(row)}>
          <Text style={styles.title}>{row.name} {row.variantLabel}</Text>
          <Text style={styles.note}>{formatTemplateExerciseMeta(row)}</Text>
          {!!row.notes && <ExerciseNotes notes={row.notes} />}
        </ChangeCue>)}
      </View>;
      return phase ? <TimelineRow hideTag workout time={item.session.start || item.time} last={last}
        testID={`planner-session-${item.session.id}`}>{content}</TimelineRow> : content;
    }
    const exercise = item.exercise;
    const custom = (exercise.source ?? (exercise.id ? 'CATALOG' : 'CUSTOM')) === 'CUSTOM';
    const header = exercise.name + (exercise.variantLabel ? ` (${exercise.variantLabel})` : '') + (custom ? ' · Bài ngoài thư viện' : '');
    if (compact) return <View style={styles.row} testID={'planner-exercise-'+item.itemId}>
      <Text style={styles.time}>{item.time || '—'}</Text>
      <View style={{flex:1}}>
        <ChangeCue value={JSON.stringify(exercise)}><Text style={styles.heading}>{header}</Text></ChangeCue>
        <Text style={styles.detail}>{formatTemplateExerciseMeta(exercise)}</Text>
        {exercise.notes ? <ExerciseNotes notes={exercise.notes}/> : null}
      </View>
    </View>;
    return <TimelineRow hideTag workout time={item.time} last={last} testID={`planner-exercise-${item.itemId}`}>
      <ChangeCue value={JSON.stringify(exercise)}><Text style={styles.title}>{header}</Text></ChangeCue>
      <Text style={styles.note}>{formatTemplateExerciseMeta(exercise)}</Text>
      {exercise.notes ? <ExerciseNotes notes={exercise.notes} /> : null}
    </TimelineRow>;
  }
  const rich = displayPlannerMeal(day, item.itemId);
  return <TimelineRow time={item.time} suggested={!item.meal.time && !!item.time} last={last}
    testID={`wf-meal-timeline-row-${day.meals.indexOf(item.meal)}`}>
    {rich ? <MealPlanMealContent meal={rich} findings={day.nutritionDay?.findings} /> : <>
      <Text style={styles.title}>{item.meal.name}</Text>
      {item.meal.items?.length ? item.meal.items.map(i=><ChangeCue key={i.id} value={JSON.stringify(i)}><Text style={styles.note}>{i.name} · {i.quantity} {i.unit}</Text></ChangeCue>) :
        <ChangeCue value={item.meal.food ?? ""}><Text style={styles.note}>{item.meal.food || 'Chưa có món ăn'}</Text></ChangeCue>}
      {item.meal.kcal ? <Text style={styles.note}>{formatPlannedKcal(item.meal.kcal)} kcal dự kiến</Text> : null}
    </>}
  </TimelineRow>;
}
const styles = StyleSheet.create({
  workoutHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  workoutLabel: { ...typography.label, color: c.violet, flexShrink: 1 },
  quantity: { ...typography.caption, color: c.dim },
  workoutItem: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  grouped: { borderTopWidth: 1, borderColor: palette.aiSurface, paddingTop: spacing.sm, marginTop: spacing.xs },
  number: { width: 22, height: 22, borderRadius: 7, backgroundColor: palette.aiSurface, alignItems: 'center', justifyContent: 'center' },
  numberLabel: { ...typography.caption, color: c.violet, fontWeight: '700' },
  exerciseBody: { flex: 1, minWidth: 0, gap: spacing.xs },
  exerciseName: { ...typography.body, fontWeight: '600', color: c.ink },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  stat: { ...typography.caption, fontSize: 13, lineHeight: 18, color: c.ink, flexShrink: 1,
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: palette.surface },
  compact: { gap: spacing.xs },
  row: { flexDirection:'row', alignItems:'center', gap:8, minHeight:56, paddingVertical:5, borderBottomWidth:1, borderColor:c.line },
  time: { ...typography.caption, width:44, color:c.violet, fontVariant:['tabular-nums'] },
  heading: { ...typography.label, fontWeight:'700', color:c.ink },
  detail: { ...typography.caption, color:c.dim },
  form: { gap: spacing.md, padding: spacing.sm }, title: { ...typography.h3, color: palette.textPrimary },
  note: { ...typography.bodySmall, color: palette.textSecondary },
});
