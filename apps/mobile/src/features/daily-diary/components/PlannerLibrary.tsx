import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { createCommandKey } from '@/services/coachingApi';
import { monthlyPlannerApi, type PlannerTemplate } from '@/services/monthlyPlannerApi';
import { ApiError } from '@/types/auth';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { spacing, layout, iconSize } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { normalizeTemplateDay, type PlannerDayDraft } from '../plannerDraft';
import { plannerTemplateDaysError, hasPlannerContent, isTemplateAppliedToCurrentMonth } from '../monthlyPlanner';
import { monthlyPlannerErrorMessage } from '../monthlyPlannerErrors';
import { getTodayInTimezone, resolveDiaryTimezone } from '../dailyDiaryCalendar';
import { useMonthlyPlannerMonth } from '../monthlyPlannerQueries';
import { useDiaryScope } from '../useDiaryScope';
import { GymStarSheet } from './GymStarSheet';
import { TemplateDayDeleteConfirmation } from './TemplateDayDeleteConfirmation';
import { PlannerDayEditor, PlannerField } from './PlannerDayEditor';
import { ScheduleDayCell, type ScheduleDayDragAppearance, scheduleCalendarStyles } from './ReadOnlyScheduleCalendar';
import {
  getTemplateDropStatus,
  type MeasurableNode,
  moveTemplateDayPlan,
  swapTemplateDayPlans,
  type TemplateDragState,
  TEMPLATE_GHOST_SIZE,
  TemplateDragController,
} from './templateCalendarDrag';

type Operation = { id: string; kind: 'save'; body: Parameters<typeof monthlyPlannerApi.saveTemplate>[1] }
  | { id: string; kind: 'apply'; body: Parameters<typeof monthlyPlannerApi.apply>[1] };

export function usePlannerLibrary({
  onApplied,
}: {
  onApplied: (month: string) => void;
}) {
  const { user, activeCapability } = useAuth();
  const client = useQueryClient();
  const binding = getAuthSessionBinding();
  const live = useDiaryScope(`${user?.id}:${activeCapability}:library`);
  const key = ['monthly-planner-templates', user?.id, binding.authEpoch, binding.capabilityEpoch];
  const query = useQuery({ queryKey: key, queryFn: () => monthlyPlannerApi.templates(binding), gcTime: 0 });
  const timezone = resolveDiaryTimezone(user?.timezone);
  const currentMonth = getTodayInTimezone(timezone).slice(0, 7);
  const monthQuery = useMonthlyPlannerMonth(user?.id ?? '', currentMonth, activeCapability === 'STUDENT');
  const [detail, setDetail] = useState<PlannerTemplate | null>(null);
  const [swapRequest, setSwapRequest] = useState<{ templateId: string; source: number; target: number; sourcePlan: PlannerDayDraft; targetPlan: PlannerDayDraft } | null>(null);
  const [deleteRequest, setDeleteRequest] = useState<{ templateId: string; day: number; plan: PlannerDayDraft } | null>(null);
  const detailRef = useRef<PlannerTemplate | null>(null);
  useEffect(() => {
    detailRef.current = detail;
  }, [detail]);
  const [selected, setSelected] = useState<number | null>(null);
  const [dayDraft, setDayDraft] = useState<PlannerDayDraft | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const pendingRef = useRef<Operation | null>(null);
  const [pending, setPending] = useState<Operation | null>(null);
  const setOperation = (operation: Operation | null) => { pendingRef.current = operation; setPending(operation); };

  const run = async (action: 'save' | 'apply', template: PlannerTemplate) => {
    if (lock.current || !live()) return;
    if (!pendingRef.current && action === 'save') {
      const error = plannerTemplateDaysError(template.days);
      if (!template.name.trim() || error) { setMessage(error ?? 'Nhập tên giáo án.'); return; }
    }
    lock.current = true; setBusy(true); setMessage(null);
    try {
      if (!pendingRef.current) {
        if (action === 'apply') {
          const current = await monthlyPlannerApi.month(getTodayInTimezone(timezone).slice(0, 7));
          if (!live()) return;
          setOperation({ kind: 'apply', id: template.id, body: { expectedVersion: current.version, templateVersion: template.version, month: current.month, timezone, commandKey: createCommandKey() } });
        } else {
          setOperation({ kind: 'save', id: template.id, body: { name: template.name.trim(), days: template.days, expectedVersion: template.version, commandKey: createCommandKey() } });
        }
      }
      if (!live()) return;
      const operation = pendingRef.current!;
      if (operation.kind === 'apply') {
        const month = await monthlyPlannerApi.apply(operation.id, operation.body);
        if (!live()) return;
        setOperation(null);
        client.setQueryData(
          ['monthly-planner-month', user?.id ?? '', binding.authEpoch, binding.capabilityEpoch, month.month],
          month
        );
        await client.invalidateQueries({ queryKey: ['monthly-planner-month'] });
        await client.invalidateQueries({ queryKey: ['daily-diary'] });
        if (live()) onApplied(month.month);
      } else {
        const saved = await monthlyPlannerApi.saveTemplate(operation.id, operation.body);
        if (!live()) return;
        setOperation(null);
        setSelected(null);
        setDayDraft(null);
        setDetail(null);
        setMessage('Đã lưu giáo án.');
        client.setQueryData<PlannerTemplate[]>(key, previous => {
          const rest = (previous ?? []).filter(item => item.id !== saved.id);
          return [saved, ...rest];
        });
        await client.invalidateQueries({ queryKey: key });
      }
    } catch (error) {
      if (!live()) return;
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        setOperation(null);
        setMessage(error.status === 409 ? 'Lịch hoặc giáo án đã thay đổi. Đóng kho rồi mở lại để tải dữ liệu mới.' : monthlyPlannerErrorMessage(error));
      } else {
        setMessage('Chưa xác định thao tác đã hoàn tất. Bấm Thử lại để kiểm tra cùng thao tác.');
      }
    } finally {
      lock.current = false;
      if (live()) setBusy(false);
    }
  };

  const canClose = () => !lock.current && !pendingRef.current;
  const frozen = busy || Boolean(pending);

  const createTemplate = () => {
    setDetail({ id: createCommandKey(), name: '', version: 0, days: {} });
    setSelected(null);
    setDayDraft(null);
    setMessage(null);
  };

  const openTemplate = (template: PlannerTemplate) => {
    setDetail(JSON.parse(JSON.stringify(template)));
    setSelected(null);
    setDayDraft(null);
    setMessage(null);
  };

  const openDay = (day: number) => {
    if (!detail || frozen) return;
    const existing = detail.days[String(day)];
    setSelected(day);
    setDayDraft(normalizeTemplateDay(existing ? JSON.parse(JSON.stringify(existing)) : undefined, createCommandKey));
    setMessage(null);
  };

  const backToList = useCallback(() => {
    if (lock.current) return;
    pendingRef.current = null;
    setPending(null);
    setDetail(null);
    setSwapRequest(null);
    setSelected(null);
    setDeleteRequest(null);
    setDayDraft(null);
    setMessage(null);
  }, []);

  const closeDayEditor = useCallback(() => {
    setSelected(null);
    setDayDraft(null);
    setMessage(null);
  }, []);

  const retryPending = () => {
    const operation = pendingRef.current;
    if (!operation) return;
    const template = detail ?? query.data?.find(row => row.id === operation.id);
    if (template) void run(operation.kind, template);
  };

  const updateDayDraft = useCallback((nextDraft: PlannerDayDraft) => {
    setDayDraft(nextDraft);
    if (selected === null) return;
    setDetail(previous => {
      if (!previous) return previous;
      const nextDays = { ...previous.days };
      const existing = nextDays[String(selected)];
      const hadItems = Boolean(
        existing && (existing.exercises.length > 0 || existing.meals.some(m => m.food.trim() || m.time || m.kcal))
      );
      const clearedAllItems = nextDraft.exercises.length === 0 && nextDraft.meals.length === 0 && hadItems;
      if (!clearedAllItems && hasPlannerContent(nextDraft)) {
        nextDays[String(selected)] = nextDraft;
      } else {
        delete nextDays[String(selected)];
      }
      return { ...previous, days: nextDays };
    });
  }, [selected]);

  const moveTemplateDay = useCallback((sourceDay: number, targetDay: number): boolean => {
    const current = detailRef.current;
    if (!current || !live() || lock.current || pendingRef.current) return false;
    if (getTemplateDropStatus(current.days, sourceDay, targetDay) === 'swap') {
      setSwapRequest({ templateId: current.id, source: sourceDay, target: targetDay, sourcePlan: current.days[sourceDay], targetPlan: current.days[targetDay] });
      return false;
    }
    const nextDays = moveTemplateDayPlan(current.days, sourceDay, targetDay);
    if (!nextDays) return false;
    setDetail(previous => {
      if (!previous) return previous;
      const updated = moveTemplateDayPlan(previous.days, sourceDay, targetDay);
      return updated ? { ...previous, days: updated } : previous;
    });
    return true;
  }, [live]);

  const confirmSwap = () => {
    if (!swapRequest || !live() || lock.current || pendingRef.current) return;
    const request = swapRequest;
    setDetail(previous => {
      if (!previous || previous.id !== request.templateId || previous.days[request.source] !== request.sourcePlan || previous.days[request.target] !== request.targetPlan) return previous;
      const days = swapTemplateDayPlans(previous.days, request.source, request.target);
      return days ? { ...previous, days } : previous;
    });
    setSwapRequest(null);
  };
  const deleteDraggedDay = useCallback((day: number) => {
    const current = detailRef.current;
    if (!current || !current.days[day] || !live() || lock.current || pendingRef.current) return;
    setDeleteRequest({ templateId: current.id, day, plan: current.days[day] });
  }, [live]);

  const confirmDeleteDraggedDay = () => {
    if (!deleteRequest) return;
    if (!live() || lock.current || pendingRef.current) return;
    setDetail(previous => {
      if (!previous || previous.id !== deleteRequest.templateId || previous.days[deleteRequest.day] !== deleteRequest.plan) return previous;
      const days = { ...previous.days };
      delete days[deleteRequest.day];
      return { ...previous, days };
    });
    setDeleteRequest(null);
  };

  const editorProps: React.ComponentProps<typeof PlannerDayEditor> | null =
    detail && selected !== null && dayDraft !== null
      ? {
          template: true,
          date: `2000-04-${String(selected).padStart(2, '0')}`,
          draft: dayDraft,
          onChange: updateDayDraft,
          onClose: closeDayEditor,
          onLibrary: closeDayEditor,
          onManage: () => {},
          onSave: closeDayEditor,
          saveError: message,
        }
      : null;

  return {
    activeCapability,
    query,
    monthQuery,
    detail,
    setDetail,
    selected,
    openDay,
    moveTemplateDay,
    deleteDraggedDay,
    deleteRequest,
    confirmDeleteDraggedDay,
    cancelDeleteDraggedDay: () => setDeleteRequest(null),
    swapRequest,
    confirmSwap,
    cancelSwap: () => setSwapRequest(null),
    message,
    busy,
    pending,
    frozen,
    run,
    canClose,
    createTemplate,
    openTemplate,
    backToList,
    closeDayEditor,
    retryPending,
    isScopeLive: live,
    editorProps,
  };
}

export type PlannerLibraryController = ReturnType<typeof usePlannerLibrary>;

export function PlannerLibraryContent({
  controller,
  showBackToList = false,
  onDraggingChange,
  cancelDragRef,
}: {
  controller: PlannerLibraryController;
  showDetailHeading?: boolean;
  showBackToList?: boolean;
  onDraggingChange?: (dragging: boolean) => void;
  cancelDragRef?: React.MutableRefObject<(() => void) | null>;
}) {
  const {
    activeCapability,
    query,
    monthQuery,
    detail,
    setDetail,
    selected,
    openDay,
    moveTemplateDay,
    deleteDraggedDay,
    deleteRequest,
    confirmDeleteDraggedDay,
    cancelDeleteDraggedDay,
    swapRequest,
    confirmSwap,
    cancelSwap,
    message,
    busy,
    pending,
    frozen,
    run,
    createTemplate,
    openTemplate,
    backToList,
    retryPending,
  } = controller;

  type ViewRef = React.ComponentRef<typeof View>;
  const rootRef = useRef<ViewRef>(null);
  const gridRef = useRef<ViewRef>(null);
  const trashRef = useRef<ViewRef>(null);
  const cellRefs = useRef<Partial<Record<number, ViewRef | null>>>({});
  const [dragController] = useState(() => new TemplateDragController());
  const [dragState, setDragState] = useState<TemplateDragState | null>(null);
  const { height: windowHeight } = useWindowDimensions();
  const [trashTop, setTrashTop] = useState(Math.max(0, windowHeight - 104));

  const [ghostPos] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));

  useEffect(() => {
    dragController.bind({
      getRootNode: () => rootRef.current as MeasurableNode | null,
      getGridNode: () => gridRef.current as MeasurableNode | null,
      getCellNode: day => (cellRefs.current[day] as MeasurableNode | null) ?? null,
      getTrashNode: () => trashRef.current as MeasurableNode | null,
      onRootMeasured: y => setTrashTop(Math.max(0, windowHeight - y - 104)),
      setGhostPosition: (x, y) => {
        ghostPos.setValue({ x, y });
      },
      setDragState,
      onDraggingChange,
      onMoveDay: moveTemplateDay,
      onDeleteDay: deleteDraggedDay,
      isFrozen: () => frozen || Boolean(swapRequest) || Boolean(deleteRequest),
    });
  }, [dragController, frozen, ghostPos, moveTemplateDay, deleteDraggedDay, swapRequest, deleteRequest, onDraggingChange, windowHeight]);

  useEffect(() => {
    if (cancelDragRef) {
      cancelDragRef.current = dragController.cancelDrag;
    }
    return () => {
      if (cancelDragRef) {
        cancelDragRef.current = null;
      }
    };
  }, [cancelDragRef, dragController]);

  useEffect(() => {
    const subscription = AppState?.addEventListener?.('change', nextState => {
      if (nextState !== 'active') {
        dragController.cancelDrag();
      }
    });
    return () => {
      subscription?.remove?.();
      dragController.unbind();
    };
  }, [dragController]);

  const dayGestures = useMemo(() => {
    const map: Record<number, ReturnType<TemplateDragController['buildGesture']>> = {};
    for (let day = 1; day <= 30; day += 1) {
      const dayPlan = detail?.days[String(day)];
      const planned = Boolean(dayPlan && hasPlannerContent(dayPlan));
      map[day] = dragController.buildGesture(day, Boolean(detail) && planned && !frozen);
    }
    return map;
  }, [detail, dragController, frozen]);

  return (
    <View ref={rootRef} collapsable={false} style={styles.root} testID="planner-library">
      {message ? <Text accessibilityRole="alert" style={styles.note}>{message}</Text> : null}
      {pending && !busy ? <AppButton label="Thử lại" onPress={retryPending} /> : null}
      {detail ? <>
        <View pointerEvents={frozen ? 'none' : 'auto'} style={styles.detailForm}>
          <PlannerField
            label="Tên giáo án"
            labelStyle={styles.templateNameLabel}
            value={detail.name}
            onChange={name => { if (!frozen) setDetail({ ...detail, name }); }}
          />
          <Text style={styles.planHeading}>Kế hoạch</Text>
          {dragState ? <View testID="template-drag-shade" pointerEvents="none" style={styles.dragShade} /> : null}
          <View
            ref={gridRef}
            testID="template-calendar-card"
            style={[scheduleCalendarStyles.card, dragState ? styles.calendarElevated : null]}
          >
            <View style={scheduleCalendarStyles.grid}>
              {Array.from({ length: 30 }, (_, index) => index + 1).map(day => {
                const dayPlan = detail.days[String(day)];
                const planned = Boolean(dayPlan && hasPlannerContent(dayPlan));
                let dragAppearance: ScheduleDayDragAppearance = 'none';
                if (dragState) {
                  if (dragState.sourceDay === day) {
                    dragAppearance = 'origin';
                  } else if (dragState.targetDay === day) {
                    const status = getTemplateDropStatus(detail.days, dragState.sourceDay, day);
                    dragAppearance = status === 'valid' || status === 'swap' ? 'drop-valid' : status === 'blocked' ? 'drop-blocked' : 'none';
                  }
                }
                return (
                  <ScheduleDayCell
                    key={day}
                    dayNumber={day}
                    testID={`template-day-${day}`}
                    accessibilityLabel={`Ngày ${day} của giáo án${planned ? ', có kế hoạch, giữ để di chuyển hoặc chạm để sửa' : ', chưa có kế hoạch'}`}
                    planned={planned}
                    isSelected={selected === day}
                    dragAppearance={dragAppearance}
                    gesture={planned && !frozen ? dayGestures[day] : undefined}
                    cellRef={node => { cellRefs.current[day] = node; }}
                    onCellLayout={event => {
                      dragController.setCellLayout(day, event.nativeEvent.layout);
                    }}
                    onPress={() => {
                      if (dragController.shouldSuppressTap()) return;
                      openDay(day);
                    }}
                  />
                );
              })}
            </View>
          </View>
        </View>
        {dragState ? <View ref={trashRef} collapsable={false} testID="template-drag-trash" onLayout={dragController.measureTrash}
          accessibilityLabel="Thả vào đây để xóa kế hoạch ngày đang kéo" accessibilityState={{ selected: dragState.overTrash }}
          style={[styles.trashTarget, { top: trashTop }, dragState.overTrash && styles.trashTargetActive]}>
          <AppIcon name="trash" color={dragState.overTrash ? palette.surface : palette.dangerText} size={iconSize.medium} />
          <Text style={[styles.trashLabel, dragState.overTrash && styles.trashLabelActive]}>{dragState.overTrash ? 'Thả tay để xác nhận xóa' : 'Kéo vào đây để xóa ngày'}</Text>
        </View> : null}
        <AppButton label="Lưu giáo án" loading={busy} disabled={frozen || Boolean(dragState)} onPress={() => void run('save', detail)} />
        {showBackToList ? <AppButton label="Quay lại kho" variant="secondary" disabled={frozen || Boolean(dragState)} onPress={backToList} /> : null}
      </> : <>
        <AppButton label="Tạo giáo án" icon="knowledge" variant="secondary" disabled={frozen} onPress={createTemplate} />
        {query.isPending ? (
          <ActivityIndicator accessibilityLabel="Đang tải kho giáo án" color={palette.primary} />
        ) : query.isError ? <>
          <Text accessibilityRole="alert" style={styles.note}>Chưa tải được giáo án.</Text>
          <AppButton label="Tải lại kho" onPress={() => void query.refetch()} />
        </> : query.data?.length === 0 ? (
          <View testID="planner-library-empty" style={styles.emptyState}>
            <Text style={styles.emptyText}>Chưa có giáo án đã lưu</Text>
          </View>
        ) : query.data?.length ? query.data.map(template => {
          const monthReady = activeCapability === 'STUDENT' && !monthQuery.isPending && !monthQuery.isError && Boolean(monthQuery.data);
          const isApplied = monthReady && isTemplateAppliedToCurrentMonth(template, monthQuery.data);
          const applyBlocked = frozen || activeCapability !== 'STUDENT' || monthQuery.isPending || monthQuery.isError;
          return (
            <View key={template.id} testID={`template-row-${template.id}`} style={styles.row}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Xem giáo án ${template.name}`}
                disabled={frozen}
                onPress={() => openTemplate(template)}
                style={styles.rowBody}
              >
                <AppIcon name="calendar" color={palette.primary} />
                <View style={styles.text}>
                  <Text style={styles.name}>{template.name}</Text>
                </View>
              </Pressable>
              {isApplied ? (
                <View
                  testID={`template-applied-${template.id}`}
                  accessibilityRole="text"
                  accessibilityLabel={`${template.name}: Đang áp dụng`}
                  style={styles.appliedBadge}
                >
                  <AppIcon name="check" size={iconSize.small} color={palette.textSecondary} />
                  <Text style={styles.appliedBadgeText}>Đang áp dụng</Text>
                </View>
              ) : (
                <AppButton
                  label="Áp dụng"
                  disabled={applyBlocked}
                  loading={busy && pending?.id === template.id}
                  onPress={() => void run('apply', template)}
                  style={styles.apply}
                />
              )}
            </View>
          );
        }) : null}
      </>}
      {swapRequest ? <GymStarSheet title="Đổi lịch giữa hai ngày" onClose={cancelSwap}>
        <Text style={styles.note}>Bạn có muốn đổi toàn bộ lịch giữa ngày {swapRequest.source} và ngày {swapRequest.target} không?</Text>
        <View style={styles.swapActions}><AppButton label="Giữ lại" variant="secondary" onPress={cancelSwap} /><AppButton label="Đổi lịch" onPress={confirmSwap} /></View>
      </GymStarSheet> : null}
      {deleteRequest ? <Modal visible transparent animationType="fade" onRequestClose={cancelDeleteDraggedDay}>
        <TemplateDayDeleteConfirmation day={deleteRequest.day} onCancel={cancelDeleteDraggedDay} onConfirm={confirmDeleteDraggedDay} />
      </Modal> : null}
      {dragState ? (
        <Animated.View
          testID="template-drag-ghost"
          pointerEvents="none"
          style={[
            styles.dragGhost,
            {
              transform: [
                ...ghostPos.getTranslateTransform(),
                { rotate: '-6deg' },
                { scale: 1.08 },
              ],
            },
          ]}
        >
          <Text style={styles.dragGhostText}>{dragState.sourceDay}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

export function PlannerLibrary({ onClose, onApplied }: {
  date?: string; days?: Record<string, PlannerDayDraft>; onClose: () => void; onApplied: (month: string) => void;
}) {
  const controller = usePlannerLibrary({ onApplied });
  const [dragging, setDragging] = useState(false);
  const cancelDragRef = useRef<(() => void) | null>(null);
  const close = () => {
    if (dragging) {
      cancelDragRef.current?.();
      return;
    }
    if (controller.canClose()) onClose();
  };
  if (controller.editorProps) return <PlannerDayEditor {...controller.editorProps} />;
  return (
    <GymStarSheet
      title={controller.detail ? controller.detail.name || 'Giáo án mới' : 'Kho giáo án'}
      onClose={close}
      scrollEnabled={!dragging}
    >
      <PlannerLibraryContent
        controller={controller}
        showBackToList
        onDraggingChange={setDragging}
        cancelDragRef={cancelDragRef}
      />
    </GymStarSheet>
  );
}

const styles = StyleSheet.create({
  root: { flexGrow: 1, gap: spacing.md },
  detailHeading: { ...typography.h2, color: palette.textPrimary },
  detailForm: { gap: spacing.md },
  dragShade: {
    position: 'absolute',
    top: -400,
    right: -400,
    bottom: -400,
    left: -400,
    backgroundColor: '#25203845',
    zIndex: 5,
    elevation: 5,
  },
  calendarElevated: {
    zIndex: 10,
    elevation: 10,
    shadowColor: '#6D4D8D',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
  },
  dragGhost: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: TEMPLATE_GHOST_SIZE,
    height: TEMPLATE_GHOST_SIZE,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: '#D57291',
    backgroundColor: '#FFE9F0',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
    elevation: 30,
    shadowColor: '#9E5F8D',
    shadowOffset: { width: 0, height: 9 },
    shadowOpacity: 0.25,
    shadowRadius: 14,
  },
  dragGhostText: {
    fontFamily: fontFamily.bold, fontWeight: '700',
    fontSize: 18,
    color: '#BE647F',
  },
  trashTarget: { position: 'absolute', left: 0, right: 0, minHeight: 72, borderWidth: 2, borderStyle: 'dashed', borderColor: palette.dangerText, backgroundColor: palette.surface,
    borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, zIndex: 20, elevation: 20 },
  trashTargetActive: { backgroundColor: palette.dangerText, borderStyle: 'solid' },
  trashLabel: { ...typography.label, color: palette.dangerText },
  trashLabelActive: { color: palette.surface },
  swapActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  templateNameLabel: { ...typography.label, color: palette.textSecondary },
  planHeading: { ...typography.bodySmall, color: palette.textSecondary },
  note: { ...typography.bodySmall, color: palette.textSecondary },
  emptyState: { flex: 1, minHeight: 160, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xl },
  emptyText: { ...typography.bodySmall, color: palette.textSecondary, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, backgroundColor: palette.surface },
  rowBody: { flex: 1, minHeight: layout.minimumTouchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { flex: 1, minWidth: 0 },
  name: { ...typography.label, color: palette.textPrimary },
  apply: { paddingHorizontal: spacing.md },
  appliedBadge: {
    minHeight: layout.minimumTouchTarget,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surfaceSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  appliedBadgeText: { ...typography.label, color: palette.textSecondary },
});
