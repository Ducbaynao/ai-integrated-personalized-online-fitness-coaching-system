import React, { useEffect, useMemo, useState } from 'react';
import { type LayoutChangeEvent, Pressable, Text, View } from 'react-native';
import { type Gesture } from 'react-native-gesture-handler';
import { ScheduleDayCell, type ScheduleDayDragAppearance, scheduleCalendarStyles } from './ReadOnlyScheduleCalendar';
import { type TemplateDropStatus } from './templateCalendarDrag';
import {
  daysInMonth,
  enumerateIsoRange,
  formatIsoDateParts,
  groupIsoDatesByMonth,
  isoWeekdayMonZero,
  parseIsoDateParts,
} from '@/features/chatbot/planRangeDateUtils';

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
  plannedByDate,
  selectedDate,
  onSelectDate,
  onBeforeSelectDate,
  selectFirstOnMonthStep = false,
  targetDate,
  drag,
  testIdPrefix = 'dated-range',
  readOnly = false,
  readOnlyHint,
}: {
  startDate: string;
  endExclusive: string;
  plannedByDate: Record<string, boolean>;
  selectedDate: string | null;
  onSelectDate: (isoDate: string) => void;
  onBeforeSelectDate?: () => boolean;
  selectFirstOnMonthStep?: boolean;
  targetDate?: string | null;
  drag?: DatedRangeDragBindings;
  testIdPrefix?: string;
  readOnly?: boolean;
  readOnlyHint?: string;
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
                dayNumber={dayNum}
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

        <Text style={scheduleCalendarStyles.note}>
          {readOnly ? readOnlyHint || 'Chọn ngày để xem bữa ăn · Ngày xám ngoài khoảng ngày' : 'Ngày đỏ có kế hoạch · Ngày xám ngoài phạm vi giáo án'}
        </Text>
      </View>
    </View>
  );
}
