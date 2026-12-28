import { useLanding } from './DropFeedback';
import { useAppearance } from '@/design-system/appearance';
import { Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import type {PlannerCheck} from '../plannerAvailability';
import { weekOf, moveDay, moveNotice, shortDay } from '../plannerDates';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { View as GestureRoot, Animated, AppState, BackHandler, StyleSheet, useWindowDimensions } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import type { PlannerCalendarChange, PlannerMonth } from '@/services/monthlyPlannerApi';
import { emptyTemplatePlannerDay } from '../plannerDraft';
import { hasPlannerContent } from '../monthlyPlanner';
import { ReadOnlyScheduleCalendar, type ScheduleDayDragAppearance } from './ReadOnlyScheduleCalendar';
import { TemplateDragController, type TemplateDragState, type MeasurableNode, TEMPLATE_GHOST_SIZE } from './templateCalendarDrag';
import { TemplateDayDeleteConfirmation } from './TemplateDayDeleteConfirmation';
import { GymStarSheet } from './GymStarSheet';

const seenHints=new Set<string>();

function MoveHint({owner}:{owner:string}) {
  const [visible,setVisible]=React.useState(()=>!seenHints.has(owner));
  React.useEffect(()=>{ seenHints.add(owner); },[owner]);
  return visible ? <Pressable accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}}
    onPress={()=>setVisible(false)}><Text style={typography.caption}>Giữ và kéo ngày để di chuyển lịch · Đã hiểu</Text></Pressable> : null;
}

type PendingChange = { check:PlannerCheck; notice:string; kind: 'swap' | 'delete' | 'copy'; source: number; target?: number; calendars: PlannerCalendarChange[] };

/** Calendar appearance stays in ReadOnlyScheduleCalendar; only its gestures are added here. */
export function PersonalPlannerCalendar({ hintOwner='', calendar, month, adjacentMonth, disabled, draftDates, onInvalid, onCommit, onDraggingChange }: {
  hintOwner?:string;
  calendar: React.ComponentProps<typeof ReadOnlyScheduleCalendar>;
  month?: PlannerMonth;
  adjacentMonth?: PlannerMonth;
  disabled: boolean;
  draftDates?:ReadonlySet<string>;
  onInvalid?:()=>void;
  onCommit: (calendars: PlannerCalendarChange[],notice:string,check:PlannerCheck) => void;
  onDraggingChange: (dragging: boolean) => void;
}) {
  const root = useRef<React.ComponentRef<typeof View>>(null);
  const {dark: darkDrag} = useAppearance();
  const trash = useRef<React.ComponentRef<typeof View>>(null);
  const cells = useRef<Record<number, React.ComponentRef<typeof View> | null>>({});
  const source = useRef<{ month: PlannerMonth; day: number } | null>(null);
  const [controller] = useState(() => new TemplateDragController(31));
  const [drag, setDrag] = useState<TemplateDragState | null>(null);
  const [copying, setCopying] = useState(false);
  const {setLanding, overlay: landingOverlay} = useLanding();
  const [position] = useState(() => new Animated.ValueXY());
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [edge, setEdge] = useState(0);
  const edgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootBounds = useRef({ x: 0, width: 0 });
  const { height,width } = useWindowDimensions();
  const [trashAbove, setTrashAbove] = useState(true);
  const monthKey = `${calendar.year}-${String(calendar.monthIndex + 1).padStart(2, '0')}`;
  const isDragging = Boolean(drag);
  const { loading, error, onMonth } = calendar;
  // The native surface uses numeric slots. Across seven consecutive days the day
  // numbers are unique; all business decisions use the ISO key, even after paging.
  const weekDates = calendar.week ? weekOf(calendar.selected) : [];
  const dateFor = (slot:number) => calendar.week
    ? weekDates.find(date=>Number(date.slice(-2))===slot) ?? ''
    : monthKey+'-'+String(slot).padStart(2,'0');
  const monthFor = (date:string) => [month,adjacentMonth].find(m=>m && m.month===date.slice(0,7));
  const hasDraft = (date:string) => draftDates?.has(date);
  const eligible = (date:string) => !!date && !disabled && !loading && !error && !!monthFor(date) && !hasDraft(date);
  const stopEdge = () => { if (edgeTimer.current) clearTimeout(edgeTimer.current); edgeTimer.current = null; setEdge(0); };

  const canTarget = (slot:number) => {
    const date=dateFor(slot);
    return eligible(date) && date>=calendar.today;
  };
  const finish = (day:number, remove=false) => {
    const held=source.current;
    if (!held || disabled || loading || error) return false;
    const from=held.month.month+'-'+String(held.day).padStart(2,'0');
    const to=dateFor(day);
    const destination=remove?held.month:monthFor(to);
    const visibleSource=monthFor(from);
    if (!destination || hasDraft(from) || (visibleSource && visibleSource.version!==held.month.version)) {
      onInvalid?.();return false;
    }
    if (!remove && (!canTarget(day) || from===to)) return false;
    const original=held.month.days[held.day];
    if (!original || !hasPlannerContent(original)) return false;
    const copy=from<calendar.today;
    if (copy && remove) return false;
    const other=destination.days[day];
    const swap=!remove && !!other && hasPlannerContent(other);
    const calendars=remove ? [{month:held.month.month,expectedVersion:held.month.version,
      days:{...held.month.days,[held.day]:emptyTemplatePlannerDay()}}] :
      moveDay(held.month,held.day,destination,day,copy);
    const notice=remove?'Đã xóa lịch '+shortDay(from):moveNotice(from,to,copy,swap);
    const check={source:{date:from,version:held.month.version},target:remove?undefined:{date:to,version:destination.version}};
    if(remove || swap)setPending({check,notice,kind:remove?'delete':copy?'copy':'swap',source:held.day,target:day,calendars});
    else onCommit(calendars,notice,check);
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
      onLand: setLanding,
      setGhostPosition: (x, y) => position.setValue({ x, y }),
      setDragState: next => {
        if (next && !source.current) {
          const date=dateFor(next.sourceDay);
          const origin=monthFor(date);
          source.current=origin?{month:JSON.parse(JSON.stringify(origin)),day:next.sourceDay}:null;
          setCopying(date<calendar.today);
        }
        setDrag(next);
      },
      onDraggingChange: active => { if (!active) stopEdge(); onDraggingChange(active); },
      onMoveDay: (_sourceDay, targetDay) => finish(targetDay),
      onDeleteDay: day => { finish(day, true); },
      allowSameDayDrop: () => true, // finish compares the full source and destination dates.
      canLiftDay: day => {
        const date=dateFor(day);
        const plan=monthFor(date)?.days[day];
        return eligible(date) && !!plan && hasPlannerContent(plan);
      },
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
  }, [controller, month, adjacentMonth, disabled, pending, height, onDraggingChange, onCommit, calendar, draftDates]);

  useEffect(() => {
    if (!drag) source.current = null;
  }, [drag]);
  useEffect(() => { controller.refreshLayout(); }, [controller, monthKey, calendar.loading, calendar.week, calendar.selected,width,height]);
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
    if (!pending) return;
    setPending(null);
    const changed = [pending.check.source,pending.check.target].some(d=>{
      const current=d && monthFor(d.date);
      return d && current && current.version!==d.version;
    });
    if(disabled || changed || loading || error || hasDraft(pending.check.source.date) ||
      (pending.check.target && (hasDraft(pending.check.target.date) || pending.check.target.date<calendar.today))) {onInvalid?.();return;}
    onCommit(pending.calendars,pending.notice,pending.check);
  };
  const movable=Object.keys(month?.days??{}).some(day=>eligible(dateFor(Number(day))) && hasPlannerContent(month!.days[day]));
  return <GestureDetector gesture={gesture}><GestureRoot ref={root} collapsable={false} testID="personal-planner-drag-root">
    {movable && !drag && <MoveHint key={hintOwner} owner={hintOwner}/>}
    {drag ? <View pointerEvents="none" style={styles.shade} /> : null}
    <View style={drag ? styles.raised : undefined}>
      <ReadOnlyScheduleCalendar {...calendar} onSelect={day => { if (!controller.shouldSuppressTap()) calendar.onSelect(day); }} drag={{
        gesture: () => undefined,
        appearance: day => {
          if (!drag) return 'none';
          if (source.current?.month.month === dateFor(day).slice(0,7) && drag.sourceDay === day) return 'origin';
          if (dateFor(day) < calendar.today) return 'past-blocked';
          if (drag.targetDay === day) return canTarget(day) ? 'drop-valid' : 'drop-blocked';
          return 'none' as ScheduleDayDragAppearance;
        },
        cellRef: (day, node) => { cells.current[day] = node; },
        onCellLayout: (day, event) => controller.setCellLayout(day, event.nativeEvent.layout),
      }} />
    </View>
    {landingOverlay}
    {drag ? <>
      {!copying ? <GestureRoot ref={trash} collapsable={false} testID="personal-planner-trash" onLayout={controller.measureTrash}
        accessibilityLabel="Thả vào đây để xác nhận xóa lịch" style={[styles.trash, darkDrag && {backgroundColor:"#492433",borderColor:"#FF94A2"}, trashAbove ? styles.trashAbove : styles.trashHeader, drag.overTrash && styles.trashActive]}>
        <AppIcon name="trash" size={24} color={drag.overTrash ? palette.surface : palette.dangerText} />
        <Text style={{ ...typography.label, color: drag.overTrash ? palette.surface : palette.dangerText }}>{drag.overTrash ? 'Thả tay để xác nhận xóa' : 'Kéo vào đây để xóa ngày'}</Text>
      </GestureRoot> : null}
      <AnimatedView pointerEvents="none" testID="personal-planner-ghost" style={[styles.ghost, { transform: [...position.getTranslateTransform(), { rotate: '-6deg' }, { scale: 1.08 }] }]}>
        <Text style={typography.label}>{drag.sourceDay}</Text>
        {copying ? <Text style={styles.copyLabel}>Sao chép</Text> : null}
        {edge ? <Text style={styles.edge}>{edge > 0 ? 'Giữ để sang tháng sau' : 'Giữ để về tháng trước'}</Text> : null}
      </AnimatedView>
    </> : null}
    {pending?.kind === 'delete' ? <Modal visible transparent animationType="fade" onRequestClose={() => setPending(null)}>
      <TemplateDayDeleteConfirmation day={pending.source} dayLabel={'ngày '+pending.check.source.date.split('-').reverse().join('/')} onCancel={() => setPending(null)} onConfirm={confirm} />
    </Modal> : pending ? <GymStarSheet title={pending.kind === 'copy' ? 'Sao chép lịch' : 'Đổi lịch giữa hai ngày'} onClose={() => setPending(null)}>
      <Text style={typography.body}>{pending.kind==='copy'?'Sao chép từ ':'Hoán đổi lịch '}
        {pending.check.source.date.split('-').reverse().join('/')}
        {pending.kind==='copy'?' và thay thế ngày ':' với '}
        {pending.check.target?.date.split('-').reverse().join('/')}?</Text>
      <AppButton label="Giữ lại" variant="secondary" onPress={() => setPending(null)} /><AppButton label={pending.kind === 'copy' ? 'Sao chép và thay thế' : 'Đổi lịch'} onPress={confirm} />
    </GymStarSheet> : null}
  </GestureRoot></GestureDetector>;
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
