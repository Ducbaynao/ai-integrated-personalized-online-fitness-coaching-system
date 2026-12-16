import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, BackHandler, Modal, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import type { PlannerCalendarChange, PlannerMonth, PlannerDays } from '@/services/monthlyPlannerApi';
import { emptyTemplatePlannerDay } from '../plannerDraft';
import { hasPlannerContent } from '../monthlyPlanner';
import { ReadOnlyScheduleCalendar, type ScheduleDayDragAppearance } from './ReadOnlyScheduleCalendar';
import { TemplateDragController, type TemplateDragState, type MeasurableNode, TEMPLATE_GHOST_SIZE } from './templateCalendarDrag';
import { TemplateDayDeleteConfirmation } from './TemplateDayDeleteConfirmation';
import { GymStarSheet } from './GymStarSheet';

type PendingChange = { kind: 'swap' | 'delete' | 'copy'; source: number; target?: number; calendars: PlannerCalendarChange[] };

/** Calendar appearance stays in ReadOnlyScheduleCalendar; only its gestures are added here. */
export function PersonalPlannerCalendar({ calendar, month, disabled, onCommit, onDraggingChange }: {
  calendar: React.ComponentProps<typeof ReadOnlyScheduleCalendar>;
  month?: PlannerMonth;
  disabled: boolean;
  onCommit: (calendars: PlannerCalendarChange[]) => void;
  onDraggingChange: (dragging: boolean) => void;
}) {
  const root = useRef<React.ComponentRef<typeof View>>(null);
  const trash = useRef<React.ComponentRef<typeof View>>(null);
  const cells = useRef<Record<number, React.ComponentRef<typeof View> | null>>({});
  const source = useRef<{ month: PlannerMonth; day: number } | null>(null);
  const [controller] = useState(() => new TemplateDragController(31));
  const [drag, setDrag] = useState<TemplateDragState | null>(null);
  const [copying, setCopying] = useState(false);
  const [position] = useState(() => new Animated.ValueXY());
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [edge, setEdge] = useState(0);
  const edgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootBounds = useRef({ x: 0, width: 0 });
  const { height } = useWindowDimensions();
  const [trashAbove, setTrashAbove] = useState(true);
  const monthKey = `${calendar.year}-${String(calendar.monthIndex + 1).padStart(2, '0')}`;
  const isDragging = Boolean(drag);
  const { loading, error, onMonth } = calendar;
  const dateFor = (day: number) => `${monthKey}-${String(day).padStart(2, '0')}`;
  const hasLegacyWorkout = (day: number) => calendar.buckets[dateFor(day)]?.plannedOccurrences.some(row => row.status !== 'CANCELLED' && row.status !== 'RESCHEDULED');
  const stopEdge = () => { if (edgeTimer.current) clearTimeout(edgeTimer.current); edgeTimer.current = null; setEdge(0); };

  const lockedDay = (day:number) => Boolean(calendar.buckets[dateFor(day)]?.actualExecutions?.length);
  const canTarget = (day: number) => !disabled && !loading && !error && month?.month === monthKey && !lockedDay(day) && !hasLegacyWorkout(day) && dateFor(day) >= calendar.today &&
    (!calendar.buckets[dateFor(day)]?.hasPlanned || Boolean(month?.days[day] && hasPlannerContent(month.days[day])));

  const finish = (day: number, remove = false) => {
    const held = source.current;
    if (!held || !month || disabled || (!remove && !canTarget(day))) return false;
    if (month.month !== monthKey || loading || error) return false;
    if (held.month.month === month.month && (held.month.version !== month.version ||
      !month.days[held.day] || hasLegacyWorkout(held.day) || lockedDay(held.day))) return false;
    if (!remove && held.month.month === month.month && held.day === day) return false;
    const sourcePlan = held.month.days[held.day];
    if (!sourcePlan || !hasPlannerContent(sourcePlan)) return false;
    const fromPast = `${held.month.month}-${String(held.day).padStart(2, '0')}` < calendar.today;
    if (fromPast && remove) return false;
    const targetPlan = month.days[day];
    const swapping = !remove && Boolean(targetPlan && hasPlannerContent(targetPlan));
    if (fromPast) {
      const calendars = [{ month: month.month, expectedVersion: month.version,
        days: { ...month.days, [day]: JSON.parse(JSON.stringify(sourcePlan)) } }];
      if (swapping) setPending({ kind: 'copy', source: held.day, target: day, calendars });
      else onCommit(calendars);
      return true;
    }
    const fromDays: PlannerDays = { ...held.month.days, [held.day]: swapping ? targetPlan : emptyTemplatePlannerDay() };
    let calendars: PlannerCalendarChange[];
    if (remove || held.month.month === month.month) {
      if (!remove) fromDays[day] = sourcePlan;
      calendars = [{ month: held.month.month, expectedVersion: held.month.version, days: fromDays }];
    } else {
      calendars = [
        { month: held.month.month, expectedVersion: held.month.version, days: fromDays },
        { month: month.month, expectedVersion: month.version, days: { ...month.days, [day]: sourcePlan } },
      ];
    }
    if (remove || swapping) setPending({ kind: remove ? 'delete' : 'swap', source: held.day, target: day, calendars });
    else onCommit(calendars);
    return true;
  };

  useEffect(() => {
    controller.bind({
      getRootNode: () => root.current as MeasurableNode | null,
      getGridNode: () => null,
      getCellNode: day => cells.current[day] as MeasurableNode | null,
      getTrashNode: () => trash.current as MeasurableNode | null,
      onRootMeasured: (y, x, width) => {
        // Never cover a date. Use only the month header if there is no room above it.
        setTrashAbove(y >= 144);
        rootBounds.current = { x, width };
      },
      setGhostPosition: (x, y) => position.setValue({ x, y }),
      setDragState: next => {
        if (next && !source.current) {
          source.current = month ? { month: JSON.parse(JSON.stringify(month)), day: next.sourceDay } : null;
          setCopying(`${month?.month}-${String(next.sourceDay).padStart(2, '0')}` < calendar.today);
        }
        setDrag(next);
      },
      onDraggingChange: active => { if (!active) stopEdge(); onDraggingChange(active); },
      onMoveDay: (_sourceDay, targetDay) => finish(targetDay),
      onDeleteDay: day => { finish(day, true); },
      allowSameDayDrop: () => source.current?.month.month !== month?.month,
      canLiftDay: day => !disabled && !loading && !error && month?.month === monthKey && !lockedDay(day) && !hasLegacyWorkout(day) && Boolean(month?.days[day] && hasPlannerContent(month.days[day])),
      onPointerMove: (x, y) => {
        const bounds = rootBounds.current;
        const direction = y < 0 || y > height || x < bounds.x - 24 || x > bounds.x + bounds.width + 24 ? 0
          : x <= bounds.x + 16 ? -1 : x >= bounds.x + bounds.width - 16 ? 1 : 0;
        if (!direction) stopEdge();
        else setEdge(direction);
      },
      isFrozen: () => disabled || Boolean(pending),
    });
    // Callbacks use the original source snapshot even after edge navigation changes the visible month.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, month, disabled, pending, height, onDraggingChange, onCommit, calendar.today, calendar.buckets]);

  useEffect(() => {
    if (!drag) source.current = null;
  }, [drag]);
  useEffect(() => { controller.refreshLayout(); }, [controller, monthKey, calendar.loading]);
  useEffect(() => {
    if (!edge || !isDragging || loading || error) return;
    edgeTimer.current = setTimeout(() => { edgeTimer.current = null; onMonth(edge); }, 700);
    return () => { if (edgeTimer.current) clearTimeout(edgeTimer.current); edgeTimer.current = null; };
  }, [edge, isDragging, monthKey, loading, error, onMonth]);
  useEffect(() => {
    const state = AppState.addEventListener('change', next => { if (next !== 'active') controller.cancelDrag(); });
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!controller.shouldSuppressTap()) return false;
      controller.cancelDrag(); return true;
    });
    return () => { state.remove(); back.remove(); controller.unbind(); if (edgeTimer.current) clearTimeout(edgeTimer.current); };
  }, [controller]);

  // One stable native handler survives replacing all date cells during month navigation.
  const gesture = useMemo(() => controller.buildGesture(0, true, true), [controller]);
  const confirm = () => {
    if (!pending || disabled) return;
    setPending(null);
    if (!month || loading || error || month.month !== monthKey ||
        pending.calendars.some(change => change.month === month.month && change.expectedVersion !== month.version) ||
        (pending.kind !== 'delete' && (!pending.target || !canTarget(pending.target)))) return;
    onCommit(pending.calendars);
  };
  return <GestureDetector gesture={gesture}><View ref={root} collapsable={false} testID="personal-planner-drag-root">
    {drag ? <View pointerEvents="none" style={styles.shade} /> : null}
    <View style={drag ? styles.raised : undefined}>
      <ReadOnlyScheduleCalendar {...calendar} onSelect={day => { if (!controller.shouldSuppressTap()) calendar.onSelect(day); }} drag={{
        gesture: () => undefined,
        appearance: day => {
          if (!drag) return 'none';
          if (source.current?.month.month === monthKey && drag.sourceDay === day) return 'origin';
          if (dateFor(day) < calendar.today) return 'past-blocked';
          if (drag.targetDay === day) return canTarget(day) ? 'drop-valid' : 'drop-blocked';
          return 'none' as ScheduleDayDragAppearance;
        },
        cellRef: (day, node) => { cells.current[day] = node; },
        onCellLayout: (day, event) => controller.setCellLayout(day, event.nativeEvent.layout),
      }} />
    </View>
    {drag ? <>
      {!copying ? <View ref={trash} collapsable={false} testID="personal-planner-trash" onLayout={controller.measureTrash}
        accessibilityLabel="Thả vào đây để xác nhận xóa lịch" style={[styles.trash, trashAbove ? styles.trashAbove : styles.trashHeader, drag.overTrash && styles.trashActive]}>
        <AppIcon name="trash" size={24} color={drag.overTrash ? palette.surface : palette.dangerText} />
        <Text style={{ ...typography.label, color: drag.overTrash ? palette.surface : palette.dangerText }}>{drag.overTrash ? 'Thả tay để xác nhận xóa' : 'Kéo vào đây để xóa ngày'}</Text>
      </View> : null}
      <Animated.View pointerEvents="none" testID="personal-planner-ghost" style={[styles.ghost, { transform: [...position.getTranslateTransform(), { rotate: '-6deg' }, { scale: 1.08 }] }]}>
        <Text style={typography.label}>{drag.sourceDay}</Text>
        {copying ? <Text style={styles.copyLabel}>Sao chép</Text> : null}
        {edge ? <Text style={styles.edge}>{edge > 0 ? 'Giữ để sang tháng sau' : 'Giữ để về tháng trước'}</Text> : null}
      </Animated.View>
    </> : null}
    {pending?.kind === 'delete' ? <Modal visible transparent animationType="fade" onRequestClose={() => setPending(null)}>
      <TemplateDayDeleteConfirmation day={pending.source} onCancel={() => setPending(null)} onConfirm={confirm} />
    </Modal> : pending ? <GymStarSheet title={pending.kind === 'copy' ? 'Sao chép lịch' : 'Đổi lịch giữa hai ngày'} onClose={() => setPending(null)}>
      <Text style={typography.body}>{pending.kind === 'copy' ? `Ngày ${pending.target} đã có lịch. Thay lịch ngày này bằng bản sao của ngày ${pending.source}? Lịch quá khứ được giữ nguyên.` : `Đổi toàn bộ lịch giữa ngày ${pending.source} (${pending.calendars[0].month}) và ngày ${pending.target} (${pending.calendars.at(-1)?.month})?`}</Text>
      <AppButton label="Giữ lại" variant="secondary" onPress={() => setPending(null)} /><AppButton label={pending.kind === 'copy' ? 'Sao chép và thay thế' : 'Đổi lịch'} onPress={confirm} />
    </GymStarSheet> : null}
  </View></GestureDetector>;
}

const styles = StyleSheet.create({
  shade: { position: 'absolute', top: -2000, bottom: -2000, left: -2000, right: -2000, backgroundColor: '#25203845', zIndex: 5 },
  raised: { zIndex: 10, elevation: 10, backgroundColor: palette.surface, borderRadius: radius.lg },
  trashAbove: { bottom: '100%', marginBottom: spacing.sm, minHeight: 72 },
  trashHeader: { top: 0, height: 52, flexDirection: 'row', overflow: 'hidden' },
  trash: { position: 'absolute', left: 0, right: 0, borderWidth: 2, borderStyle: 'dashed', borderColor: palette.dangerText,
    backgroundColor: palette.surface, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, zIndex: 20, elevation: 20 },
  trashActive: { backgroundColor: palette.dangerText, borderStyle: 'solid' },
  ghost: { position: 'absolute', top: 0, left: 0, width: TEMPLATE_GHOST_SIZE, height: TEMPLATE_GHOST_SIZE,
    borderRadius: 13, borderWidth: 2, borderColor: '#D57291', backgroundColor: '#FFE9F0', alignItems: 'center', justifyContent: 'center', zIndex: 30, elevation: 30 },
  edge: { position: 'absolute', top: 54, width: 150, ...typography.caption, textAlign: 'center', color: palette.textPrimary, backgroundColor: palette.surface },
  copyLabel: { position: 'absolute', bottom: -20, width: 80, ...typography.caption, textAlign: 'center', color: palette.textPrimary, backgroundColor: palette.surface },
});
