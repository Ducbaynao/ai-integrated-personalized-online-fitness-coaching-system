import Reanimated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming, Easing as UIEasing } from 'react-native-reanimated';
import { useMotion } from '@/design-system/feedback';
import { View, AnimatedView } from '@/design-system/surfaces';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, type LayoutChangeEvent } from 'react-native';
import { Navigator, type NavigationAction, type TabNavigationState } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useAuth } from '@/features/auth/AuthContext';
import { StudentBottomNav } from '@/design-system/components/StudentBottomNav';
import { useChatKeyboard } from '@/features/chatbot/useChatKeyboard';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import {
  getStudentTabByRouteName,
  StudentTabShellProvider,
  useStudentTabShell,
  type StudentTabKey,
} from './StudentTabShellContext';

const TAB_TO_ROUTE_NAME: Record<StudentTabKey, string> = {
  home: 'index',
  personalize: 'personalize',
  chatbot: 'chatbot',
  messages: 'messages',
  profile: 'profile',
};

type DescriptorMap = Record<string, { render: () => React.ReactNode } | undefined>;
type StudentTabNavState = TabNavigationState<Record<string, object | undefined>>;

type ViewportProps = {
  state: StudentTabNavState;
  descriptors: DescriptorMap;
  dispatch: (action: NavigationAction) => void;
  isStudent: boolean;
  initialWidth?: number;
};

type TransitionState = {
  key: number;
  fromIndex: number;
  toIndex: number;
  dir: 1 | -1;
  startP: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function clampDragOffset(tx: number, activeIndex: number, lastIndex: number, width: number) {
  let next = tx;
  if (activeIndex === 0 && next > 0) next = 0;
  if (activeIndex === lastIndex && next < 0) next = 0;
  return clamp(next, -width, width);
}

function TabViewportBody({
  state,
  descriptors,
  dispatch,
  isStudent,
  initialWidth = 0,
}: ViewportProps) {
  const tabShell = useStudentTabShell();
  const swipeLocked = tabShell?.swipeLocked ?? false;
  const overlay = tabShell?.overlay ?? null;
  const shellRef = tabShell?.shellRef;
  const routes = state.routes;
  const activeRoute = routes[state.index];
  // SDK 58 creates state.routes lazily, in visit order. Only routeNames defines tab order.
  const tabOrder = state.routeNames;
  const activeIndex = Math.max(0, tabOrder.indexOf(activeRoute?.name ?? 'index'));
  const activeKey = activeRoute?.key ?? '';
  const activeTab = getStudentTabByRouteName(activeRoute?.name ?? 'index');
  const keyboardVisible = useChatKeyboard();

  const [visitedKeys, setVisitedKeys] = useState<Record<string, true>>(() =>
    activeKey ? { [activeKey]: true } : {}
  );
  if (activeKey && !visitedKeys[activeKey]) {
    setVisitedKeys((prev) => ({ ...prev, [activeKey]: true }));
  }

  const [containerWidth, setContainerWidth] = useState(initialWidth);
  const reduceMotion = !useMotion();
  const nativeDrag = useSharedValue(0);
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateX: nativeDrag.get() }] }));
  const [dragX] = useState(() => new Animated.Value(0));
  const [progress] = useState(() => new Animated.Value(1));
  const [swipeReleasePx, setSwipeReleasePx] = useState(0);
  const animRef = useRef<Animated.CompositeAnimation | null>(null);
  const viewportRef = useRef<React.ComponentRef<typeof View>>(null);
  const suppressWebSwipeClick = useRef(false);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const viewport = viewportRef.current as unknown as HTMLElement | null;
    if (!viewport) return;
    const resetPointer = () => { suppressWebSwipeClick.current = false; };
    const cancelSwipeClick = (event: MouseEvent) => {
      // RN Web Pressable can emit a click after the parent Pan has already won.
      // Capture it before it opens a child detail from the outgoing tab.
      if (!suppressWebSwipeClick.current || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    };
    viewport.addEventListener('pointerdown', resetPointer, true);
    viewport.addEventListener('click', cancelSwipeClick, true);
    return () => {
      viewport.removeEventListener('pointerdown', resetPointer, true);
      viewport.removeEventListener('click', cancelSwipeClick, true);
    };
  }, []);

  const [prevActiveIndex, setPrevActiveIndex] = useState(activeIndex);
  const [transition, setTransition] = useState<TransitionState | null>(null);
  const [transitionSeq, setTransitionSeq] = useState(0);

  if (prevActiveIndex !== activeIndex) {
    const dir: 1 | -1 = activeIndex > prevActiveIndex ? 1 : -1;
    const nextSeq = transitionSeq + 1;
    const startP =
      swipeReleasePx && containerWidth > 0
        ? clamp(swipeReleasePx / containerWidth, 0, 1)
        : 0;
    setPrevActiveIndex(activeIndex);
    setTransitionSeq(nextSeq);
    if (swipeReleasePx !== 0) setSwipeReleasePx(0);
    setTransition(
      !reduceMotion && containerWidth > 0
        ? { key: nextSeq, fromIndex: prevActiveIndex, toIndex: activeIndex, dir, startP }
        : null
    );
  }

  useEffect(() => {
    if (swipeLocked || !isStudent) {
      nativeDrag.set(0);
      dragX.setValue(0);
    }
  }, [swipeLocked, isStudent, dragX, nativeDrag]);

  useLayoutEffect(() => {
    animRef.current?.stop();
    nativeDrag.set(0);
    dragX.setValue(0);

    if (!transition || reduceMotion || containerWidth <= 0) {
      progress.setValue(1);
      return;
    }

    const startP = transition.startP;
    progress.setValue(startP);

    const remainingMs = Math.max(110, Math.round(220 * (1 - startP)));
    const transitionKey = transition.key;
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: remainingMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    animRef.current = anim;
    anim.start(({ finished }) => {
      if (finished) {
        setTransition((current) => (current?.key === transitionKey ? null : current));
      }
    });
  }, [transition, containerWidth, reduceMotion, dragX, progress, nativeDrag]);

  useEffect(() => () => animRef.current?.stop(), []);

  const snapDragBack = useCallback(() => {
    setSwipeReleasePx(0);
    if (Platform.OS !== 'web') {
      nativeDrag.set(reduceMotion ? 0 : withTiming(0, { duration: 160, easing: UIEasing.out(UIEasing.cubic) }));
      return;
    }
    Animated.timing(dragX, {
      toValue: 0,
      duration: reduceMotion ? 0 : 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [dragX, nativeDrag, reduceMotion]);

  const handlePanUpdate = useCallback(
    (translationX: number) => {
      if (Platform.OS === 'web') suppressWebSwipeClick.current = true;
      dragX.setValue(clampDragOffset(translationX, activeIndex, tabOrder.length - 1, containerWidth));
    },
    [dragX, activeIndex, tabOrder.length, containerWidth]
  );

  const handlePanEnd = useCallback(
    (translationX: number, velocityX: number) => {
      const tx = clampDragOffset(translationX, activeIndex, tabOrder.length - 1, containerWidth);
      const threshold = Math.max(56, containerWidth * 0.22);
      let delta = 0;
      if ((tx <= -threshold || velocityX <= -450) && activeIndex < tabOrder.length - 1) {
        delta = 1;
      } else if ((tx >= threshold || velocityX >= 450) && activeIndex > 0) {
        delta = -1;
      }

      if (delta !== 0) {
        const targetName = tabOrder[activeIndex + delta];
        if (targetName) {
          setSwipeReleasePx(Math.abs(tx));
          dispatch({ type: 'JUMP_TO', payload: { name: targetName } } as NavigationAction);
          return;
        }
      }
      snapDragBack();
    },
    [activeIndex, tabOrder, containerWidth, dispatch, snapDragBack]
  );

  const handlePanFinalize = useCallback(
    (success: boolean) => {
      if (!success) {
        snapDragBack();
      }
    },
    [snapDragBack]
  );

  // On device the gesture updates the page directly on the UI thread.
  // Only release/cancel crosses to the router. Web retains click suppression.
  const lastIndex = tabOrder.length - 1;
  const panGesture = useMemo(() => {
    if (Platform.OS !== 'web') {
      return Gesture.Pan()
        .enabled(isStudent && !swipeLocked && containerWidth > 0)
        .activeOffsetX([-24, 24])
        .failOffsetY([-12, 12])
        .onUpdate(event => {
          'worklet';
          const min = activeIndex === lastIndex ? 0 : -containerWidth;
          const max = activeIndex === 0 ? 0 : containerWidth;
          nativeDrag.set(Math.max(min, Math.min(max, event.translationX)));
        })
        .onEnd((event, success) => {
          'worklet';
          if (success !== false) runOnJS(handlePanEnd)(event.translationX, event.velocityX);
        })
        .onFinalize((_event, success) => {
          'worklet';
          if (!success) runOnJS(handlePanFinalize)(false);
        });
    }
    return (
      Gesture.Pan()
        .runOnJS(true)
        .enabled(isStudent && !swipeLocked && containerWidth > 0)
        .activeOffsetX([-24, 24])
        .failOffsetY([-12, 12])
        // Gesture.Pan registers this callback; it runs on input, never during render.
        // eslint-disable-next-line react-hooks/refs
        .onUpdate((event) => {
          handlePanUpdate(event.translationX);
        })
        .onEnd((event) => {
          handlePanEnd(event.translationX, event.velocityX);
        })
        .onFinalize((_event, success) => {
          handlePanFinalize(success);
        })
    );
  }, [activeIndex, lastIndex, nativeDrag, isStudent, swipeLocked, containerWidth, handlePanUpdate, handlePanEnd, handlePanFinalize]);

  // The underline follows the same native animation as the visible page, including cancelled swipes.
  const navPosition = useMemo(() => {
    if (reduceMotion || !containerWidth) return undefined;
    return transition
      ? progress.interpolate({ inputRange: [0, 1], outputRange: [transition.fromIndex, transition.toIndex] })
      : dragX.interpolate({
          inputRange: [-containerWidth, containerWidth], outputRange: [activeIndex + 1, activeIndex - 1],
          extrapolate: 'clamp',
        });
  }, [activeIndex, containerWidth, dragX, progress, reduceMotion, transition]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const nextWidth = Math.round(event.nativeEvent.layout.width);
    if (nextWidth > 0 && nextWidth !== containerWidth) {
      setContainerWidth(nextWidth);
    }
  };

  if (!isStudent) {
    return (
      <View style={styles.root}>
        {activeRoute ? descriptors[activeRoute.key]?.render() : null}
      </View>
    );
  }

  return (
    <View ref={shellRef} testID="student-tab-shell" style={styles.root}>
      <GestureDetector gesture={panGesture}>
        <View ref={viewportRef} testID="student-tab-viewport" onLayout={handleLayout} style={styles.viewport}>
          <Reanimated.View style={[styles.root, dragStyle]}>
          {routes.map((route) => {
            const idx = tabOrder.indexOf(route.name);
            if (!visitedKeys[route.key] && idx !== activeIndex) {
              return null;
            }
            const isActive = idx === activeIndex;
            const isLeaving = transition !== null && idx === transition.fromIndex;
            const isEntering = transition !== null && idx === transition.toIndex;
            const visibleInTransition = isEntering || isLeaving;

            let translateX: number | Animated.Value | Animated.AnimatedInterpolation<number> = 0;
            if (transition && containerWidth > 0) {
              if (isEntering) {
                translateX = progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [transition.dir * containerWidth, 0],
                });
              } else if (isLeaving) {
                translateX = progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, -transition.dir * containerWidth],
                });
              }
            } else if (isActive) {
              translateX = dragX;
            }

            // Previously visited neighbours sit just outside the clipped viewport.
            // Their accessibility and pointer events stay disabled during a drag.
            const adjacent = Platform.OS !== 'web' && !transition && containerWidth > 0
              && Math.abs(idx - activeIndex) === 1;
            if (adjacent) translateX = (idx - activeIndex) * containerWidth;
            const isShown = isActive || visibleInTransition || adjacent;
            const tabKey = getStudentTabByRouteName(route.name);

            return (
              <AnimatedView
                key={route.key}
                testID={`student-tab-pane-${tabKey}`}
                pointerEvents={isActive ? 'auto' : 'none'}
                accessibilityElementsHidden={!isActive}
                importantForAccessibility={isActive ? 'yes' : 'no-hide-descendants'}
                aria-hidden={!isActive}
                style={[
                  styles.pane,
                  {
                    opacity: isShown ? 1 : 0,
                    zIndex: isActive ? 2 : isLeaving ? 1 : 0,
                    transform: [{ translateX }],
                  },
                ]}
              >
                {descriptors[route.key]?.render() ?? null}
              </AnimatedView>
            );
          })}
          </Reanimated.View>
        </View>
      </GestureDetector>
      {!keyboardVisible && <StudentBottomNav activeTab={activeTab} position={navPosition} drag={reduceMotion ? undefined : nativeDrag} pageWidth={containerWidth} variant="light" />}
      {overlay ? (
        <View testID="student-tab-overlay" pointerEvents="none" style={styles.overlayLayer}>
          {overlay}
        </View>
      ) : null}
    </View>
  );
}

export function StudentTabViewport(props: ViewportProps) {
  const { state, dispatch } = props;
  const shellRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const routes = state.routes;
  const activeRoute = routes[state.index];
  const activeTab = getStudentTabByRouteName(activeRoute?.name ?? 'index');

  const navigateToTab = useCallback(
    (tab: StudentTabKey) => {
      const targetName = TAB_TO_ROUTE_NAME[tab];
      if (!state.routeNames.includes(targetName)) {
        return;
      }
      dispatch({ type: 'JUMP_TO', payload: { name: targetName } } as NavigationAction);
    },
    [state.routeNames, dispatch]
  );

  if (!props.isStudent) {
    return (
      <View style={styles.root}>
        {activeRoute ? props.descriptors[activeRoute.key]?.render() : null}
      </View>
    );
  }

  return (
    <StudentTabShellProvider activeTab={activeTab} navigateToTab={navigateToTab} shellRef={shellRef}>
      <TabViewportBody {...props} />
    </StudentTabShellProvider>
  );
}

export function StudentTabNavigatorContent() {
  const { user, activeCapability } = useAuth();
  const { state, descriptors, navigation } = Navigator.useContext();
  // This flag enables the shared shell, never Student API authority.
  const isStudent = activeCapability === 'STUDENT' ? Boolean(user?.capabilities?.hasStudentProfile)
    : activeCapability === 'TRAINER' && Boolean(user?.capabilities?.hasTrainerProfile);

  return (
    <StudentTabViewport
      state={state as StudentTabNavState}
      descriptors={descriptors}
      dispatch={navigation.dispatch}
      isStudent={isStudent}
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.canvas },
  viewport: { flex: 1, overflow: 'hidden', backgroundColor: palette.canvas },
  pane: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: palette.canvas },
  overlayLayer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 50, elevation: 50 },
});
