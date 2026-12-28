import React from 'react';
import { AppState, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PlannerLibraryScreen } from '@/features/daily-diary/PlannerLibraryScreen';
import { PlannerSessionProvider } from '@/features/daily-diary/PlannerSession';
import { PlannerDayEditor } from '@/features/daily-diary/components/PlannerDayEditor';
import { ScheduleDayCell } from '@/features/daily-diary/components/ReadOnlyScheduleCalendar';
import {
  canMoveTemplateDay,
  findDayAtPoint,
  getTemplateDropStatus,
  moveTemplateDayPlan,
  swapTemplateDayPlans,
  TemplateDragController,
  TEMPLATE_DRAG_HOLD_MS,
} from '@/features/daily-diary/components/templateCalendarDrag';
import { colors } from '@/design-system/tokens/colors';
import { monthlyPlannerApi } from '@/services/monthlyPlannerApi';
import type { PlannerDayDraft } from '@/features/daily-diary/plannerDraft';
jest.mock('@/services/aiAgentApi', () => ({ aiAgentApi: { listNutritionMealPlanReferences: jest.fn(async () => []) } }));

jest.mock('expo-router', () => ({
  useLocalSearchParams:()=>({}),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  usePreventRemove: jest.fn(),
}));

jest.mock('@/services/apiClient', () => ({
  getAuthSessionBinding: () => ({ authEpoch: 1, capabilityEpoch: 1 }),
}));

jest.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({
    status: 'AUTHENTICATED',
    isLoading: false,
    activeCapability: 'STUDENT',
    user: { id: 'student-1', role: 'STUDENT', timezone: 'Asia/Ho_Chi_Minh' },
    capabilities: { hasStudentProfile: true, hasTrainerProfile: false, canCoach: false },
  }),
}));

jest.mock('@/services/monthlyPlannerApi', () => ({
  monthlyPlannerApi: {
    templates: jest.fn(),
    saveTemplate: jest.fn(),
    apply: jest.fn(),
    month: jest.fn(),
    activeSelection: jest.fn(),
  },
}));

jest.mock('@/services/coachingApi', () => ({
  createCommandKey: () => 'cmd-drag-test',
}));

const baseDay5: PlannerDayDraft = {
  title: 'Buổi thân trên cũ',
  workoutTime: '18:00',
  exercises: [
    {
      itemId: 'ex-1',
      id: 'bench-1',
      name: 'Bench Press',
      source: 'CATALOG',
      kind: 'reps',
      sets: '4',
      count: '8',
      load: '60',
      time: '18:00',
    },
    {
      itemId: 'ex-2',
      id: '',
      name: 'Plank',
      source: 'CUSTOM',
      kind: 'seconds',
      sets: '3',
      count: '45',
      load: '',
      time: '18:30',
    },
  ],
  meals: [
    { itemId: 'meal-1', name: 'Bữa trưa', food: 'Cơm gạo lứt ức gà', time: '12:15', kcal: '620' },
  ],
};

const baseDay8: PlannerDayDraft = {
  title: '',
  workoutTime: '',
  exercises: [
    {
      itemId: 'ex-8',
      id: '',
      name: 'Squat',
      source: 'CUSTOM',
      kind: 'reps',
      sets: '3',
      count: '10',
      load: '',
      time: '19:00',
    },
  ],
  meals: [],
};

describe('templateCalendarDrag helper rules', () => {
  it('moves full day plan cleanly only to empty valid days without mutating source', () => {
    const days: Record<string, PlannerDayDraft> = {
      '5': baseDay5,
      '8': baseDay8,
    };
    expect(canMoveTemplateDay(days, 5, 12)).toBe(true);
    expect(canMoveTemplateDay(days, 5, 8)).toBe(false);
    expect(canMoveTemplateDay(days, 5, 5)).toBe(false);
    expect(canMoveTemplateDay(days, 2, 12)).toBe(false);
    expect(canMoveTemplateDay(days, 5, 31)).toBe(false);

    expect(getTemplateDropStatus(days, 5, 12)).toBe('valid');
    expect(getTemplateDropStatus(days, 5, 8)).toBe('swap');
    expect(getTemplateDropStatus(days, 5, 5)).toBe('none');
    expect(getTemplateDropStatus(days, 5, null)).toBe('none');

    const moved = moveTemplateDayPlan(days, 5, 12);
    expect(moved).not.toBeNull();
    expect(moved!['5']).toBeUndefined();
    expect(moved!['12']).toEqual(baseDay5);
    expect(moved!['12']).not.toBe(baseDay5);
    expect(days['5']).toEqual(baseDay5);

    expect(moveTemplateDayPlan(days, 5, 8)).toBeNull();
    expect(moveTemplateDayPlan(days, 5, 5)).toBeNull();
  });

  it('finds day cell by window coordinates', () => {
    const rects = {
      5: { x: 10, y: 100, width: 40, height: 46 },
      12: { x: 60, y: 146, width: 40, height: 46 },
    };
    expect(findDayAtPoint(rects, 25, 120)).toBe(5);
    expect(findDayAtPoint(rects, 80, 170)).toBe(12);
    expect(findDayAtPoint(rects, 200, 300)).toBeNull();
  });

  it('swaps entire plans without modifying either original snapshot', () => {
    const days = { '5': baseDay5, '8': baseDay8 };
    const swapped = swapTemplateDayPlans(days, 5, 8)!;
    expect(swapped['5']).toEqual(baseDay8);
    expect(swapped['8']).toEqual(baseDay5);
    expect(swapped['5']).not.toBe(baseDay8);
    expect(days['5']).toEqual(baseDay5);
    expect(swapTemplateDayPlans(days, 5, 5)).toBeNull();
    expect(swapTemplateDayPlans(days, 5, 12)).toBeNull();
  });

  it('centers the ghost under the finger and corrects asynchronous root measurements', () => {
    const controller = new TemplateDragController();
    const ghost = jest.fn();
    let measured!: (x: number, y: number, width: number, height: number) => void;
    controller.bind({ getRootNode: () => ({ measureInWindow: callback => { measured = callback; } }), getGridNode: () => null,
      getCellNode: () => null, setGhostPosition: ghost, setDragState: jest.fn(), onMoveDay: jest.fn(), isFrozen: () => false });
    const gesture = (controller.buildGesture(5, true) as any).__handlers;
    gesture.onBegin({ x: 10, y: 10 });
    gesture.onStart({ absoluteX: 210, absoluteY: 320 });
    measured(10, 100, 308, 400);
    expect(ghost).toHaveBeenLastCalledWith(176, 196);
    gesture.onUpdate({ absoluteX: 240, absoluteY: 350 });
    expect(ghost).toHaveBeenLastCalledWith(206, 226);
    controller.cancelDrag();
  });

  it('aligns the ghost and drop targets when gesture screen coordinates differ from native window coordinates', () => {
    const controller = new TemplateDragController();
    const ghost = jest.fn();
    const move = jest.fn(() => true);
    const land = jest.fn();
    const remove = jest.fn();
    controller.bind({
      getRootNode: () => ({ measureInWindow: callback => callback(10, 100, 308, 500) }),
      getGridNode: () => null,
      getCellNode: day => day === 5 ? { measureInWindow: callback => callback(100, 200, 40, 42) }
        : day === 8 ? { measureInWindow: callback => callback(150, 250, 40, 42) } : null,
      getTrashNode: () => ({ measureInWindow: callback => callback(10, 400, 308, 72) }),
      onLand: land, setGhostPosition: ghost, setDragState: jest.fn(), onMoveDay: move, onDeleteDay: remove, isFrozen: () => false,
    });
    const gesture = (controller.buildGesture(5, true) as any).__handlers;
    // Screen includes a 24px top inset; local touch is inside the same measured Pressable.
    gesture.onStart({ x: 20, y: 21, absoluteX: 120, absoluteY: 245 });
    expect(ghost).toHaveBeenLastCalledWith(86, 97);
    gesture.onUpdate({ absoluteX: 170, absoluteY: 295 });
    expect(ghost).toHaveBeenLastCalledWith(136, 147);
    gesture.onEnd({ absoluteX: 170, absoluteY: 295 }, true);
    expect(move).toHaveBeenCalledWith(5, 8);
    expect(land).toHaveBeenLastCalledWith({day:5, x:136, y:147, toX:136, toY:147});
    gesture.onStart({ x:20, y:21, absoluteX:120, absoluteY:245 });
    gesture.onUpdate({ absoluteX:160, absoluteY:290 });
    gesture.onEnd({ absoluteX:160, absoluteY:290 }, false);
    expect(land).toHaveBeenLastCalledWith({day:5, x:126, y:142, toX:86, toY:97});
    expect(move).toHaveBeenCalledTimes(1);
    gesture.onStart({ x: 20, y: 21, absoluteX: 120, absoluteY: 245 });
    controller.measureTrash();
    gesture.onEnd({ absoluteX: 100, absoluteY: 435 }, true);
    expect(remove).toHaveBeenCalledWith(5);
  });
});

describe('PlannerLibraryScreen template calendar long-press drag to move', () => {
  const mockedTemplates = monthlyPlannerApi.templates as jest.Mock;
  const mockedSaveTemplate = monthlyPlannerApi.saveTemplate as jest.Mock;
  const mockedApply = monthlyPlannerApi.apply as jest.Mock;
  const mockedMonth = monthlyPlannerApi.month as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedTemplates.mockResolvedValue([
      {
        id: 'tpl-1',
        name: 'Giáo án kéo thả',
        version: 2,
        days: {
          '5': JSON.parse(JSON.stringify(baseDay5)),
          '8': JSON.parse(JSON.stringify(baseDay8)),
        },
      },
    ]);
    mockedMonth.mockResolvedValue({ month: '2026-12', version: 1, days: {} });
    (monthlyPlannerApi.activeSelection as jest.Mock).mockResolvedValue({
      active: false,
      selectionId: null,
      selectionVersion: 0,
      templateId: null,
      templateName: null,
      templateVersion: 0,
      currentTemplateVersion: null,
      templateKind: null,
      appliedStartDate: null,
      appliedEndExclusive: null,
      appliedTimezone: null,
      appliedAt: null,
      templateModifiedAfterApply: false,
      calendarModifiedAfterApply: false,
      syncStatus: 'NONE',
    });
    mockedSaveTemplate.mockImplementation(async (id, body) => ({
      id,
      name: body.name,
      version: body.expectedVersion + 1,
      days: body.days,
    }));
  });

  let mountedTree: renderer.ReactTestRenderer | null = null;
  let mountedClient: QueryClient | null = null;

  afterEach(() => {
    if (mountedTree) {
      act(() => mountedTree!.unmount());
      mountedTree = null;
    }
    mountedClient?.clear();
    mountedClient = null;
  });

  async function renderOpenedTemplate() {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    mountedClient = queryClient;
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={queryClient}>
          <PlannerSessionProvider>
            <PlannerLibraryScreen />
          </PlannerSessionProvider>
        </QueryClientProvider>
      );
    });
    mountedTree = tree;
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    await act(async () => {
      tree.root.findByProps({ accessibilityLabel: 'Xem giáo án Giáo án kéo thả' }).props.onPress();
    });
    await act(async () => { tree.root.findByProps({ testID: 'planner-library-edit' }).props.onPress(); });
    // Populate layout rects for day cells 1..30 in a 7-column grid (width 44, height 46)
    for (const cell of tree.root.findAllByType(ScheduleDayCell)) {
      const day = cell.props.dayNumber as number;
      const col = (day - 1) % 7;
      const row = Math.floor((day - 1) / 7);
      act(() => {
        cell.props.onCellLayout?.({
          nativeEvent: { layout: { x: col * 44, y: row * 46, width: 44, height: 46 } },
        });
      });
    }
    return tree;
  }

  function findDayGesture(tree: renderer.ReactTestRenderer, day: number) {
    const cell = tree.root.findAllByType(ScheduleDayCell).find(node => node.props.dayNumber === day);
    return (cell?.props?.gesture?.__handlers as Record<string, any>) ?? null;
  }

  function getDayBox(tree: renderer.ReactTestRenderer, day: number) {
    const cell = tree.root.findAllByType(ScheduleDayCell).find(node => node.props.dayNumber === day)!;
    return cell.findAllByType(View).find(v => StyleSheet.flatten(v.props.style)?.borderRadius === 11)!;
  }

  function cellCenter(day: number) {
    const col = (day - 1) % 7;
    const row = Math.floor((day - 1) / 7);
    return { x: col * 44 + 22, y: row * 46 + 23 };
  }

  it('supports quick tap, cancels before 400ms on >10px move, visualizes drag states, moves to empty day, blocks occupied/origin/outside, and cancels safely', async () => {
    const tree = await renderOpenedTemplate();

    // Empty day has no GestureDetector; planned days 5 & 8 have 400ms long-press Pan gesture with maxPointers(1)
    expect(findDayGesture(tree, 12)).toBeNull();
    const g5 = findDayGesture(tree, 5)!;
    expect(g5).toBeTruthy();
    expect(g5.activateAfterLongPress).toBe(TEMPLATE_DRAG_HOLD_MS);
    expect(g5.maxPointers).toBe(1);
    expect(g5.enabled).toBe(true);

    // 1) Quick tap opens day popup
    await act(async () => {
      tree.root.findByProps({ testID: 'template-day-5' }).props.onPress();
    });
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(1);
    await act(async () => {
      tree.root.findByProps({ testID: 'gymstar-sheet-close' }).props.onPress();
    });
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);

    // 2) Moving >10px before 400ms prevents drag activation and suppresses tap
    await act(async () => {
      g5.onBegin({ x: 10, y: 10 });
      g5.onTouchesMove({ allTouches: [{ x: 10, y: 25 }] });
      g5.onStart({ absoluteX: 10, absoluteY: 25 });
    });
    expect(tree.root.findAllByProps({ testID: 'template-drag-ghost' })).toHaveLength(0);
    await act(async () => {
      tree.root.findByProps({ testID: 'template-day-5' }).props.onPress();
    });
    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);

    // Advance past tap-suppression window (300ms) using Date.now spy
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1000000);

    // 3) Start drag on planned day 5 after 400ms hold
    const p5 = cellCenter(5);
    await act(async () => {
      g5.onBegin({ x: 10, y: 10 });
      g5.onStart({ absoluteX: p5.x, absoluteY: p5.y });
    });

    // Ghost, shade, header shade, scroll lock, and origin dashed style appear
    const ghost = tree.root.findByProps({ testID: 'template-drag-ghost' });
    expect(ghost.props.pointerEvents).toBe('none');
    expect(ghost.findByType(Text).props.children).toBe(5);
    expect(tree.root.findByProps({ testID: 'template-drag-shade' }).props.pointerEvents).toBe('none');
    expect(tree.root.findByProps({ testID: 'planner-library-header-shade' }).props.pointerEvents).toBe('none');
    expect(tree.root.findByProps({ testID: 'planner-library-screen' }).props.scrollEnabled).toBe(false);

    const originBox = getDayBox(tree, 5);
    expect(StyleSheet.flatten(originBox.props.style).opacity).toBe(0.28);
    expect(StyleSheet.flatten(originBox.props.style).borderStyle).toBe('dashed');

    // Hover over occupied day 8 -> swappable highlight, no blocked cross.
    const p8 = cellCenter(8);
    await act(async () => {
      g5.onUpdate({ absoluteX: p8.x, absoluteY: p8.y });
    });
    const blockedBox = getDayBox(tree, 8);
    expect(StyleSheet.flatten(blockedBox.props.style).backgroundColor).toBe('#EFE7FD');
    expect(tree.root.findAllByProps({ testID: 'template-day-8-blocked-mark' })).toHaveLength(0);

    // Dropping on occupied day 8 keeps data intact & cleans up overlays
    await act(async () => {
      g5.onEnd({ absoluteX: p8.x, absoluteY: p8.y }, true);
      g5.onFinalize();
    });
    expect(tree.root.findAllByProps({ testID: 'template-drag-ghost' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'template-drag-shade' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'planner-library-screen' }).props.scrollEnabled).toBe(true);
    expect(StyleSheet.flatten(getDayBox(tree, 5).props.style).backgroundColor).toBe(
      colors.dashboard.plannedSoft
    );
    expect(tree.root.findByProps({ label: 'Đổi lịch' })).toBeTruthy();
    act(() => tree.root.findByProps({ label: 'Giữ lại' }).props.onPress());

    // Dropping outside calendar keeps data intact
    nowSpy.mockReturnValue(1001000);
    await act(async () => {
      g5.onBegin({ x: 10, y: 10 });
      g5.onStart({ absoluteX: p5.x, absoluteY: p5.y });
      g5.onUpdate({ absoluteX: 900, absoluteY: 900 });
      g5.onEnd({ absoluteX: 900, absoluteY: 900 }, true);
      g5.onFinalize();
    });
    expect(StyleSheet.flatten(getDayBox(tree, 5).props.style).backgroundColor).toBe(
      colors.dashboard.plannedSoft
    );

    // Dropping on source day 5 keeps data intact
    nowSpy.mockReturnValue(1002000);
    await act(async () => {
      g5.onBegin({ x: 10, y: 10 });
      g5.onStart({ absoluteX: p5.x, absoluteY: p5.y });
      g5.onEnd({ absoluteX: p5.x, absoluteY: p5.y }, true);
      g5.onFinalize();
    });
    expect(StyleSheet.flatten(getDayBox(tree, 5).props.style).backgroundColor).toBe(
      colors.dashboard.plannedSoft
    );

    // 4) Hover over empty day 12 -> valid purple style, drop moves plan completely without opening popup or calling API
    const p12 = cellCenter(12);
    nowSpy.mockReturnValue(1003000);
    await act(async () => {
      g5.onBegin({ x: 10, y: 10 });
      g5.onStart({ absoluteX: p5.x, absoluteY: p5.y });
      g5.onUpdate({ absoluteX: p12.x, absoluteY: p12.y });
    });
    const validBox = getDayBox(tree, 12);
    expect(StyleSheet.flatten(validBox.props.style).backgroundColor).toBe('#EFE7FD');
    expect(StyleSheet.flatten(validBox.props.style).borderColor).toBe('#9A7BCB');

    await act(async () => {
      g5.onEnd({ absoluteX: p12.x, absoluteY: p12.y }, true);
      g5.onFinalize();
    });

    expect(tree.root.findAllByType(PlannerDayEditor)).toHaveLength(0);
    expect(mockedSaveTemplate).not.toHaveBeenCalled();
    expect(mockedApply).not.toHaveBeenCalled();
    expect(StyleSheet.flatten(getDayBox(tree, 5).props.style).backgroundColor).toBe(
      colors.neutral[0]
    );
    expect(StyleSheet.flatten(getDayBox(tree, 12).props.style).backgroundColor).toBe(
      colors.dashboard.plannedSoft
    );

    // 5) Cancel via Back button during drag from day 12 preserves day 12 & cleans up
    const g12 = findDayGesture(tree, 12)!;
    expect(g12).toBeTruthy();
    nowSpy.mockReturnValue(1004000);
    await act(async () => {
      g12.onBegin({ x: 10, y: 10 });
      g12.onStart({ absoluteX: p12.x, absoluteY: p12.y });
    });
    expect(tree.root.findByProps({ testID: 'template-drag-ghost' })).toBeTruthy();
    await act(async () => {
      tree.root.findByProps({ testID: 'planner-library-back' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ testID: 'template-drag-ghost' })).toHaveLength(0);
    expect(tree.root.findByProps({ testID: 'planner-library-screen' }).props.scrollEnabled).toBe(true);
    expect(StyleSheet.flatten(getDayBox(tree, 12).props.style).backgroundColor).toBe(
      colors.dashboard.plannedSoft
    );

    // 6) AppState backgrounding during drag cancels safely
    nowSpy.mockReturnValue(1005000);
    const appListeners = (AppState as any).addEventListener?.mock?.calls ?? [];
    await act(async () => {
      g12.onBegin({ x: 10, y: 10 });
      g12.onStart({ absoluteX: p12.x, absoluteY: p12.y });
    });
    expect(tree.root.findByProps({ testID: 'template-drag-ghost' })).toBeTruthy();
    if (appListeners.length > 0) {
      const cb = appListeners[appListeners.length - 1][1];
      await act(async () => {
        cb('background');
      });
      expect(tree.root.findAllByProps({ testID: 'template-drag-ghost' })).toHaveLength(0);
    } else {
      await act(async () => {
        g12.onFinalize();
      });
    }

    // 7) Explicit "Lưu giáo án" saves moved day 12 with all exercises, meals, times, specs, and legacy fields
    await act(async () => {
      tree.root.findByProps({ label: 'Lưu giáo án' }).props.onPress();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(mockedSaveTemplate).toHaveBeenCalledTimes(1);
    const savedBody = mockedSaveTemplate.mock.calls[0][1];
    expect(savedBody.days['5']).toBeUndefined();
    expect(savedBody.days['12']).toEqual(baseDay5);
    expect(savedBody.days['8']).toEqual(baseDay8);

    nowSpy.mockRestore();
    void ScrollView;
  });

  it('confirms an occupied-day swap, preserves every item and only persists on explicit Save', async () => {
    const tree = await renderOpenedTemplate();
    const gesture = findDayGesture(tree, 5)!;
    act(() => {
      gesture.onBegin({ x: 10, y: 10 }); gesture.onStart({ absoluteX: cellCenter(5).x, absoluteY: cellCenter(5).y });
      gesture.onEnd({ absoluteX: cellCenter(8).x, absoluteY: cellCenter(8).y }, true); gesture.onFinalize();
    });
    expect(mockedSaveTemplate).not.toHaveBeenCalled();
    act(() => tree.root.findByProps({ label: 'Đổi lịch' }).props.onPress());
    expect(tree.root.findAllByProps({ label: 'Đổi lịch' })).toHaveLength(0);
    await act(async () => { tree.root.findByProps({ label: 'Lưu giáo án' }).props.onPress(); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(mockedSaveTemplate.mock.calls[0][1].days['5']).toEqual(baseDay8);
    expect(mockedSaveTemplate.mock.calls[0][1].days['8']).toEqual(baseDay5);
    expect(mockedApply).not.toHaveBeenCalled();
  });

  it('asks for confirmation after a trash drop, deletes only after confirmation and preserves other days', async () => {
    const tree = await renderOpenedTemplate();
    expect(tree.root.findAllByProps({ testID: 'template-drag-trash' })).toHaveLength(0);
    const gesture = findDayGesture(tree, 5)!;
    act(() => { gesture.onBegin({ x: 10, y: 10 }); gesture.onStart({ absoluteX: cellCenter(5).x, absoluteY: cellCenter(5).y }); });
    tree.root.findByProps({ testID: 'template-drag-trash' }).instance.measureInWindow =
      (callback: (x: number, y: number, width: number, height: number) => void) => callback(0, 300, 308, 72);
    act(() => tree.root.findByProps({ testID: 'template-drag-trash' }).props.onLayout());
    act(() => gesture.onUpdate({ absoluteX: 100, absoluteY: 330 }));
    expect(tree.root.findByProps({ testID: 'template-drag-trash' }).props.accessibilityState.selected).toBe(true);
    act(() => { gesture.onEnd({ absoluteX: 100, absoluteY: 330 }, true); gesture.onFinalize(); });
    expect(tree.root.findAllByProps({ testID: 'template-drag-trash' })).toHaveLength(0);
    expect(StyleSheet.flatten(getDayBox(tree, 5).props.style).backgroundColor).toBe(colors.dashboard.plannedSoft);
    expect(mockedSaveTemplate).not.toHaveBeenCalled();
    act(() => tree.root.findByProps({ testID: 'confirm-clear-day' }).props.onPress());
    expect(StyleSheet.flatten(getDayBox(tree, 5).props.style).backgroundColor).toBe(colors.neutral[0]);
    expect(StyleSheet.flatten(getDayBox(tree, 8).props.style).backgroundColor).toBe(colors.dashboard.plannedSoft);
    expect(mockedSaveTemplate).not.toHaveBeenCalled();
    await act(async () => { tree.root.findByProps({ label: 'Lưu giáo án' }).props.onPress(); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(mockedSaveTemplate.mock.calls[0][1].days['5']).toBeUndefined();
    expect(mockedSaveTemplate.mock.calls[0][1].days['8']).toEqual(baseDay8);
    expect(mockedApply).not.toHaveBeenCalled();
  });

  it.each(['keep', 'native-back', 'backdrop'])('preserves the full day when deletion confirmation is dismissed via %s', async dismissal => {
    const tree = await renderOpenedTemplate();
    const gesture = findDayGesture(tree, 5)!;
    act(() => gesture.onStart({ absoluteX: cellCenter(5).x, absoluteY: cellCenter(5).y }));
    tree.root.findByProps({ testID: 'template-drag-trash' }).instance.measureInWindow =
      (callback: (x: number, y: number, width: number, height: number) => void) => callback(0, 300, 308, 72);
    act(() => tree.root.findByProps({ testID: 'template-drag-trash' }).props.onLayout());
    act(() => gesture.onEnd({ absoluteX: 100, absoluteY: 330 }, true));
    act(() => {
      if (dismissal === 'keep') tree.root.findByProps({ label: 'Giữ lại' }).props.onPress();
      else if (dismissal === 'native-back') tree.root.findByType(Modal).props.onRequestClose();
      else tree.root.findByProps({ testID: 'template-clear-day-backdrop' }).props.onPress();
    });
    expect(tree.root.findAllByProps({ label: 'Xóa' })).toHaveLength(0);
    await act(async () => { tree.root.findByProps({ label: 'Lưu giáo án' }).props.onPress(); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(mockedSaveTemplate.mock.calls[0][1].days['5']).toEqual(baseDay5);
    expect(mockedSaveTemplate.mock.calls[0][1].days['8']).toEqual(baseDay8);
  });

  it('cancels hovering over trash without deleting and does not drop into a stale previously hovered cell', async () => {
    const tree = await renderOpenedTemplate();
    const gesture = findDayGesture(tree, 5)!;
    act(() => { gesture.onBegin({ x: 10, y: 10 }); gesture.onStart({ absoluteX: cellCenter(5).x, absoluteY: cellCenter(5).y }); });
    tree.root.findByProps({ testID: 'template-drag-trash' }).instance.measureInWindow =
      (callback: (x: number, y: number, width: number, height: number) => void) => callback(0, 300, 308, 72);
    act(() => tree.root.findByProps({ testID: 'template-drag-trash' }).props.onLayout());
    act(() => gesture.onUpdate({ absoluteX: 100, absoluteY: 330 }));
    expect(tree.root.findByProps({ testID: 'template-drag-trash' }).props.accessibilityState.selected).toBe(true);
    act(() => gesture.onFinalize());
    expect(StyleSheet.flatten(getDayBox(tree, 5).props.style).backgroundColor).toBe(colors.dashboard.plannedSoft);
    act(() => {
      gesture.onBegin({ x: 10, y: 10 }); gesture.onStart({ absoluteX: cellCenter(5).x, absoluteY: cellCenter(5).y });
      gesture.onUpdate({ absoluteX: cellCenter(12).x, absoluteY: cellCenter(12).y });
      gesture.onEnd({ absoluteX: 900, absoluteY: 900 }, true); gesture.onFinalize();
    });
    expect(StyleSheet.flatten(getDayBox(tree, 5).props.style).backgroundColor).toBe(colors.dashboard.plannedSoft);
    expect(StyleSheet.flatten(getDayBox(tree, 12).props.style).backgroundColor).toBe(colors.neutral[0]);
    expect(mockedSaveTemplate).not.toHaveBeenCalled();
  });
});

it.each(['surface','key'])('cancels %s drops over a cell or trash, including stale finalize', mode => {
  const c = new TemplateDragController(), move=jest.fn(), remove=jest.fn(), lock=jest.fn();
  const node=(x:number)=>({measureInWindow:(cb:(x:number,y:number,w:number,h:number)=>void)=>cb(x,0,40,40)});
  const keys=['2026-12-01','2026-12-02'];
  c.bind({
    getRootNode:()=>node(0),getGridNode:()=>node(0),getTrashNode:()=>node(100),
    getCellNode:day=>day<=2?node((day-1)*50):null,getCellKeys:()=>keys,getCellNodeByKey:k=>node(keys.indexOf(k)*50),
    onMoveDay:move,onMoveDayKey:move,onDeleteDay:remove,onDeleteDayKey:remove,canLiftDay:()=>true,
    setGhostPosition:jest.fn(),setDragState:jest.fn(),onDraggingChange:lock,isFrozen:()=>false,
  });
  const g = (mode==='surface'?c.buildGesture(0,true,true):c.buildGestureByKey(keys[0],1,true)) as any;
  for(const x of [60,110]){
    const start={x:10,y:10,absoluteX:10,absoluteY:10};
    g.__handlers.onBegin(start);g.__handlers.onStart(start);c.measureTrash();
    g.__handlers.onEnd({absoluteX:x,absoluteY:10},false);
    g.__handlers.onFinalize();
    expect(move).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();
    expect(lock).toHaveBeenLastCalledWith(false);
  }
});
