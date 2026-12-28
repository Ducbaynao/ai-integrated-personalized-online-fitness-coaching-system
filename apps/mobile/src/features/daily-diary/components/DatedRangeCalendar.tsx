import { useAppearance } from '@/design-system/appearance';
import { Pressable, Text, View } from '@/design-system/surfaces';
import React, { useEffect, useMemo, useState } from 'react';
import { type LayoutChangeEvent } from 'react-native';
import { type Gesture } from 'react-native-gesture-handler';
import { ScheduleDayCell, type ScheduleDayDragAppearance, scheduleCalendarStyles } from './ReadOnlyScheduleCalendar';
import { type TemplateDropStatus } from './templateCalendarDrag';
import {
  addDaysIso,formatDisplayDateVi,daysInMonth,
  enumerateIsoRange,
  formatIsoDateParts,
  groupIsoDatesByMonth,
  isoWeekdayMonZero,
  parseIsoDateParts,
} from '@/features/chatbot/planRangeDateUtils';

import {GymStarSheet} from './GymStarSheet';
import {Choice} from './PlannerMealForm';
import {AppButton} from '@/design-system/components/AppButton';
import {plannerColors as c} from './plannerColors';

type ViewRef = React.ComponentRef<typeof View>;

export interface DatedRangeDragBindings {
  active: boolean;
  sourceKey?: string | null;
  targetKey?: string | null;
  getDropStatus: (iso: string) => TemplateDropStatus;
  gestureForDay: (iso: string, planned: boolean) => ReturnType<typeof Gesture.Pan>;
  cellRef: (iso: string, node: ViewRef | null) => void;
  onCellLayout: (iso: string, event: LayoutChangeEvent) => void;
  gridRef?: React.Ref<ViewRef>;
  prevRef?: (node: ViewRef | null) => void;
  nextRef?: (node: ViewRef | null) => void;
  elevated?: boolean;
  onVisibleDatesChange?: (datesInMonth: string[], monthIndex: number, totalMonths: number) => void;
  onVisibleMonthStep?: (stepFn: (delta: -1 | 1) => boolean) => void;
}

/**
 * Shared 7-column calendar grid for DATED_RANGE plans (Planner Library + Chatbot Proposal modal).
 * Reuses ScheduleDayCell & scheduleCalendarStyles from ReadOnlyScheduleCalendar / SharedTemplateCalendar.
 */
export function DatedRangeCalendar({
  startDate,
  endExclusive,
  plannedByDate, draftDays,
  selectedDate,
  onSelectDate,
  onBeforeSelectDate,
  selectFirstOnMonthStep = false,
  targetDate,
  drag,
  testIdPrefix = 'dated-range',
  readOnly = false,
  showLegend = !readOnly,
}: {
  startDate: string;
  endExclusive: string;
  draftDays?: Record<string, unknown>;
  plannedByDate: Record<string, boolean>;
  selectedDate: string | null;
  onSelectDate: (isoDate: string) => void;
  onBeforeSelectDate?: () => boolean;
  selectFirstOnMonthStep?: boolean;
  targetDate?: string | null;
  drag?: DatedRangeDragBindings;
  testIdPrefix?: string;
  readOnly?: boolean;
  showLegend?: boolean;
}) {
  const rangeDates = useMemo(
    () => enumerateIsoRange(startDate, endExclusive),
    [startDate, endExclusive],
  );
  const monthGroups = useMemo(() => groupIsoDatesByMonth(rangeDates), [rangeDates]);
  const [userMonthKey, setUserMonthKey] = useState<string | null>(null);

  const activeMonthKey = useMemo(() => {
    if (monthGroups.length === 0) return startDate.slice(0, 7);
    if (userMonthKey && monthGroups.some((g) => g.month === userMonthKey)) {
      return userMonthKey;
    }
    if (selectedDate) {
      const selMonth = selectedDate.slice(0, 7);
      if (monthGroups.some((g) => g.month === selMonth)) return selMonth;
    }
    return monthGroups[0].month;
  }, [monthGroups, userMonthKey, selectedDate, startDate]);

  const monthIdx = monthGroups.findIndex((g) => g.month === activeMonthKey);
  const canPrev = monthIdx > 0;
  const canNext = monthIdx >= 0 && monthIdx < monthGroups.length - 1;

  const parsedFirst = parseIsoDateParts(`${activeMonthKey}-01`);
  const year = parsedFirst?.year ?? Number(startDate.slice(0, 4)) ?? 2026;
  const month = parsedFirst?.month ?? Number(startDate.slice(5, 7)) ?? 1;
  const offset = isoWeekdayMonZero(year, month, 1);
  const count = daysInMonth(year, month);

  const visibleIsoList = Array.from({ length: count }, (_, i) => formatIsoDateParts(year, month, i + 1));

  const onVisibleDatesChange = drag?.onVisibleDatesChange;
  const onVisibleMonthStep = drag?.onVisibleMonthStep;

  useEffect(() => {
    const dates = Array.from({ length: count }, (_, i) => formatIsoDateParts(year, month, i + 1));
    onVisibleDatesChange?.(dates, monthIdx, monthGroups.length);
  }, [onVisibleDatesChange, year, month, count, monthIdx, monthGroups.length]);

  const handleStepMonth = (delta: -1 | 1, selectFirst = selectFirstOnMonthStep): boolean => {
    const nextIdx = monthIdx + delta;
    if (nextIdx < 0 || nextIdx >= monthGroups.length) return false;
    const nextGroup = monthGroups[nextIdx];
    setUserMonthKey(nextGroup.month);
    if (selectFirst && (!selectedDate || !nextGroup.dates.includes(selectedDate))) {
      if (nextGroup.dates[0]) onSelectDate(nextGroup.dates[0]);
    }
    return true;
  };

  useEffect(() => {
    onVisibleMonthStep?.((delta) => handleStepMonth(delta, false));
  });

  return (
    <View
      ref={drag?.gridRef}
      testID={`${testIdPrefix}-calendar`}
      style={[scheduleCalendarStyles.card, drag?.elevated ? { zIndex: 10, elevation: 10 } : null]}
    >
      <View style={scheduleCalendarStyles.root}>
        <View style={scheduleCalendarStyles.head}>
          <Pressable
            ref={drag?.prevRef as React.Ref<ViewRef>}
            testID={`${testIdPrefix}-prev-month`}
            accessibilityRole="button"
            accessibilityLabel="Tháng trước"
            accessibilityState={{ disabled: !canPrev }}
            disabled={!canPrev}
            onPress={() => { handleStepMonth(-1); }}
            style={[scheduleCalendarStyles.arrow, !canPrev && { opacity: 0.25 }]}
          >
            <Text style={scheduleCalendarStyles.arrowText}>‹</Text>
          </Pressable>
          <Text accessibilityRole="header" testID={`${testIdPrefix}-month-title`} style={scheduleCalendarStyles.title}>
            {`Tháng ${month}, ${year}`}
          </Text>
          <Pressable
            ref={drag?.nextRef as React.Ref<ViewRef>}
            testID={`${testIdPrefix}-next-month`}
            accessibilityRole="button"
            accessibilityLabel="Tháng sau"
            accessibilityState={{ disabled: !canNext }}
            disabled={!canNext}
            onPress={() => { handleStepMonth(1); }}
            style={[scheduleCalendarStyles.arrow, !canNext && { opacity: 0.25 }]}
          >
            <Text style={scheduleCalendarStyles.arrowText}>›</Text>
          </Pressable>
        </View>

        <View style={scheduleCalendarStyles.grid}>
          {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((w) => (
            <Text key={w} style={scheduleCalendarStyles.weekday}>
              {w}
            </Text>
          ))}
        </View>

        <View style={scheduleCalendarStyles.grid}>
          {Array.from({ length: offset }, (_, i) => (
            <View key={`empty-${i}`} style={scheduleCalendarStyles.slot} />
          ))}
          {visibleIsoList.map((iso, i) => {
            const dayNum = i + 1;
            const inRange = iso >= startDate && iso < endExclusive;
            const planned = inRange && Boolean(plannedByDate[iso]);
            const isSelected = inRange && selectedDate === iso;
            const isTarget = inRange && targetDate === iso;
            let dragAppearance: ScheduleDayDragAppearance = !inRange ? 'past-blocked' : 'none';
            if (drag?.active) {
              if (drag.sourceKey === iso) {
                dragAppearance = 'origin';
              } else if (drag.targetKey === iso) {
                const status = drag.getDropStatus(iso);
                dragAppearance =
                  status === 'valid' || status === 'swap'
                    ? 'drop-valid'
                    : status === 'blocked'
                      ? 'drop-blocked'
                      : dragAppearance;
              }
            }
            return (
              <ScheduleDayCell
                key={iso}
                dayNumber={dayNum} draftDay={draftDays ? draftDays[iso] ?? null : undefined}
                testID={`${testIdPrefix}-day-${iso}`}
                accessibilityLabel={
                  inRange
                    ? `Ngày ${dayNum} tháng ${month} năm ${year}${planned ? (readOnly ? ', có kế hoạch, chạm để xem' : ', có kế hoạch, giữ để di chuyển hoặc chạm để sửa') : ', chưa có kế hoạch'}${isTarget ? ', ngày đích' : ''}`
                    : `Ngày ${dayNum} tháng ${month} năm ${year}, ngoài phạm vi giáo án`
                }
                planned={planned}
                isSelected={isSelected}
                isToday={isTarget}
                disabled={!inRange}
                dragAppearance={dragAppearance}
                gesture={drag && inRange && planned ? drag.gestureForDay(iso, planned) : undefined}
                cellRef={drag ? (node) => drag.cellRef(iso, node) : undefined}
                onCellLayout={drag ? (event) => drag.onCellLayout(iso, event) : undefined}
                onPress={() => {
                  if (onBeforeSelectDate && !onBeforeSelectDate()) return;
                  if (inRange) onSelectDate(iso);
                }}
              />
            );
          })}
        </View>

        {showLegend ? <Text style={scheduleCalendarStyles.note}>Ngày đỏ có kế hoạch</Text> : null}
      </View>
    </View>
  );
}

/** Pick civil dates inclusively. Only the caller converts the final day to an exclusive end. */
export function TemplateRangePicker({start,end,locked,cancel,accept}:{
  start:string;end:string;locked:boolean;cancel:()=>void;accept:(first:string,last:string)=>void;
}) {
  const [first,setFirst]=useState(start);
  const [last,setLast]=useState(end);
  const [chooseLast,selectEnd]=useState(locked);
  const {dark} = useAppearance();
  const [month,setMonth]=useState(()=>locked?end.slice(0,7):start.slice(0,7));
  const [year,m]=month.split('-').map(Number);
  const prev=addDaysIso(month+'-01',-1)?.slice(0,7);
  const next=addDaysIso(month+'-01',daysInMonth(year,m))?.slice(0,7);
  const max=addDaysIso(first,89)??first;
  const days=last?enumerateIsoRange(first,addDaysIso(last,1)!).length:0;
  const step=(to?:string|null)=>{if(to && to>='2000-01' && to<='2100-12')setMonth(to);};
  return <GymStarSheet bottom title="Theo ngày cụ thể" onClose={cancel}
    footer={<View style={{padding:12,flexDirection:'row',gap:10}}>
      <Choice label="Hủy" press={cancel}/>
      <AppButton label="Xong" disabled={!days} onPress={()=>accept(first,last)}/>
    </View>}>
    <Text>{formatDisplayDateVi(first)} → {last?formatDisplayDateVi(last):'…'} · {days} ngày</Text>
    <Text>{chooseLast?'Chọn ngày cuối (tối đa 90 ngày)':'Chọn ngày đầu'}</Text>
    <View style={{flexDirection:'row',alignItems:'center',gap:14}}>
      <Choice label="‹" id="range-prev" press={()=>step(prev)}/>
      <Text>Tháng {m}/{year}</Text>
      <Choice label="›" id="range-next" press={()=>step(next)}/>
    </View>
    <View style={{flexDirection:'row',flexWrap:'wrap'}}>
      {['T2','T3','T4','T5','T6','T7','CN'].map(day=><Text key={day} style={{width:'14.285%',textAlign:'center'}}>{day}</Text>)}
      {Array.from({length:isoWeekdayMonZero(year,m,1)},(_,i)=><View key={i} style={{width:'14.285%'}}/>)}
      {Array.from({length:daysInMonth(year,m)},(_,i)=>{
        const iso=formatIsoDateParts(year,m,i+1);
        const edge=iso===first || iso===last;
        const selected=edge || (iso>first && iso<last);
        const disabled=chooseLast && (iso>max || (locked && iso<end));
        return <Pressable key={iso} testID={'range-'+iso} accessibilityRole="button"
          accessibilityLabel={formatDisplayDateVi(iso)+(iso===first?', ngày đầu':iso===last?', ngày cuối':'')}
          accessibilityState={{disabled,selected}} disabled={disabled}
          onPress={()=>{
            if(!chooseLast || iso<first){setFirst(iso);setLast('');selectEnd(true);}
            else{setLast(iso);selectEnd(locked);}
          }}
          style={{width:'14.285%',minHeight:44,alignItems:'center',justifyContent:'center',borderRadius:edge?14:0,
            backgroundColor:edge?c.violet:selected?c.soft:undefined}}>
          <Text style={{color:edge?'white':disabled?c.dim:c.ink,opacity:disabled&&!selected?(dark?0.8:0.45):1}}>{i+1}</Text>
        </Pressable>;
      })}
    </View>
  </GymStarSheet>;
}
