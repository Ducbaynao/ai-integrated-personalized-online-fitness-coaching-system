import { Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import React, { useEffect, useRef, useState } from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, StyleSheet } from 'react-native';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { iconSize, layout, spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';

const HOURS = Array.from({ length: 24 }, (_, index) => index);
const MINUTES = Array.from({ length: 60 }, (_, index) => index);
const ROW_HEIGHT = layout.minimumTouchTarget;
const WHEEL_HEIGHT = ROW_HEIGHT * 3;

function parseTime(value: string): { hour: number; minute: number } {
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return { hour: Number(value.slice(0, 2)), minute: Number(value.slice(3, 5)) };
  }
  return { hour: 7, minute: 0 };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function snapIndex(offsetY: number, maxIndex: number): number {
  if (!Number.isFinite(offsetY)) return 0;
  return Math.max(0, Math.min(maxIndex, Math.round(offsetY / ROW_HEIGHT)));
}

export function PlannerTimeTrigger({
  label,
  value,
  onPress,
  onClear,
  testID,
  clearTestID,
  suggestion,
  accessibilityLabel,
}: {
  label: string;
  value: string;
  onPress: () => void;
  onClear?: () => void;
  testID?: string;
  clearTestID?: string;
  suggestion?: string;
  accessibilityLabel?: string;
}) {
  const display = value || (suggestion ? `Gợi ý ${suggestion}` : 'Chưa chọn giờ');
  return (
    <View style={styles.triggerBlock}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.triggerRow}>
        <Pressable
          testID={testID}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? `${label}: ${display}`}
          onPress={onPress}
          style={({ pressed }) => [styles.trigger, pressed && styles.triggerPressed]}
        >
          <AppIcon name="history" size={iconSize.small} color={value ? palette.primary : palette.textSecondary} />
          <Text style={[styles.triggerText, !value && styles.placeholderText]}>
            {display}
          </Text>
          <Text style={styles.actionHint}>Chọn giờ</Text>
        </Pressable>
        {value && onClear ? (
          <Pressable
            testID={clearTestID}
            accessibilityRole="button"
            accessibilityLabel={`Xóa ${label.toLowerCase()}`}
            onPress={onClear}
            style={({ pressed }) => [styles.clearButton, pressed && styles.triggerPressed]}
          >
            <AppIcon name="close" size={iconSize.small} color={palette.textSecondary} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

type WheelColumnName = 'hour' | 'minute';

function TimeWheelColumn({
  column,
  title,
  columnTestID,
  bandTestID,
  itemTestPrefix,
  itemUnitLabel,
  values,
  selectedValue,
  initialValue,
  onLayoutIndex,
  onScrollIndex,
  onBeginDrag,
  onEndDrag,
  onMomentumBegin,
  onMomentumEnd,
  onPressItem,
}: {
  column: WheelColumnName;
  title: string;
  columnTestID: string;
  bandTestID: string;
  itemTestPrefix: string;
  itemUnitLabel: string;
  values: readonly number[];
  selectedValue: number;
  initialValue: number;
  onLayoutIndex: (column: WheelColumnName, initialIndex: number, scrollView: React.ComponentRef<typeof ScrollView> | null) => void;
  onScrollIndex: (column: WheelColumnName, nextIndex: number) => void;
  onBeginDrag: (column: WheelColumnName) => void;
  onEndDrag: (column: WheelColumnName, nextIndex: number, velocityY: number) => void;
  onMomentumBegin: (column: WheelColumnName) => void;
  onMomentumEnd: (column: WheelColumnName, nextIndex: number) => void;
  onPressItem: (column: WheelColumnName, nextIndex: number, scrollView: React.ComponentRef<typeof ScrollView> | null) => void;
}) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const maxIndex = values.length - 1;

  return (
    <View style={styles.columnCard}>
      <Text style={styles.columnTitle}>{title}</Text>
      <View style={styles.wheelWrap}>
        <View pointerEvents="none" testID={bandTestID} style={styles.selectionBand} />
        <ScrollView
          ref={scrollRef}
          testID={columnTestID}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          snapToInterval={ROW_HEIGHT}
          decelerationRate="fast"
          contentOffset={{ x: 0, y: initialValue * ROW_HEIGHT }}
          contentContainerStyle={styles.wheelContent}
          onLayout={() => onLayoutIndex(column, initialValue, scrollRef.current)}
          onScroll={(event: NativeSyntheticEvent<NativeScrollEvent>) =>
            onScrollIndex(column, snapIndex(event.nativeEvent.contentOffset.y, maxIndex))
          }
          scrollEventThrottle={16}
          onScrollBeginDrag={() => onBeginDrag(column)}
          onScrollEndDrag={(event: NativeSyntheticEvent<NativeScrollEvent>) =>
            onEndDrag(
              column,
              snapIndex(event.nativeEvent.contentOffset.y, maxIndex),
              Math.abs(event.nativeEvent.velocity?.y ?? 0)
            )
          }
          onMomentumScrollBegin={() => onMomentumBegin(column)}
          onMomentumScrollEnd={(event: NativeSyntheticEvent<NativeScrollEvent>) =>
            onMomentumEnd(column, snapIndex(event.nativeEvent.contentOffset.y, maxIndex))
          }
          style={styles.columnScroll}
        >
          {values.map(item => {
            const active = item === selectedValue;
            const text = pad2(item);
            return (
              <Pressable
                key={item}
                testID={`${itemTestPrefix}-${text}`}
                accessibilityRole="button"
                accessibilityLabel={`${text} ${itemUnitLabel}`}
                accessibilityState={{ selected: active }}
                onPress={() => onPressItem(column, item, scrollRef.current)}
                style={styles.wheelItem}
              >
                <Text style={[styles.wheelText, active && styles.wheelTextActive]}>{text}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

export function PlannerTimeSelector({
  initialValue,
  explicit=false,
  getConflict,
  onCommit,
  onDone,
}: {
  explicit?:boolean;
  initialValue: string;
  getConflict?: (candidateTime: string) => string | null;
  onCommit: (nextTime: string) => void;
  onDone: (nextTime: string) => void;
}) {
  const initial = parseTime(initialValue);
  const [hour, setHour] = useState(initial.hour);
  const [minute, setMinute] = useState(initial.minute);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [waitingSettle, setWaitingSettle] = useState(false);

  const didLayoutRef = useRef({ hour: false, minute: false });
  const draggingRef = useRef({ hour: false, minute: false });
  const momentumRef = useRef({ hour: false, minute: false });
  const confirmedRef=useRef(false);
  const pendingDoneRef = useRef(false);
  const indexRef = useRef({ hour: initial.hour, minute: initial.minute });
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    };
  }, []);

  const clearTimer = () => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  };

  const formatted = `${pad2(hour)}:${pad2(minute)}`;

  const commitIfBothSettled = () => {
    if (
      draggingRef.current.hour ||
      draggingRef.current.minute ||
      momentumRef.current.hour ||
      momentumRef.current.minute
    ) {
      return;
    }
    const shouldDone = pendingDoneRef.current;
    pendingDoneRef.current = false;
    setWaitingSettle(false);
    if (explicit && !shouldDone) return;

    const candidate = `${pad2(indexRef.current.hour)}:${pad2(indexRef.current.minute)}`;
    const conflict = getConflict?.(candidate) ?? null;
    if (conflict) {
      setConflictError(conflict);
      return;
    }
    setConflictError(null);
    onCommit(candidate);
    if (shouldDone) {
      onDone(candidate);
    }
  };

  const handleConfirmPress = () => {
    if(explicit && confirmedRef.current)return;
    if (
      draggingRef.current.hour ||
      draggingRef.current.minute ||
      momentumRef.current.hour ||
      momentumRef.current.minute
    ) {
      pendingDoneRef.current = !explicit;
      setWaitingSettle(true);
      return;
    }
    const candidate = `${pad2(indexRef.current.hour)}:${pad2(indexRef.current.minute)}`;
    const conflict = getConflict?.(candidate) ?? null;
    if (conflict) {
      setConflictError(conflict);
      return;
    }
    setConflictError(null);
    confirmedRef.current=true;
    onCommit(candidate);
    onDone(candidate);
  };

  const setColumnIndex = (column: WheelColumnName, nextIndex: number) => {
    indexRef.current[column] = nextIndex;
    if (column === 'hour') setHour(nextIndex);
    else setMinute(nextIndex);
  };

  const onLayoutIndex = (
    column: WheelColumnName,
    initialIndex: number,
    scrollView: React.ComponentRef<typeof ScrollView> | null
  ) => {
    if (didLayoutRef.current[column]) return;
    didLayoutRef.current[column] = true;
    scrollView?.scrollTo?.({ y: initialIndex * ROW_HEIGHT, animated: false });
  };

  const onScrollIndex = (column: WheelColumnName, nextIndex: number) => {
    setColumnIndex(column, nextIndex);
  };

  const onBeginDrag = (column: WheelColumnName) => {
    clearTimer();
    draggingRef.current[column] = true;
    momentumRef.current[column] = false;
  };

  const onEndDrag = (column: WheelColumnName, nextIndex: number, velocityY: number) => {
    draggingRef.current[column] = false;
    setColumnIndex(column, nextIndex);
    if (velocityY > 0.05) {
      momentumRef.current[column] = true;
      return;
    }
    clearTimer();
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      commitIfBothSettled();
    }, 40);
  };

  const onMomentumBegin = (column: WheelColumnName) => {
    clearTimer();
    momentumRef.current[column] = true;
  };

  const onMomentumEnd = (column: WheelColumnName, nextIndex: number) => {
    clearTimer();
    draggingRef.current[column] = false;
    momentumRef.current[column] = false;
    setColumnIndex(column, nextIndex);
    commitIfBothSettled();
  };

  const onPressItem = (
    column: WheelColumnName,
    nextIndex: number,
    scrollView: React.ComponentRef<typeof ScrollView> | null
  ) => {
    clearTimer();
    scrollView?.scrollTo?.({ y: nextIndex * ROW_HEIGHT, animated: true });
    setColumnIndex(column, nextIndex);
    commitIfBothSettled();
  };

  return (
    <View testID="planner-time-selector" style={styles.selector}>
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" contentContainerStyle={{gap: spacing.xs}}>
        <View style={styles.previewBox}>
          <Text style={styles.previewLabel}>Giờ đã chọn (24 giờ)</Text>
          <Text testID="planner-time-preview" style={styles.previewValue}>{formatted}</Text>
        </View>

        <View testID="planner-time-columns" style={styles.columns}>
          <TimeWheelColumn
            column="hour"
            title="Giờ"
            columnTestID="time-hour-column"
            bandTestID="time-hour-selection-band"
            itemTestPrefix="time-hour"
            itemUnitLabel="giờ"
            values={HOURS}
            selectedValue={hour}
            initialValue={initial.hour}
            onLayoutIndex={onLayoutIndex}
            onScrollIndex={onScrollIndex}
            onBeginDrag={onBeginDrag}
            onEndDrag={onEndDrag}
            onMomentumBegin={onMomentumBegin}
            onMomentumEnd={onMomentumEnd}
            onPressItem={onPressItem}
          />
          <TimeWheelColumn
            column="minute"
            title="Phút"
            columnTestID="time-minute-column"
            bandTestID="time-minute-selection-band"
            itemTestPrefix="time-minute"
            itemUnitLabel="phút"
            values={MINUTES}
            selectedValue={minute}
            initialValue={initial.minute}
            onLayoutIndex={onLayoutIndex}
            onScrollIndex={onScrollIndex}
            onBeginDrag={onBeginDrag}
            onEndDrag={onEndDrag}
            onMomentumBegin={onMomentumBegin}
            onMomentumEnd={onMomentumEnd}
            onPressItem={onPressItem}
          />
        </View>

      </ScrollView>
      {conflictError ? (
        <Text testID="time-picker-conflict" accessibilityRole="alert" style={styles.conflictText}>
          {conflictError}
        </Text>
      ) : null}

      <AppButton
        testID="confirm-time-picker"
        label={explicit?'Xong':'Xác nhận'}
        loading={waitingSettle}
        onPress={handleConfirmPress}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  triggerBlock: { gap: spacing.xs },
  fieldLabel: { ...typography.caption, color: palette.textSecondary },
  triggerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  trigger: {
    flex: 1,
    minHeight: layout.minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.canvas,
  },
  triggerPressed: { backgroundColor: palette.surfaceSubtle },
  triggerText: { ...typography.body, color: palette.textPrimary, flex: 1 },
  placeholderText: { color: palette.textSecondary },
  actionHint: { ...typography.label, color: palette.primary },
  clearButton: {
    width: layout.minimumTouchTarget,
    height: layout.minimumTouchTarget,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selector: { flexShrink: 1, gap: spacing.xs, padding: spacing.sm },
  previewBox: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: palette.brandSoft,
    borderWidth: 1,
    borderColor: palette.border,
    gap: spacing.sm,
  },
  previewLabel: { ...typography.caption, color: palette.textSecondary },
  previewValue: { fontFamily: fontFamily.bold, fontWeight: '700', fontSize: 28, lineHeight: 34, color: palette.primary },
  columns: { flexDirection: 'row', gap: spacing.sm },
  columnCard: {
    flex: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    overflow: 'hidden',
  },
  columnTitle: {
    ...typography.label,
    color: palette.textSecondary,
    textAlign: 'center',
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    backgroundColor: palette.canvas,
  },
  wheelWrap: { position: 'relative', height: WHEEL_HEIGHT },
  selectionBand: {
    position: 'absolute',
    top: ROW_HEIGHT,
    left: 0,
    right: 0,
    height: ROW_HEIGHT,
    backgroundColor: palette.brandSoft,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: palette.primary,
  },
  columnScroll: { height: WHEEL_HEIGHT },
  wheelContent: { paddingVertical: ROW_HEIGHT },
  wheelItem: {
    height: ROW_HEIGHT,
    minHeight: layout.minimumTouchTarget,
    minWidth: layout.minimumTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelText: { ...typography.body, color: palette.textSecondary },
  wheelTextActive: { fontFamily: fontFamily.bold, fontWeight: '700', fontSize: 18, color: palette.primary },
  conflictText: { ...typography.bodySmall, color: palette.dangerText },
});
