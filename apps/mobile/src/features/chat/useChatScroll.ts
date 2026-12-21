import {chatMotionEnabled} from './MotionSurface';
import { emitChatDiagnostic } from './chatDiagnostics';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Keyboard, Platform, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView, type View, type ViewStyle } from 'react-native';

const BOTTOM_THRESHOLD_PX = 48;
const HISTORY_THRESHOLD_PX = 160;
const manualAnchorStyle: ViewStyle & { overflowAnchor: 'none' } = { overflowAnchor: 'none' };
type Node = Pick<React.ComponentRef<typeof View>, 'measureInWindow'> & {
  getBoundingClientRect?: () => { top: number; width: number; height: number };
};
type Rect = { y: number; height: number };
export type ChatPagination = {
  enabled: boolean; hasMore: boolean; isFetching: boolean; isError: boolean;
  /** false: silent cancellation/refetch completed without adding the requested page. */
  pageKey: string; fetchOlder: () => Promise<unknown>;
};
function measure(node: Node | null | undefined): Promise<Rect | null> {
  // Web must correct in the layout commit/microtask, before a timer permits paint.
  if (Platform.OS === 'web' && node?.getBoundingClientRect) {
    const rect = node.getBoundingClientRect();
    return Promise.resolve(rect.width > 0 && rect.height > 0 ? { y: rect.top, height: rect.height } : null);
  }
  if (!node?.measureInWindow) return Promise.resolve(null);
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), 250);
    try {
      node.measureInWindow((_x, y, width, height) => {
        clearTimeout(timer);
        resolve(width > 0 && height > 0 ? { y, height } : null);
      });
    } catch { clearTimeout(timer); resolve(null); }
  });
}

export function useChatScroll(orderedMessageIds: readonly string[], pagination?: ChatPagination) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [resumeAttempt, setResumeAttempt] = useState(0);
  const initialPin = useRef(Boolean(pagination)), userScrolled = useRef(false), inspecting = useRef(false);
  const atBottom = useRef(true), initialized = useRef(false), alive = useRef(true);
  const knownIds = useRef(new Set<string>()), latestId = useRef<string | null>(null);
  const scrollY = useRef(0), contentHeight = useRef(0);
  const nodes = useRef(new Map<string, Node>());
  const anchor = useRef<{ id: string; y: number } | null>(null);
  // Compatibility for the existing AI turn viewer, which does not use chat pagination.
  const legacyAnchor = useRef<{ height: number; y: number } | null>(null);
  const restoring = useRef(0), programmaticY = useRef<number | null>(null);
  const fetchingOlder = useRef(false), attemptedPage = useRef<string | null>(null);
  const queuedAtTop = useRef(false);
  const enabled = pagination?.enabled;
  const current = useRef({ ids: orderedMessageIds, pagination });
  useLayoutEffect(() => { current.current = { ids: orderedMessageIds, pagination }; });
  useEffect(() => {
    const measurementSequence = restoring;
    alive.current = true;
    return () => { alive.current = false; measurementSequence.current++; };
  }, []);

  const registerMessage = useCallback((id: string, node: Node | null) => {
    if (node) nodes.current.set(id, node); else nodes.current.delete(id);
  }, []);
  const restoreAnchor = useCallback(async () => {
    const saved = anchor.current;
    if (!saved || !alive.current) return;
    const serial = ++restoring.current;
    const rect = await measure(nodes.current.get(saved.id));
    if (!alive.current || serial !== restoring.current || anchor.current !== saved || !rect) return;
    const delta = rect.y - saved.y;
    if (Math.abs(delta) < 1) return;
    const y = Math.max(0, scrollY.current + delta);
    scrollY.current = y;
    programmaticY.current = y;
    emitChatDiagnostic('SCROLL_ANCHOR', { scrollY: y });
    scrollRef.current?.scrollTo({ y, animated: false });
  }, []);

  const loadOlder = useCallback(async (retry = false) => {
    const options = current.current.pagination;
    if (!alive.current || !options?.enabled || !options.hasMore
      || !retry && (options.isError || attemptedPage.current === options.pageKey)) { queuedAtTop.current = false; return; }
    if (options.isFetching || fetchingOlder.current) return;
    queuedAtTop.current = false;
    fetchingOlder.current = true;
    attemptedPage.current = options.pageKey;
    atBottom.current = false;
    const viewport = Platform.OS === 'web' ? await measure(scrollRef.current) : null;
    if (viewport) {
      // Rows are laid out in chronological order. Stop at the first visible row
      // instead of measuring the entire history on each prepend.
      for(const id of current.current.ids){
        const rect=await measure(nodes.current.get(id));
        if(!alive.current){fetchingOlder.current=false;return;}
        if(rect && rect.y+rect.height>viewport.y+1 && rect.y<viewport.y+viewport.height){
          anchor.current={id,y:rect.y};
          break;
        }
      }
    }
    let resume = false;
    try {
      const now = current.current.pagination;
      if (now?.isFetching) { attemptedPage.current = null; queuedAtTop.current = true; resume = true; return; }
      if (alive.current && now?.enabled && now.pageKey === options.pageKey) {
        const advanced = await options.fetchOlder();
        if (advanced === false) { attemptedPage.current = null; queuedAtTop.current = true; resume = true; }
      }
    } catch {
      // Query state owns the small retry affordance; never retry a failed cursor in a loop.
    } finally {
      fetchingOlder.current = false;
      if (resume && alive.current) setResumeAttempt(value => value + 1);
    }
  }, []);
  const retryOlder = useCallback(() => { void loadOlder(true); }, [loadOlder]);
  const markLoadingOlder = useCallback(() => {
    if (current.current.pagination) return;
    legacyAnchor.current = { height: contentHeight.current, y: scrollY.current };
    atBottom.current = false;
  }, []);
  useEffect(() => {
    if (!pagination?.isFetching && queuedAtTop.current) void loadOlder();
  }, [pagination?.isFetching, enabled, loadOlder, resumeAttempt]);

  const inspectMessage = useCallback((id: string) => {
    // Keep a pending prepend anchored, but rebase an old history anchor onto the
    // tapped whole-width row. Its top does not move when its inner clock opens.
    const node = nodes.current.get(id);
    if (Platform.OS === 'web' && anchor.current && node?.getBoundingClientRect) {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        anchor.current = { id, y: rect.top };
        restoring.current++;
      }
    }
    legacyAnchor.current = null;
    initialPin.current = false;
    inspecting.current = true;
    atBottom.current = false;
  }, []);

  const rememberPosition = useCallback(async(id:string)=>{
    const [item,view]=await Promise.all([measure(nodes.current.get(id)),measure(scrollRef.current)]);
    return item && view ? item.y-view.y : undefined;
  },[]);
  const jumpToMessage = useCallback(async (id:string,offset?:number)=>{
    anchor.current=null;
    restoring.current++;
    inspectMessage(id);
    const node=nodes.current.get(id);
    const [item,view]=await Promise.all([measure(node),measure(scrollRef.current)]);
    if (!item || !view || !alive.current || node!==nodes.current.get(id)) return;
    const viewport=scrollRef.current as (typeof scrollRef.current & {scrollTop?:number});
    const y=Math.max(0,(viewport?.scrollTop??scrollY.current)+item.y-view.y-(offset??view.height/4));
    programmaticY.current=y;
    scrollRef.current?.scrollTo({y,animated:false});
  },[inspectMessage]);

  const scrollToBottom = useCallback((animated = true) => {
    anchor.current = null; restoring.current++;
    legacyAnchor.current = null;
    inspecting.current = false;
    atBottom.current = true;
    setHasNewMessages(false);
    emitChatDiagnostic('SCROLL_REQUEST', { scrollY: scrollY.current });
    scrollRef.current?.scrollToEnd({ animated: animated && chatMotionEnabled() });
  }, []);

  const beginUserScroll = useCallback(() => { initialPin.current = false; userScrolled.current = true; inspecting.current = false; }, []);
  const onLayout = useCallback(() => {
    if (!inspecting.current && (initialPin.current || atBottom.current)) scrollRef.current?.scrollToEnd({ animated: false });
  }, []);
  useEffect(()=>{
    if(Platform.OS==='web')return;
    const willChange=Platform.OS==='ios'?Keyboard.addListener('keyboardWillChangeFrame',event=>{
      if(chatMotionEnabled() && !inspecting.current && atBottom.current)Keyboard.scheduleLayoutAnimation?.(event);
    }):undefined;
    const shown=Keyboard.addListener('keyboardDidShow',onLayout);
    return ()=>{willChange?.remove();shown?.remove();};
  },[onLayout]);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const previousY = scrollY.current, y = Math.max(0, contentOffset.y);
    const programmed = programmaticY.current !== null && Math.abs(y - programmaticY.current) < 2;
    programmaticY.current = null;
    if (!programmed && anchor.current) anchor.current.y += previousY - y;
    scrollY.current = y;
    contentHeight.current = contentSize.height;
    const bottom = contentSize.height - (y + layoutMeasurement.height) <= BOTTOM_THRESHOLD_PX;
    if (bottom && contentSize.height > layoutMeasurement.height && y > 0) initialPin.current = false;
    atBottom.current = !inspecting.current && (initialPin.current || bottom);
    if (atBottom.current) setHasNewMessages(false);
    if (!programmed && userScrolled.current && initialized.current && y < previousY && y <= HISTORY_THRESHOLD_PX && !fetchingOlder.current) {
      queuedAtTop.current = true;
      void loadOlder();
    }
  }, [loadOlder]);

  const onContentSizeChange = useCallback((_width: number, height: number) => {
    const legacy = legacyAnchor.current;
    if (legacy && height > legacy.height) {
      legacyAnchor.current = null;
      contentHeight.current = height;
      scrollY.current = legacy.y + height - legacy.height;
      scrollRef.current?.scrollTo({ y: scrollY.current, animated: false });
      return;
    }
    const changed = contentHeight.current !== height;
    contentHeight.current = height;
    if (anchor.current) { if (changed) void restoreAnchor(); return; }
    if (changed && (initialPin.current || atBottom.current) && !fetchingOlder.current) {
      emitChatDiagnostic('SCROLL_END', { scrollY: scrollY.current });
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  }, [restoreAnchor]);

  useLayoutEffect(() => {
    if (enabled === false) { anchor.current = null; restoring.current++; }
    if (anchor.current && !orderedMessageIds.includes(anchor.current.id)) anchor.current = null;
    if (anchor.current) void restoreAnchor();
  }, [orderedMessageIds, enabled, restoreAnchor]);

  useEffect(() => {
    if (!orderedMessageIds.length) return;
    if (!initialized.current) {
      initialized.current = true;
      knownIds.current = new Set(orderedMessageIds);
      latestId.current = orderedMessageIds.at(-1) ?? null;
      atBottom.current = true;
      setHasNewMessages(false);
      emitChatDiagnostic('SCROLL_INITIAL', { scrollY: scrollY.current });
      scrollRef.current?.scrollToEnd({ animated: false });
      return;
    }
    const previousIndex = latestId.current ? orderedMessageIds.indexOf(latestId.current) : -1;
    let appended = false;
    orderedMessageIds.forEach((id, index) => {
      if (!knownIds.current.has(id)) {
        knownIds.current.add(id);
        if (previousIndex < 0 || index > previousIndex) appended = true;
      }
    });
    latestId.current = orderedMessageIds.at(-1) ?? latestId.current;
    if (!appended) return;
    if (atBottom.current && !fetchingOlder.current && !anchor.current) {
      emitChatDiagnostic('SCROLL_INCOMING', { scrollY: scrollY.current });
      scrollRef.current?.scrollToEnd({ animated: chatMotionEnabled() });
    }
    else setHasNewMessages(true);
  }, [orderedMessageIds]);

  const onHistoryKeyDown = useCallback((event: { key?: string; defaultPrevented?: boolean; nativeEvent?: { key?: string } }) => {
    if (!event.defaultPrevented && ['Home', 'PageUp', 'ArrowUp', 'PageDown', 'End', 'ArrowDown'].includes(event.key ?? event.nativeEvent?.key ?? '')) {
      beginUserScroll();
    }
  }, [beginUserScroll]);

  return { rememberPosition, jumpToMessage, onLayout, onHistoryKeyDown, beginUserScroll, scrollRef, hasNewMessages, onScroll, onContentSizeChange, scrollToBottom, registerMessage, inspectMessage, retryOlder, markLoadingOlder,
    historyScrollStyle: Platform.OS === 'web' ? manualAnchorStyle : undefined,
    maintainVisibleContentPosition: Platform.OS === 'web' ? undefined : { minIndexForVisible: 1 },
  };
}
