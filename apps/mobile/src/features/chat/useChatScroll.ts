import { useCallback, useEffect, useRef, useState } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from "react-native";

const BOTTOM_THRESHOLD_PX = 48;

export function useChatScroll(orderedMessageIds: readonly string[]) {
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [hasNewMessages, setHasNewMessages] = useState(false);

  const atBottomRef = useRef(true);
  const initializedRef = useRef(false);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const latestIdRef = useRef<string | null>(null);
  const contentHeightRef = useRef(0);
  const viewportHeightRef = useRef(0);
  const scrollYRef = useRef(0);
  const pendingPrependAnchorRef = useRef<{
    prevContentHeight: number;
    prevScrollY: number;
  } | null>(null);

  const scrollToBottom = useCallback((animated = true) => {
    atBottomRef.current = true;
    setHasNewMessages(false);
    scrollRef.current?.scrollToEnd?.({ animated });
  }, []);

  const markLoadingOlder = useCallback(() => {
    pendingPrependAnchorRef.current = {
      prevContentHeight: contentHeightRef.current,
      prevScrollY: scrollYRef.current,
    };
  }, []);

  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    scrollYRef.current = contentOffset.y;
    contentHeightRef.current = contentSize.height;
    viewportHeightRef.current = layoutMeasurement.height;

    const distanceFromBottom =
      contentSize.height - (contentOffset.y + layoutMeasurement.height);
    const isAtBottom = distanceFromBottom <= BOTTOM_THRESHOLD_PX;
    atBottomRef.current = isAtBottom;
    if (isAtBottom) {
      setHasNewMessages(false);
    }
  }, []);

  const onContentSizeChange = useCallback((_width: number, height: number) => {
    const anchor = pendingPrependAnchorRef.current;
    contentHeightRef.current = height;

    if (anchor && height > anchor.prevContentHeight) {
      pendingPrependAnchorRef.current = null;
      const delta = height - anchor.prevContentHeight;
      const targetY = Math.max(0, anchor.prevScrollY + delta);
      scrollYRef.current = targetY;
      scrollRef.current?.scrollTo?.({ y: targetY, animated: false });
      return;
    }

    if (atBottomRef.current) {
      scrollRef.current?.scrollToEnd?.({ animated: false });
    }
  }, []);

  useEffect(() => {
    if (!orderedMessageIds.length) return;

    if (!initializedRef.current) {
      initializedRef.current = true;
      knownIdsRef.current = new Set(orderedMessageIds);
      latestIdRef.current = orderedMessageIds[orderedMessageIds.length - 1] ?? null;
      atBottomRef.current = true;
      setHasNewMessages(false);
      scrollRef.current?.scrollToEnd?.({ animated: false });
      return;
    }

    const prevLatestId = latestIdRef.current;
    const prevLatestIndex = prevLatestId ? orderedMessageIds.indexOf(prevLatestId) : -1;
    let appendedNew = false;

    for (let i = 0; i < orderedMessageIds.length; i++) {
      const id = orderedMessageIds[i];
      if (!knownIdsRef.current.has(id)) {
        knownIdsRef.current.add(id);
        if (prevLatestIndex === -1 || i > prevLatestIndex) {
          appendedNew = true;
        }
      }
    }

    latestIdRef.current = orderedMessageIds[orderedMessageIds.length - 1] ?? prevLatestId;

    if (!appendedNew) {
      return;
    }

    if (atBottomRef.current) {
      scrollRef.current?.scrollToEnd?.({ animated: true });
    } else {
      setHasNewMessages(true);
    }
  }, [orderedMessageIds]);

  return {
    scrollRef,
    hasNewMessages,
    onScroll,
    onContentSizeChange,
    scrollToBottom,
    markLoadingOlder,
  };
}
