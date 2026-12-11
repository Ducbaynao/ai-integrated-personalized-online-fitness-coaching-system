import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { createCommandKey } from '@/services/coachingApi';
import { monthlyPlannerApi, type PlannerTemplate } from '@/services/monthlyPlannerApi';
import { plannerLibraryApi } from '@/services/plannerLibraryApi';
import { PlannerDaySummary } from './PlannerDaySummary';
import { ApiError } from '@/types/auth';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { spacing, layout, iconSize } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { normalizeTemplateDay, type PlannerDayDraft } from '../plannerDraft';
import {
  formatTemplateApplyScope,
  hasPlannerContent,
  plannerTemplateDaysError,
  resolveDatedApplyScopePreview,
  resolveTemplateSelectionState,
} from '../monthlyPlanner';
import { monthlyPlannerErrorMessage } from '../monthlyPlannerErrors';
import { getTodayInTimezone, resolveDiaryTimezone } from '../dailyDiaryCalendar';
import {
  enumerateIsoRange,
  formatDisplayDateVi,
  inclusiveEndFromExclusive,
} from '../../chatbot/planRangeDateUtils';
import { useActivePlannerSelection } from '../monthlyPlannerQueries';
import { useDiaryScope } from '../useDiaryScope';
import { DatedRangeCalendar, type DatedRangeDragBindings } from './DatedRangeCalendar';
import { GymStarSheet } from './GymStarSheet';
import { TemplateDayDeleteConfirmation } from './TemplateDayDeleteConfirmation';
import { PlannerDayEditor, PlannerField } from './PlannerDayEditor';
import { ScheduleDayCell, type ScheduleDayDragAppearance, scheduleCalendarStyles } from './ReadOnlyScheduleCalendar';
import {
  getDatedDropStatus,
  getTemplateDropStatus,
  type MeasurableNode,
  moveDatedDayPlan,
  moveTemplateDayPlan,
  swapDatedDayPlans,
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
  onApplied: (month: string, affectedMonths?: string[]) => void;
}) {
  const { user, activeCapability } = useAuth();
  const client = useQueryClient();
  const binding = getAuthSessionBinding();
  const live = useDiaryScope(`${user?.id}:${activeCapability}:library`);
  const key = ['monthly-planner-templates', user?.id, binding.authEpoch, binding.capabilityEpoch, 'unified'];
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => plannerLibraryApi.list(binding, activeCapability === 'STUDENT', signal), gcTime: 0 });
  const timezone = resolveDiaryTimezone(user?.timezone);
  const currentMonth = getTodayInTimezone(timezone).slice(0, 7);
  const activeSelectionQuery = useActivePlannerSelection(user?.id ?? '', activeCapability === 'STUDENT');
  const owner = `${user?.id}:${activeCapability}:${binding.authEpoch}:${binding.capabilityEpoch}`;
  const [detailOwner, setDetailOwner] = useState(owner);
  const [storedDetail, setDetail] = useState<PlannerTemplate | null>(null);
  const detail = detailOwner === owner ? storedDetail : null;
  const [editing, setEditing] = useState(false);
  const [loadingOwner, setLoadingOwner] = useState<string | null>(null);
  const loadingDetail = loadingOwner === owner;
  const detailRequest = useRef(0);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [applyConfirm, setApplyConfirm] = useState<PlannerTemplate | null>(null);
  const [swapRequest, setSwapRequest] = useState<{
    templateId: string;
    sourceKey: string;
    targetKey: string;
    sourceLabel: string;
    targetLabel: string;
    sourcePlan: PlannerDayDraft;
    targetPlan: PlannerDayDraft;
  } | null>(null);
  const [deleteRequest, setDeleteRequest] = useState<{
    templateId: string;
    key: string;
    dayNumber: number;
    dayLabel?: string;
    plan: PlannerDayDraft;
  } | null>(null);
  const detailRef = useRef<PlannerTemplate | null>(null);
  useEffect(() => {
    detailRef.current = detail;
  }, [detail]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = detail?.templateKind === 'DATED_RANGE'
    ? null
    : selectedKey !== null && /^\d+$/.test(selectedKey)
      ? Number(selectedKey)
      : null;
  const [dayDraft, setDayDraft] = useState<PlannerDayDraft | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const pendingRef = useRef<Operation | null>(null);
  const [pending, setPending] = useState<Operation | null>(null);
  const setOperation = (operation: Operation | null) => { pendingRef.current = operation; setPending(operation); };

  const hasUnsavedChanges = useMemo(() => {
    if (!detail || !savedSnapshot) return false;
    return JSON.stringify({ name: detail.name, days: detail.days }) !== savedSnapshot;
  }, [detail, savedSnapshot]);

  const getApplyBlockedReason = useCallback((template: PlannerTemplate, fromDetail = false): string | null => {
    if (template.librarySource === 'NUTRITION') return 'Giáo án này được lưu tham khảo; chưa hỗ trợ áp dụng bữa ăn lên lịch.';
    if (activeCapability !== 'STUDENT') {
      return 'Chỉ tài khoản đang ở vai trò Học viên mới có thể áp dụng giáo án lên lịch.';
    }
    if (activeSelectionQuery.isPending) {
      return 'Đang tải trạng thái giáo án đang sử dụng…';
    }
    if (activeSelectionQuery.isError) {
      return 'Chưa tải được trạng thái lịch hiện tại. Hãy tải lại trước khi áp dụng.';
    }
    if (fromDetail && template.version <= 0) {
      return 'Hãy lưu giáo án vào kho trước khi áp dụng.';
    }
    if (fromDetail && hasUnsavedChanges) {
      return 'Giáo án có thay đổi chưa lưu — hãy bấm Lưu giáo án trước khi áp dụng.';
    }
    if (template.templateKind === 'DATED_RANGE' && template.startDate && template.endExclusive) {
      const templateTz = resolveDiaryTimezone(template.timezone ?? timezone);
      const todayInTemplateTz = getTodayInTimezone(templateTz);
      const scopePreview = resolveDatedApplyScopePreview(template, currentMonth, todayInTemplateTz);
      if (!scopePreview.canApply && scopePreview.blockedReason) {
        return scopePreview.blockedReason;
      }
    }
    return null;
  }, [activeCapability, activeSelectionQuery.isPending, activeSelectionQuery.isError, currentMonth, hasUnsavedChanges, timezone]);

  const requestApply = useCallback((template: PlannerTemplate, fromDetail = false) => {
    if (lock.current || pendingRef.current || !live()) return;
    const reason = getApplyBlockedReason(template, fromDetail);
    if (reason) {
      setMessage(reason);
      return;
    }
    setMessage(null);
    setApplyConfirm(template);
  }, [getApplyBlockedReason, live]);

  const run = async (action: 'save' | 'apply', template: PlannerTemplate) => {
    if (lock.current || !live()) return;
    if (template.librarySource === 'NUTRITION') {
      setMessage('Giáo án đã được lưu. Chưa hỗ trợ chỉnh sửa hoặc áp dụng bản tham khảo này.');
      return;
    }
    if (!pendingRef.current && action === 'save') {
      const error = plannerTemplateDaysError(template.days);
      if (!template.name.trim() || error) { setMessage(error ?? 'Nhập tên giáo án.'); return; }
    }
    lock.current = true; setBusy(true); setMessage(null);
    try {
      if (!pendingRef.current) {
        if (action === 'apply') {
          const effectiveTimezone = template.templateKind === 'DATED_RANGE' && template.timezone ? template.timezone : timezone;
          const todayInTemplateTz = getTodayInTimezone(resolveDiaryTimezone(effectiveTimezone));
          const scopePreview = resolveDatedApplyScopePreview(template, currentMonth, todayInTemplateTz);
          const affectedMonths = scopePreview.affectedMonths;
          const fetchedMonths = await Promise.all(affectedMonths.map(m => monthlyPlannerApi.month(m)));
          if (!live()) return;
          const expectedMonthVersions = Object.fromEntries(fetchedMonths.map(m => [m.month, m.version]));
          const primaryMonth = fetchedMonths[0]?.month ?? currentMonth;
          const primaryExpectedVersion = expectedMonthVersions[primaryMonth] ?? 0;
          const expectedSelectionVersion = activeSelectionQuery.data?.active ? activeSelectionQuery.data.selectionVersion : 0;
          setOperation({
            kind: 'apply',
            id: template.id,
            body: {
              expectedVersion: primaryExpectedVersion,
              templateVersion: template.version,
              month: primaryMonth,
              timezone: effectiveTimezone,
              commandKey: createCommandKey(),
              expectedSelectionVersion,
              expectedMonthVersions,
              ...(template.templateKind === 'DATED_RANGE' ? { scopeMode: scopePreview.scopeMode } : {}),
            },
          });
        } else {
          const saveBody: Parameters<typeof monthlyPlannerApi.saveTemplate>[1] =
            template.templateKind === 'DATED_RANGE'
              ? {
                  name: template.name.trim(),
                  days: template.days,
                  expectedVersion: template.version,
                  commandKey: createCommandKey(),
                  schemaVersion: template.schemaVersion ?? 2,
                  templateKind: 'DATED_RANGE',
                  startDate: template.startDate,
                  endExclusive: template.endExclusive,
                  timezone: template.timezone ?? timezone,
                  sourceMetadata: template.sourceMetadata ?? null,
                }
              : {
                  name: template.name.trim(),
                  days: template.days,
                  expectedVersion: template.version,
                  commandKey: createCommandKey(),
                };
          setOperation({ kind: 'save', id: template.id, body: saveBody });
        }
      }
      if (!live()) return;
      const operation = pendingRef.current!;
      if (operation.kind === 'apply') {
        const applied = await monthlyPlannerApi.apply(operation.id, operation.body);
        if (!live()) return;
        setOperation(null);
        setApplyConfirm(null);
        setDetail(null);
        setSavedSnapshot(null);
        if (applied.activeSelection) {
          client.setQueryData(
            ['monthly-planner-active-selection', user?.id ?? '', binding.authEpoch, binding.capabilityEpoch],
            applied.activeSelection,
          );
        }
        const updatedMonths = applied.appliedMonths?.length ? applied.appliedMonths : [applied];
        for (const item of updatedMonths) {
          client.setQueryData(
            ['monthly-planner-month', user?.id ?? '', binding.authEpoch, binding.capabilityEpoch, item.month],
            item,
          );
        }
        await client.invalidateQueries({ queryKey: ['monthly-planner-active-selection'] });
        await client.invalidateQueries({ queryKey: ['monthly-planner-month'] });
        await client.invalidateQueries({ queryKey: ['daily-diary'] });
        await client.invalidateQueries({ queryKey: ['workout-schedule'] });
        if (live()) onApplied(applied.month, updatedMonths.map(item => item.month));
      } else {
        const saved = await monthlyPlannerApi.saveTemplate(operation.id, operation.body);
        if (!live()) return;
        setOperation(null);
        setSelectedKey(null);
        setDayDraft(null);
        setDetail(null);
        setSavedSnapshot(null);
        setMessage('Đã lưu giáo án.');
        client.setQueryData<PlannerTemplate[]>(key, previous => {
          const rest = (previous ?? []).filter(item => item.id !== saved.id);
          return [saved, ...rest];
        });
        await client.invalidateQueries({ queryKey: key });
        await client.invalidateQueries({ queryKey: ['monthly-planner-active-selection'] });
      }
    } catch (error) {
      if (!live()) return;
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        setOperation(null);
        setApplyConfirm(null);
        if (error.status === 409) {
          const serverReason = error.errorResponse?.message?.trim();
          setMessage(serverReason || 'Lịch hoặc giáo án đã thay đổi. Đóng kho rồi mở lại để tải dữ liệu mới.');
          void client.invalidateQueries({ queryKey: ['monthly-planner-active-selection'] });
          void client.invalidateQueries({ queryKey: ['monthly-planner-month'] });
          void client.invalidateQueries({ queryKey: key });
        } else {
          setMessage(monthlyPlannerErrorMessage(error));
        }
      } else {
        setApplyConfirm(null);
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
    detailRequest.current++;
    setLoadingOwner(null);
    setDetailOwner(owner);
    setEditing(true);
    const empty: PlannerTemplate = { id: createCommandKey(), name: '', version: 0, days: {} };
    setDetail(empty);
    setSavedSnapshot(JSON.stringify({ name: empty.name, days: empty.days }));
    setSelectedKey(null);
    setDayDraft(null);
    setMessage(null);
  };

  const openTemplate = async (template: PlannerTemplate) => {
    const requestId = ++detailRequest.current;
    setLoadingOwner(owner);
    setMessage(null);
    try {
      const loaded = template.librarySource === 'NUTRITION' ? await plannerLibraryApi.detail(template, binding) : template;
      if (!live() || requestId !== detailRequest.current) return;
      const cloned = JSON.parse(JSON.stringify(loaded)) as PlannerTemplate;
      setDetailOwner(owner);
      setDetail(cloned);
      setEditing(false);
      setSavedSnapshot(JSON.stringify({ name: cloned.name, days: cloned.days }));
      setSelectedKey(null);
      setDayDraft(null);
      setMessage(null);
    } catch {
      if (live() && requestId === detailRequest.current) setMessage('Chưa tải được giáo án. Vui lòng thử lại.');
    } finally {
      if (live() && requestId === detailRequest.current) setLoadingOwner(null);
    }
  };

  const openDayKey = (dayKey: string) => {
    if (!detail || frozen) return;
    if (detail.templateKind === 'DATED_RANGE' && detail.startDate && detail.endExclusive) {
      if (dayKey < detail.startDate || dayKey >= detail.endExclusive) return;
    }
    const existing = detail.days[dayKey];
    setSelectedKey(dayKey);
    setDayDraft(normalizeTemplateDay(existing ? JSON.parse(JSON.stringify(existing)) : undefined, createCommandKey));
    setMessage(null);
  };

  const openDay = (day: number) => {
    openDayKey(String(day));
  };

  const backToList = useCallback(() => {
    if (lock.current) return;
    detailRequest.current++;
    setLoadingOwner(null);
    setEditing(false);
    pendingRef.current = null;
    setPending(null);
    setDetail(null);
    setSavedSnapshot(null);
    setSwapRequest(null);
    setSelectedKey(null);
    setDeleteRequest(null);
    setDayDraft(null);
    setMessage(null);
  }, []);

  const closeDayEditor = useCallback(() => {
    setSelectedKey(null);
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
    if (selectedKey === null) return;
    setDetail(previous => {
      if (!previous) return previous;
      const nextDays = { ...previous.days };
      const existing = nextDays[selectedKey];
      const hadItems = Boolean(
        existing && (existing.exercises.length > 0 || existing.meals.some(m => m.food.trim() || m.time || m.kcal))
      );
      const clearedAllItems = nextDraft.exercises.length === 0 && nextDraft.meals.length === 0 && hadItems;
      if (!clearedAllItems && hasPlannerContent(nextDraft)) {
        nextDays[selectedKey] = nextDraft;
      } else {
        delete nextDays[selectedKey];
      }
      return { ...previous, days: nextDays };
    });
  }, [selectedKey]);

  const moveTemplateDay = useCallback((sourceDay: number, targetDay: number): boolean => {
    const current = detailRef.current;
    if (!current || !live() || lock.current || pendingRef.current) return false;
    if (getTemplateDropStatus(current.days, sourceDay, targetDay) === 'swap') {
      setSwapRequest({
        templateId: current.id,
        sourceKey: String(sourceDay),
        targetKey: String(targetDay),
        sourceLabel: `ngày ${sourceDay}`,
        targetLabel: `ngày ${targetDay}`,
        sourcePlan: current.days[sourceDay],
        targetPlan: current.days[targetDay],
      });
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

  const moveTemplateDayByKey = useCallback((sourceKey: string, targetKey: string): boolean => {
    const current = detailRef.current;
    if (!current || !current.startDate || !current.endExclusive || !live() || lock.current || pendingRef.current) {
      return false;
    }
    const status = getDatedDropStatus(current.days, sourceKey, targetKey, current.startDate, current.endExclusive);
    if (status === 'swap') {
      setSwapRequest({
        templateId: current.id,
        sourceKey,
        targetKey,
        sourceLabel: `ngày ${formatDisplayDateVi(sourceKey)}`,
        targetLabel: `ngày ${formatDisplayDateVi(targetKey)}`,
        sourcePlan: current.days[sourceKey],
        targetPlan: current.days[targetKey],
      });
      return false;
    }
    const nextDays = moveDatedDayPlan(current.days, sourceKey, targetKey, current.startDate, current.endExclusive);
    if (!nextDays) return false;
    setDetail(previous => {
      if (!previous || !previous.startDate || !previous.endExclusive) return previous;
      const updated = moveDatedDayPlan(previous.days, sourceKey, targetKey, previous.startDate, previous.endExclusive);
      return updated ? { ...previous, days: updated } : previous;
    });
    return true;
  }, [live]);

  const confirmSwap = () => {
    if (!swapRequest || !live() || lock.current || pendingRef.current) return;
    const request = swapRequest;
    setDetail(previous => {
      if (
        !previous ||
        previous.id !== request.templateId ||
        previous.days[request.sourceKey] !== request.sourcePlan ||
        previous.days[request.targetKey] !== request.targetPlan
      ) {
        return previous;
      }
      const days =
        previous.templateKind === 'DATED_RANGE' && previous.startDate && previous.endExclusive
          ? swapDatedDayPlans(previous.days, request.sourceKey, request.targetKey, previous.startDate, previous.endExclusive)
          : swapTemplateDayPlans(previous.days, Number(request.sourceKey), Number(request.targetKey));
      return days ? { ...previous, days } : previous;
    });
    setSwapRequest(null);
  };
  const deleteDraggedDay = useCallback((day: number) => {
    const current = detailRef.current;
    if (!current || !current.days[day] || !live() || lock.current || pendingRef.current) return;
    setDeleteRequest({
      templateId: current.id,
      key: String(day),
      dayNumber: day,
      plan: current.days[day],
    });
  }, [live]);

  const deleteDraggedDayByKey = useCallback((keyStr: string) => {
    const current = detailRef.current;
    if (!current || !current.days[keyStr] || !live() || lock.current || pendingRef.current) return;
    setDeleteRequest({
      templateId: current.id,
      key: keyStr,
      dayNumber: Number(keyStr.slice(-2)) || 1,
      dayLabel: `ngày ${formatDisplayDateVi(keyStr)}`,
      plan: current.days[keyStr],
    });
  }, [live]);

  const confirmDeleteDraggedDay = () => {
    if (!deleteRequest) return;
    if (!live() || lock.current || pendingRef.current) return;
    setDetail(previous => {
      if (!previous || previous.id !== deleteRequest.templateId || previous.days[deleteRequest.key] !== deleteRequest.plan) {
        return previous;
      }
      const days = { ...previous.days };
      delete days[deleteRequest.key];
      return { ...previous, days };
    });
    setDeleteRequest(null);
  };

  const isDatedDetail = detail?.templateKind === 'DATED_RANGE';
  const editorProps: React.ComponentProps<typeof PlannerDayEditor> | null =
    editing && detail && selectedKey !== null && dayDraft !== null
      ? {
          template: true,
          date: isDatedDetail ? selectedKey : `2000-04-${selectedKey.padStart(2, '0')}`,
          dayTitleLabel: isDatedDetail ? `Ngày ${formatDisplayDateVi(selectedKey)}` : undefined,
          deleteDayLabel: isDatedDetail ? `ngày ${formatDisplayDateVi(selectedKey)}` : undefined,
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
    timezone,
    currentMonth,
    query,
    activeSelectionQuery,
    detail,
    editing,
    setEditing,
    loadingDetail,
    dayDraft,
    setDetail,
    selected,
    selectedKey,
    openDay,
    openDayKey,
    moveTemplateDay,
    moveTemplateDayByKey,
    deleteDraggedDay,
    deleteDraggedDayByKey,
    deleteRequest,
    confirmDeleteDraggedDay,
    cancelDeleteDraggedDay: () => setDeleteRequest(null),
    swapRequest,
    confirmSwap,
    cancelSwap: () => setSwapRequest(null),
    applyConfirm,
    requestApply,
    confirmApply: () => {
      if (applyConfirm) void run('apply', applyConfirm);
    },
    cancelApply: () => {
      if (!busy) setApplyConfirm(null);
    },
    getApplyBlockedReason,
    hasUnsavedChanges,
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
    timezone,
    currentMonth,
    query,
    activeSelectionQuery,
    detail,
    editing,
    setEditing,
    loadingDetail,
    dayDraft,
    setDetail,
    selected,
    selectedKey,
    openDay,
    openDayKey,
    moveTemplateDay,
    moveTemplateDayByKey,
    deleteDraggedDay,
    deleteDraggedDayByKey,
    deleteRequest,
    confirmDeleteDraggedDay,
    cancelDeleteDraggedDay,
    swapRequest,
    confirmSwap,
    cancelSwap,
    applyConfirm,
    requestApply,
    confirmApply,
    cancelApply,
    getApplyBlockedReason,
    hasUnsavedChanges,
    message,
    busy,
    pending,
    frozen,
    run,
    createTemplate,
    openTemplate,
    backToList,
    closeDayEditor,
    retryPending,
  } = controller;

  type ViewRef = React.ComponentRef<typeof View>;
  const rootRef = useRef<ViewRef>(null);
  const gridRef = useRef<ViewRef>(null);
  const trashRef = useRef<ViewRef>(null);
  const prevMonthRef = useRef<ViewRef | null>(null);
  const nextMonthRef = useRef<ViewRef | null>(null);
  const cellRefs = useRef<Partial<Record<number, ViewRef | null>>>({});
  const datedCellRefs = useRef<Record<string, ViewRef | null>>({});
  const visibleDatedKeysRef = useRef<string[]>([]);
  const stepMonthFnRef = useRef<((delta: -1 | 1) => boolean) | null>(null);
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
      getCellKeys: () => visibleDatedKeysRef.current,
      getCellNodeByKey: key => (datedCellRefs.current[key] as MeasurableNode | null) ?? null,
      onMoveDayKey: moveTemplateDayByKey,
      onDeleteDayKey: deleteDraggedDayByKey,
      getPrevMonthNode: () => prevMonthRef.current as MeasurableNode | null,
      getNextMonthNode: () => nextMonthRef.current as MeasurableNode | null,
      onStepMonth: delta => stepMonthFnRef.current?.(delta) ?? false,
      isFrozen: () => frozen || Boolean(swapRequest) || Boolean(deleteRequest),
    });
  }, [
    dragController,
    frozen,
    ghostPos,
    moveTemplateDay,
    moveTemplateDayByKey,
    deleteDraggedDay,
    deleteDraggedDayByKey,
    swapRequest,
    deleteRequest,
    onDraggingChange,
    windowHeight,
  ]);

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

  const isDetailDatedRange = detail?.templateKind === 'DATED_RANGE';
  const datedStart = detail?.startDate ?? null;
  const datedEnd = detail?.endExclusive ?? null;
  const datedRangeDates = useMemo(() => {
    if (!isDetailDatedRange || !datedStart || !datedEnd) return [];
    return enumerateIsoRange(datedStart, datedEnd);
  }, [isDetailDatedRange, datedStart, datedEnd]);
  const datedPlannedByDate = useMemo(() => {
    const out: Record<string, boolean> = {};
    for (const dk of datedRangeDates) {
      const dayPlan = detail?.days[dk];
      out[dk] = Boolean(dayPlan && hasPlannerContent(dayPlan));
    }
    return out;
  }, [datedRangeDates, detail]);

  const datedGestureForDay = useCallback(
    (iso: string, planned: boolean) => {
      const dayNum = Number(iso.slice(-2)) || 1;
      return dragController.buildGestureByKey(iso, dayNum, Boolean(detail) && planned && !frozen);
    },
    [detail, dragController, frozen],
  );

  const handleVisibleDatesChange = useCallback((datesInMonth: string[]) => {
    visibleDatedKeysRef.current = datesInMonth;
  }, []);

  const handleVisibleMonthStep = useCallback((stepFn: (delta: -1 | 1) => boolean) => {
    stepMonthFnRef.current = stepFn;
  }, []);

  const datedDragBindings: DatedRangeDragBindings | undefined =
    isDetailDatedRange && datedStart && datedEnd
      ? {
          active: Boolean(dragState),
          sourceKey: dragState?.sourceKey ?? null,
          targetKey: dragState?.targetKey ?? null,
          getDropStatus: (iso) =>
            dragState?.sourceKey
              ? getDatedDropStatus(detail?.days ?? {}, dragState.sourceKey, iso, datedStart, datedEnd)
              : 'none',
          gestureForDay: datedGestureForDay,
          cellRef: (iso, node) => {
            datedCellRefs.current[iso] = node;
          },
          onCellLayout: (iso, event) => {
            dragController.setCellLayoutByKey(iso, event.nativeEvent.layout);
          },
          gridRef,
          prevRef: node => {
            prevMonthRef.current = node;
          },
          nextRef: node => {
            nextMonthRef.current = node;
          },
          elevated: Boolean(dragState),
          onVisibleDatesChange: handleVisibleDatesChange,
          onVisibleMonthStep: handleVisibleMonthStep,
        }
      : undefined;

  const dayGestures = useMemo(() => {
    const map: Record<number, ReturnType<TemplateDragController['buildGesture']>> = {};
    for (let day = 1; day <= 30; day += 1) {
      const dayPlan = detail?.days[String(day)];
      const planned = Boolean(dayPlan && hasPlannerContent(dayPlan));
      map[day] = dragController.buildGesture(day, Boolean(detail) && planned && !frozen);
    }
    return map;
  }, [detail, dragController, frozen]);

  const selectionReady = activeCapability === 'STUDENT' && !activeSelectionQuery.isPending && !activeSelectionQuery.isError && Boolean(activeSelectionQuery.data);
  const detailSelectionMatch =
    detail && detail.librarySource !== 'NUTRITION' && selectionReady ? resolveTemplateSelectionState(detail, activeSelectionQuery.data) : { isSelected: false, inSync: false, statusNote: null };
  const detailApplyReason = detail ? getApplyBlockedReason(detail, true) : null;

  return (
    <View ref={rootRef} collapsable={false} style={styles.root} testID="planner-library">
      {message ? <Text accessibilityRole="alert" style={styles.note}>{message}</Text> : null}
      {loadingDetail ? <ActivityIndicator accessibilityLabel="Đang tải giáo án" /> : null}
      {pending && !busy ? <AppButton label="Thử lại" onPress={retryPending} /> : null}
      {detail ? <>
        <View pointerEvents={frozen ? 'none' : 'auto'} style={styles.detailForm}>
          {editing ? <PlannerField
            label="Tên giáo án"
            labelStyle={styles.templateNameLabel}
            value={detail.name}
            editable={!frozen}
            onChange={name => { if (!frozen) setDetail({ ...detail, name }); }}
          /> : <Text accessibilityRole="header" style={styles.detailHeading}>{detail.name}</Text>}
          {detail.nutritionReference?.validationStatus === 'UNVERIFIED' ? <Text style={styles.note}>UNVERIFIED · Chưa xác minh đầy đủ. Kiểm tra dị ứng và nguồn thực phẩm trước khi sử dụng.</Text> : null}
          {detail.nutritionReference ? [...detail.nutritionReference.unverifiedChecks, ...detail.nutritionReference.findings].map((finding, index) => <Text key={index} style={styles.note}>{String(finding.message ?? finding.reasonCode ?? '')}</Text>) : null}
          {detail.timezone ? <Text style={styles.note}>{detail.timezone}</Text> : null}
          {isDetailDatedRange && detail.startDate && detail.endExclusive ? (
            <Text testID="planner-dated-range-period" style={styles.note}>
              {`Khoảng ngày: ${formatDisplayDateVi(detail.startDate)} → ${formatDisplayDateVi(inclusiveEndFromExclusive(detail.endExclusive) ?? detail.endExclusive)} (${datedRangeDates.length} ngày)`}
            </Text>
          ) : null}
          <Text style={styles.planHeading}>Kế hoạch</Text>
          {dragState ? <View testID="template-drag-shade" pointerEvents="none" style={styles.dragShade} /> : null}
          {isDetailDatedRange && datedStart && datedEnd ? (
            <DatedRangeCalendar
              startDate={datedStart}
              endExclusive={datedEnd}
              plannedByDate={datedPlannedByDate}
              selectedDate={selectedKey}
              drag={editing ? datedDragBindings : undefined}
              readOnly={!editing}
              onBeforeSelectDate={() => !dragController.shouldSuppressTap()}
              onSelectDate={openDayKey}
              testIdPrefix="planner-dated"
            />
          ) : (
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
                      accessibilityLabel={`Ngày ${day} của giáo án${planned ? (editing ? ', có kế hoạch, giữ để di chuyển hoặc chạm để sửa' : ', có kế hoạch, chạm để xem') : ', chưa có kế hoạch'}`}
                      planned={planned}
                      isSelected={selected === day}
                      dragAppearance={dragAppearance}
                      gesture={editing && planned && !frozen ? dayGestures[day] : undefined}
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
          )}
        </View>
        {!editing && selectedKey && dayDraft ? <View testID="planner-library-day-view"><Text style={styles.planHeading}>{isDetailDatedRange ? formatDisplayDateVi(selectedKey) : `Ngày ${selectedKey}`}</Text><PlannerDaySummary day={dayDraft} /></View> : null}
        {!editing && detail.librarySource !== 'NUTRITION' ? <AppButton testID="planner-library-edit" label="Chỉnh sửa giáo án" variant="secondary" onPress={() => { closeDayEditor(); setEditing(true); }} /> : null}
        {hasUnsavedChanges ? (
          <Text testID="planner-unsaved-notice" style={styles.unsavedNote}>
            Có thay đổi chưa lưu — bấm Lưu giáo án để lưu vào kho.
          </Text>
        ) : null}
        {dragState ? <View ref={trashRef} collapsable={false} testID="template-drag-trash" onLayout={dragController.measureTrash}
          accessibilityLabel="Thả vào đây để xóa kế hoạch ngày đang kéo" accessibilityState={{ selected: dragState.overTrash }}
          style={[styles.trashTarget, { top: trashTop }, dragState.overTrash && styles.trashTargetActive]}>
          <AppIcon name="trash" color={dragState.overTrash ? palette.surface : palette.dangerText} size={iconSize.medium} />
          <Text style={[styles.trashLabel, dragState.overTrash && styles.trashLabelActive]}>{dragState.overTrash ? 'Thả tay để xác nhận xóa' : 'Kéo vào đây để xóa ngày'}</Text>
        </View> : null}
        {editing ? <AppButton label="Lưu giáo án" loading={busy && pending?.kind === 'save'} disabled={frozen || Boolean(dragState)} onPress={() => void run('save', detail)} /> : null}
        {detailSelectionMatch.isSelected && detailSelectionMatch.inSync && !hasUnsavedChanges ? (
          <View
            testID={`template-detail-applied-${detail.id}`}
            accessibilityRole="text"
            accessibilityLabel={`${detail.name}: Đang sử dụng`}
            style={styles.appliedBadge}
          >
            <AppIcon name="check" size={iconSize.small} color={palette.primary} />
            <Text style={styles.appliedBadgeText}>Đang sử dụng</Text>
          </View>
        ) : (
          <>
            {detailSelectionMatch.statusNote ? (
              <Text testID={`template-detail-sync-note-${detail.id}`} style={styles.syncNote}>
                {detailSelectionMatch.statusNote}
              </Text>
            ) : null}
            <AppButton
              testID={`template-detail-apply-${detail.id}`}
              label={busy && pending?.kind === 'apply' && pending?.id === detail.id ? 'Đang áp dụng…' : 'Áp dụng'}
              variant="secondary"
              disabled={frozen || Boolean(dragState) || Boolean(detailApplyReason)}
              loading={busy && pending?.kind === 'apply' && pending?.id === detail.id}
              onPress={() => requestApply(detail, true)}
            />
            {detailApplyReason ? (
              <Text testID={`template-detail-apply-reason-${detail.id}`} style={styles.disabledReason}>
                {detailApplyReason}
              </Text>
            ) : null}
          </>
        )}
        {showBackToList ? <AppButton label="Quay lại kho" variant="secondary" disabled={frozen || Boolean(dragState)} onPress={backToList} /> : null}
      </> : <>
        <AppButton label="Tạo giáo án" icon="knowledge" variant="secondary" disabled={frozen} onPress={createTemplate} />
        {activeCapability === 'STUDENT' && activeSelectionQuery.isError ? (
          <View testID="planner-active-selection-error" style={styles.selectionErrorBanner}>
            <Text accessibilityRole="alert" style={styles.note}>
              Chưa kiểm tra được giáo án đang sử dụng trên lịch.
            </Text>
            <AppButton label="Tải lại trạng thái" variant="secondary" onPress={() => void activeSelectionQuery.refetch()} />
          </View>
        ) : null}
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
          const isDatedRange = template.templateKind === 'DATED_RANGE';
          const selectionMatch = template.librarySource !== 'NUTRITION' && selectionReady
            ? resolveTemplateSelectionState(template, activeSelectionQuery.data)
            : { isSelected: false, inSync: false, statusNote: null };
          const isAppliedInSync = selectionMatch.isSelected && selectionMatch.inSync;
          const isApplyingThis = busy && pending?.kind === 'apply' && pending?.id === template.id;
          const disabledReason = getApplyBlockedReason(template, false);
          const applyBlocked = frozen || Boolean(disabledReason);
          return (
            <View key={`${template.librarySource ?? 'PLANNER'}:${template.id}`} testID={`template-row-${template.id}`} style={styles.rowCard}>
              <View style={styles.rowTop}>
                <Pressable
                  testID={`template-open-${template.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Xem giáo án ${template.name}`}
                  disabled={frozen}
                  onPress={() => { void openTemplate(template); }}
                  style={styles.rowBody}
                >
                  <AppIcon name="calendar" color={palette.primary} />
                  <View style={styles.text}>
                    <Text style={styles.name}>{template.name}</Text>
                    {isDatedRange && template.startDate && template.endExclusive ? (
                      <Text style={styles.note}>
                        {`Khoảng ngày: ${formatDisplayDateVi(template.startDate)} → ${formatDisplayDateVi(inclusiveEndFromExclusive(template.endExclusive) ?? template.endExclusive)}`}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
                {isAppliedInSync ? (
                  <View
                    testID={`template-applied-${template.id}`}
                    accessibilityRole="text"
                    accessibilityLabel={`${template.name}: Đang sử dụng`}
                    style={styles.appliedBadge}
                  >
                    <AppIcon name="check" size={iconSize.small} color={palette.primary} />
                    <Text style={styles.appliedBadgeText}>Đang sử dụng</Text>
                  </View>
                ) : (
                  <AppButton
                    testID={`template-apply-${template.id}`}
                    label={isApplyingThis ? 'Đang áp dụng…' : 'Áp dụng'}
                    disabled={applyBlocked}
                    loading={isApplyingThis}
                    onPress={() => requestApply(template, false)}
                    style={styles.apply}
                  />
                )}
              </View>
              {selectionMatch.isSelected && !selectionMatch.inSync ? (
                <View testID={`template-applied-out-of-sync-${template.id}`} style={styles.outOfSyncRow}>
                  <Text style={styles.outOfSyncBadge}>Đang sử dụng · Chưa đồng bộ</Text>
                  {selectionMatch.statusNote ? (
                    <Text testID={`template-sync-note-${template.id}`} style={styles.syncNote}>
                      {selectionMatch.statusNote}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {!isAppliedInSync && disabledReason ? (
                <Text testID={`template-apply-reason-${template.id}`} style={styles.disabledReason}>
                  {disabledReason}
                </Text>
              ) : null}
            </View>
          );
        }) : null}
      </>}
      {applyConfirm ? (() => {
        const confirmTz = resolveDiaryTimezone(applyConfirm.templateKind === 'DATED_RANGE' && applyConfirm.timezone ? applyConfirm.timezone : timezone);
        const confirmToday = getTodayInTimezone(confirmTz);
        const confirmScope = resolveDatedApplyScopePreview(applyConfirm, currentMonth, confirmToday);
        return (
          <GymStarSheet title="Xác nhận áp dụng giáo án" onClose={cancelApply}>
            <View testID="planner-apply-confirm-sheet" style={styles.confirmContent}>
              <Text style={styles.name}>{applyConfirm.name}</Text>
              {confirmScope.hasPastDays ? (
                <Text testID="planner-apply-confirm-mode" style={styles.syncNote}>
                  Áp dụng từ hôm nay đến hết giáo án
                </Text>
              ) : null}
              <Text testID="planner-apply-confirm-scope" style={styles.note}>
                {`Phạm vi áp dụng: ${formatTemplateApplyScope(applyConfirm, currentMonth, confirmToday)}`}
              </Text>
              {confirmScope.hasPastDays && confirmScope.preservedPastStartDate && confirmScope.preservedPastEndDate ? (
                <Text testID="planner-apply-confirm-preserved-past" style={styles.note}>
                  {`Các ngày đã qua (${formatDisplayDateVi(confirmScope.preservedPastStartDate)} → ${formatDisplayDateVi(confirmScope.preservedPastEndDate)}) và lịch sử đã thực hiện được giữ nguyên.`}
                </Text>
              ) : null}
              {activeSelectionQuery.data?.active && activeSelectionQuery.data.templateId !== applyConfirm.id ? (
                <Text testID="planner-apply-confirm-replace" style={styles.syncNote}>
                  {`Thay thế giáo án đang sử dụng: ${activeSelectionQuery.data.templateName ?? 'Giáo án hiện tại'}.`}
                </Text>
              ) : null}
              <Text style={styles.note}>
                Lịch trong phạm vi trên sẽ khớp đúng bản giáo án này (bao gồm ngày nghỉ). Ngày ngoài phạm vi và nhật ký thực tế, số đo, InBody, Food Log được giữ nguyên.
              </Text>
              <View style={styles.swapActions}>
                <AppButton label="Hủy" variant="secondary" disabled={busy} onPress={cancelApply} />
                <AppButton
                  testID="planner-confirm-apply-btn"
                  label={busy ? 'Đang áp dụng…' : confirmScope.hasPastDays ? 'Áp dụng từ hôm nay' : 'Xác nhận áp dụng'}
                  loading={busy}
                  disabled={busy}
                  onPress={confirmApply}
                />
              </View>
            </View>
          </GymStarSheet>
        );
      })() : null}
      {swapRequest ? <GymStarSheet title="Đổi lịch giữa hai ngày" onClose={cancelSwap}>
        <Text style={styles.note}>Bạn có muốn đổi toàn bộ lịch giữa {swapRequest.sourceLabel} và {swapRequest.targetLabel} không?</Text>
        <View style={styles.swapActions}><AppButton label="Giữ lại" variant="secondary" onPress={cancelSwap} /><AppButton label="Đổi lịch" onPress={confirmSwap} /></View>
      </GymStarSheet> : null}
      {deleteRequest ? <Modal visible transparent animationType="fade" onRequestClose={cancelDeleteDraggedDay}>
        <TemplateDayDeleteConfirmation
          day={deleteRequest.dayNumber}
          dayLabel={deleteRequest.dayLabel}
          onCancel={cancelDeleteDraggedDay}
          onConfirm={confirmDeleteDraggedDay}
        />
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
  date?: string; days?: Record<string, PlannerDayDraft>; onClose: () => void; onApplied: (month: string, affectedMonths?: string[]) => void;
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
  unsavedNote: { ...typography.caption, color: palette.primary, fontFamily: fontFamily.medium, fontWeight: '500' },
  note: { ...typography.bodySmall, color: palette.textSecondary },
  emptyState: { flex: 1, minHeight: 160, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xl },
  emptyText: { ...typography.bodySmall, color: palette.textSecondary, textAlign: 'center' },
  rowCard: { gap: spacing.xs, padding: spacing.sm, borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, backgroundColor: palette.surface },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowBody: { flex: 1, minHeight: layout.minimumTouchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { flex: 1, minWidth: 0 },
  name: { ...typography.label, color: palette.textPrimary },
  apply: { paddingHorizontal: spacing.md },
  appliedBadge: {
    minHeight: layout.minimumTouchTarget,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.primary,
    backgroundColor: palette.brandSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  appliedBadgeText: { ...typography.label, color: palette.primary },
  outOfSyncRow: { gap: spacing.xxs, paddingTop: spacing.xxs },
  outOfSyncBadge: { ...typography.caption, fontFamily: fontFamily.semiBold, fontWeight: '600', color: palette.primary },
  syncNote: { ...typography.caption, color: palette.primary },
  disabledReason: { ...typography.caption, color: palette.textSecondary },
  selectionErrorBanner: { gap: spacing.xs, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surfaceSubtle },
  confirmContent: { gap: spacing.md },
});
