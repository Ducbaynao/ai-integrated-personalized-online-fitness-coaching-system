import { vibrationEnabled } from '@/design-system/feedback';
import { useAppearance } from '@/design-system/appearance';
import { Pressable, Text, View } from '@/design-system/surfaces';
import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, Vibration, ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { useTabCommands } from '@/features/daily-diary/StudentTabShellContext';
import { bodyValueLabel } from './bodyMetricData';

const dial = colors.weightDial;
const PX_PER_KG = 16;
const HALF_KG_RADIUS = 40;
const HEIGHT_RAIL_HEIGHT = 290;
const HEIGHT_THUMB_INSET = 10;
const HEIGHT_TRACK_SPAN = HEIGHT_RAIL_HEIGHT - HEIGHT_THUMB_INSET * 2;
const HEIGHT_LONG_PRESS_MS = 260;

type RailRect = { left: number; top: number; width: number; height: number };

const WeightTickStrip = memo(function WeightTickStrip({
  ticks,
  stripCenter,
  stripAnimatedStyle,
}: {
  ticks: number[];
  stripCenter: number;
  stripAnimatedStyle: ReturnType<typeof useAnimatedStyle>;
}) {
  const {dark} = useAppearance();
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, stripAnimatedStyle]}>
      {ticks.map((kg) => (
        <View
          key={kg}
          testID={`weight-tick-${kg}`}
          style={[
            styles.weightTick,
            {
              transform: [{ translateX: (kg - stripCenter) * PX_PER_KG - 0.5 }],
              height: kg % 5 === 0 ? 24 : kg % 1 === 0 ? 17 : 11,
              backgroundColor: dark ? (kg % 5 === 0 ? "#B6ADDF" : "#77769F") : kg % 5 === 0 ? dial.major : dial.tick,
            },
          ]}
        >
          {kg % 5 === 0 ? <Text style={styles.weightNumber}>{kg}</Text> : null}
        </View>
      ))}
    </Animated.View>
  );
});

const HeightRailVisual = memo(function HeightRailVisual({
  thumbRatioSV,
  liftedSV,
  hideWhenLifted = false,
}: {
  thumbRatioSV: SharedValue<number>;
  liftedSV: SharedValue<number>;
  hideWhenLifted?: boolean;
}) {
  const {dark} = useAppearance();
  const railVisibilityStyle = useAnimatedStyle(() => ({
    opacity: hideWhenLifted && liftedSV.value > 0.5 ? 0 : 1,
  }));

  const thumbWrapStyle = useAnimatedStyle(() => {
    const topPx = HEIGHT_THUMB_INSET + Math.max(0, Math.min(1, thumbRatioSV.value)) * HEIGHT_TRACK_SPAN;
    return {
      transform: [{ translateY: topPx }],
    };
  });

  const thumbCircleStyle = useAnimatedStyle(() => {
    const scale = liftedSV.value > 0.5 ? 1.32 : 1;
    return {
      transform: [{ scale }],
    };
  });

  return (
    <Animated.View pointerEvents="none" style={[styles.heightRailInner, railVisibilityStyle]}>
      <View style={styles.heightTicksColumn}>
        {Array.from({ length: 24 }, (_, i) => (
          <View key={i} style={[styles.heightTick, i % 5 === 0 && styles.heightTickMajor, dark && {backgroundColor:i%5===0 ? "#C5B5FF" : "#7A789A"}]} />
        ))}
      </View>
      <View style={[styles.heightTrack,dark && {backgroundColor:"#928DBE"}]} />
      <Animated.View style={[styles.heightThumbHitArea, thumbWrapStyle]}>
        <Animated.View style={[styles.heightThumb, dark && {backgroundColor:"#C6B5FF", borderColor:"#524479"}, thumbCircleStyle]} />
      </Animated.View>
    </Animated.View>
  );
});

function HeightDragOverlay({
  railRect,
  thumbRatioSV,
  liftedSV,
  subscribePopup,
  initialValue,
}: {
  railRect: RailRect | null;
  thumbRatioSV: SharedValue<number>;
  liftedSV: SharedValue<number>;
  subscribePopup: (listener: (val: number) => void) => () => void;
  initialValue: number;
}) {
  const [popupValue, setPopupValue] = useState(initialValue);

  useEffect(() => subscribePopup(setPopupValue), [subscribePopup]);

  const formatted = Number.isInteger(popupValue)
    ? String(popupValue)
    : popupValue.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  return (
    <View testID="height-drag-overlay" pointerEvents="none" style={styles.overlayBackdrop}>
      {railRect ? (
        <View
          style={[
            styles.overlayRailHighlight,
            {
              left: railRect.left,
              top: railRect.top,
              width: railRect.width,
              height: railRect.height,
            },
          ]}
        >
          <HeightRailVisual thumbRatioSV={thumbRatioSV} liftedSV={liftedSV} />
        </View>
      ) : null}
      <View testID="height-drag-popup" style={styles.overlayPopup}>
        <Text style={styles.overlayPopupLabel}>Chiều cao</Text>
        <View style={styles.overlayPopupValueRow}>
          <Text style={styles.overlayPopupValue}>{formatted}</Text>
          <Text style={styles.overlayPopupUnit}>cm</Text>
        </View>
      </View>
    </View>
  );
}

/** UI-thread Gesture Handler + Reanimated ruler; commits at most once on valid release. */
export function MetricRuler({
  label,
  value,
  pendingValue,
  min,
  max,
  vertical = false,
  disabled,
  isCurrent,
  onPreviewLock,
  onScrollLock,
  onManual,
  onCommit,
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  vertical?: boolean;
  disabled: boolean;
  pendingValue?: number;
  isCurrent: () => boolean;
  onPreviewLock: (locked: boolean) => void;
  onScrollLock?: (locked: boolean) => void;
  onManual: () => void;
  onCommit: (value: number) => void;
}) {
  const { dark } = useAppearance();
  const dialSurface = dark ? {top:"#24243D",highlight:"#363550",base:"#242437"} : dial;
  const tabShell = useTabCommands();
  const setOverlay = tabShell?.setOverlay;
  const shellRef = tabShell?.shellRef;
  const owner = useMemo(() => ({ disabled }), [disabled]);
  const isCurrentRef = useRef(isCurrent);
  useEffect(() => {
    isCurrentRef.current = isCurrent;
  }, [isCurrent]);
  const checkCurrent = useCallback(() => isCurrentRef.current(), []);

  const [preview, setPreview] = useState<{ value: number; owner: object } | null>(null);
  const [localOverlayVisible, setLocalOverlayVisible] = useState(false);

  const isDraggingRef = useRef(false);
  const awaitingSaveRef = useRef(false);
  const prevDisabledRef = useRef(disabled);
  const dragSessionRef = useRef<{ owner: object; start: number; changed: boolean; value: number } | null>(null);
  const railRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const popupListenersRef = useRef<Set<(val: number) => void>>(new Set());

  const defaultIdle = Math.max(min, Math.min(max, vertical ? 170 : 70));
  const settledProp = pendingValue ?? value;
  const shown = !disabled && preview?.owner === owner ? preview.value : settledProp;
  const anchorValue = Math.max(min, Math.min(max, shown ?? defaultIdle));


  const weightStartSV = useSharedValue(anchorValue);
  const weightLastStepSV = useSharedValue(anchorValue);
  const weightChangedSV = useSharedValue(false);

  const initialHeightRatio = max > min ? (max - anchorValue) / (max - min) : 0.5;
  const heightThumbRatioSV = useSharedValue(initialHeightRatio);
  const heightLiftedSV = useSharedValue(0);
  const heightStartSV = useSharedValue(anchorValue);
  const heightLastStepSV = useSharedValue(anchorValue);
  const heightChangedSV = useSharedValue(false);

  useEffect(() => {
    if (!isDraggingRef.current && !awaitingSaveRef.current) {
      weightStartSV.set(anchorValue);
      weightLastStepSV.set(anchorValue);
      heightStartSV.set(anchorValue);
      heightLastStepSV.set(anchorValue);
      heightThumbRatioSV.set(max > min ? (max - anchorValue) / (max - min) : 0.5);
    }
    // Reanimated SharedValues are stable handles and intentionally omitted from deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorValue, min, max, disabled]);

  const subscribePopup = useCallback((listener: (val: number) => void) => {
    popupListenersRef.current.add(listener);
    return () => {
      popupListenersRef.current.delete(listener);
    };
  }, []);

  const notifyPopup = useCallback((val: number) => {
    popupListenersRef.current.forEach((listener) => listener(val));
  }, []);

  const clearOverlay = useCallback(() => {
    setOverlay?.(null);
    setLocalOverlayVisible(false);
  }, [setOverlay]);

  const releaseAllLocks = useCallback(() => {
    onPreviewLock(false);
    onScrollLock?.(false);
  }, [onPreviewLock, onScrollLock]);

  const cancelActiveGesture = useCallback(() => {
    isDraggingRef.current = false;
    awaitingSaveRef.current = false;
    dragSessionRef.current = null;
    weightLastStepSV.set(weightStartSV.value);
    weightChangedSV.set(false);
    heightLiftedSV.set(0);
    heightChangedSV.set(false);
    heightThumbRatioSV.set(max > min ? (max - anchorValue) / (max - min) : 0.5);
    setPreview(null);
    clearOverlay();
    releaseAllLocks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorValue, clearOverlay, max, min, releaseAllLocks]);

  // Clear preview if save completes (disabled true -> false) or value updates from server
  useEffect(() => {
    const wasDisabled = prevDisabledRef.current;
    prevDisabledRef.current = disabled;
    if (disabled && isDraggingRef.current) {
      cancelActiveGesture();
      return;
    }
    if (wasDisabled && !disabled && awaitingSaveRef.current) {
      awaitingSaveRef.current = false;
      setPreview(null);
    }
  }, [disabled, cancelActiveGesture]);

  useEffect(() => {
    if (!isDraggingRef.current && awaitingSaveRef.current && settledProp != null) {
      awaitingSaveRef.current = false;
      setPreview(null);
    }
  }, [settledProp]);

  // Cancel cleanly when app goes to background or inactive
  useEffect(() => {
    const sub = AppState.addEventListener?.('change', (nextState) => {
      if (nextState !== 'active' && isDraggingRef.current) {
        cancelActiveGesture();
      }
    });
    return () => sub?.remove?.();
  }, [cancelActiveGesture]);

  useLayoutEffect(() => {
    return () => {
      isDraggingRef.current = false;
      awaitingSaveRef.current = false;
      dragSessionRef.current = null;
      setOverlay?.(null);
      onPreviewLock(false);
      onScrollLock?.(false);
    };
  }, [owner, setOverlay, onPreviewLock, onScrollLock]);

  const beginWeightDrag = useCallback(() => {
    if (disabled || !checkCurrent()) return;
    isDraggingRef.current = true;
    awaitingSaveRef.current = false;
    const start = anchorValue;
    dragSessionRef.current = { owner, start, changed: false, value: start };
    onPreviewLock(true);
    onScrollLock?.(true);
  }, [anchorValue, checkCurrent, disabled, onPreviewLock, onScrollLock, owner]);

  const updateWeightStep = useCallback(
    (nextVal: number) => {
      const session = dragSessionRef.current;
      if (!session || session.owner !== owner || !checkCurrent()) return;
      session.changed = true;
      session.value = nextVal;
      setPreview({ value: nextVal, owner });
    },
    [checkCurrent, owner],
  );

  const finishWeightDrag = useCallback(
    (finalVal: number, committedSuccess: boolean) => {
      const session = dragSessionRef.current;
      isDraggingRef.current = false;
      dragSessionRef.current = null;
      releaseAllLocks();
      if (!session || session.owner !== owner || !committedSuccess || !isCurrent()) {
        awaitingSaveRef.current = false;
        setPreview(null);
        return;
      }
      const changed = session.changed || finalVal !== session.start;
      if (changed && (value === null || finalVal !== value)) {
        weightStartSV.set(finalVal);
        awaitingSaveRef.current = true;
        setPreview({ value: finalVal, owner });
        onCommit(finalVal);
      } else {
        awaitingSaveRef.current = false;
        setPreview(null);
      }
    },
    [isCurrent, onCommit, owner, releaseAllLocks, value, weightStartSV],
  );

  const showHeightOverlay = (initialHeight: number) => {
    const mountWithRect = (rect: RailRect | null) => {
      if (!isDraggingRef.current || !isCurrent()) return;
      const overlayNode = (
        <HeightDragOverlay
          railRect={rect}
          thumbRatioSV={heightThumbRatioSV}
          liftedSV={heightLiftedSV}
          subscribePopup={subscribePopup}
          initialValue={initialHeight}
        />
      );
      if (setOverlay) {
        setOverlay(overlayNode);
      } else {
        setLocalOverlayVisible(true);
      }
    };

    const railNode = railRef.current;
    const shellNode = shellRef?.current;
    if (railNode && shellNode && typeof railNode.measureInWindow === 'function' && typeof shellNode.measureInWindow === 'function') {
      try {
        shellNode.measureInWindow((sx: number, sy: number) => {
          railNode.measureInWindow((rx: number, ry: number, rw: number, rh: number) => {
            mountWithRect({ left: rx - sx, top: ry - sy, width: rw, height: rh });
          });
        });
        return;
      } catch {
        // Fall through to centered popup without clone.
      }
    }
    if (railNode && typeof railNode.measureInWindow === 'function' && setOverlay) {
      try {
        railNode.measureInWindow((left: number, top: number, width: number, height: number) => mountWithRect({ left, top, width, height }));
        return;
      } catch {
        // Fall through.
      }
    }
    mountWithRect(null);
  };

  const beginHeightDrag = () => {
    if (disabled || !isCurrent()) return;
    isDraggingRef.current = true;
    awaitingSaveRef.current = false;
    const start = anchorValue;
    dragSessionRef.current = { owner, start, changed: false, value: start };
    onPreviewLock(true);
    onScrollLock?.(true);
    if (vibrationEnabled()) {
      try {
        Vibration.vibrate(12);
      } catch {
        /* Ignore haptic failures on unsupported devices. */
      }
    }
    showHeightOverlay(start);
  };

  const updateHeightStep = useCallback(
    (nextVal: number) => {
      const session = dragSessionRef.current;
      if (!session || session.owner !== owner || !isCurrent()) return;
      session.changed = true;
      session.value = nextVal;
      notifyPopup(nextVal);
      setPreview({ value: nextVal, owner });
    },
    [isCurrent, notifyPopup, owner],
  );

  const finishHeightDrag = useCallback(
    (finalVal: number, committedSuccess: boolean) => {
      const session = dragSessionRef.current;
      isDraggingRef.current = false;
      dragSessionRef.current = null;
      heightLiftedSV.set(0);
      clearOverlay();
      releaseAllLocks();
      if (!session || session.owner !== owner || !committedSuccess || !isCurrent()) {
        awaitingSaveRef.current = false;
        heightThumbRatioSV.set(max > min ? (max - anchorValue) / (max - min) : 0.5);
        setPreview(null);
        return;
      }
      const changed = session.changed || finalVal !== session.start;
      if (changed && (value === null || finalVal !== value)) {
        awaitingSaveRef.current = true;
        setPreview({ value: finalVal, owner });
        onCommit(finalVal);
      } else {
        awaitingSaveRef.current = false;
        heightThumbRatioSV.set(max > min ? (max - anchorValue) / (max - min) : 0.5);
        setPreview(null);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [anchorValue, clearOverlay, isCurrent, max, min, onCommit, owner, releaseAllLocks, value],
  );

  const weightGesture = Gesture.Pan()
    .enabled(!disabled)
    .maxPointers(1)
    .activeOffsetX([-6, 6])
    .failOffsetY([-14, 14])
    .shouldCancelWhenOutside(false)
    // Gesture.Pan registers worklets that run on input, never during render.
    // eslint-disable-next-line react-hooks/refs
    .onStart(() => {
      'worklet';

      weightChangedSV.set(false);
      weightLastStepSV.set(weightStartSV.value);
      runOnJS(beginWeightDrag)();
    })
    // eslint-disable-next-line react-hooks/refs
    .onUpdate((e) => {
      'worklet';
      const start = weightStartSV.value;
      const raw = start - e.translationX / PX_PER_KG;
      const clamped = Math.max(min, Math.min(max, Math.round(raw * 10) / 10));
      if (clamped !== weightLastStepSV.value) {
        weightLastStepSV.set(clamped);
        weightChangedSV.set(true);
        runOnJS(updateWeightStep)(clamped);
      }
    })
    // eslint-disable-next-line react-hooks/refs
    .onEnd((_e, success) => {
      'worklet';
      // Commit exactly the tick last displayed, even if the release event drifts.
      runOnJS(finishWeightDrag)(weightLastStepSV.value, Boolean(success));
    })
    // eslint-disable-next-line react-hooks/refs
    .onFinalize((_e, success) => {
      'worklet';
      if (!success) {
        weightLastStepSV.set(weightStartSV.value);
        runOnJS(cancelActiveGesture)();
      }
    });

  const heightGesture = Gesture.Pan()
    .enabled(!disabled)
    .maxPointers(1)
    .activateAfterLongPress(HEIGHT_LONG_PRESS_MS)
    .shouldCancelWhenOutside(false)
    // Gesture.Pan registers worklets that run on input, never during render.
    // eslint-disable-next-line react-hooks/refs
    .onStart(() => {
      'worklet';
      heightLiftedSV.set(1);
      heightChangedSV.set(false);
      heightLastStepSV.set(heightStartSV.value);
      runOnJS(beginHeightDrag)();
    })
    // eslint-disable-next-line react-hooks/refs
    .onUpdate((e) => {
      'worklet';
      const start = heightStartSV.value;
      const raw = start - e.translationY / 4;
      const clamped = Math.max(min, Math.min(max, Math.round(raw * 10) / 10));
      heightThumbRatioSV.set(max > min ? (max - clamped) / (max - min) : 0.5);
      if (clamped !== heightLastStepSV.value) {
        heightLastStepSV.set(clamped);
        heightChangedSV.set(true);
        runOnJS(updateHeightStep)(clamped);
      }
    })
    // eslint-disable-next-line react-hooks/refs
    .onEnd((e, success) => {
      'worklet';
      const start = heightStartSV.value;
      const raw = start - e.translationY / 4;
      const finalVal = Math.max(min, Math.min(max, Math.round(raw * 10) / 10));
      heightLiftedSV.set(0);
      runOnJS(finishHeightDrag)(finalVal, Boolean(success));
    })
    // eslint-disable-next-line react-hooks/refs
    .onFinalize((_e, success) => {
      'worklet';
      heightLiftedSV.set(0);
      if (!success) {
        runOnJS(cancelActiveGesture)();
      }
    });

  const stripCenter = useMemo(() => {
    return Math.round(anchorValue * 2) / 2;
  }, [anchorValue]);

  const ticks = useMemo(() => {
    const count = HALF_KG_RADIUS * 2 * 2 + 1;
    return Array.from({ length: count }, (_, index) => stripCenter - HALF_KG_RADIUS + index / 2).filter(
      (kg) => kg >= min && kg <= max,
    );
  }, [stripCenter, min, max]);

  // Each tick already has (kg - stripCenter) * PX_PER_KG. Translate once.
  const stripAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (stripCenter - weightLastStepSV.value) * PX_PER_KG }],
  }));

  const valueText = shown == null ? 'Chưa có số đo' : `${bodyValueLabel(shown)} ${vertical ? 'cm' : 'kg'}`;

  return (
    <View style={vertical ? styles.verticalContainer : styles.container}>
      {vertical ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Nhập chính xác ${label}`}
          disabled={disabled}
          onPress={() => {
            if (!disabled && isCurrent()) onManual();
          }}
          style={styles.heightReadoutButton}
        >
          <Text style={styles.heightLabel}>{label}</Text>
          <Text accessibilityLiveRegion="polite" style={styles.heightValue}>
            {bodyValueLabel(shown)}
          </Text>
          <Text style={styles.heightUnit}>cm</Text>
        </Pressable>
      ) : (
        <View style={styles.readout}>
          <Text style={styles.weightLabel}>{label}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Nhập chính xác ${label}`}
            disabled={disabled}
            onPress={() => {
              if (!disabled && isCurrent()) onManual();
            }}
            style={styles.readoutButton}
          >
            <Text accessibilityLiveRegion="polite" style={styles.weightValue}>
              {bodyValueLabel(shown)}
              <Text style={styles.weightUnit}> kg</Text>
            </Text>
          </Pressable>
        </View>
      )}
      <GestureDetector gesture={vertical ? heightGesture : weightGesture}>
        <View
          ref={vertical ? railRef : undefined}
          testID={vertical ? 'height-ruler' : 'weight-ruler'}
          accessibilityRole={Platform.OS === 'web' && shown == null ? 'text' : 'adjustable'}
          {...(Platform.OS === 'web' && shown != null
            ? {
                'aria-valuemin': min,
                'aria-valuemax': max,
                'aria-valuenow': shown,
                'aria-valuetext': valueText,
                tabIndex: disabled ? -1 : 0,
                onKeyDown: ((event) => {
                  if (disabled || !isCurrent()) return;
                  const key = event.nativeEvent.key;
                  if (key === 'Enter') {
                    event.preventDefault();
                    onManual();
                    return;
                  }
                  const step = ['ArrowUp', 'ArrowRight'].includes(key)
                    ? 0.1
                    : ['ArrowDown', 'ArrowLeft'].includes(key)
                      ? -0.1
                      : 0;
                  if (step && shown != null) {
                    event.preventDefault();
                    onCommit(Math.max(min, Math.min(max, Math.round((shown + step) * 10) / 10)));
                  }
                }) as NonNullable<React.ComponentProps<typeof View>['onKeyDown']>,
              }
            : {})}
          accessibilityLabel={
            vertical
              ? `${label} · ${valueText}. Nhấn giữ nút tròn để kéo lên xuống; chạm chỉ số để nhập chính xác.`
              : `${label} · ${valueText}. Trượt ngang để chọn; chạm chỉ số để nhập chính xác.`
          }
          accessibilityValue={
            Platform.OS === 'web'
              ? undefined
              : shown == null
                ? { text: valueText }
                : { min, max, now: shown, text: valueText }
          }
          accessibilityState={{ disabled }}
          onAccessibilityAction={(event) => {
            if (disabled || !isCurrent()) return;
            if (event.nativeEvent.actionName === 'activate') onManual();
          }}
          accessibilityActions={[{ name: 'activate', label: 'Nhập chính xác' }]}
          style={[vertical ? styles.vertical : styles.dial, Platform.OS === 'web' && webRulerStyle, disabled && { opacity: dark ? 0.8 : 0.5 }]}
        >
          {!vertical ? (
            <Svg pointerEvents="none" width="100%" height="100%" style={StyleSheet.absoluteFill}>
              <Defs>
                <LinearGradient id="weight-background" x1="0" y1="0" x2="0" y2="1">
                  <Stop stopColor={dialSurface.top} />
                  <Stop offset={0.18} stopColor={dialSurface.highlight} />
                  <Stop offset={1} stopColor={dialSurface.base} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#weight-background)" />
            </Svg>
          ) : null}
          {vertical ? (
            <HeightRailVisual thumbRatioSV={heightThumbRatioSV} liftedSV={heightLiftedSV} hideWhenLifted />
          ) : (
            <WeightTickStrip ticks={ticks} stripCenter={stripCenter} stripAnimatedStyle={stripAnimatedStyle} />
          )}
          {!vertical ? (
            <Svg pointerEvents="none" width="100%" height="100%" style={StyleSheet.absoluteFill}>
              <Defs>
                <LinearGradient id="weight-fade">
                  <Stop stopColor={dialSurface.base} stopOpacity={0.86} />
                  <Stop offset={0.2} stopColor={dialSurface.base} stopOpacity={0} />
                  <Stop offset={0.8} stopColor={dialSurface.base} stopOpacity={0} />
                  <Stop offset={1} stopColor={dialSurface.base} stopOpacity={0.86} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#weight-fade)" />
            </Svg>
          ) : null}
          {!vertical && shown != null ? <View pointerEvents="none" style={styles.needle} /> : null}
          {!vertical && shown != null ? <View pointerEvents="none" style={styles.needleTip} /> : null}
        </View>
      </GestureDetector>
      {vertical && localOverlayVisible && !setOverlay ? (
        <View pointerEvents="none" style={styles.localOverlayFallback}>
          <HeightDragOverlay
            railRect={null}
            thumbRatioSV={heightThumbRatioSV}
            liftedSV={heightLiftedSV}
            subscribePopup={subscribePopup}
            initialValue={anchorValue}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 7, marginTop: 8, marginLeft: 12, marginRight: 35 },
  verticalContainer: { width: 44, alignItems: 'center', gap: 8, paddingTop: 4 },
  heightReadoutButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  heightLabel: { ...typography.caption, fontSize: 12, lineHeight: 15, color: '#625D76', textAlign: 'center', marginBottom: 4 },
  heightValue: { ...typography.h3, fontSize: 16, lineHeight: 20, fontWeight: '600', color: '#564C6C', textAlign: 'center' },
  heightUnit: { ...typography.caption, fontSize: 12, lineHeight: 15, color: '#625D76', textAlign: 'center' },
  weightLabel: { ...typography.caption, fontSize: 12, color: '#625D76' },
  weightValue: { ...typography.h3, fontSize: 19, fontWeight: '600', letterSpacing: -0.5, color: '#564C6C' },
  weightUnit: { ...typography.caption, fontSize: 11, color: '#625D76', fontWeight: '400' },
  readout: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  readoutButton: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' },
  dial: { height: 70, overflow: 'hidden', borderRadius: 14, borderWidth: 1, borderColor: dial.border, backgroundColor: dial.base },
  weightTick: { position: 'absolute', left: '50%', top: 10, width: 1 },
  weightNumber: { ...typography.caption, position: 'absolute', top: 28, left: -23.5, width: 48, textAlign: 'center', fontSize: 11, color: dial.number },
  needleTip: { position: 'absolute', left: '50%', marginLeft: -5, top: 4, borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 7, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: dial.needleTip },
  needle: { width: 2, backgroundColor: dial.needle, position: 'absolute', left: '50%', marginLeft: -1, top: 4, bottom: 34 },
  vertical: { height: HEIGHT_RAIL_HEIGHT, width: 44, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  heightRailInner: { width: 44, height: '100%', position: 'relative', alignItems: 'center', justifyContent: 'center' },
  heightTicksColumn: { position: 'absolute', left: 16, top: 4, bottom: 4, width: 12, justifyContent: 'space-between' },
  heightTick: { width: 12, height: 1, backgroundColor: '#D9D1E3' },
  heightTickMajor: { width: 14, backgroundColor: '#C5B8D4' },
  heightTrack: { position: 'absolute', left: 20, top: 2, bottom: 2, width: 3, borderRadius: 2, backgroundColor: '#D2C5E0' },
  heightThumbHitArea: {
    position: 'absolute',
    left: 0,
    top: -22,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heightThumb: {
    width: 17,
    height: 17,
    borderRadius: 8.5,
    borderWidth: 3,
    borderColor: palette.canvas,
    backgroundColor: '#9D83BE',
    shadowColor: '#5B40A8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  overlayBackdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(20, 14, 34, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayRailHighlight: {
    position: 'absolute',
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  overlayPopup: {
    minWidth: 176,
    paddingHorizontal: 26,
    paddingVertical: 18,
    borderRadius: 22,
    backgroundColor: colors.neutral[0],
    borderWidth: 1,
    borderColor: '#E5DCFA',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#251842',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 10,
  },
  overlayPopupLabel: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    color: palette.textSecondary,
    marginBottom: 4,
  },
  overlayPopupValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  overlayPopupValue: {
    ...typography.h1,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '700',
    color: palette.primary,
    fontVariant: ['tabular-nums'],
  },
  overlayPopupUnit: {
    ...typography.label,
    fontSize: 16,
    fontWeight: '600',
    color: palette.textSecondary,
  },
  localOverlayFallback: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    zIndex: 50,
  },
});

const webRulerStyle: ViewStyle & { touchAction: 'none' } = { touchAction: 'none' };
