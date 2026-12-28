import { AccessibilityInfo } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import { hasPlannerContent } from '../monthlyPlanner';
import type { PlannerDayDraft } from '../plannerDraft';

export const TEMPLATE_DRAG_HOLD_MS = 400;
export const TEMPLATE_DRAG_CANCEL_DISTANCE_PX = 10;
export const TEMPLATE_GHOST_SIZE = 48;
export const TEMPLATE_GHOST_OFFSET_X = -24;
export const TEMPLATE_GHOST_OFFSET_Y = -TEMPLATE_GHOST_SIZE / 2;

export interface CellRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type TemplateDropStatus = 'none' | 'valid' | 'swap' | 'blocked';

export type TemplateDragState = {
  sourceDay: number;
  targetDay: number | null;
  overTrash: boolean;
  sourceKey?: string;
  targetKey?: string | null;
};

const ISO_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDatedDayKey(dayKey: string, startDate: string, endExclusive: string): boolean {
  return ISO_DAY_PATTERN.test(dayKey) && dayKey >= startDate && dayKey < endExclusive;
}

export function canMoveDatedDay(
  days: Record<string, PlannerDayDraft>,
  sourceKey: string,
  targetKey: string,
  startDate: string,
  endExclusive: string,
): boolean {
  if (!isValidDatedDayKey(sourceKey, startDate, endExclusive) || !isValidDatedDayKey(targetKey, startDate, endExclusive)) {
    return false;
  }
  if (sourceKey === targetKey) return false;
  const sourcePlan = days[sourceKey];
  if (!sourcePlan || !hasPlannerContent(sourcePlan)) return false;
  const targetPlan = days[targetKey];
  if (targetPlan && hasPlannerContent(targetPlan)) return false;
  return true;
}

export function moveDatedDayPlan(
  days: Record<string, PlannerDayDraft>,
  sourceKey: string,
  targetKey: string,
  startDate: string,
  endExclusive: string,
): Record<string, PlannerDayDraft> | null {
  if (!canMoveDatedDay(days, sourceKey, targetKey, startDate, endExclusive)) return null;
  const clonedSource = JSON.parse(JSON.stringify(days[sourceKey])) as PlannerDayDraft;
  const nextDays: Record<string, PlannerDayDraft> = {
    ...days,
    [targetKey]: clonedSource,
  };
  delete nextDays[sourceKey];
  return nextDays;
}

export function swapDatedDayPlans(
  days: Record<string, PlannerDayDraft>,
  sourceKey: string,
  targetKey: string,
  startDate: string,
  endExclusive: string,
): Record<string, PlannerDayDraft> | null {
  if (
    sourceKey === targetKey ||
    !isValidDatedDayKey(sourceKey, startDate, endExclusive) ||
    !isValidDatedDayKey(targetKey, startDate, endExclusive) ||
    !days[sourceKey] ||
    !days[targetKey] ||
    !hasPlannerContent(days[sourceKey]) ||
    !hasPlannerContent(days[targetKey])
  ) {
    return null;
  }
  return {
    ...days,
    [sourceKey]: JSON.parse(JSON.stringify(days[targetKey])) as PlannerDayDraft,
    [targetKey]: JSON.parse(JSON.stringify(days[sourceKey])) as PlannerDayDraft,
  };
}

export function getDatedDropStatus(
  days: Record<string, PlannerDayDraft>,
  sourceKey: string,
  targetKey: string | null,
  startDate: string,
  endExclusive: string,
): TemplateDropStatus {
  if (!targetKey || targetKey === sourceKey) return 'none';
  if (!isValidDatedDayKey(targetKey, startDate, endExclusive)) return 'blocked';
  if (days[sourceKey] && hasPlannerContent(days[sourceKey]) && days[targetKey] && hasPlannerContent(days[targetKey])) {
    return 'swap';
  }
  return canMoveDatedDay(days, sourceKey, targetKey, startDate, endExclusive) ? 'valid' : 'blocked';
}

export function findKeyAtPoint(
  rects: Record<string, CellRect>,
  x: number,
  y: number,
): string | null {
  for (const [key, rect] of Object.entries(rects)) {
    if (!rect || rect.width <= 0 || rect.height <= 0) continue;
    if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) {
      return key;
    }
  }
  return null;
}

export function swapTemplateDayPlans(days: Record<string, PlannerDayDraft>, source: number, target: number): Record<string, PlannerDayDraft> | null {
  if (source === target || !isValidTemplateDayNumber(source) || !isValidTemplateDayNumber(target)
      || !days[source] || !days[target] || !hasPlannerContent(days[source]) || !hasPlannerContent(days[target])) return null;
  return { ...days, [source]: JSON.parse(JSON.stringify(days[target])) as PlannerDayDraft,
    [target]: JSON.parse(JSON.stringify(days[source])) as PlannerDayDraft };
}

export function isValidTemplateDayNumber(day: number): boolean {
  return Number.isInteger(day) && day >= 1 && day <= 30;
}

export function canMoveTemplateDay(
  days: Record<string, PlannerDayDraft>,
  sourceDay: number,
  targetDay: number
): boolean {
  if (!isValidTemplateDayNumber(sourceDay) || !isValidTemplateDayNumber(targetDay)) {
    return false;
  }
  if (sourceDay === targetDay) {
    return false;
  }
  const sourcePlan = days[String(sourceDay)];
  if (!sourcePlan || !hasPlannerContent(sourcePlan)) {
    return false;
  }
  const targetPlan = days[String(targetDay)];
  if (targetPlan && hasPlannerContent(targetPlan)) {
    return false;
  }
  return true;
}

export function moveTemplateDayPlan(
  days: Record<string, PlannerDayDraft>,
  sourceDay: number,
  targetDay: number
): Record<string, PlannerDayDraft> | null {
  if (!canMoveTemplateDay(days, sourceDay, targetDay)) {
    return null;
  }
  const sourceKey = String(sourceDay);
  const targetKey = String(targetDay);
  const clonedSource = JSON.parse(JSON.stringify(days[sourceKey])) as PlannerDayDraft;
  const nextDays: Record<string, PlannerDayDraft> = {
    ...days,
    [targetKey]: clonedSource,
  };
  delete nextDays[sourceKey];
  return nextDays;
}

export function findDayAtPoint(
  rects: Partial<Record<number, CellRect>>,
  x: number,
  y: number,
  maxDay = 30
): number | null {
  for (let day = 1; day <= maxDay; day += 1) {
    const rect = rects[day];
    if (!rect || rect.width <= 0 || rect.height <= 0) continue;
    if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) {
      return day;
    }
  }
  return null;
}

export function getTemplateDropStatus(
  days: Record<string, PlannerDayDraft>,
  sourceDay: number,
  targetDay: number | null
): TemplateDropStatus {
  if (targetDay === null || targetDay === sourceDay || !isValidTemplateDayNumber(targetDay)) {
    return 'none';
  }
  if (days[sourceDay] && hasPlannerContent(days[sourceDay]) && days[targetDay] && hasPlannerContent(days[targetDay])) return 'swap';
  return canMoveTemplateDay(days, sourceDay, targetDay) ? 'valid' : 'blocked';
}

export interface MeasurableNode {
  measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void;
}

export interface DragControllerBindings {
  getRootNode: () => MeasurableNode | null;
  getGridNode: () => MeasurableNode | null;
  getCellNode: (day: number) => MeasurableNode | null;
  getTrashNode?: () => MeasurableNode | null;
  onRootMeasured?: (y: number, x: number, width: number) => void;
  onLand?: (point: import("./DropFeedback").Landing | null) => void;
  setGhostPosition: (x: number, y: number) => void;
  setDragState: (state: TemplateDragState | null) => void;
  onDraggingChange?: (dragging: boolean) => void;
  onMoveDay: (sourceDay: number, targetDay: number) => boolean;
  onDeleteDay?: (sourceDay: number) => void;
  onPointerMove?: (x: number, y: number) => void;
  allowSameDayDrop?: () => boolean;
  canLiftDay?: (day: number) => boolean;
  isFrozen: () => boolean;
  getCellKeys?: () => string[];
  getCellNodeByKey?: (key: string) => MeasurableNode | null;
  onMoveDayKey?: (sourceKey: string, targetKey: string) => boolean;
  onDeleteDayKey?: (sourceKey: string) => void;
  getPrevMonthNode?: () => MeasurableNode | null;
  getNextMonthNode?: () => MeasurableNode | null;
  onStepMonth?: (delta: -1 | 1) => boolean;
}

export class TemplateDragController {
  constructor(private readonly maxDay = 30) {}
  private rootOrigin = { x: 0, y: 0 };
  private gridOrigin = { x: 0, y: 0 };
  private cellLayoutRects: Partial<Record<number, CellRect>> = {};
  private cellWindowRects: Partial<Record<number, CellRect>> = {};
  private cellLayoutRectsByKey: Record<string, CellRect> = {};
  private cellWindowRectsByKey: Record<string, CellRect> = {};
  private prevMonthRect: CellRect | null = null;
  private nextMonthRect: CellRect | null = null;
  private hoverMonthDir: -1 | 1 | null = null;
  private hoverMonthSince = 0;
  private layoutEpoch = 0;
  private activeDrag: TemplateDragState | null = null;
  private trashRect: CellRect | null = null;
  private lastPoint: { x: number; y: number } | null = null;
  private windowOffset = { x: 0, y: 0 };
  private suppressTapUntil = 0;
  private cancelledBeforeActive: Record<string, boolean> = {};
  private touchOrigin: Record<string, { x: number; y: number }> = {};
  private bindings: DragControllerBindings | null = null;

  bind(bindings: DragControllerBindings) {
    this.bindings = bindings;
  }

  unbind() {
    this.layoutEpoch++;
    this.activeDrag = null;
    this.trashRect = null;
    this.hoverMonthDir = null;
    this.bindings?.onDraggingChange?.(false);
    this.bindings = null;
  }

  setCellLayout(day: number, rect: CellRect) {
    this.cellLayoutRects[day] = rect;
  }

  setCellLayoutByKey(key: string, rect: CellRect) {
    this.cellLayoutRectsByKey[key] = rect;
  }

  shouldSuppressTap() {
    return Boolean(this.activeDrag) || Date.now() < this.suppressTapUntil;
  }

  private measureCoordinates(sourceDay: number, touch: { x: number; y: number; absoluteX: number; absoluteY: number }) {
    const active = this.activeDrag;
    const epoch = this.layoutEpoch;
    this.bindings?.getRootNode()?.measureInWindow?.((x, y, width) => {
      if (epoch !== this.layoutEpoch || this.activeDrag !== active) return;
      this.rootOrigin = { x, y };
      this.bindings?.onRootMeasured?.(y, x, width);
      if (this.activeDrag && this.lastPoint) this.updateGhost(this.lastPoint.x, this.lastPoint.y);
    });
    this.bindings?.getGridNode()?.measureInWindow?.((x, y) => {
      if (epoch !== this.layoutEpoch || this.activeDrag !== active) return;
      this.gridOrigin = { x, y };
    });
    for (let day = 1; day <= this.maxDay; day += 1) {
      this.bindings?.getCellNode(day)?.measureInWindow?.((x, y, width, height) => {
        if (epoch !== this.layoutEpoch || this.activeDrag !== active) return;
        if (width > 0 && height > 0) {
          this.cellWindowRects[day] = { x, y, width, height };
          // Gesture absolute coordinates and measureInWindow can have different
          // origins (for example, Android system bars). Calibrate using the
          // same Pressable that receives the gesture, rather than a fixed offset.
          if (day === sourceDay && active && this.activeDrag === active && Number.isFinite(touch.x) && Number.isFinite(touch.y)) {
            this.windowOffset = { x: x + touch.x - touch.absoluteX, y: y + touch.y - touch.absoluteY };
            if (this.lastPoint) this.updateGhost(this.lastPoint.x, this.lastPoint.y);
          }
        }
      });
    }
  }

  refreshLayout = () => {
    this.layoutEpoch++;
    this.prevMonthRect = this.nextMonthRect = this.trashRect = null;
    this.cellWindowRects = {};
    this.cellLayoutRects = {};
    this.cellWindowRectsByKey = {};
    this.cellLayoutRectsByKey = {};
    if (this.activeDrag) {
      this.measureTrash();
      if (this.activeDrag.sourceKey) {
        this.measureCoordinatesByKey(this.activeDrag.sourceKey);
      } else {
        this.measureCoordinates(-1, { x: 0, y: 0, absoluteX: 0, absoluteY: 0 });
      }
    }
  };

  private measureCoordinatesByKey(sourceKey: string, touch?: { x: number; y: number; absoluteX: number; absoluteY: number }) {
    const active = this.activeDrag;
    const epoch = this.layoutEpoch;
    this.bindings?.getRootNode()?.measureInWindow?.((x, y, width) => {
      if (epoch !== this.layoutEpoch || this.activeDrag !== active) return;
      this.rootOrigin = { x, y };
      this.bindings?.onRootMeasured?.(y, x, width);
      if (this.activeDrag && this.lastPoint) this.updateGhost(this.lastPoint.x, this.lastPoint.y);
    });
    this.bindings?.getGridNode()?.measureInWindow?.((x, y) => {
      if (epoch !== this.layoutEpoch || this.activeDrag !== active) return;
      this.gridOrigin = { x, y };
    });
    this.bindings?.getPrevMonthNode?.()?.measureInWindow?.((x, y, width, height) => {
      if (epoch !== this.layoutEpoch || this.activeDrag !== active) return;
      this.prevMonthRect = width > 0 && height > 0 ? { x, y, width, height } : null;
    });
    this.bindings?.getNextMonthNode?.()?.measureInWindow?.((x, y, width, height) => {
      if (epoch !== this.layoutEpoch || this.activeDrag !== active) return;
      this.nextMonthRect = width > 0 && height > 0 ? { x, y, width, height } : null;
    });
    const keys = this.bindings?.getCellKeys?.() ?? Object.keys(this.cellLayoutRectsByKey);
    for (const key of keys) {
      this.bindings?.getCellNodeByKey?.(key)?.measureInWindow?.((x, y, width, height) => {
        if (epoch !== this.layoutEpoch || this.activeDrag !== active) return;
        if (width > 0 && height > 0) {
          this.cellWindowRectsByKey[key] = { x, y, width, height };
          if (touch && key === sourceKey && active && this.activeDrag === active && Number.isFinite(touch.x) && Number.isFinite(touch.y)) {
            this.windowOffset = { x: x + touch.x - touch.absoluteX, y: y + touch.y - touch.absoluteY };
            if (this.lastPoint) this.updateGhost(this.lastPoint.x, this.lastPoint.y);
          }
        }
      });
    }
  }

  private getActiveRectsByKey(): Record<string, CellRect> {
    if (Object.keys(this.cellWindowRectsByKey).length > 0) {
      return this.cellWindowRectsByKey;
    }
    const fallback: Record<string, CellRect> = {};
    for (const [key, layoutRect] of Object.entries(this.cellLayoutRectsByKey)) {
      if (!layoutRect) continue;
      fallback[key] = {
        x: this.gridOrigin.x + layoutRect.x,
        y: this.gridOrigin.y + layoutRect.y,
        width: layoutRect.width,
        height: layoutRect.height,
      };
    }
    return fallback;
  }

  private isInRect(rect: CellRect | null, absX: number, absY: number): boolean {
    if (!rect) return false;
    const x = absX + this.windowOffset.x;
    const y = absY + this.windowOffset.y;
    return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
  }

  measureTrash = () => {
    const active = this.activeDrag;
    const epoch = this.layoutEpoch;
    this.bindings?.getTrashNode?.()?.measureInWindow?.((x, y, width, height) => {
      if (epoch !== this.layoutEpoch || this.activeDrag !== active) return;
      if (active && width > 0 && height > 0) this.trashRect = { x, y, width, height };
    });
  };

  private isOverTrash(x: number, y: number) {
    const rect = this.trashRect;
    x += this.windowOffset.x;
    y += this.windowOffset.y;
    return Boolean(rect && x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height);
  }

  private getActiveRects(): Partial<Record<number, CellRect>> {
    if (Object.keys(this.cellWindowRects).length > 0) {
      return this.cellWindowRects;
    }
    const fallback: Partial<Record<number, CellRect>> = {};
    for (let day = 1; day <= this.maxDay; day += 1) {
      const layoutRect = this.cellLayoutRects[day];
      if (!layoutRect) continue;
      fallback[day] = {
        x: this.gridOrigin.x + layoutRect.x,
        y: this.gridOrigin.y + layoutRect.y,
        width: layoutRect.width,
        height: layoutRect.height,
      };
    }
    return fallback;
  }

  private updateGhost(absoluteX: number, absoluteY: number) {
    this.lastPoint = { x: absoluteX, y: absoluteY };
    this.bindings?.setGhostPosition(
      absoluteX + this.windowOffset.x - this.rootOrigin.x + TEMPLATE_GHOST_OFFSET_X,
      absoluteY + this.windowOffset.y - this.rootOrigin.y + TEMPLATE_GHOST_OFFSET_Y
    );
  }


  private land(active: TemplateDragState, destination?: CellRect, point = this.lastPoint) {
    if (!point || !this.bindings?.onLand) return;
    const cell = destination ?? (active.sourceKey ? this.getActiveRectsByKey()[active.sourceKey] : this.getActiveRects()[active.sourceDay]);
    if (!cell || !cell.width || !cell.height) return;
    this.bindings.onLand({
      day: active.sourceDay,
      x: point.x + this.windowOffset.x - this.rootOrigin.x + TEMPLATE_GHOST_OFFSET_X,
      y: point.y + this.windowOffset.y - this.rootOrigin.y + TEMPLATE_GHOST_OFFSET_Y,
      toX: cell.x + cell.width / 2 - this.rootOrigin.x + TEMPLATE_GHOST_OFFSET_X,
      toY: cell.y + cell.height / 2 - this.rootOrigin.y + TEMPLATE_GHOST_OFFSET_Y,
    });
  }

  cancelDrag = () => {
    if (this.activeDrag) this.land(this.activeDrag);
    if (this.activeDrag) {
      this.suppressTapUntil = Date.now() + 300;
    }
    this.activeDrag = null;
    this.trashRect = null;
    this.prevMonthRect = null;
    this.nextMonthRect = null;
    this.hoverMonthDir = null;
    this.lastPoint = null;
    this.bindings?.setDragState(null);
    this.bindings?.onDraggingChange?.(false);
  };

  buildGestureByKey(key: string, displayDayNumber: number, enabled: boolean) {
    const controller = this;
    const session = { drag: null as TemplateDragState | null };
    const gKey = `k:${key}`;
    return Gesture.Pan()
      .enabled(enabled)
      .activateAfterLongPress(TEMPLATE_DRAG_HOLD_MS)
      .maxPointers(1)
      .shouldCancelWhenOutside(false)
      .runOnJS(true)
      .onBegin(e => {
        controller.cancelledBeforeActive[gKey] = false;
        controller.touchOrigin[gKey] = { x: e.x, y: e.y };
      })
      .onTouchesMove(e => {
        if (controller.activeDrag || controller.cancelledBeforeActive[gKey]) return;
        const origin = controller.touchOrigin[gKey];
        const touch = e.allTouches?.[0];
        if (!origin || !touch) return;
        if (Math.hypot(touch.x - origin.x, touch.y - origin.y) > TEMPLATE_DRAG_CANCEL_DISTANCE_PX) {
          controller.cancelledBeforeActive[gKey] = true;
          controller.suppressTapUntil = Date.now() + 300;
        }
      })
      .onStart(e => {
        if (!enabled || controller.activeDrag || !controller.bindings) return;
        controller.layoutEpoch++;
        if (controller.cancelledBeforeActive[gKey] || controller.bindings?.isFrozen()) return;
        controller.windowOffset = { x: 0, y: 0 };
        controller.suppressTapUntil = Date.now() + 300;
        controller.bindings?.onLand?.(null);
        session.drag = controller.activeDrag = { sourceDay: displayDayNumber, targetDay: null, overTrash: false, sourceKey: key, targetKey: null };
        controller.trashRect = null;
        controller.hoverMonthDir = null;
        controller.lastPoint = { x: e.absoluteX, y: e.absoluteY };
        controller.cellWindowRectsByKey = {};
        controller.measureCoordinatesByKey(key, e);
        controller.updateGhost(e.absoluteX, e.absoluteY);
        controller.bindings?.setDragState({ ...controller.activeDrag });
        controller.bindings?.onDraggingChange?.(true);
        AccessibilityInfo?.announceForAccessibility?.(`Đang di chuyển kế hoạch ngày ${key.split('-').reverse().join('/')}`);
      })
      .onUpdate(e => {
        if (!controller.activeDrag || session.drag !== controller.activeDrag) return;
        controller.updateGhost(e.absoluteX, e.absoluteY);
        controller.bindings?.onPointerMove?.(e.absoluteX + controller.windowOffset.x, e.absoluteY + controller.windowOffset.y);
        const overTrash = controller.isOverTrash(e.absoluteX, e.absoluteY);
        const monthDir: -1 | 1 | null = overTrash
          ? null
          : controller.isInRect(controller.prevMonthRect, e.absoluteX, e.absoluteY)
            ? -1
            : controller.isInRect(controller.nextMonthRect, e.absoluteX, e.absoluteY)
              ? 1
              : null;
        const now = Date.now();
        if (monthDir === null) {
          controller.hoverMonthDir = null;
        } else if (controller.hoverMonthDir !== monthDir) {
          controller.hoverMonthDir = monthDir;
          controller.hoverMonthSince = now;
        } else if (now - controller.hoverMonthSince >= 420) {
          controller.hoverMonthSince = now + 400;
          if (controller.bindings?.onStepMonth?.(monthDir)) {
            // The new month reports its visible keys and real layout after mounting.
            controller.layoutEpoch++;
            controller.cellWindowRectsByKey = {};
            controller.cellLayoutRectsByKey = {};
          }
        }
        const nextTargetKey = overTrash ? null : findKeyAtPoint(controller.getActiveRectsByKey(), e.absoluteX + controller.windowOffset.x, e.absoluteY + controller.windowOffset.y);
        const nextTargetDay = nextTargetKey ? Number(nextTargetKey.slice(-2)) : null;
        if (nextTargetKey !== controller.activeDrag.targetKey || overTrash !== controller.activeDrag.overTrash) {
          controller.activeDrag.targetKey = nextTargetKey;
          controller.activeDrag.targetDay = nextTargetDay;
          controller.activeDrag.overTrash = overTrash;
          controller.bindings?.setDragState({ ...controller.activeDrag });
        }
      })
      .onEnd((e, success) => {
        const active = controller.activeDrag;
        if (!active || active !== session.drag) return;
        if (success !== true || controller.bindings?.isFrozen()) {
          controller.cancelDrag();
          return;
        }
        if (!active.sourceKey) return;
        const overTrash = controller.isOverTrash(e.absoluteX, e.absoluteY);
        const dropTargetKey = findKeyAtPoint(controller.getActiveRectsByKey(), e.absoluteX + controller.windowOffset.x, e.absoluteY + controller.windowOffset.y);
        controller.activeDrag = null;
        controller.trashRect = null;
        controller.hoverMonthDir = null;
        controller.lastPoint = null;
        controller.suppressTapUntil = Date.now() + 300;
        controller.bindings?.setDragState(null);
        controller.bindings?.onDraggingChange?.(false);
        if (overTrash) {
          controller.bindings?.onDeleteDayKey?.(active.sourceKey);
        } else {
          const accepted = dropTargetKey !== null && dropTargetKey !== active.sourceKey &&
            controller.bindings?.onMoveDayKey?.(active.sourceKey, dropTargetKey);
          controller.land(active, accepted && dropTargetKey ? controller.getActiveRectsByKey()[dropTargetKey] : undefined,
            {x:e.absoluteX,y:e.absoluteY});
        }
      })
      .onFinalize(() => {
        if (session.drag && controller.activeDrag === session.drag) {
          controller.cancelDrag();
        }
      });
  }

  buildGesture(day: number, enabled: boolean, surface = false) {
    const controller = this;
    const session = { drag: null as TemplateDragState | null };
    return Gesture.Pan()
      .enabled(enabled)
      .activateAfterLongPress(TEMPLATE_DRAG_HOLD_MS)
      .maxPointers(1)
      .shouldCancelWhenOutside(false)
      .runOnJS(true)
      .onBegin(e => {
        if (surface && !controller.activeDrag) {
          controller.layoutEpoch++;
          controller.cellWindowRects = {};
          day = 0;
          controller.measureCoordinates(-1, e);
        }
        controller.cancelledBeforeActive[day] = false;
        controller.touchOrigin[day] = { x: e.x, y: e.y };
      })
      .onTouchesMove(e => {
        if (controller.activeDrag || controller.cancelledBeforeActive[day]) return;
        const origin = controller.touchOrigin[day];
        const touch = e.allTouches?.[0];
        if (!origin || !touch) return;
        if (Math.hypot(touch.x - origin.x, touch.y - origin.y) > TEMPLATE_DRAG_CANCEL_DISTANCE_PX) {
          controller.cancelledBeforeActive[day] = true;
          controller.suppressTapUntil = Date.now() + 300;
        }
      })
      .onStart(e => {
        if (!enabled || controller.activeDrag || !controller.bindings) return;
        controller.layoutEpoch++;
        if (controller.cancelledBeforeActive[day] || controller.bindings?.isFrozen()) return;
        if (surface) {
          const x = Number.isFinite(e.x) ? controller.rootOrigin.x + e.x : e.absoluteX;
          const y = Number.isFinite(e.y) ? controller.rootOrigin.y + e.y : e.absoluteY;
          const source = findDayAtPoint(controller.getActiveRects(), x, y, controller.maxDay);
          if (source === null || !controller.bindings?.canLiftDay?.(source)) return;
          day = source;
          controller.windowOffset = { x: x - e.absoluteX, y: y - e.absoluteY };
        } else controller.windowOffset = { x: 0, y: 0 };
        controller.suppressTapUntil = Date.now() + 300;
        controller.bindings?.onLand?.(null);
        session.drag = controller.activeDrag = { sourceDay: day, targetDay: null, overTrash: false };
        controller.trashRect = null;
        controller.lastPoint = { x: e.absoluteX, y: e.absoluteY };
        controller.cellWindowRects = {};
        controller.measureCoordinates(surface ? -1 : day, e);
        controller.updateGhost(e.absoluteX, e.absoluteY);
        controller.bindings?.setDragState({ ...controller.activeDrag });
        controller.bindings?.onDraggingChange?.(true);
        AccessibilityInfo?.announceForAccessibility?.(`Đang di chuyển kế hoạch ngày ${day}`);
      })
      .onUpdate(e => {
        if (!controller.activeDrag || session.drag !== controller.activeDrag) return;
        controller.updateGhost(e.absoluteX, e.absoluteY);
        controller.bindings?.onPointerMove?.(e.absoluteX + controller.windowOffset.x, e.absoluteY + controller.windowOffset.y);
        const overTrash = controller.isOverTrash(e.absoluteX, e.absoluteY);
        const nextTarget = overTrash ? null : findDayAtPoint(controller.getActiveRects(), e.absoluteX + controller.windowOffset.x, e.absoluteY + controller.windowOffset.y, controller.maxDay);
        if (nextTarget !== controller.activeDrag.targetDay || overTrash !== controller.activeDrag.overTrash) {
          controller.activeDrag.targetDay = nextTarget;
          controller.activeDrag.overTrash = overTrash;
          controller.bindings?.setDragState({ ...controller.activeDrag });
        }
      })
      .onEnd((e, success) => {
        const active = controller.activeDrag;
        if (!active || active !== session.drag) return;
        if (success !== true || controller.bindings?.isFrozen()) {
          controller.cancelDrag();
          return;
        }
        const overTrash = controller.isOverTrash(e.absoluteX, e.absoluteY);
        const dropTarget = findDayAtPoint(controller.getActiveRects(), e.absoluteX + controller.windowOffset.x, e.absoluteY + controller.windowOffset.y, controller.maxDay);
        controller.activeDrag = null;
        controller.trashRect = null;
        controller.lastPoint = null;
        controller.suppressTapUntil = Date.now() + 300;
        controller.bindings?.setDragState(null);
        controller.bindings?.onDraggingChange?.(false);
        if (overTrash) {
          controller.bindings?.onDeleteDay?.(active.sourceDay);
        } else {
          const accepted = dropTarget !== null && (dropTarget !== active.sourceDay || controller.bindings?.allowSameDayDrop?.()) &&
            controller.bindings?.onMoveDay(active.sourceDay, dropTarget);
          controller.land(active, accepted && dropTarget !== null ? controller.getActiveRects()[dropTarget] : undefined,
            {x:e.absoluteX,y:e.absoluteY});
        }
      })
      .onFinalize(() => {
        if (session.drag && controller.activeDrag === session.drag) {
          controller.cancelDrag();
        }
      });
  }
}
