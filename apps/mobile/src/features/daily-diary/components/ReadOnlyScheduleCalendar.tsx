import { SavedDay } from './DropFeedback';
import { ChangeCue } from '@/design-system/ChangeCue';
import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import { plannerColors as tone } from './plannerColors';
import { weekOf } from '../plannerDates';
import React from 'react';
import { type LayoutChangeEvent, StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { colors } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import type { CalendarDayBucket } from '../dailyDiaryCalendar';

export type ScheduleDayDragAppearance = 'none' | 'origin' | 'drop-valid' | 'drop-blocked' | 'past-blocked';

export function ScheduleDayCell({
  dayNumber,
  completed,
  testID,
  accessibilityLabel,
  planned,
  isSelected = false,
  personalCalendar = false,
  planner,
  isPast = false,
  isToday = false,
  disabled = false,
  savedAt, draftDay,
  dragAppearance = 'none',
  gesture,
  cellRef,
  onCellLayout,
  onPress,
}: {
  savedAt?: number;
  draftDay?: unknown;
  dayNumber: number;
  completed?: boolean;
  testID: string;
  accessibilityLabel: string;
  planned: boolean;
  isSelected?: boolean;
  personalCalendar?: boolean;
  planner?: boolean;
  isPast?: boolean;
  isToday?: boolean;
  disabled?: boolean;
  dragAppearance?: ScheduleDayDragAppearance;
  gesture?: ReturnType<typeof Gesture.Pan>;
  cellRef?: React.Ref<React.ComponentRef<typeof View>>;
  onCellLayout?: (event: LayoutChangeEvent) => void;
  onPress: () => void;
}) {
  const dayBox = (
    <Pressable
      ref={cellRef}
      collapsable={false}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: isSelected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.pressableFill}
    >
      <ChangeCue kind="select" value={draftDay === undefined ? Boolean(isSelected || dragAppearance === 'drop-valid') : JSON.stringify([isSelected, draftDay])} style={[
          styles.day,
          planned && styles.planned,
          personalCalendar && planned && styles.personalPlan,
          isPast && (planned ? styles.pastPlan : styles.past),
          isSelected && styles.selected,
          isToday && styles.today,
          planner && styles.flat,
          planner && isToday && {borderColor:tone.accent,borderWidth:1.5},
          planner && isSelected && styles.active,
          dragAppearance === 'origin' && styles.dragOrigin,
          dragAppearance === 'drop-valid' && styles.dropValid,
          dragAppearance === 'drop-blocked' && styles.dropBlocked,
          dragAppearance === 'past-blocked' && styles.pastBlocked,
        ]}
      >
        <Text style={[styles.number, planned && styles.plannedText, isPast && (planned ? styles.pastPlanText : styles.pastText), isToday && styles.todayNumber, isSelected && styles.selectedNumber,
          planner && styles.dateNumber, planner && isPast && {color:tone.dim,fontWeight:'500'},
          planner && isSelected && styles.activeText]}>{dayNumber}</Text>
        {!!savedAt && <SavedDay stamp={savedAt}/>}
        {completed && <Text accessible={false} style={{position:'absolute',right:1,top:0,fontSize:12,fontWeight:'800',color:planner && isSelected?'white':'#006D5B'}}>✓</Text>}
        {planner && <View style={styles.dots}>
          {planned && <View style={[styles.dot, isSelected && styles.whiteDot]} />}
        </View>}
        {dragAppearance === 'drop-blocked' ? (
          <View pointerEvents="none" testID={`${testID}-blocked-mark`} style={styles.dropBlockedOverlay}>
            <Text style={styles.dropBlockedText}>×</Text>
          </View>
        ) : null}
      </ChangeCue>
    </Pressable>
  );

  return (
    <View onLayout={onCellLayout} style={[styles.slot,planner && styles.plannerSlot]}>
      {gesture ? <GestureDetector gesture={gesture}>{dayBox}</GestureDetector> : dayBox}
    </View>
  );
}

// Keep the last committed handler without rebuilding every unchanged day.
const CalendarCell = React.memo(function CalendarCell({
  date, select, ...props
}: Omit<React.ComponentProps<typeof ScheduleDayCell>, 'onPress' | 'testID'> & {
  date: string; select: (date: string) => void;
}) {
  return <ScheduleDayCell {...props} testID={`schedule-day-${date}`} onPress={() => select(date)} />;
});

export function ReadOnlyScheduleCalendar({ year, monthIndex, distinguishPast = false, today, selected, buckets, meetingDays, savedDays, completedDays, loading, error, onRetry, onMonth, onSelect, showLegend = true, drag, planner, week, pendingDays, onToggleWeek }: {
  distinguishPast?: boolean; year: number; monthIndex: number; today: string; selected: string;
  meetingDays?: ReadonlySet<string>;
  savedDays?: Record<string, number>;
  completedDays?: ReadonlySet<string>;
  buckets: Record<string, CalendarDayBucket>; loading: boolean; error: boolean;
  onRetry: () => void; onMonth: (delta: number) => void; onSelect: (day: string) => void;
  showLegend?: boolean;
  planner?: boolean;
  week?: boolean;
  pendingDays?: ReadonlySet<string>;
  onToggleWeek?: () => void;
  drag?: {
    gesture: (day: number) => ReturnType<typeof Gesture.Pan> | undefined;
    appearance: (day: number) => ScheduleDayDragAppearance;
    cellRef: (day: number, node: React.ComponentRef<typeof View> | null) => void;
    onCellLayout: (day: number, event: LayoutChangeEvent) => void;
  };
}) {
  const selection = React.useRef(onSelect);
  React.useLayoutEffect(() => { selection.current = onSelect; }, [onSelect]);
  const select = React.useCallback((date: string) => selection.current(date), []);
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const count = new Date(year, monthIndex + 1, 0).getDate();
  const month = year + '-' + String(monthIndex + 1).padStart(2,'0');
  const dates = week ? weekOf(selected) : Array.from({length:count}, (_,i)=>month+'-'+String(i+1).padStart(2,'0'));
  return <View testID="read-only-schedule-calendar" style={[styles.root, planner && styles.compact]}>
    <View style={styles.head}>
      <Pressable accessibilityRole="button" accessibilityLabel={week ? 'Tuần trước' : 'Tháng trước'} testID="schedule-prev-month" onPress={() => onMonth(-1)} style={styles.arrow}><Text style={styles.arrowText}>‹</Text></Pressable>
      <Text accessibilityRole="header" style={[styles.title,planner && {fontSize:16,lineHeight:22,fontWeight:'700',color:tone.ink}]}>Tháng {monthIndex + 1}, {year}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={week ? 'Tuần sau' : 'Tháng sau'} testID="schedule-next-month" onPress={() => onMonth(1)} style={styles.arrow}><Text style={styles.arrowText}>›</Text></Pressable>
    </View>
    <View style={styles.grid}>{['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(day => <Text key={day} style={styles.weekday}>{day}</Text>)}</View>
    {loading ? <ActivityIndicator accessibilityLabel="Đang tải lịch" color={colors.brand[600]} /> : error ? <View><Text accessibilityRole="alert" style={styles.note}>Không thể tải lịch tháng này.</Text><Pressable accessibilityRole="button" onPress={onRetry} style={styles.arrow}><Text style={styles.link}>Thử lại</Text></Pressable></View> :
      <View style={styles.grid}>
        {Array.from({ length: week ? 0 : offset }, (_, i) => <View key={`empty-${i}`} style={styles.slot} />)}
        {dates.map(day => {
          const [y,m,d] = day.split('-').map(Number);
          // A seven-day ISO week cannot contain the same day number twice.
          const handler = drag;
          const pending = pendingDays?.has(day);
          const meeting = meetingDays?.has(day);
          const planned = Boolean(buckets[day]?.hasPlanned || completedDays?.has(day));
          return (
            <CalendarCell
              key={day}
              dayNumber={d} savedAt={savedDays?.[day]} planner={planner} completed={completedDays?.has(day)}
              accessibilityLabel={`Ngày ${d} tháng ${m} năm ${y}${planned ? ', có lịch dự kiến' : meeting ? '' : ', chưa có lịch'}${completedDays?.has(day) ? ', đã tập' : ''}${meeting ? ', có lịch hẹn' : ''}${day === today ? ', hôm nay' : ''}${pending ? ', chờ phản hồi' : ''}${planner && day < today ? ', đã qua' : ''}`}
              planned={planned || !!meeting}
              isSelected={day === selected}
              personalCalendar={distinguishPast}
              isPast={distinguishPast && day < today}
              isToday={day === today}
              gesture={handler?.gesture(d)}
              dragAppearance={handler?.appearance(d)}
              cellRef={handler ? node => handler.cellRef(d, node) : undefined}
              onCellLayout={handler ? event => handler.onCellLayout(d, event) : undefined}
              date={day} select={select}
            />
          );
        })}
      </View>}
    {planner && onToggleWeek ? <View style={styles.legend}>
      <View style={styles.dot}/><Text style={styles.caption}>Có lịch</Text>
      <Pressable accessibilityRole="button" accessibilityState={{expanded:!week}} testID="planner-fold"
        onPress={onToggleWeek} style={styles.fold}><Text style={styles.foldText}>{week ? 'Cả tháng ⌄' : 'Thu gọn ⌃'}</Text></Pressable>
    </View> : null}
    {!planner && showLegend ? <Text style={styles.note}>Ngày đỏ có lịch tập dự kiến · Viền tím là hôm nay</Text> : null}
  </View>;
}
// Leave a small rounding margin so Yoga keeps all seven columns on one row.
const columnWidth = '14.285%';

export const scheduleCalendarStyles = StyleSheet.create({
  compact: {gap: 2},
  plannerSlot: {height: 44, padding: 0},
  flat: {backgroundColor: 'transparent', borderColor:'transparent', marginHorizontal:2,marginVertical:1},
  active: {backgroundColor:tone.accent,borderColor:tone.accent,borderRadius:13,boxShadow:'0px 3px 8px #7353D638'},
  activeText: {color: 'white', fontWeight:'700'},
  dateNumber: {textDecorationLine:'none', color:tone.ink,fontSize:14,lineHeight:18},
  dots: {width:13,justifyContent:'center',height:7, flexDirection:'row', alignItems:'center',gap:3},
  dot: {width:5,height:5,borderRadius:3,backgroundColor:tone.accent},
  whiteDot: {width:5,height:5,backgroundColor:'white'},
  legend: {flexDirection:'row',alignItems:'center',gap:5, paddingHorizontal:3},
  caption: {...typography.caption, color:colors.neutral[700], marginRight:5,flexShrink:1},
  fold: {minHeight:44,minWidth:64,marginLeft:'auto',justifyContent:'center'},
  foldText: {...typography.caption,color:colors.brand[700],fontWeight:'700'},
  card: { backgroundColor: colors.neutral[0], padding: 12, borderRadius: 20, borderWidth: 1, borderColor: colors.neutral[200] },
  root: { gap: 12 }, head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { ...typography.label, flexShrink: 1, textAlign: 'center', color: colors.neutral[900] },
  arrow: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  arrowText: { fontSize: 26, color: colors.brand[600] }, link: { ...typography.label, color: colors.brand[600] },
  grid: { flexDirection: 'row', flexWrap: 'wrap' }, slot: { width: columnWidth, height: 46, padding: 2 },
  pressableFill: { flex: 1 },
  weekday: { width: columnWidth, textAlign: 'center', ...typography.caption, color: colors.neutral[500] },
  day: { flex: 1, backgroundColor: colors.neutral[0], borderWidth: 1, borderColor: colors.neutral[200], borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  number: { fontFamily: fontFamily.medium, fontWeight: '500', fontSize: 14, color: colors.neutral[900] },
  planned: { backgroundColor: colors.dashboard.plannedSoft, borderColor: '#FFD8DC' }, plannedText: { color: colors.dashboard.planned, fontFamily: fontFamily.bold, fontWeight: '700' },
  personalPlan: { borderColor: colors.personalCalendar.plannedBorder },
  past: { backgroundColor: colors.personalCalendar.past, borderColor: colors.personalCalendar.past },
  pastText: { color: colors.personalCalendar.pastText },
  pastPlan: { backgroundColor: colors.personalCalendar.pastPlan, borderColor: colors.personalCalendar.pastPlanBorder },
  pastPlanText: { color: colors.personalCalendar.pastPlanText, fontFamily: fontFamily.medium, fontWeight: '500' },
  todayNumber: { fontFamily: fontFamily.bold, fontWeight: '700', color: colors.brand[700] },
  selectedNumber: { textDecorationLine: 'underline' },
  today: { borderColor: colors.brand[600], borderWidth: 2 }, selected: { borderColor: colors.brand[300], borderWidth: 2 },
  dragOrigin: { opacity: 0.28, borderStyle: 'dashed' },
  pastBlocked: { opacity: 0.35, backgroundColor: colors.neutral[100], borderColor: colors.neutral[300] },
  dropValid: { backgroundColor: '#EFE7FD', borderWidth: 2, borderColor: '#9A7BCB' },
  dropBlocked: { backgroundColor: '#FFF0F4', borderWidth: 2, borderColor: '#D57291' },
  dropBlockedOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#FFF0F4E8',
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropBlockedText: { color: '#D57291', fontSize: 22, fontFamily: fontFamily.bold, fontWeight: '700', lineHeight: 24 },
  note: { ...typography.caption, color: colors.neutral[500], textAlign: 'center' },
});
const styles = scheduleCalendarStyles;
