import { estimatedKcal } from './estimatedEnergy';
import { ChangeCue } from '@/design-system/ChangeCue';
import { Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { spacing } from '@/design-system/tokens/spacing';
import { compareTimelineEntries } from '../daily-diary/plannerDraft';
import { typography } from '@/design-system/tokens/typography';
import type { NutritionMealPlanFinding, NutritionMealPlanItem, NutritionMealPlanMeal } from '@/types/aiAgent';

type TimelineMeal = Omit<NutritionMealPlanMeal, 'items' | 'totals'> & {
  time?: string;
  totals: { energyKcal?: number | null } | null;
  items: (Omit<NutritionMealPlanItem, 'quantity'> & { quantity: number | null })[];
};

const slots: Record<string, { label: string }> = {
  BREAKFAST: { label: 'Bữa sáng' },
  LUNCH: { label: 'Bữa trưa' },
  SNACK: { label: 'Bữa phụ' },
  DINNER: { label: 'Bữa tối' },
};

export const DashboardPhase = React.createContext<'past' | 'future' | 'unknown' | 'now' | null>(null);

export function TimelineRow({ minimal, time, endTime, hideTag, workout = false, suggested, last, children, testID }: {
  minimal?: boolean; time: string; endTime?: string; hideTag?: boolean; workout?: boolean; suggested?: boolean; last: boolean; children: React.ReactNode; testID?: string;
}) {
  const phase = React.useContext(DashboardPhase);
  const { fontScale } = useWindowDimensions();
  if (minimal) return <View testID={testID} style={styles.compactRow}>
    <View style={{width:Math.min(84,Math.max(42,42*fontScale)),paddingTop:12}}>
      <Text style={{...typography.caption,color:palette.textSecondary}}>{time || '—'}</Text>
      {suggested && <Text style={styles.timeHint}>Gợi ý</Text>}
    </View>
    <View style={[styles.axis,{paddingTop:17}]}>
      {!last && <View style={[styles.axisLine,{top:20,bottom:-20,width:1,backgroundColor:palette.borderStrong}]}/>}
      <View style={{width:7,height:7,borderRadius:4,backgroundColor:palette.primary}}/>
    </View>
    <View style={{flex:1,marginLeft:4,borderBottomWidth:last?0:StyleSheet.hairlineWidth,borderColor:palette.border}}>{children}</View>
  </View>;
  if (phase) return <View testID={testID} style={styles.compactRow}>
    <Text style={[styles.time, { width: Math.min(82, 44 * fontScale), marginTop: 7 }, phase === 'now' && styles.trainingText]}>{time || 'Chưa đặt giờ'}</Text>
    <View style={styles.axis}>
      {!last && <View style={[styles.axisLine, phase !== 'past' && styles.upcomingLine]} />}
      <View style={[styles.point, phase === 'past' && styles.filled, phase === 'now' && styles.halo]} />
    </View>
    <View style={phase === 'now' ? styles.marker : [styles.compact, workout && styles.workout, phase === 'past' && styles.muted]}>
      {children}
    </View>
  </View>;
  return <View testID={testID} style={styles.row}>
    <View style={styles.rail}>
      <Text style={styles.time}>{time || 'Chưa chọn giờ'}</Text>
      {endTime && <Text style={styles.timeHint}>{'đến ' + endTime}</Text>}
      {suggested ? <Text style={styles.timeHint}>Gợi ý</Text> : null}
    </View>
    <View style={styles.track}>
      {!last ? <View style={styles.line} /> : null}
      <View style={styles.dot} />
    </View>
    <View style={[styles.card, workout && styles.workout, last && styles.lastCard]}>
      {!hideTag && <View style={styles.tag}>
        <AppIcon name={workout ? 'workout' : 'nutrition'} size={15} color={workout ? colors.brand[600] : colors.dashboard.energyText} />
        <Text style={[styles.tagText, workout && styles.trainingText]}>{workout ? 'Tập luyện' : 'Bữa ăn'}</Text>
      </View>}
      {children}
    </View>
  </View>;
}

export function MealPlanDayTimeline({ day }: { day?: { explicitOneOffSkip?: boolean; meals: TimelineMeal[]; findings?: NutritionMealPlanFinding[] } }) {
  if (day?.explicitOneOffSkip && !day.meals?.length) return <Text style={styles.meta}>Không lên thực đơn theo yêu cầu</Text>;
  if (!day?.meals?.length) return <Text style={styles.meta}>Chưa có thực đơn cho ngày này.</Text>;
  const rows = day.meals.map((meal, order) => {
    const value = meal.time || meal.suggestedTime || '';
    return { meal, order, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : '' };
  }).sort(compareTimelineEntries);
  return <View testID="wf-meal-day-timeline" style={styles.timeline}>
    {rows.map(({ meal, order, time }, position) => (
      <TimelineRow key={meal.mealId || order} testID={`wf-meal-timeline-row-${order}`} time={time}
        suggested={!meal.time && !!time} last={position === rows.length - 1}>
        <MealPlanMealContent meal={meal} findings={day.findings} />
      </TimelineRow>
    ))}
  </View>;
}

/** Shared read-only meal content for library preview and the current calendar. */
export function MealPlanMealContent({ minimal, meal, findings = [], showTitle = true }: {
  minimal?: boolean; meal: TimelineMeal; findings?: NutritionMealPlanFinding[]; showTitle?: boolean;
}) {
  const compact = React.useContext(DashboardPhase);
  const [expanded, setExpanded] = React.useState(false);
  const estimate = estimatedKcal([meal]);
  const kcal = meal.totalsComplete ? meal.totals?.energyKcal : null;
  const foods = meal.items.map(item => {
    const unit = ({ GRAM: 'g', MILLILITRE: 'ml', SERVING: item.portionLabel || 'khẩu phần' } as Record<string, string>)[item.basis] ?? item.basis;
    const kcal = item.computedNutrients?.energyKcal;
    const portion = item.quantity == null ? '' : `${item.quantity} ${unit}`;
    const facts = [portion, kcal != null ? `${kcal} kcal` : ''].filter(Boolean).join(' · ');
    return (item.catalogFoodName || item.foodName || item.foodNameQuery || 'Món ăn') + (facts ? ` (${facts})` : '');
  }).join(', ');
  const mealWarnings = findings.filter(f => !f.itemId && f.mealSlot === meal.mealSlot && /ALLERG|RESTRICTION/.test(`${f.category} ${f.reasonCode}`)).map(f => f.message);
  return <>
    {minimal ? <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(!expanded)}
      style={{minHeight:52,paddingVertical:10,flexDirection:'row',gap:5,alignItems:'center'}}>
      <View style={{flex:1,gap:3}}>
        <Text style={styles.title}>{meal.title || slots[meal.mealSlot]?.label || 'Bữa ăn'}</Text>
        <Text style={styles.meta} numberOfLines={expanded?undefined:2}>{expanded ? foods : meal.items.map(item=>item.catalogFoodName||item.foodName||item.foodNameQuery||'Món ăn').join(' · ')}</Text>
        {expanded && kcal!=null && <Text style={styles.meta}>{kcal} kcal dự kiến</Text>}
      </View>
      <AppIcon name={expanded?'up':'down'} size={15} color={palette.textSecondary}/>
    </Pressable> : <>
    {showTitle ? <Text style={styles.title}>{meal.title || slots[meal.mealSlot]?.label || 'Bữa ăn'}</Text> : null}
    <ChangeCue kind="fade" value={foods}>{compact && (meal.items.length > 1 || foods.length > 42) ?
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={{ minHeight: 44 }}>
        <Text numberOfLines={expanded ? undefined : 2} style={styles.meta}>{foods}</Text>
        <Text style={styles.trainingText}>{kcal != null ? `${kcal} kcal · ` : ''}{expanded ? 'Thu gọn' : 'Xem thêm'}</Text>
      </Pressable> : <Text style={styles.meta}>{foods}{kcal != null ? ` · ${kcal} kcal dự kiến` : ''}</Text>}
    </ChangeCue></> }
    {estimate != null && <Text style={styles.meta}>AI ước tính khoảng {estimate} kcal cho bữa này</Text>}
    {[...new Set(mealWarnings)].map(message => <Text key={message} accessibilityRole="alert" style={styles.meta}>{message}</Text>)}
    {meal.items.map(item => {
      const specific = findings.filter(f => f.itemId === item.itemId && /ALLERG|RESTRICTION/.test(`${f.category} ${f.reasonCode}`)).map(f => f.message);
      const warnings = [item.allergenEvidence, item.restrictionEvidence, ...specific].filter((v): v is string => Boolean(v));
      return warnings.length ? <Text key={item.itemId || item.foodNameQuery} accessibilityRole="alert" style={styles.meta}>
        {`${item.catalogFoodName || item.foodName || item.foodNameQuery}: ${[...new Set(warnings)].join(' · ')}`}
      </Text> : null;
    })}
  </>;
}

const styles = StyleSheet.create({
  compactRow: { flexDirection: 'row', gap: 4 },
  axis: { width: 14, alignItems: 'center', paddingTop: 11 },
  axisLine: { position: 'absolute', top: 15, bottom: -15, width: 2, backgroundColor: colors.brand[600] },
  upcomingLine: { backgroundColor: colors.brand[100] },
  point: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: colors.brand[600], backgroundColor: colors.neutral[0] },
  filled: { backgroundColor: colors.brand[600] },
  halo: { width: 14, height: 14, borderRadius: 7, marginTop: -2, backgroundColor: colors.brand[600], borderColor: colors.brand[100], borderWidth: 3 },
  marker: { flex: 1, minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 6 },
  compact: { flex: 1, minWidth: 0, paddingVertical: 5, paddingHorizontal: 9, marginBottom: 6, backgroundColor: colors.dashboard.energySoft, borderRadius: 10 },
  muted: { backgroundColor: colors.neutral[100] },
  timeline: { paddingTop: spacing.xs },
  timeHint: { ...typography.caption, color: palette.textSecondary, marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
  rail: { width: 64, alignItems: 'center', paddingTop: spacing.xs },
  time: { ...typography.caption, fontWeight: '600', color: colors.neutral[900], marginBottom: spacing.xs },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand[600], borderWidth: 2, borderColor: colors.neutral[0] },
  track: { width: 10, paddingTop: 10 },
  line: { position: 'absolute', width: 2, top: 15, bottom: -15, left: 4, backgroundColor: colors.brand[300] },
  workout: { backgroundColor: colors.brand[50], borderColor: colors.dashboard.timelineBorder },
  trainingText: { color: colors.brand[700] },
  card: { flex: 1, minWidth: 0, padding: spacing.md, gap: spacing.xs, borderRadius: 15,
    borderWidth: 1, borderColor: colors.dashboard.energyBorder, backgroundColor: colors.dashboard.energySoft, marginBottom: spacing.md },
  lastCard: { marginBottom: 0 },
  tag: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  tagText: { ...typography.caption, color: colors.dashboard.energyText },
  title: { ...typography.label, fontSize: 15, color: palette.textPrimary },
  meta: { ...typography.bodySmall, color: palette.textSecondary },
});
