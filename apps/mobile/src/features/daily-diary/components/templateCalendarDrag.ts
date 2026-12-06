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

export type TemplateDragState = { sourceDay: number; targetDay: number | null; overTrash: boolean };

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
  onRootMeasured?: (y: number) => void;
  setGhostPosition: (x: number, y: number) => void;
  setDragState: (state: TemplateDragState | null) => void;
  onDraggingChange?: (dragging: boolean) => void;
  onMoveDay: (sourceDay: number, targetDay: number) => boolean;
  onDeleteDay?: (sourceDay: number) => void;
  onPointerMove?: (x: number, y: number) => void;
  allowSameDayDrop?: () => boolean;
  canLiftDay?: (day: number) => boolean;
  isFrozen: () => boolean;
}

export class TemplateDragController {
  constructor(private readonly maxDay = 30) {}
  private rootOrigin = { x: 0, y: 0 };
  private gridOrigin = { x: 0, y: 0 };
  private cellLayoutRects: Partial<Record<number, CellRect>> = {};
  private cellWindowRects: Partial<Record<number, CellRect>> = {};
  private activeDrag: TemplateDragState | null = null;
  private trashRect: CellRect | null = null;
  private lastPoint: { x: number; y: number } | null = null;
  private windowOffset = { x: 0, y: 0 };
  private suppressTapUntil = 0;
  private cancelledBeforeActive: Record<number, boolean> = {};
  private touchOrigin: Record<number, { x: number; y: number }> = {};
  private bindings: DragControllerBindings | null = null;

  bind(bindings: DragControllerBindings) {
    this.bindings = bindings;
  }

  unbind() {
    this.activeDrag = null;
    this.trashRect = null;
    this.bindings?.onDraggingChange?.(false);
    this.bindings = null;
  }

  setCellLayout(day: number, rect: CellRect) {
    this.cellLayoutRects[day] = rect;
  }

  shouldSuppressTap() {
    return Boolean(this.activeDrag) || Date.now() < this.suppressTapUntil;
  }

  private measureCoordinates(sourceDay: number, touch: { x: number; y: number; absoluteX: number; absoluteY: number }) {
    const active = this.activeDrag;
    this.bindings?.getRootNode()?.measureInWindow?.((x, y) => {
      this.rootOrigin = { x, y };
      this.bindings?.onRootMeasured?.(y);
      if (this.activeDrag && this.lastPoint) this.updateGhost(this.lastPoint.x, this.lastPoint.y);
    });
    this.bindings?.getGridNode()?.measureInWindow?.((x, y) => {
      this.gridOrigin = { x, y };
    });
    for (let day = 1; day <= this.maxDay; day += 1) {
      this.bindings?.getCellNode(day)?.measureInWindow?.((x, y, width, height) => {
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
    this.cellWindowRects = {};
    this.cellLayoutRects = {};
    if (this.activeDrag) this.measureCoordinates(-1, { x: 0, y: 0, absoluteX: 0, absoluteY: 0 });
  };

  measureTrash = () => {
    const active = this.activeDrag;
    this.bindings?.getTrashNode?.()?.measureInWindow?.((x, y, width, height) => {
      if (active && this.activeDrag === active && width > 0 && height > 0) this.trashRect = { x, y, width, height };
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

  cancelDrag = () => {
    if (this.activeDrag) {
      this.suppressTapUntil = Date.now() + 300;
    }
    this.activeDrag = null;
    this.trashRect = null;
    this.lastPoint = null;
    this.bindings?.setDragState(null);
    this.bindings?.onDraggingChange?.(false);
  };

  buildGesture(day: number, enabled: boolean, surface = false) {
    const controller = this;
    return Gesture.Pan()
      .enabled(enabled)
      .activateAfterLongPress(TEMPLATE_DRAG_HOLD_MS)
      .maxPointers(1)
      .shouldCancelWhenOutside(false)
      .runOnJS(true)
      .onBegin(e => {
        if (surface) { day = 0; controller.measureCoordinates(-1, e); }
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
        controller.activeDrag = { sourceDay: day, targetDay: null, overTrash: false };
        controller.trashRect = null;
        controller.lastPoint = { x: e.absoluteX, y: e.absoluteY };
        controller.measureCoordinates(surface ? -1 : day, e);
        controller.updateGhost(e.absoluteX, e.absoluteY);
        controller.bindings?.setDragState({ ...controller.activeDrag });
        controller.bindings?.onDraggingChange?.(true);
        AccessibilityInfo?.announceForAccessibility?.(`Đang di chuyển kế hoạch ngày ${day}`);
      })
      .onUpdate(e => {
        if (!controller.activeDrag) return;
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
      .onEnd(e => {
        const active = controller.activeDrag;
        if (!active) return;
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
        } else if (dropTarget !== null && (dropTarget !== active.sourceDay || controller.bindings?.allowSameDayDrop?.())) {
          controller.bindings?.onMoveDay(active.sourceDay, dropTarget);
        }
      })
      .onFinalize(() => {
        if (controller.activeDrag) {
          controller.cancelDrag();
        }
      });
  }
}
