import { ComponentRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GestureResponderEvent, PointerEvent as NativePointerEvent, Platform, View } from 'react-native';
import { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import { useDiaryScope } from '../useDiaryScope';

type Point = { x: number; y: number };
type Bounds = Point & { width: number; height: number };
type Drag = { gridBounds?: Bounds; day: string; items: PlannedWorkoutOccurrence[]; point: Point; target?: string };
type ViewRef = ComponentRef<typeof View>;
/** The gesture proposes a destination only. No calendar data is changed until the server confirms. */
export function useCalendarMove(context: string, month: string, onMonth: (delta: number) => void, onDrop?: (items: PlannedWorkoutOccurrence[], day?: string) => void, onActive?: (active: boolean) => void) {
  const live = useDiaryScope(context); const [drag, setDrag] = useState<Drag | null>(null);
  const grid = useRef<ViewRef>(null); const cells = useRef(new Map<string, ViewRef>()); const bounds = useRef(new Map<string, Bounds>());
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null); const edge = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = useRef<Drag | null>(null); const candidate = useRef<Drag | null>(null); const gridBounds = useRef<Bounds | null>(null);
  const generation = useRef(0); const suppress = useRef(false); const edgeDirection = useRef(0);
  const latest = useRef({ onMonth, onDrop, onActive, live }); useLayoutEffect(() => { latest.current = { onMonth, onDrop, onActive, live }; }, [onMonth, onDrop, onActive, live]);
  const measure = () => {
    const token = ++generation.current; bounds.current.clear();
    grid.current?.measureInWindow((x, y, width, height) => { if (generation.current === token) gridBounds.current = { x, y, width, height }; });
    cells.current.forEach((node, day) => node.measureInWindow((x, y, width, height) => { if (generation.current === token) bounds.current.set(day, { x, y, width, height }); }));
  };
  const clearTimers = () => { if (hold.current) clearTimeout(hold.current); if (edge.current) clearTimeout(edge.current); hold.current = null; edge.current = null; edgeDirection.current = 0; };
  const cancel = () => { const wasActive = !!active.current; clearTimers(); candidate.current = null; active.current = null; setDrag(null); if (wasActive) latest.current.onActive?.(false); };
  const move = (point: Point) => {
    if (!latest.current.live()) { cancel(); return; }
    if (!active.current) { const start = candidate.current?.point; if (start && Math.hypot(point.x - start.x, point.y - start.y) > 10) cancel(); return; }
    const target = [...bounds.current].find(([, box]) => point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height)?.[0];
    active.current = { ...active.current, point, target }; setDrag(active.current);
    const box = gridBounds.current;
    const direction = box && point.y >= box.y && point.y <= box.y + box.height ? point.x <= box.x + 26 ? -1 : point.x >= box.x + box.width - 26 ? 1 : 0 : 0;
    if (direction !== edgeDirection.current) {
      if (edge.current) clearTimeout(edge.current); edge.current = null; edgeDirection.current = direction;
      if (direction) {
        const turn = () => { if (!latest.current.live() || !active.current || edgeDirection.current !== direction) return; latest.current.onMonth(direction); edge.current = setTimeout(turn, 700); };
        edge.current = setTimeout(turn, 700);
      }
    }
  };
  const finish = (point?: Point) => {
    if (point) move(point);
    const result = active.current; const permitted = latest.current.live(); cancel();
    if (result) { suppress.current = true; if (permitted && result.target && result.target !== result.day) latest.current.onDrop?.(result.items, result.target); }
  };
  const begin = (day: string, items: PlannedWorkoutOccurrence[], point: Point) => {
    cancel(); suppress.current = false; if (!onDrop || !items.length || !latest.current.live()) return;
    candidate.current = { day, items: [...items], point }; measure();
    hold.current = setTimeout(() => { if (!candidate.current || !latest.current.live()) return; active.current = { ...candidate.current, gridBounds: gridBounds.current ?? undefined }; setDrag(active.current); latest.current.onActive?.(true); }, 400);
  };
  useEffect(() => { measure(); if (!active.current) { if (hold.current) clearTimeout(hold.current); candidate.current = null; } }, [month]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const point = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
    const moved = (event: PointerEvent) => { if (active.current && event.cancelable) event.preventDefault(); move(point(event)); };
    const ended = (event: PointerEvent) => finish(point(event));
    const cancelled = () => cancel();
    document.addEventListener('pointermove', moved, { passive: false }); document.addEventListener('pointerup', ended); document.addEventListener('pointercancel', cancelled); window.addEventListener('blur', cancelled);
    return () => { document.removeEventListener('pointermove', moved); document.removeEventListener('pointerup', ended); document.removeEventListener('pointercancel', cancelled); window.removeEventListener('blur', cancelled); };
    // Handlers read refs so an edge month change retains its source snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => { generation.current++; clearTimers(); candidate.current = null; active.current = null; setDrag(null); latest.current.onActive?.(false); }, [context]);
  const nativePoint = (event: GestureResponderEvent) => ({ x: event.nativeEvent.pageX, y: event.nativeEvent.pageY });
  return { drag, measureGrid: measure, attachGrid: (node: ViewRef | null) => { grid.current = node; }, attachCell: (day: string, node: ViewRef | null) => { if (node) cells.current.set(day, node); else cells.current.delete(day); }, cancel,
    select: (day: string, onSelect: (day: string) => void) => { if (suppress.current) { suppress.current = false; return; } onSelect(day); },
    cellProps: (day: string, items: PlannedWorkoutOccurrence[]) => Platform.OS === 'web' ? { onPointerDown: (event: NativePointerEvent) => { const pointer = event.nativeEvent; if (pointer.button === 0) begin(day, items, { x: pointer.clientX, y: pointer.clientY }); } } : { onTouchStart: (event: GestureResponderEvent) => begin(day, items, nativePoint(event)), onTouchMove: (event: GestureResponderEvent) => move(nativePoint(event)), onTouchEnd: (event: GestureResponderEvent) => finish(nativePoint(event)), onTouchCancel: cancel },
  };
}
