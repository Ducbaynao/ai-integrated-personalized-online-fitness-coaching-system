import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { queryClient } from '@/services/queryClient';
import { useAuth } from '@/features/auth/AuthContext';
import { aiAgentApi } from '@/services/aiAgentApi';
import { rangeCommandError } from './rangeClarification';
import { ApiError, getAuthSessionBinding } from '@/services/apiClient';
import { createCommandKey } from '@/services/coachingApi';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import {
  ExerciseReference,
  NutritionMealPlanDay,
  NutritionMealPlanFinding,
  PlanDayPatchDiff,
  PlanDaySnapshot,
  PlanExerciseItem,
  PlanRangeDay,
  PlanRangeValidationReport,
  WorkflowCapabilitiesView,
  WorkflowCommandResponse,
  WorkflowDraftSummary,
  WorkflowDraftView,
  WorkflowType,
} from '@/types/aiAgent';
import {
  addDaysIso,
  enumerateIsoRange,
  formatDisplayDateVi,
  groupIsoDatesByMonth,
  inclusiveEndFromExclusive,
} from './planRangeDateUtils';
import { DatedRangeCalendar } from '@/features/daily-diary/components/DatedRangeCalendar';
import { PlannerDaySummary } from '@/features/daily-diary/components/PlannerDaySummary';
import { ScheduleDayCell, scheduleCalendarStyles } from '@/features/daily-diary/components/ReadOnlyScheduleCalendar';
import { hasPlannerContent } from '@/features/daily-diary/monthlyPlanner';
import { workflowDayToPlannerDayDraft } from '@/features/daily-diary/plannerDraft';
import { NutritionMealPlanEditorCard } from './NutritionMealPlanEditorCard';
import { MealPlanDayTimeline } from './MealPlanDayTimeline';
import { PlanRangeEditorCard } from './PlanRangeEditorCard';

export interface WorkflowDraftPreviewSheetProps {
  visible: boolean;
  draftId: string | null;
  workflowType?: WorkflowType;
  onClose: () => void;
  onDraftUpdated?: (summary: WorkflowDraftSummary) => void;
  onOpenLibrary?: (templateId?: string) => void;
}

type PendingCommand = {
  kind: 'PATCH' | 'CLARIFY' | 'DECIDE';
  fingerprint: string;
  commandKey: string;
  expectedRevision: number;
  payload: Record<string, unknown>;
};

function displayOrMissing(val: unknown): string {
  if (val === null || val === undefined) return 'Chưa nhập';
  const s = String(val).trim();
  return s.length > 0 ? s : 'Chưa nhập';
}

function exerciseSourceLabel(source?: string | null): string {
  if (source === 'CUSTOM') return 'Bài ngoài thư viện';
  if (source === 'CATALOG') return 'Trong thư viện';
  return source ? String(source) : '';
}

function missingFieldLabel(field: string): string {
  switch (field) {
    case 'equipment':
      return 'thiết bị tập';
    case 'preferredDaysPerWeek':
      return 'số buổi/tuần';
    case 'preferredSessionMinutes':
      return 'thời lượng buổi tập';
    case 'limitations':
      return 'hạn chế vận động';
    case 'targetDate':
    case 'period':
    case 'resolvedPeriod':
      return 'ngày tập';
    default:
      return field;
  }
}

function severityLabel(severity: string): string {
  switch (severity) {
    case 'BLOCKING':
      return 'Cần điều chỉnh';
    case 'NEEDS_INPUT':
      return 'Cần bổ sung';
    case 'UNVERIFIED':
      return 'Chưa xác minh';
    case 'ERROR':
      return 'Lỗi';
    default:
      return 'Lưu ý';
  }
}

function humanizeWorkflowWarning(code: string): string {
  switch (code) {
    case 'MULTI_SNAPSHOT_READ_NOT_GLOBALLY_ATOMIC':
      return 'Dữ liệu ngữ cảnh được đọc từ nhiều nguồn tại thời điểm tạo đề xuất.';
    case 'LIMITATIONS_NOT_SPECIFIED':
      return 'Chưa khai báo hạn chế vận động hoặc chấn thương.';
    case 'MUSCLE_RECOVERY_THRESHOLD_UNVERIFIED':
      return 'Cần rà soát lại quãng nghỉ giữa các buổi cùng nhóm cơ.';
    default:
      return code;
  }
}

function sourcePlanLabel(sourceVersions: Record<string, unknown>): string {
  const name = typeof sourceVersions.templateName === 'string' ? sourceVersions.templateName.trim() : '';
  if (name) return name;
  const kind = typeof sourceVersions.sourceKind === 'string' ? sourceVersions.sourceKind : '';
  if (kind === 'CURRENT_MONTH') {
    const month = typeof sourceVersions.sourceMonth === 'string' ? sourceVersions.sourceMonth : '';
    return month ? `Lịch tháng ${month}` : 'Lịch tháng hiện tại';
  }
  if (kind === 'NEW_TEMPLATE') return 'Đề xuất giáo án mới';
  return displayOrMissing(sourceVersions.sourceMonth || sourceVersions.sourceKind);
}

function statusLabel(status: string): string {
  switch (status) {
    case 'NEEDS_INPUT':
      return 'Cần bổ sung thông tin';
    case 'DRAFT_READY':
      return 'Đề xuất — chưa lưu';
    case 'SAVED_TO_LIBRARY':
      return 'Đã lưu vào kho';
    case 'MEAL_PLAN_SAVED':
      return 'Đã lưu tham khảo';
    case 'REJECTED':
      return 'Đã bỏ đề xuất';
    case 'CANCELLED':
      return 'Đã hủy đề xuất';
    case 'FAILED':
      return 'Thất bại';
    default:
      return status;
  }
}

function mapWorkflowApiError(err: unknown): {
  message: string;
  isConflict: boolean;
  code?: string;
} {
  if (err instanceof ApiError) {
    const code = err.errorResponse?.errorCode;
    if (code === 'WF_SOURCE_VERSION_DRIFT' || code === 'WF_SOURCE_VERSION_CONFLICT') {
      return { message: rangeCommandError(code)!, isConflict: true, code };
    }
    if (err.status === 409 || code === 'WF_REVISION_CONFLICT' || code === 'WF_COMMAND_CONFLICT') {
      return {
        message: err.message || 'Bản nháp hoặc dữ liệu nguồn đã thay đổi. Vui lòng tải lại bản mới nhất.',
        isConflict: true,
        code,
      };
    }
    if (err.status === 501 || code === 'WF_DOMAIN_HANDLER_NOT_IMPLEMENTED') {
      return {
        message: 'Tính năng lưu giáo án vào kho chưa được hỗ trợ cho loại bản nháp này.',
        isConflict: false,
        code: 'WF_DOMAIN_HANDLER_NOT_IMPLEMENTED',
      };
    }
    if (err.status === 403 || code === 'WF_ACCESS_DENIED' || code === 'WF_COACHING_AUTHORITY_DENIED' || code === 'ACCOUNT_UNAVAILABLE') {
      return {
        message: err.message || 'Bạn không có quyền truy cập hoặc chỉnh sửa bản nháp này.',
        isConflict: false,
        code,
      };
    }
    if (err.status === 410 || code === 'WF_DRAFT_EXPIRED') {
      return {
        message: 'Bản nháp đã hết hạn.',
        isConflict: false,
        code,
      };
    }
    if (code === 'WF_FEATURE_DISABLED') {
      return {
        message: 'Tính năng workflow hiện đang tắt.',
        isConflict: false,
        code,
      };
    }
    return {
      message: err.message || 'Không thể thực hiện thao tác trên bản nháp.',
      isConflict: false,
      code,
    };
  }
  return {
    message: err instanceof Error ? err.message : 'Lỗi kết nối khi xử lý bản nháp.',
    isConflict: false,
  };
}

export function WorkflowDraftPreviewSheet({
  visible,
  draftId,
  workflowType: initialWorkflowType,
  onClose,
  onDraftUpdated,
}: WorkflowDraftPreviewSheetProps) {
  const onDraftUpdatedRef = useRef(onDraftUpdated);
  useEffect(() => {
    onDraftUpdatedRef.current = onDraftUpdated;
  }, [onDraftUpdated]);
  const { user, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  const scopeSignature = `${user?.id ?? 'anon'}:${activeCapability ?? 'none'}:${binding.authEpoch}:${binding.capabilityEpoch}`;

  const [draft, setDraft] = useState<WorkflowDraftView | null>(null);
  const [capabilities, setCapabilities] = useState<WorkflowCapabilitiesView | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [inFlightNotice, setInFlightNotice] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [templateNameInput, setTemplateNameInput] = useState('');
  const [saveMode, setSaveMode] = useState<'SAVE_AS_NEW_TEMPLATE' | 'UPDATE_SOURCE_TEMPLATE'>('SAVE_AS_NEW_TEMPLATE');
  const [savedTemplateInfo, setSavedTemplateInfo] = useState<{
    templateId: string;
    templateName: string;
    templateVersion?: number;
  } | null>(null);
  const [savedMealPlanInfo, setSavedMealPlanInfo] = useState<{
    mealPlanId: string;
    title: string;
    validationStatus?: string;
    fullyValidated?: boolean;
  } | null>(null);

  // Edit state (only PATCH-allowed fields)
  const [editExpanded, setEditExpanded] = useState(false);
  const [editSets, setEditSets] = useState('');
  const [editKind, setEditKind] = useState<'reps' | 'seconds'>('reps');
  const [editCount, setEditCount] = useState('');
  const [editLoad, setEditLoad] = useState('');
  const [editRestSeconds, setEditRestSeconds] = useState('');
  const [editTime, setEditTime] = useState('');
  const [dirty, setDirty] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  // Clarification inputs
  const [anchorMonthInput, setAnchorMonthInput] = useState('');
  const [missingTimeInput, setMissingTimeInput] = useState('');
  const [customNameInput, setCustomNameInput] = useState('');
  const [customVariantInput, setCustomVariantInput] = useState('');

  // WF-23 PROVIDE_RANGE_PREFERENCES inputs
  const [prefDaysPerWeek, setPrefDaysPerWeek] = useState('');
  const [prefSessionMinutes, setPrefSessionMinutes] = useState('');
  const [prefEquipmentText, setPrefEquipmentText] = useState('');
  const [prefBodyweightOnly, setPrefBodyweightOnly] = useState(false);
  const [prefAllowBodyweight, setPrefAllowBodyweight] = useState(false);
  const [prefLimitationsText, setPrefLimitationsText] = useState('');
  const [prefNoLimitations, setPrefNoLimitations] = useState(false);
  const [prefIncludeNutrition, setPrefIncludeNutrition] = useState(false);
  const [prefValidationError, setPrefValidationError] = useState<string | null>(null);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const pendingCommandRef = useRef<PendingCommand | null>(null);
  const lastScopeRef = useRef(scopeSignature);
  const submitLockRef = useRef(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollCountRef = useRef(0);
  const schedulePollRef = useRef<(targetDraftId: string) => void>(() => {});

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const resetAllLocalState = useCallback(() => {
    clearPollTimer();
    pollCountRef.current = 0;
    abortRef.current?.abort();
    abortRef.current = null;
    requestSeqRef.current += 1;
    pendingCommandRef.current = null;
    submitLockRef.current = false;
    setDraft(null);
    setCapabilities(null);
    setLoading(false);
    setSubmitting(false);
    setError(null);
    setConflictNotice(null);
    setInFlightNotice(null);
    setActionNotice(null);
    setSelectedDayKey(null);
    setSelectedMonthKey(null);
    setTemplateNameInput('');
    setSaveMode('SAVE_AS_NEW_TEMPLATE');
    setSavedTemplateInfo(null);
    setSavedMealPlanInfo(null);
    setEditExpanded(false);
    setEditSets('');
    setEditKind('reps');
    setEditCount('');
    setEditLoad('');
    setEditRestSeconds('');
    setEditTime('');
    setDirty(false);
    setConfirmDiscardOpen(false);
    setAnchorMonthInput('');
    setMissingTimeInput('');
    setCustomNameInput('');
    setCustomVariantInput('');
    setPrefDaysPerWeek('');
    setPrefSessionMinutes('');
    setPrefEquipmentText('');
    setPrefBodyweightOnly(false);
    setPrefAllowBodyweight(false);
    setPrefLimitationsText('');
    setPrefNoLimitations(false);
    setPrefIncludeNutrition(false);
    setPrefValidationError(null);
  }, [clearPollTimer]);

  // Reset immediately when auth/capability changes
  useEffect(() => {
    if (lastScopeRef.current !== scopeSignature) {
      lastScopeRef.current = scopeSignature;
      resetAllLocalState();
      if (visible) {
        onClose();
      }
    }
  }, [scopeSignature, visible, onClose, resetAllLocalState]);

  const hydrateFromDraft = useCallback((view: WorkflowDraftView, preserveLocalEdits: boolean) => {
    setDraft(view);
    const payload = view.payload ?? {};
    const targetDate = typeof payload.targetDate === 'string' ? payload.targetDate : null;
    const daysObj = (payload.days && typeof payload.days === 'object' ? payload.days : {}) as Record<string, PlanDaySnapshot>;

    let dayKeys = Object.keys(daysObj).sort();
    if (
      (view.workflowType === 'PLAN_RANGE_CREATE' || view.workflowType === 'NUTRITION_MEAL_PLAN') &&
      view.resolvedPeriod?.startDate &&
      view.resolvedPeriod?.endExclusive
    ) {
      const rangeKeys = enumerateIsoRange(view.resolvedPeriod.startDate, view.resolvedPeriod.endExclusive);
      if (rangeKeys.length > 0) {
        dayKeys = rangeKeys;
      }
    }
    setSelectedDayKey((prev) => {
      if (prev && dayKeys.includes(prev)) return prev;
      if (view.workflowType === 'NUTRITION_MEAL_PLAN') return null;
      if (targetDate && dayKeys.includes(targetDate)) return targetDate;
      return dayKeys[0] ?? targetDate ?? null;
    });
    if (dayKeys.length > 0) {
      const firstMonth = dayKeys[0].slice(0, 7);
      setSelectedMonthKey((prev) => (prev && dayKeys.some((d) => d.startsWith(prev)) ? prev : firstMonth));
    }

    const addedItemId = typeof payload.addedItemId === 'string' ? payload.addedItemId : null;
    const diff = payload.diff as PlanDayPatchDiff | undefined;
    const addedItem: PlanExerciseItem | undefined =
      (addedItemId && targetDate && daysObj[targetDate]?.exercises?.find((e) => e.itemId === addedItemId)) ||
      diff?.addedExercises?.[0];

    if (!preserveLocalEdits) {
      setEditSets(addedItem?.sets ?? '');
      setEditKind(addedItem?.kind === 'seconds' ? 'seconds' : 'reps');
      setEditCount(addedItem?.count ?? '');
      setEditLoad(addedItem?.load ?? '');
      setEditRestSeconds(typeof addedItem?.restSeconds === 'number' ? String(addedItem.restSeconds) : '');
      setEditTime(addedItem?.time ?? '');
      if (payload.validationStatus !== 'INVALIDATED') {
        setEditExpanded(false);
      }

      const prefs = (payload.preferences && typeof payload.preferences === 'object'
        ? payload.preferences
        : {}) as Record<string, unknown>;
      setPrefDaysPerWeek(
        typeof prefs.preferredDaysPerWeek === 'number' ? String(prefs.preferredDaysPerWeek) : '',
      );
      setPrefSessionMinutes(
        typeof prefs.preferredSessionMinutes === 'number' ? String(prefs.preferredSessionMinutes) : '',
      );
      setPrefEquipmentText(
        Array.isArray(prefs.equipment) ? prefs.equipment.map(String).join(', ') : '',
      );
      setPrefBodyweightOnly(prefs.bodyweightOnly === true);
      setPrefAllowBodyweight(prefs.allowBodyweight === true);
      setPrefLimitationsText(
        Array.isArray(prefs.limitations) ? prefs.limitations.map(String).join(', ') : '',
      );
      setPrefNoLimitations(prefs.noLimitations === true);
      setPrefIncludeNutrition(prefs.includeNutrition === true);
      setPrefValidationError(null);

      setDirty(false);
    }

    setTemplateNameInput((prev) => {
      if (prev.trim().length > 0 && preserveLocalEdits) return prev;
      if (prev.trim().length > 0 && view.status === 'DRAFT_READY') return prev;
      if (view.workflowType === 'NUTRITION_MEAL_PLAN') return 'Thực đơn đề xuất';
      const sourceName = typeof view.sourceVersions?.templateName === 'string' ? view.sourceVersions.templateName.trim() : '';
      const exRef = payload.resolvedExerciseRef as ExerciseReference | undefined;
      const exName = exRef?.displayName?.trim() || addedItem?.name?.trim() || '';
      if (sourceName) return `${sourceName} (bản mới)`;
      if (exName && targetDate) return `Bổ sung ${exName} (${targetDate})`;
      if (exName) return `Giáo án ${exName}`;
      return targetDate ? `Giáo án ngày ${targetDate}` : 'Giáo án mới';
    });

    const customOpt = view.clarification?.options?.find((o) => o.source === 'CUSTOM');
    if (customOpt) {
      setCustomNameInput(customOpt.displayName ?? '');
      setCustomVariantInput(customOpt.variantLabel ?? '');
    }
    const suggestedMonth = view.clarification?.options?.find((o) => o.suggestedLegacyAnchorMonth)?.suggestedLegacyAnchorMonth;
    if (suggestedMonth) {
      setAnchorMonthInput(suggestedMonth);
    }
  }, []);

  const loadDraft = useCallback(
    async (preserveLocalEdits = false) => {
      if (!visible || !draftId) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++requestSeqRef.current;
      const startBinding = getAuthSessionBinding();
      const startUserId = user?.id;
      const startCap = activeCapability;

      setLoading(true);
      setError(null);
      if (!preserveLocalEdits) {
        setConflictNotice(null);
      }

      try {
        const scope = {
          authEpoch: startBinding.authEpoch,
          capabilityEpoch: startBinding.capabilityEpoch,
          shouldContinue: () =>
            requestSeqRef.current === reqId &&
            user?.id === startUserId &&
            activeCapability === startCap,
        };
        const [view, caps] = await Promise.all([
          aiAgentApi.getWorkflowDraft(draftId, {
            signal: controller.signal,
            scope,
          }),
          aiAgentApi.getWorkflowCapabilities({
            signal: controller.signal,
            scope,
          }).catch(() => null),
        ]);
        if (requestSeqRef.current !== reqId) return;
        setCapabilities(caps);
        hydrateFromDraft(view, preserveLocalEdits);
        onDraftUpdatedRef.current?.({
          draftId: view.draftId,
          draftType: view.workflowType,
          revision: view.revision,
          status: view.status,
        });
      } catch (err) {
        if (controller.signal.aborted || requestSeqRef.current !== reqId) return;
        setError(mapWorkflowApiError(err).message);
      } finally {
        if (requestSeqRef.current === reqId) {
          setLoading(false);
        }
      }
    },
    [visible, draftId, user?.id, activeCapability, hydrateFromDraft],
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      if (visible && draftId) {
        void loadDraft(false);
      } else if (!visible) {
        resetAllLocalState();
      }
    });
    return () => {
      cancelled = true;
      clearPollTimer();
      abortRef.current?.abort();
    };
  }, [visible, draftId, loadDraft, resetAllLocalState, clearPollTimer]);

  const scheduleFiniteInFlightPoll = useCallback(
    (targetDraftId: string) => {
      clearPollTimer();
      if (!visible || pollCountRef.current >= 5) {
        return;
      }
      pollCountRef.current += 1;
      const startBinding = getAuthSessionBinding();
      const startUserId = user?.id;
      const startCap = activeCapability;
      const reqId = requestSeqRef.current;

      pollTimerRef.current = setTimeout(() => {
        if (!visible || requestSeqRef.current !== reqId || user?.id !== startUserId || activeCapability !== startCap) {
          return;
        }
        const scope = {
          authEpoch: startBinding.authEpoch,
          capabilityEpoch: startBinding.capabilityEpoch,
          shouldContinue: () =>
            visible &&
            requestSeqRef.current === reqId &&
            user?.id === startUserId &&
            activeCapability === startCap,
        };
        void aiAgentApi
          .getWorkflowDraft(targetDraftId, { scope })
          .then((fresh) => {
            if (!visible || requestSeqRef.current !== reqId || user?.id !== startUserId || activeCapability !== startCap) {
              return;
            }
            const nextPayload = (fresh.payload ?? {}) as Record<string, unknown>;
            const hasDays =
              nextPayload.days &&
              typeof nextPayload.days === 'object' &&
              Object.keys(nextPayload.days as Record<string, unknown>).length > 0;
            if (fresh.status === 'DRAFT_READY' || fresh.status.startsWith('SAVED') || fresh.status === 'FAILED' || hasDays) {
              pollCountRef.current = 0;
              setInFlightNotice(null);
              hydrateFromDraft(fresh, false);
              onDraftUpdatedRef.current?.({
                draftId: fresh.draftId,
                draftType: fresh.workflowType,
                revision: fresh.revision,
                status: fresh.status,
              });
            } else {
              schedulePollRef.current(targetDraftId);
            }
          })
          .catch((err) => {
            if (err instanceof ApiError && (err.status === 403 || err.status === 404 || err.status === 410)) {
              clearPollTimer();
              setError(mapWorkflowApiError(err).message);
            } else {
              schedulePollRef.current(targetDraftId);
            }
          });
      }, 2000);
    },
    [visible, user?.id, activeCapability, clearPollTimer, hydrateFromDraft],
  );

  useEffect(() => {
    schedulePollRef.current = scheduleFiniteInFlightPoll;
  }, [scheduleFiniteInFlightPoll]);

  const applyCommandResponse = useCallback(
    (resp: WorkflowCommandResponse) => {
      const mergedView: WorkflowDraftView = {
        draftId: resp.draftId,
        workflowType: resp.workflowType,
        conversationId: draft?.conversationId ?? '',
        actorId: draft?.actorId ?? '',
        actorRole: draft?.actorRole ?? '',
        subjectId: draft?.subjectId ?? '',
        coachingPeriodId: draft?.coachingPeriodId ?? null,
        coachingMode: draft?.coachingMode ?? 'SELF_DIRECTED',
        revision: resp.revision,
        latestRevision: resp.revision,
        status: resp.status,
        timeContext: resp.timeContext,
        resolvedPeriod: resp.resolvedPeriod,
        sourceVersions: resp.sourceVersions,
        payload: resp.payload,
        explanation: resp.explanation,
        missingData: resp.missingData,
        clarification: resp.clarification,
        warnings: resp.warnings,
        references: resp.references,
        sourceTurnId: draft?.sourceTurnId ?? null,
        sourceAiRunId: resp.aiRunId,
        expiresAt: draft?.expiresAt ?? null,
        createdAt: draft?.createdAt ?? '',
        updatedAt: draft?.updatedAt ?? '',
      };
      pendingCommandRef.current = null;
      setConflictNotice(null);
      if (resp.operationStatus === 'IN_FLIGHT') {
        setInFlightNotice('Thao tác đang được xử lý trên máy chủ (202 In-Flight). Đang kiểm tra kết quả...');
        scheduleFiniteInFlightPoll(resp.draftId);
      } else {
        clearPollTimer();
        pollCountRef.current = 0;
        setInFlightNotice(null);
      }
      setActionNotice(resp.message ?? null);
      if (resp.status === 'MEAL_PLAN_SAVED' || resp.status === 'SAVED_TO_LIBRARY') {
        void queryClient.invalidateQueries({ queryKey: ['monthly-planner-templates', draft?.actorId, binding.authEpoch, binding.capabilityEpoch] });
      }
      if (resp.status === 'SAVED_TO_LIBRARY' && resp.domainResult && typeof resp.domainResult.templateId === 'string') {
        setSavedTemplateInfo({
          templateId: resp.domainResult.templateId,
          templateName:
            typeof resp.domainResult.templateName === 'string'
              ? resp.domainResult.templateName
              : templateNameInput.trim(),
          templateVersion:
            typeof resp.domainResult.templateVersion === 'number'
              ? resp.domainResult.templateVersion
              : undefined,
        });
      }
      if (resp.status === 'MEAL_PLAN_SAVED' && resp.domainResult && typeof resp.domainResult.mealPlanId === 'string') {
        setSavedMealPlanInfo({
          mealPlanId: resp.domainResult.mealPlanId,
          title:
            typeof resp.domainResult.title === 'string'
              ? resp.domainResult.title
              : templateNameInput.trim() || 'Thực đơn tham khảo',
          validationStatus:
            typeof resp.domainResult.validationStatus === 'string'
              ? resp.domainResult.validationStatus
              : undefined,
          fullyValidated: Boolean(resp.domainResult.fullyValidated),
        });
      }
      hydrateFromDraft(mergedView, false);
      onDraftUpdated?.({
        draftId: resp.draftId,
        draftType: resp.workflowType,
        revision: resp.revision,
        status: resp.status,
      });
    },
    [draft, hydrateFromDraft, onDraftUpdated, templateNameInput, scheduleFiniteInFlightPoll, clearPollTimer, binding.authEpoch, binding.capabilityEpoch],
  );

  const runCommand = useCallback(
    async (
      kind: PendingCommand['kind'],
      payload: Record<string, unknown>,
      exec: (
        commandKey: string,
        expectedRevision: number,
        signal: AbortSignal,
        scope: { authEpoch: number; capabilityEpoch: number; shouldContinue: () => boolean },
      ) => Promise<WorkflowCommandResponse>,
    ) => {
      if (!draft || submitLockRef.current) return;
      const fingerprint = JSON.stringify({ draftId: draft.draftId, kind, payload });
      const existing = pendingCommandRef.current;
      const useExisting =
        existing &&
        existing.kind === kind &&
        existing.fingerprint === fingerprint &&
        existing.expectedRevision === draft.revision;

      const commandKey = useExisting ? existing.commandKey : createCommandKey();
      const expectedRevision = useExisting ? existing.expectedRevision : draft.revision;
      pendingCommandRef.current = { kind, fingerprint, commandKey, expectedRevision, payload };

      submitLockRef.current = true;
      setSubmitting(true);
      setError(null);
      setConflictNotice(null);
      setInFlightNotice(null);
      const reqId = ++requestSeqRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      const startBinding = getAuthSessionBinding();
      const startUserId = user?.id;
      const startCap = activeCapability;
      const scope = {
        authEpoch: startBinding.authEpoch,
        capabilityEpoch: startBinding.capabilityEpoch,
        shouldContinue: () =>
          requestSeqRef.current === reqId &&
          user?.id === startUserId &&
          activeCapability === startCap,
      };

      try {
        const resp = await exec(commandKey, expectedRevision, controller.signal, scope);
        if (requestSeqRef.current !== reqId || user?.id !== startUserId || activeCapability !== startCap) return;
        applyCommandResponse(resp);
      } catch (err) {
        if (controller.signal.aborted || requestSeqRef.current !== reqId) return;
        const mapped = mapWorkflowApiError(err);
        if (mapped.isConflict) {
          // Do NOT auto-overwrite revision or clear dirty local edits
          pendingCommandRef.current = null;
          setConflictNotice(mapped.message);
        } else {
          setError(mapped.message);
        }
      } finally {
        if (requestSeqRef.current === reqId) {
          submitLockRef.current = false;
          setSubmitting(false);
        }
      }
    },
    [draft, applyCommandResponse, user, activeCapability],
  );

  const handleRequestClose = useCallback(() => {
    if (submitting) return;
    if (dirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  }, [submitting, dirty, onClose]);

  const handleConfirmDiscard = useCallback(() => {
    setConfirmDiscardOpen(false);
    setDirty(false);
    onClose();
  }, [onClose]);

  const payload = useMemo(() => (draft?.payload ?? {}) as Record<string, unknown>, [draft]);
  const diff = (payload.diff ?? null) as PlanDayPatchDiff | null;
  const isNoOp = Boolean(payload.noOp) || diff?.action === 'NO_OP';
  const daysMap = useMemo(
    () => {
      const days = { ...((payload.days && typeof payload.days === 'object' ? payload.days : {}) as Record<string, PlanDaySnapshot>) };
      const nutrition = payload.nutritionPlan as { days?: Record<string, NutritionMealPlanDay>; findings?: NutritionMealPlanFinding[] } | undefined;
      for (const [date, day] of Object.entries(nutrition?.days ?? {})) {
        days[date] = { ...days[date], nutritionDay: { ...day, findings: nutrition?.findings?.filter(f => !f.date || f.date === date) } } as PlanDaySnapshot;
      }
      return days;
    },
    [payload],
  );
  const isPlanRange = draft?.workflowType === 'PLAN_RANGE_CREATE';
  const isNutritionMealPlan = draft?.workflowType === 'NUTRITION_MEAL_PLAN';
  const isMultiDayRange = isPlanRange || isNutritionMealPlan;
  const validationReport = (payload.validationReport && typeof payload.validationReport === 'object'
    ? payload.validationReport
    : null) as PlanRangeValidationReport | null;
  const validationStatus =
    typeof payload.validationStatus === 'string'
      ? payload.validationStatus
      : validationReport?.status ?? null;
  const wf22ValidationPending = Boolean(payload.wf22ValidationPending);
  const mealPlanTotalsComplete = Boolean(payload.totalsComplete);
  const mealPlanFullyValidated = Boolean(payload.fullyValidated);
  const mealPlanValidationPending = Boolean(payload.mealPlanValidationPending);
  const mealPlanFindings = useMemo(
    () =>
      Array.isArray(payload.findings)
        ? (payload.findings as NutritionMealPlanFinding[])
        : [],
    [payload.findings],
  );

  const periodStart = draft?.resolvedPeriod?.startDate;
  const periodEnd = draft?.resolvedPeriod?.endExclusive;
  const canonicalRangeDates = useMemo(() => {
    if (!isMultiDayRange || !periodStart || !periodEnd) {
      return [];
    }
    return enumerateIsoRange(periodStart, periodEnd);
  }, [isMultiDayRange, periodStart, periodEnd]);

  const rangeMonthGroups = useMemo(() => groupIsoDatesByMonth(canonicalRangeDates), [canonicalRangeDates]);
  const activeMonthDates = useMemo(() => {
    if (rangeMonthGroups.length === 0) return [];
    const found = rangeMonthGroups.find((g) => g.month === selectedMonthKey);
    return found ? found.dates : rangeMonthGroups[0].dates;
  }, [rangeMonthGroups, selectedMonthKey]);

  const sortedDayKeys = useMemo(() => {
    if (isMultiDayRange) return canonicalRangeDates;
    return Object.keys(daysMap).sort();
  }, [isMultiDayRange, canonicalRangeDates, daysMap]);
  const resolvedRef = (payload.resolvedExerciseRef ?? null) as ExerciseReference | null;
  const targetDate = typeof payload.targetDate === 'string' ? payload.targetDate : draft?.resolvedPeriod?.startDate ?? null;
  const sourceVersions = useMemo(() => draft?.sourceVersions ?? {}, [draft?.sourceVersions]);
  const isTerminal =
    draft?.status === 'SAVED_TO_LIBRARY' ||
    draft?.status === 'INBODY_SAVED' ||
    draft?.status === 'MEAL_PLAN_SAVED' ||
    draft?.status === 'REJECTED' ||
    draft?.status === 'CANCELLED';
  const canEditParams =
    draft?.workflowType === 'PLAN_DAY_PATCH' &&
    draft?.status === 'DRAFT_READY' &&
    !isNoOp &&
    typeof payload.addedItemId === 'string';
  const canToggleEdit =
    canEditParams ||
    (isPlanRange && !isTerminal && selectedDayKey !== null && Object.keys(daysMap).length > 0);
  const rangeDaysMissingTime = useMemo(() => {
    if (!isPlanRange || !daysMap) return false;
    return Object.values(daysMap).some((day) => {
      const rDay = day as unknown as PlanRangeDay | undefined;
      return (
        Boolean(rDay && !rDay.isRestDay && Array.isArray(rDay.exercises) && rDay.exercises.length > 0) &&
        rDay!.exercises.some((ex) => !ex?.time || String(ex.time).trim() === '')
      );
    });
  }, [isPlanRange, daysMap]);
  const isWorkoutPlan = draft?.workflowType === 'PLAN_DAY_PATCH' || draft?.workflowType === 'PLAN_RANGE_CREATE';
  const plannedByDate = useMemo(() => {
    const out: Record<string, boolean> = {};
    for (const [key, dayVal] of Object.entries(daysMap)) {
      if (isNutritionMealPlan) {
        const mealDay = dayVal as unknown as NutritionMealPlanDay | undefined;
        out[key] = Boolean(mealDay?.meals?.some(meal => meal.items?.length > 0));
      } else if (isPlanRange) {
        const rDay = dayVal as unknown as PlanRangeDay | undefined;
        out[key] = Boolean((dayVal as unknown as { nutritionDay?: NutritionMealPlanDay }).nutritionDay?.meals.length) ||
          Boolean(rDay && !rDay.isRestDay && Array.isArray(rDay.exercises) && rDay.exercises.length > 0);
      } else {
        out[key] = hasPlannerContent(workflowDayToPlannerDayDraft(dayVal as unknown as Record<string, unknown>));
      }
    }
    return out;
  }, [daysMap, isPlanRange, isNutritionMealPlan]);
  const workoutCalendarBounds = useMemo(() => {
    if (!isWorkoutPlan && !isNutritionMealPlan) return null;
    if ((isPlanRange || isNutritionMealPlan) && periodStart && periodEnd) {
      return { kind: 'DATED' as const, startDate: periodStart, endExclusive: periodEnd };
    }
    const isoKeys = sortedDayKeys.filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));
    if (isoKeys.length > 0 || (targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate))) {
      const start =
        (typeof diff?.rangeStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(diff.rangeStart)
          ? diff.rangeStart
          : null) ??
        (typeof sourceVersions.rangeStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String(sourceVersions.rangeStart))
          ? String(sourceVersions.rangeStart)
          : null) ??
        isoKeys[0] ??
        targetDate!;
      const endExcl =
        (typeof diff?.rangeEndExclusive === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(diff.rangeEndExclusive)
          ? diff.rangeEndExclusive
          : null) ??
        (typeof sourceVersions.rangeEndExclusive === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(String(sourceVersions.rangeEndExclusive))
          ? String(sourceVersions.rangeEndExclusive)
          : null) ??
        addDaysIso(isoKeys[isoKeys.length - 1] ?? start, 1) ??
        start;
      return { kind: 'DATED' as const, startDate: start, endExclusive: endExcl };
    }
    if (sortedDayKeys.some((k) => /^(?:[1-9]|[12]\d|30)$/.test(k))) {
      return { kind: 'LEGACY_30' as const };
    }
    return null;
  }, [isWorkoutPlan, isPlanRange, isNutritionMealPlan, periodStart, periodEnd, sortedDayKeys, targetDate, diff, sourceVersions]);
  const activeDaySnapshot = selectedDayKey ? daysMap[selectedDayKey] : undefined;
  const activeRangeDay = (isPlanRange && selectedDayKey ? (daysMap[selectedDayKey] as unknown as PlanRangeDay | undefined) : undefined);
  const activeMealPlanDay = (isNutritionMealPlan && selectedDayKey ? (daysMap[selectedDayKey] as unknown as NutritionMealPlanDay | undefined) : undefined);

  const renderClarification = () => {
    const clar = draft?.clarification;
    if (!draft || draft.status !== 'NEEDS_INPUT' || !clar) return null;
    const options = Array.isArray(clar.options) ? clar.options : [];
    const pendingReason = clar.pendingReason;

    return (
      <View testID="wf-clarification-box" style={[styles.card, { borderColor: palette.primary }]}>
        <Text style={styles.sectionTitle}>Cần bạn xác nhận</Text>
        {clar.question ? <Text style={styles.bodyText}>{clar.question}</Text> : null}

        {pendingReason === 'DATED_TEMPLATE_NOT_SUPPORTED' || pendingReason === 'DATED_TEMPLATE_METADATA_MISSING' ? (
          <View style={styles.noticeBox}>
            <Text style={styles.warningText}>
              Giáo án nguồn thiếu thông tin phạm vi ngày chuẩn. Vui lòng chọn mẫu khác, lịch tháng hiện có hoặc tạo bản mới.
            </Text>
          </View>
        ) : null}

        {pendingReason === 'LEGACY_UNMAPPABLE_DAYS' && Array.isArray(clar.unmappableDays) ? (
          <View style={styles.noticeBox}>
            <Text style={styles.label}>Các ngày có nội dung chưa map được:</Text>
            {clar.unmappableDays.map((u) => (
              <Text key={u.dayNumber} style={styles.caption}>
                • Ngày {u.dayNumber}: {u.exerciseCount} bài tập, {u.mealCount} bữa ăn
              </Text>
            ))}
          </View>
        ) : null}

        {clar.clarificationType === 'PROVIDE_RANGE_PREFERENCES' ? (
          capabilities && !capabilities.planRangeCreateEnabled ? (
            <View testID="wf-range-disabled-notice" style={styles.noticeBox}>
              <Text style={styles.warningText}>
                Tính năng tạo giáo án nhiều ngày hiện đang tắt trên máy chủ. Đề xuất đã được giữ lại để bạn tiếp tục khi tính năng khả dụng hoặc có thể hủy.
              </Text>
            </View>
          ) : (
          <View testID="wf-range-prefs-form" style={{ gap: spacing.xs }}>
            {Array.isArray(clar.prompts) && clar.prompts.length > 0 ? (
              <View style={styles.noticeBox}>
                {clar.prompts.map((p, pIdx) => (
                  <Text key={`${p.field}-${pIdx}`} style={styles.caption}>
                    • {p.question}
                  </Text>
                ))}
              </View>
            ) : null}
            {Array.isArray(draft.missingData) && draft.missingData.length > 0 ? (
              <Text testID="wf-range-missing-data" style={styles.warningText}>
                Còn thiếu: {draft.missingData.map(missingFieldLabel).join(', ')}
              </Text>
            ) : null}

            <Text style={styles.label}>
              Số buổi tập/tuần ({clar.fieldDefinitions?.preferredDaysPerWeek?.min ?? 1}–{clar.fieldDefinitions?.preferredDaysPerWeek?.max ?? 7})
            </Text>
            <TextInput
              testID="wf-pref-days-input"
              accessibilityLabel="Số buổi tập mỗi tuần"
              value={prefDaysPerWeek}
              onChangeText={(v) => { setPrefDaysPerWeek(v); setDirty(true); setPrefValidationError(null); }}
              keyboardType="numeric"
              placeholder="Ví dụ: 3"
              placeholderTextColor={palette.textSecondary}
              style={styles.input}
            />

            <Text style={styles.label}>
              Thời lượng mỗi buổi (phút, {clar.fieldDefinitions?.preferredSessionMinutes?.min ?? 15}–{clar.fieldDefinitions?.preferredSessionMinutes?.max ?? 180})
            </Text>
            <TextInput
              testID="wf-pref-minutes-input"
              accessibilityLabel="Thời lượng mỗi buổi tập tính bằng phút"
              value={prefSessionMinutes}
              onChangeText={(v) => { setPrefSessionMinutes(v); setDirty(true); setPrefValidationError(null); }}
              keyboardType="numeric"
              placeholder="Ví dụ: 45"
              placeholderTextColor={palette.textSecondary}
              style={styles.input}
            />

            <Text style={styles.label}>Thiết bị hiện có (phân cách bằng dấu phẩy)</Text>
            <TextInput
              testID="wf-pref-equipment-input"
              accessibilityLabel="Danh sách thiết bị hiện có"
              value={prefEquipmentText}
              onChangeText={(v) => { setPrefEquipmentText(v); setDirty(true); setPrefValidationError(null); }}
              placeholder="Ví dụ: Tạ đơn, dây kháng lực"
              placeholderTextColor={palette.textSecondary}
              style={styles.input}
            />

            <View style={styles.rowGap}>
              <Pressable
                testID="wf-pref-bodyweight-only"
                accessibilityRole="checkbox"
                accessibilityState={{ checked: prefBodyweightOnly }}
                onPress={() => { setPrefBodyweightOnly((prev) => !prev); setDirty(true); setPrefValidationError(null); }}
                style={[styles.dayTab, prefBodyweightOnly && styles.dayTabActive]}
              >
                <Text style={styles.caption}>Chỉ tập Bodyweight</Text>
              </Pressable>
              <Pressable
                testID="wf-pref-allow-bodyweight"
                accessibilityRole="checkbox"
                accessibilityState={{ checked: prefAllowBodyweight }}
                onPress={() => { setPrefAllowBodyweight((prev) => !prev); setDirty(true); setPrefValidationError(null); }}
                style={[styles.dayTab, prefAllowBodyweight && styles.dayTabActive]}
              >
                <Text style={styles.caption}>Cho phép kèm Bodyweight</Text>
              </Pressable>
            </View>

            <Text style={styles.label}>Hạn chế / chấn thương cần lưu ý (tùy chọn, phân cách bằng dấu phẩy)</Text>
            <TextInput
              testID="wf-pref-limitations-input"
              accessibilityLabel="Hạn chế vận động hoặc chấn thương"
              value={prefLimitationsText}
              onChangeText={(v) => { setPrefLimitationsText(v); setDirty(true); setPrefValidationError(null); }}
              placeholder="Ví dụ: Đau gối nhẹ"
              placeholderTextColor={palette.textSecondary}
              style={styles.input}
            />

            <View style={styles.rowGap}>
              <Pressable
                testID="wf-pref-no-limitations"
                accessibilityRole="checkbox"
                accessibilityState={{ checked: prefNoLimitations }}
                onPress={() => { setPrefNoLimitations((prev) => !prev); setDirty(true); setPrefValidationError(null); }}
                style={[styles.dayTab, prefNoLimitations && styles.dayTabActive]}
              >
                <Text style={styles.caption}>Không có hạn chế</Text>
              </Pressable>
              <Pressable
                testID="wf-pref-include-nutrition"
                accessibilityRole="checkbox"
                accessibilityState={{ checked: prefIncludeNutrition }}
                onPress={() => { setPrefIncludeNutrition((prev) => !prev); setDirty(true); setPrefValidationError(null); }}
                style={[styles.dayTab, prefIncludeNutrition && styles.dayTabActive]}
              >
                <Text style={styles.caption}>Kèm ngữ cảnh dinh dưỡng</Text>
              </Pressable>
            </View>

            {prefValidationError ? (
              <Text testID="wf-pref-validation-error" style={styles.dangerText}>{prefValidationError}</Text>
            ) : null}

            <Pressable
              testID="wf-submit-range-prefs"
              accessibilityRole="button"
              accessibilityLabel="Gửi thông tin và tạo giáo án"
              disabled={submitting}
              onPress={() => {
                const eqList = prefEquipmentText
                  .split(',')
                  .map((s) => s.trim())
                  .filter((s) => s.length > 0);
                if (prefBodyweightOnly && eqList.length > 0) {
                  setPrefValidationError('Không thể vừa chọn Chỉ tập Bodyweight vừa nhập danh sách thiết bị khác.');
                  return;
                }
                const limList = prefLimitationsText
                  .split(',')
                  .map((s) => s.trim())
                  .filter((s) => s.length > 0);
                if (prefNoLimitations && limList.length > 0) {
                  setPrefValidationError('Không thể vừa chọn Không có hạn chế vừa nhập hạn chế.');
                  return;
                }
                const selection: Record<string, unknown> = {};
                if (prefDaysPerWeek.trim()) {
                  const n = Number(prefDaysPerWeek.trim());
                  if (!Number.isInteger(n) || n < 1 || n > 7) {
                    setPrefValidationError('Số buổi/tuần phải là số nguyên từ 1 đến 7.');
                    return;
                  }
                  selection.preferredDaysPerWeek = n;
                }
                if (prefSessionMinutes.trim()) {
                  const m = Number(prefSessionMinutes.trim());
                  if (!Number.isInteger(m) || m < 15 || m > 180) {
                    setPrefValidationError('Thời lượng buổi phải là số nguyên từ 15 đến 180 phút.');
                    return;
                  }
                  selection.preferredSessionMinutes = m;
                }
                if (eqList.length > 0) selection.equipment = eqList;
                if (prefBodyweightOnly) selection.bodyweightOnly = true;
                if (prefAllowBodyweight) selection.allowBodyweight = true;
                if (limList.length > 0) selection.limitations = limList;
                if (prefNoLimitations) selection.noLimitations = true;
                if (prefIncludeNutrition) selection.includeNutrition = true;

                if (Object.keys(selection).length === 0) {
                  setPrefValidationError('Vui lòng nhập hoặc chọn ít nhất một thông tin trước khi gửi.');
                  return;
                }
                selection.requireGeneration = true;

                void runCommand('CLARIFY', { clarificationType: 'PROVIDE_RANGE_PREFERENCES', selection }, (key, rev, sig, scope) =>
                  aiAgentApi.clarifyWorkflowDraft(
                    draft.draftId,
                    { expectedRevision: rev, commandKey: key, clarificationType: 'PROVIDE_RANGE_PREFERENCES', selection },
                    { signal: sig, scope },
                  ),
                );
              }}
              style={[styles.primaryBtn, submitting && styles.disabled]}
            >
              <Text style={styles.primaryBtnText}>
                {submitting ? 'Đang tạo giáo án...' : 'Gửi thông tin & tạo giáo án'}
              </Text>
            </Pressable>
          </View>
          )
        ) : null}

        {clar.clarificationType === 'PROVIDE_DIETARY_PREFERENCES' ? (
          <Pressable testID="wf-meal-reply-in-chat" accessibilityRole="button" onPress={onClose} style={styles.secondaryBtn}>
            <Text style={styles.secondaryBtnText}>Trả lời trong chat</Text>
          </Pressable>
        ) : null}

        {clar.clarificationType === 'PROVIDE_MISSING_TIME' ? (
          <View style={{ gap: spacing.xs }}>
            <Text style={styles.label}>Giờ tập (HH:mm)</Text>
            <TextInput
              testID="wf-missing-time-input"
              accessibilityLabel="Nhập giờ tập theo định dạng HH:mm"
              value={missingTimeInput}
              onChangeText={setMissingTimeInput}
              placeholder="Ví dụ: 18:00"
              placeholderTextColor={palette.textSecondary}
              style={styles.input}
            />
            <Pressable
              testID="wf-submit-missing-time"
              accessibilityRole="button"
              accessibilityLabel="Xác nhận giờ tập"
              disabled={submitting}
              onPress={() => {
                const selection = { time: missingTimeInput.trim() };
                void runCommand('CLARIFY', { clarificationType: 'PROVIDE_MISSING_TIME', selection }, (key, rev, sig, scope) =>
                  aiAgentApi.clarifyWorkflowDraft(
                    draft.draftId,
                    { expectedRevision: rev, commandKey: key, clarificationType: 'PROVIDE_MISSING_TIME', selection },
                    { signal: sig, scope },
                  ),
                );
              }}
              style={[styles.primaryBtn, submitting && styles.disabled]}
            >
              <Text style={styles.primaryBtnText}>Xác nhận giờ tập</Text>
            </Pressable>
          </View>
        ) : null}

        {clar.clarificationType === 'SELECT_SOURCE_TEMPLATE' &&
        (pendingReason === 'LEGACY_ANCHOR_MONTH_REQUIRED' || pendingReason === 'LEGACY_UNMAPPABLE_DAYS') ? (
          <View style={{ gap: spacing.xs }}>
            <Text style={styles.label}>Chọn tháng áp dụng (YYYY-MM)</Text>
            <TextInput
              testID="wf-legacy-month-input"
              accessibilityLabel="Nhập tháng áp dụng theo định dạng YYYY-MM"
              value={anchorMonthInput}
              onChangeText={setAnchorMonthInput}
              placeholder="2026-12"
              placeholderTextColor={palette.textSecondary}
              style={styles.input}
            />
          </View>
        ) : null}

        {options.map((opt, idx) => {
          const isCustom = opt.source === 'CUSTOM';
          const isDropAction = opt.unmappableDaysAction === 'DROP_UNMAPPABLE_DAYS';
          const isLegacyAnchor =
            clar.clarificationType === 'SELECT_SOURCE_TEMPLATE' &&
            opt.sourceKind === 'TEMPLATE' &&
            !isDropAction &&
            !opt.expandRangeToIncludeTarget &&
            (pendingReason === 'LEGACY_ANCHOR_MONTH_REQUIRED' ||
              pendingReason === 'LEGACY_UNMAPPABLE_DAYS' ||
              opt.templateKind === 'LEGACY_30_DAY');

          let btnLabel = opt.displayName || opt.templateName || opt.label || opt.sourceMonth || opt.optionId;
          if (isCustom) btnLabel = `Dùng bài ngoài thư viện: ${customNameInput || opt.displayName || ''}`;
          if (isDropAction) btnLabel = 'Xác nhận bỏ các ngày không map được';
          if (opt.expandRangeToIncludeTarget) btnLabel = 'Mở rộng phạm vi để thêm ngày này';
          if (opt.suggestedLegacyAnchorMonth && pendingReason === 'LEGACY_UNMAPPABLE_DAYS') {
            btnLabel = `Chọn tháng ${anchorMonthInput || opt.suggestedLegacyAnchorMonth}`;
          }

          return (
            <View key={`${opt.optionId}-${idx}`} style={{ gap: spacing.xs }}>
              {isCustom && opt.editable ? (
                <View style={{ gap: spacing.xs }}>
                  <Text style={styles.label}>Tên bài ngoài thư viện</Text>
                  <TextInput
                    testID="wf-custom-name-input"
                    accessibilityLabel="Tên bài tập tự nhập"
                    value={customNameInput}
                    onChangeText={setCustomNameInput}
                    style={styles.input}
                  />
                  <Text style={styles.label}>Biến thể (tùy chọn)</Text>
                  <TextInput
                    testID="wf-custom-variant-input"
                    accessibilityLabel="Biến thể bài tập tự nhập"
                    value={customVariantInput}
                    onChangeText={setCustomVariantInput}
                    style={styles.input}
                  />
                </View>
              ) : null}
              <Pressable
                testID={`wf-clarify-opt-${idx}`}
                accessibilityRole="button"
                accessibilityLabel={btnLabel}
                disabled={submitting}
                onPress={() => {
                  const clarType = clar.clarificationType || 'SELECT_SOURCE_TEMPLATE';
                  const selection: Record<string, unknown> = { optionId: opt.optionId };
                  if (clarType === 'SELECT_EXERCISE_MATCH') {
                    selection.source = opt.source;
                    if (isCustom) {
                      selection.displayName = customNameInput.trim() || opt.displayName;
                      if (customVariantInput.trim()) selection.variantLabel = customVariantInput.trim();
                    }
                  } else {
                    if (opt.sourceKind) selection.sourceKind = opt.sourceKind;
                    if (opt.sourceTemplateId) selection.sourceTemplateId = opt.sourceTemplateId;
                    if (typeof opt.sourceTemplateVersion === 'number') {
                      selection.sourceTemplateVersion = opt.sourceTemplateVersion;
                    }
                    if (opt.sourceMonth) selection.sourceMonth = opt.sourceMonth;
                    if (typeof opt.sourceMonthVersion === 'number') {
                      selection.sourceMonthVersion = opt.sourceMonthVersion;
                    }
                    if (isDropAction) {
                      selection.legacyAnchorMonth = opt.legacyAnchorMonth || anchorMonthInput.trim();
                      selection.unmappableDaysAction = 'DROP_UNMAPPABLE_DAYS';
                    } else if (isLegacyAnchor && anchorMonthInput.trim()) {
                      selection.legacyAnchorMonth = anchorMonthInput.trim();
                    }
                    if (opt.expandRangeToIncludeTarget) {
                      selection.expandRangeToIncludeTarget = true;
                    }
                    if (opt.legacyDuplicateDecision) {
                      selection.legacyDuplicateDecision = opt.legacyDuplicateDecision;
                    }
                  }
                  void runCommand('CLARIFY', { clarificationType: clarType, selection }, (key, rev, sig, scope) =>
                    aiAgentApi.clarifyWorkflowDraft(
                      draft.draftId,
                      { expectedRevision: rev, commandKey: key, clarificationType: clarType, selection },
                      { signal: sig, scope },
                    ),
                  );
                }}
                style={[isDropAction ? styles.secondaryDangerBtn : styles.optionBtn, submitting && styles.disabled]}
              >
                <Text style={isDropAction ? styles.dangerBtnText : styles.optionBtnText}>{btnLabel}</Text>
                {opt.reason ? <Text style={styles.caption}>{opt.reason}</Text> : null}
              </Pressable>
            </View>
          );
        })}
      </View>
    );
  };

  const useMinimalWorkoutPopup = draft
    ? isWorkoutPlan || isNutritionMealPlan
    : initialWorkflowType === 'PLAN_DAY_PATCH' || initialWorkflowType === 'PLAN_RANGE_CREATE' || initialWorkflowType === 'NUTRITION_MEAL_PLAN';
  const mealPopup = draft ? isNutritionMealPlan : initialWorkflowType === 'NUTRITION_MEAL_PLAN';

  if (useMinimalWorkoutPopup) {
    const selectedDayLabel = selectedDayKey
      ? /^\d{4}-\d{2}-\d{2}$/.test(selectedDayKey)
        ? `Ngày ${formatDisplayDateVi(selectedDayKey)}`
        : `Ngày ${selectedDayKey}`
      : null;

    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
        <View style={styles.popupOverlayRoot}>
          <Pressable
            testID="wf-popup-backdrop"
            accessibilityRole="button"
            accessibilityLabel="Đóng"
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <SafeAreaView style={styles.popupSafeWrap} pointerEvents="box-none">
            <View
              testID={mealPopup ? 'wf-meal-popup' : 'wf-workout-popup'}
              accessibilityViewIsModal
              aria-modal
              role="dialog"
              accessibilityLabel={mealPopup ? 'Xem thực đơn' : 'Xem giáo án'}
              style={styles.popupCard}
            >
              <View style={styles.popupHeader}>
                <Text accessibilityRole="header" style={styles.popupTitle}>
                  {mealPopup ? 'Lịch thực đơn' : 'Lịch giáo án'}{payload.generationProvider === 'SIMULATED' ? ' · Mô phỏng' : ''}
                </Text>
                <Pressable
                  testID="wf-close-preview"
                  accessibilityRole="button"
                  accessibilityLabel="Đóng"
                  hitSlop={8}
                  onPress={onClose}
                  style={styles.popupCloseBtn}
                >
                  <AppIcon name="close" color={colors.neutral[700]} size={22} />
                </Pressable>
              </View>

              <ScrollView
                contentContainerStyle={styles.popupBody}
                showsVerticalScrollIndicator
              >
                {loading ? (
                  <View style={styles.centerRow}>
                    <ActivityIndicator size="small" color={palette.primary} />
                    <Text style={styles.caption}>Đang tải lịch...</Text>
                  </View>
                ) : error && !draft ? (
                  <View testID="wf-error-banner" style={styles.card}>
                    <Text style={styles.dangerText}>{error}</Text>
                    <Pressable
                      testID="wf-reload-conflict"
                      accessibilityRole="button"
                      accessibilityLabel="Thử lại"
                      onPress={() => void loadDraft(false)}
                      style={styles.secondaryBtn}
                    >
                      <Text style={styles.secondaryBtnText}>Thử lại</Text>
                    </Pressable>
                  </View>
                ) : draft ? (
                  <View style={{ gap: spacing.sm }}>
                    {workoutCalendarBounds?.kind === 'DATED' ? (
                      <DatedRangeCalendar
                        startDate={workoutCalendarBounds.startDate}
                        endExclusive={workoutCalendarBounds.endExclusive}
                        plannedByDate={plannedByDate}
                        selectedDate={selectedDayKey}
                        onSelectDate={setSelectedDayKey}
                        selectFirstOnMonthStep
                        targetDate={!isPlanRange ? targetDate : null}
                        testIdPrefix="wf-dated"
                      />
                    ) : workoutCalendarBounds?.kind === 'LEGACY_30' ? (
                      <View testID="wf-legacy-calendar-card" style={scheduleCalendarStyles.card}>
                        <View style={scheduleCalendarStyles.grid}>
                          {Array.from({ length: 30 }, (_, index) => index + 1).map((dayNum) => {
                            const key = String(dayNum);
                            return (
                              <ScheduleDayCell
                                key={dayNum}
                                dayNumber={dayNum}
                                testID={`wf-day-tab-${key}`}
                                accessibilityLabel={`Ngày ${dayNum} của giáo án${plannedByDate[key] ? ', có kế hoạch' : ', ngày nghỉ'}`}
                                planned={Boolean(plannedByDate[key])}
                                isSelected={selectedDayKey === key}
                                onPress={() => setSelectedDayKey(key)}
                              />
                            );
                          })}
                        </View>
                      </View>
                    ) : null}

                    {selectedDayKey ? (
                      <View testID="wf-popup-day-detail" style={{ gap: spacing.xs }}>
                        <Text accessibilityRole="header" style={styles.label}>
                          {selectedDayLabel}
                        </Text>
                        {mealPopup ? (
                          <View testID="wf-meal-day-detail" style={{ gap: spacing.sm }}>
                            <MealPlanDayTimeline day={activeMealPlanDay && { ...activeMealPlanDay,
                              findings: mealPlanFindings.filter(f => !f.date || f.date === selectedDayKey),
                            }} />
                          </View>
                        ) : <PlannerDaySummary
                          day={workflowDayToPlannerDayDraft(
                            (isPlanRange ? activeRangeDay : activeDaySnapshot) as unknown as Record<string, unknown> | undefined,
                          )}
                          restTestID={isPlanRange ? 'wf-range-rest-day' : undefined}
                        />}
                      </View>
                    ) : (
                      <Text style={styles.caption}>{mealPopup ? 'Chọn ngày để xem thực đơn.' : 'Chọn ngày để xem bài tập và bữa ăn.'}</Text>
                    )}
                  </View>
                ) : null}
              </ScrollView>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleRequestClose}>
      <SafeAreaView style={styles.container}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{isWorkoutPlan ? 'Giáo án đề xuất' : 'Xem trước bản nháp'}</Text>
              {draft ? (
                <Text style={styles.caption}>
                  {statusLabel(draft.status)}
                </Text>
              ) : null}
            </View>
            <Pressable
              testID="wf-close-preview"
              accessibilityRole="button"
              accessibilityLabel="Đóng xem trước bản nháp"
              onPress={handleRequestClose}
              style={styles.closeBtn}
            >
              <Text style={styles.closeBtnText}>Đóng</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.scrollContent}>
            <View style={[styles.noticeBox, { borderColor: palette.border }]}>
              <Text style={styles.caption}>
                Bản nháp xem trước — lịch đang sử dụng và kho giáo án chưa thay đổi.
              </Text>
            </View>

            {loading ? (
              <View style={styles.centerRow}>
                <ActivityIndicator size="small" color={palette.primary} />
                <Text style={styles.caption}>Đang tải bản nháp...</Text>
              </View>
            ) : null}

            {conflictNotice ? (
              <View testID="wf-conflict-banner" style={[styles.card, { borderColor: palette.dangerText }]}>
                <Text style={styles.dangerText}>{conflictNotice}</Text>
                <Pressable
                  testID="wf-reload-conflict"
                  accessibilityRole="button"
                  accessibilityLabel="Tải lại bản mới nhất"
                  onPress={() => void loadDraft(false)}
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>Tải lại bản mới nhất</Text>
                </Pressable>
              </View>
            ) : null}

            {inFlightNotice ? (
              <View style={styles.noticeBox}>
                <Text style={styles.bodyText}>{inFlightNotice}</Text>
              </View>
            ) : null}

            {actionNotice ? (
              <View style={styles.noticeBox}>
                <Text style={styles.bodyText}>{actionNotice}</Text>
              </View>
            ) : null}

            {error ? (
              <View testID="wf-error-banner" style={[styles.card, { borderColor: palette.dangerText }]}>
                <Text style={styles.dangerText}>{error}</Text>
              </View>
            ) : null}

            {draft ? (
              <>
                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Thông tin nguồn & phạm vi</Text>
                  {isNutritionMealPlan ? (
                    <>
                      <Text testID="wf-meal-plan-period-label" style={styles.bodyText}>
                        Khoảng ngày: {displayOrMissing(draft.resolvedPeriod?.startDate)} →{' '}
                        {displayOrMissing(
                          draft.resolvedPeriod?.inclusiveEndDate ??
                            inclusiveEndFromExclusive(draft.resolvedPeriod?.endExclusive),
                        )}
                        {typeof draft.resolvedPeriod?.totalDays === 'number'
                          ? ` (${draft.resolvedPeriod.totalDays} ngày)`
                          : ''}
                      </Text>
                      <Text style={styles.caption}>
                        Múi giờ: {displayOrMissing(draft.timeContext?.timezone)} · Nguồn tính:{' '}
                        {displayOrMissing(payload.calculationAuthority)} ({displayOrMissing(payload.calculationRounding)})
                      </Text>
                      <Text style={styles.caption}>
                        Nutrition Goal: v{displayOrMissing(payload.nutritionGoalVersion)} · Target Version: v
                        {displayOrMissing(payload.nutritionTargetVersion)}
                      </Text>
                      {Array.isArray(payload.usedData) && payload.usedData.length > 0 ? (
                        <Text style={styles.caption}>
                          Dữ liệu sử dụng: {(payload.usedData as string[]).join(', ')}
                        </Text>
                      ) : null}
                      {Array.isArray(payload.missingData) && payload.missingData.length > 0 ? (
                        <Text style={styles.warningText}>
                          Thông tin còn thiếu: {(payload.missingData as string[]).join(', ')}
                        </Text>
                      ) : null}
                      {Array.isArray(payload.limitations) && payload.limitations.length > 0 ? (
                        <Text style={styles.caption}>
                          Giới hạn: {(payload.limitations as string[]).join(' · ')}
                        </Text>
                      ) : null}
                    </>
                  ) : isPlanRange ? (
                    <>
                      <Text testID="wf-range-period-label" style={styles.bodyText}>
                        {templateNameInput.trim() || 'Giáo án đề xuất'}
                      </Text>
                      <Text style={styles.caption}>
                        {`Khoảng ngày: ${displayOrMissing(formatDisplayDateVi(draft.resolvedPeriod?.startDate))} → ${displayOrMissing(
                          formatDisplayDateVi(
                            draft.resolvedPeriod?.inclusiveEndDate ??
                              inclusiveEndFromExclusive(draft.resolvedPeriod?.endExclusive),
                          ),
                        )}${typeof draft.resolvedPeriod?.totalDays === 'number' ? ` (${draft.resolvedPeriod.totalDays} ngày)` : ''}`}
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text style={styles.bodyText}>
                        {templateNameInput.trim() || sourcePlanLabel(sourceVersions)}
                      </Text>
                      <Text style={styles.caption}>
                        {targetDate
                          ? `Ngày tập: ${formatDisplayDateVi(targetDate)}${
                              typeof sourceVersions.templateName === 'string' && sourceVersions.templateName.trim()
                                ? ` · Nguồn: ${sourceVersions.templateName.trim()}${
                                    sourceVersions.sourceTemplateVersion !== undefined && sourceVersions.sourceTemplateVersion !== null
                                      ? ` (v${String(sourceVersions.sourceTemplateVersion)})`
                                      : sourceVersions.sourceMonthVersion !== undefined && sourceVersions.sourceMonthVersion !== null
                                        ? ` (v${String(sourceVersions.sourceMonthVersion)})`
                                        : ''
                                  }`
                                : ''
                            }`
                          : `Nguồn: ${sourcePlanLabel(sourceVersions)}`}
                      </Text>
                    </>
                  )}
                  {resolvedRef && !isWorkoutPlan ? (
                    <Text style={styles.caption}>
                      Bài tập: {resolvedRef.displayName}
                      {resolvedRef.variantLabel ? ` (${resolvedRef.variantLabel})` : ''}
                      {resolvedRef.source ? ` · ${exerciseSourceLabel(resolvedRef.source)}` : ''}
                    </Text>
                  ) : null}
                </View>

                {isNutritionMealPlan ? (
                  <View testID="wf-meal-plan-validation-card" style={styles.card}>
                    <Text style={styles.sectionTitle}>Trạng thái tính toán & kiểm chứng thực đơn</Text>
                    <Text testID="wf-meal-totals-complete-status" style={styles.label}>
                      Tính dinh dưỡng từ Food DB:{' '}
                      {mealPlanTotalsComplete
                        ? 'Đủ dữ liệu để tính tổng (totalsComplete = true)'
                        : 'Chưa đủ dữ liệu để tính đầy đủ (totalsComplete = false)'}
                    </Text>
                    <Text testID="wf-meal-validation-status" style={styles.label}>
                      Xác minh điều kiện & an toàn:{' '}
                      {mealPlanFullyValidated && validationStatus === 'VALIDATED'
                        ? 'Đã xác minh đầy đủ (fullyValidated = true)'
                        : validationStatus === 'UNVERIFIED'
                          ? 'UNVERIFIED — Chưa đủ bằng chứng xác minh đầy đủ (totalsComplete không đồng nghĩa đã xác minh)'
                          : validationStatus === 'CONFLICT_DETECTED'
                            ? 'CONFLICT_DETECTED — Phát hiện xung đột dị ứng hoặc hạn chế ăn uống'
                            : validationStatus === 'ACTION_REQUIRED'
                              ? 'ACTION_REQUIRED — Cần đối chiếu/chỉnh sửa các mục còn thiếu'
                              : mealPlanValidationPending
                                ? 'NOT_VALIDATED — Đã chỉnh sửa, cần bấm Tính & kiểm chứng lại'
                                : displayOrMissing(validationStatus)}
                    </Text>
                    <Text testID="wf-meal-generic-confirm-note" style={styles.caption}>
                      Lưu ý: Xác nhận chung của người dùng không tự nâng trạng thái UNVERIFIED thành đã xác minh.
                    </Text>
                    {!isTerminal ? (
                      <Pressable accessibilityRole="button" onPress={onClose} style={styles.secondaryBtn}>
                        <Text style={styles.secondaryBtnText}>Nhắn yêu cầu đổi thực đơn</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}

                {isPlanRange && (validationReport || validationStatus || draft.warnings.length > 0) ? (
                  <View testID="wf-validation-card" style={styles.card}>
                    <Text style={styles.sectionTitle}>Kiểm chứng giáo án</Text>
                    <Text testID="wf-validation-status" style={styles.label}>
                      Trạng thái:{' '}
                      {validationStatus === 'PASSED'
                        ? 'Đạt kiểm tra cấu trúc & quy tắc domain'
                        : validationStatus === 'NEEDS_INPUT'
                          ? 'Cần bổ sung / xác nhận thêm thông tin'
                          : validationStatus === 'BLOCKED'
                            ? 'Bị chặn bởi quy tắc domain'
                            : validationStatus === 'ERROR'
                              ? 'Lỗi kiểm chứng nguồn dữ liệu'
                              : validationStatus === 'INVALIDATED'
                                ? 'Đã chỉnh sửa — cần kiểm chứng lại'
                                : wf22ValidationPending
                                  ? 'Chờ kiểm chứng'
                                  : displayOrMissing(validationStatus)}
                    </Text>
                    {validationReport?.medicalClearanceDisclaimer ? (
                      <Text style={styles.caption}>{validationReport.medicalClearanceDisclaimer}</Text>
                    ) : null}
                    {Array.isArray(validationReport?.unverifiedChecks) && validationReport.unverifiedChecks.length > 0 ? (
                      <Text testID="wf-unverified-checks" style={styles.warningText}>
                        Chưa kiểm chứng được: {validationReport.unverifiedChecks.join(', ')}
                      </Text>
                    ) : null}
                    {Array.isArray(validationReport?.findings) && validationReport.findings.length > 0 ? (
                      <View style={{ gap: spacing.xs }}>
                        {validationReport.findings.map((f, idx) => (
                          <View
                            key={`${f.ruleId}-${f.reasonCode}-${idx}`}
                            testID={`wf-finding-${idx}`}
                            style={styles.itemRow}
                          >
                            <Text style={styles.label}>
                              {severityLabel(f.severity)} · {f.date ? `Ngày ${f.date}` : 'Toàn giáo án'}
                              {typeof f.itemSequence === 'number' ? ` · Bài #${f.itemSequence}` : ''}
                            </Text>
                            <Text style={styles.bodyText}>{f.message}</Text>
                            {f.requiredAction ? (
                              <Text style={styles.caption}>Cần làm: {f.requiredAction}</Text>
                            ) : null}
                          </View>
                        ))}
                      </View>
                    ) : null}
                    {draft.warnings.length > 0 ? (
                      <Text style={styles.caption}>Lưu ý: {draft.warnings.map(humanizeWorkflowWarning).join(' · ')}</Text>
                    ) : null}
                  </View>
                ) : null}

                {diff ? (
                  <View testID="wf-diff-card" style={styles.card}>
                    <Text style={styles.sectionTitle}>Thay đổi dự kiến (Diff)</Text>
                    {isNoOp ? (
                      <Text testID="wf-noop-notice" style={styles.warningText}>
                        Bài tập đã có trong ngày đích — giữ nguyên toàn bộ thông số và các mục khác (no-op).
                      </Text>
                    ) : (
                      <Text style={styles.bodyText}>
                        Thêm 1 bài vào ngày {diff.targetDate}.
                      </Text>
                    )}
                    <Text style={styles.caption}>
                      Giữ nguyên: {diff.preservedExercisesOnTargetDay} bài tập và {diff.preservedMealsOnTargetDay} bữa ăn trong ngày đích; {diff.preservedOtherDaysCount} ngày khác trong snapshot
                      {typeof diff.totalRangeDays === 'number' ? ` (tổng phạm vi ${diff.totalRangeDays} ngày)` : ''}.
                    </Text>
                    {Array.isArray(diff.droppedLegacyDays) && diff.droppedLegacyDays.length > 0 ? (
                      <Text testID="wf-dropped-days" style={styles.warningText}>
                        Đã xác nhận bỏ các ngày không map được: {diff.droppedLegacyDays.join(', ')}.
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                {renderClarification()}

                {sortedDayKeys.length > 0 && (!isMultiDayRange || Object.keys(daysMap).length > 0) ? (
                  <View style={styles.card}>
                    <Text style={styles.sectionTitle}>Lịch &amp; chi tiết từng ngày</Text>
                    {isNutritionMealPlan ? (
                      <>
                        {rangeMonthGroups.length > 1 ? (
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayTabs}>
                            {rangeMonthGroups.map((mg) => {
                              const active = (selectedMonthKey ?? rangeMonthGroups[0]?.month) === mg.month;
                              return (
                                <Pressable
                                  key={mg.month}
                                  testID={`wf-range-month-tab-${mg.month}`}
                                  accessibilityRole="button"
                                  onPress={() => {
                                    setSelectedMonthKey(mg.month);
                                    if (mg.dates[0]) setSelectedDayKey(mg.dates[0]);
                                  }}
                                  style={[styles.dayTab, active && styles.dayTabActive]}
                                >
                                  <Text style={[styles.caption, active && { color: palette.primary, fontWeight: '600' }]}>
                                    Tháng {mg.month} ({mg.dates.length}d)
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </ScrollView>
                        ) : null}
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayTabs}>
                          {activeMonthDates.map((dk) => (
                            <Pressable
                              key={dk}
                              testID={`wf-day-tab-${dk}`}
                              accessibilityRole="button"
                              onPress={() => setSelectedDayKey(dk)}
                              style={[styles.dayTab, selectedDayKey === dk && styles.dayTabActive]}
                            >
                              <Text style={[styles.caption, selectedDayKey === dk && { color: palette.primary, fontWeight: '600' }]}>
                                {dk}
                              </Text>
                            </Pressable>
                          ))}
                        </ScrollView>
                      </>
                    ) : workoutCalendarBounds?.kind === 'DATED' ? (
                      <DatedRangeCalendar
                        startDate={workoutCalendarBounds.startDate}
                        endExclusive={workoutCalendarBounds.endExclusive}
                        plannedByDate={plannedByDate}
                        selectedDate={selectedDayKey}
                        onSelectDate={setSelectedDayKey}
                        selectFirstOnMonthStep
                        targetDate={!isPlanRange ? targetDate : null}
                        testIdPrefix="wf-dated"
                      />
                    ) : workoutCalendarBounds?.kind === 'LEGACY_30' ? (
                      <View testID="wf-legacy-calendar-card" style={scheduleCalendarStyles.card}>
                        <View style={scheduleCalendarStyles.grid}>
                          {Array.from({ length: 30 }, (_, index) => index + 1).map((dayNum) => {
                            const key = String(dayNum);
                            return (
                              <ScheduleDayCell
                                key={dayNum}
                                dayNumber={dayNum}
                                testID={`wf-day-tab-${key}`}
                                accessibilityLabel={`Ngày ${dayNum} của giáo án${plannedByDate[key] ? ', có kế hoạch' : ', ngày nghỉ'}`}
                                planned={Boolean(plannedByDate[key])}
                                isSelected={selectedDayKey === key}
                                onPress={() => setSelectedDayKey(key)}
                              />
                            );
                          })}
                        </View>
                      </View>
                    ) : null}
                    {isNutritionMealPlan ? (
                      selectedDayKey ? (
                        <NutritionMealPlanEditorCard
                          key={`${selectedDayKey}-${draft.revision}`}
                          selectedDayKey={selectedDayKey}
                          activeDay={activeMealPlanDay}
                          dayFindings={mealPlanFindings.filter(
                            (f) => !f.date || f.date === selectedDayKey,
                          )}
                          submitting={submitting}
                          validationStatus={validationStatus}
                          mealPlanValidationPending={mealPlanValidationPending}
                          onDirtyChange={setDirty}
                          onSaveDayPatch={(mealDayUpdates) => {
                            const changes = { mealDayUpdates };
                            void runCommand('PATCH', changes, (key, rev, sig, scope) =>
                              aiAgentApi.patchWorkflowDraft(
                                draft.draftId,
                                { expectedRevision: rev, commandKey: key, patchType: 'EDIT_NUTRITION_MEAL_DAY', changes },
                                { signal: sig, scope },
                              ),
                            );
                          }}
                          onRevalidate={() => {
                            void runCommand('CLARIFY', { clarificationType: 'REVALIDATE_NUTRITION_MEAL_PLAN', selection: {} }, (key, rev, sig, scope) =>
                              aiAgentApi.clarifyWorkflowDraft(
                                draft.draftId,
                                { expectedRevision: rev, commandKey: key, clarificationType: 'REVALIDATE_NUTRITION_MEAL_PLAN', selection: {} },
                                { signal: sig, scope },
                              ),
                            );
                          }}
                        />
                      ) : null
                    ) : !selectedDayKey ? (
                      <Text style={styles.caption}>Chọn ngày để xem bài tập và bữa ăn.</Text>
                    ) : (
                      <View
                        testID={!isMultiDayRange && draft.workflowType === 'PLAN_DAY_PATCH' ? 'wf-day-patch-proposal-card' : undefined}
                        style={{ gap: spacing.xs, marginTop: spacing.xs }}
                      >
                        <Text accessibilityRole="header" style={styles.label}>
                          {/^\d{4}-\d{2}-\d{2}$/.test(selectedDayKey)
                            ? `Ngày ${formatDisplayDateVi(selectedDayKey)}${!isPlanRange && selectedDayKey === targetDate ? ' · Ngày đích' : ''}`
                            : `Ngày ${selectedDayKey}`}
                        </Text>
                        {isPlanRange && activeRangeDay && typeof activeRangeDay.estimatedDurationMinutes === 'number' && !activeRangeDay.isRestDay ? (
                          <Text style={styles.caption}>
                            {`Thời lượng ước tính: ${activeRangeDay.estimatedDurationMinutes} phút`}
                          </Text>
                        ) : null}
                        <PlannerDaySummary
                          day={workflowDayToPlannerDayDraft(
                            (isPlanRange ? activeRangeDay : activeDaySnapshot) as unknown as Record<string, unknown> | undefined,
                          )}
                          restTestID={isPlanRange ? 'wf-range-rest-day' : undefined}
                        />
                        {!isMultiDayRange && draft.workflowType === 'PLAN_DAY_PATCH' && Array.isArray(payload.assumptions) && (payload.assumptions as string[]).length > 0 ? (
                          <View style={styles.noticeBox}>
                            {(payload.assumptions as string[]).map((note, nIdx) => (
                              <Text key={nIdx} style={styles.caption}>• {note}</Text>
                            ))}
                          </View>
                        ) : null}
                      </View>
                    )}
                  </View>
                ) : null}

                {isPlanRange && !isTerminal && selectedDayKey && Object.keys(daysMap).length > 0 && editExpanded ? (
                  <PlanRangeEditorCard
                    key={`${selectedDayKey}-${draft.revision}`}
                    selectedDayKey={selectedDayKey}
                    activeRangeDay={activeRangeDay}
                    submitting={submitting}
                    validationStatus={validationStatus}
                    onDirtyChange={setDirty}
                    onSaveDayPatch={(rangeDayUpdates) => {
                      const changes = { rangeDayUpdates };
                      void runCommand('PATCH', changes, (key, rev, sig, scope) =>
                        aiAgentApi.patchWorkflowDraft(
                          draft.draftId,
                          { expectedRevision: rev, commandKey: key, patchType: 'EDIT_PLAN_RANGE_DAY', changes },
                          { signal: sig, scope },
                        ),
                      );
                    }}
                    onRevalidate={() => {
                      void runCommand('CLARIFY', { clarificationType: 'REVALIDATE_PLAN_RANGE', selection: {} }, (key, rev, sig, scope) =>
                        aiAgentApi.clarifyWorkflowDraft(
                          draft.draftId,
                          { expectedRevision: rev, commandKey: key, clarificationType: 'REVALIDATE_PLAN_RANGE', selection: {} },
                          { signal: sig, scope },
                        ),
                      );
                    }}
                  />
                ) : null}

                {canEditParams && editExpanded ? (
                  <View testID="wf-edit-card" style={styles.card}>
                    <Text style={styles.sectionTitle}>Chỉnh sửa bài thêm mới</Text>
                    <View style={styles.rowGap}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.label}>Số hiệp (sets)</Text>
                        <TextInput
                          testID="wf-edit-sets"
                          accessibilityLabel="Số hiệp"
                          value={editSets}
                          onChangeText={(v) => { setEditSets(v); setDirty(true); }}
                          placeholder="Chưa nhập"
                          style={styles.input}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.label}>Số lượng ({editKind})</Text>
                        <TextInput
                          testID="wf-edit-count"
                          accessibilityLabel="Số lượng"
                          value={editCount}
                          onChangeText={(v) => { setEditCount(v); setDirty(true); }}
                          placeholder="Chưa nhập"
                          style={styles.input}
                        />
                      </View>
                    </View>
                    <View style={styles.rowGap}>
                      <Pressable
                        testID="wf-kind-reps"
                        accessibilityRole="button"
                        onPress={() => { setEditKind('reps'); setDirty(true); }}
                        style={[styles.dayTab, editKind === 'reps' && styles.dayTabActive]}
                      >
                        <Text style={styles.caption}>reps</Text>
                      </Pressable>
                      <Pressable
                        testID="wf-kind-seconds"
                        accessibilityRole="button"
                        onPress={() => { setEditKind('seconds'); setDirty(true); }}
                        style={[styles.dayTab, editKind === 'seconds' && styles.dayTabActive]}
                      >
                        <Text style={styles.caption}>seconds</Text>
                      </Pressable>
                    </View>
                    <View style={styles.rowGap}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.label}>Mức tạ (kg)</Text>
                        <TextInput
                          testID="wf-edit-load"
                          accessibilityLabel="Mức tạ"
                          value={editLoad}
                          onChangeText={(v) => { setEditLoad(v); setDirty(true); }}
                          placeholder="Chưa nhập"
                          style={styles.input}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.label}>Nghỉ (giây)</Text>
                        <TextInput
                          testID="wf-edit-rest"
                          accessibilityLabel="Thời gian nghỉ"
                          value={editRestSeconds}
                          onChangeText={(v) => { setEditRestSeconds(v); setDirty(true); }}
                          placeholder="60"
                          keyboardType="numeric"
                          style={styles.input}
                        />
                      </View>
                    </View>
                    <View style={styles.rowGap}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.label}>Giờ tập (HH:mm)</Text>
                        <TextInput
                          testID="wf-edit-time"
                          accessibilityLabel="Giờ tập"
                          value={editTime}
                          onChangeText={(v) => { setEditTime(v); setDirty(true); }}
                          placeholder="18:00"
                          style={styles.input}
                        />
                      </View>
                    </View>
                    <Pressable
                      testID="wf-save-edits"
                      accessibilityRole="button"
                      accessibilityLabel="Cập nhật bản nháp"
                      disabled={submitting}
                      onPress={() => {
                        const exerciseUpdates: Record<string, unknown> = {
                          sets: editSets.trim(),
                          kind: editKind,
                          count: editCount.trim(),
                          load: editLoad.trim(),
                          restSeconds: editRestSeconds.trim(),
                          time: editTime.trim(),
                        };
                        const changes = { exerciseUpdates };
                        void runCommand('PATCH', changes, (key, rev, sig, scope) =>
                          aiAgentApi.patchWorkflowDraft(
                            draft.draftId,
                            { expectedRevision: rev, commandKey: key, patchType: 'EXERCISE_EDIT', changes },
                            { signal: sig, scope },
                          ),
                        );
                      }}
                      style={[styles.primaryBtn, submitting && styles.disabled]}
                    >
                      <Text style={styles.primaryBtnText}>Cập nhật bản nháp</Text>
                    </Pressable>
                  </View>
                ) : null}

                <View style={styles.card}>
                  <Text style={styles.sectionTitle}>Quyết định bản nháp</Text>
                  {draft.status === 'SAVED_TO_LIBRARY' ? (
                    <View testID="wf-saved-library-banner" style={styles.noticeBox}>
                      <Text style={styles.bodyText}>
                        Đã lưu vào kho giáo án: {savedTemplateInfo?.templateName || templateNameInput.trim() || 'Giáo án mới'}
                        {savedTemplateInfo?.templateVersion ? ` (v${savedTemplateInfo.templateVersion})` : ''}.
                      </Text>
                      <Text style={styles.caption}>
                        Giáo án đã được lưu trong kho. Lịch đang sử dụng chưa thay đổi. Mở Kho giáo án để bấm Áp dụng khi bạn sẵn sàng.
                      </Text>
                      
                    </View>
                  ) : null}

                  {draft.status === 'MEAL_PLAN_SAVED' ? (
                    <View testID="wf-meal-plan-saved-banner" style={styles.noticeBox}>
                      <Text style={styles.bodyText}>
                        Đã lưu giáo án: {savedMealPlanInfo?.title || templateNameInput.trim() || 'Giáo án mới'}.
                      </Text>
                      <Text style={styles.caption}>
                        Đây là bản tham khảo độc lập; chưa ghi vào Food Log, chưa đổi Nutrition Target và chưa đặt làm thực đơn đang áp dụng.
                      </Text>
                      {(savedMealPlanInfo?.validationStatus ?? validationStatus) === 'UNVERIFIED' ? (
                        <Text testID="wf-meal-plan-saved-unverified-note" style={styles.warningText}>
                          Cảnh báo: Bản lưu vẫn giữ nguyên trạng thái UNVERIFIED (chưa xác minh đầy đủ dị ứng/nguồn thực phẩm).
                        </Text>
                      ) : null}
                      
                    </View>
                  ) : null}

                  {isNutritionMealPlan && !isTerminal ? (
                    capabilities?.nutritionMealPlanSaveEnabled ? (
                      <View testID="wf-meal-plan-save-panel" style={{ gap: spacing.xs }}>
                        <View testID="wf-meal-plan-reference-disclaimer" style={styles.noticeBox}>
                          <Text style={styles.caption}>
                            Lưu thành giáo án tham khảo độc lập (có thể lưu nhiều bản chồng ngày). Thao tác này không ghi Food Log, không sửa Nutrition Target và không tự áp dụng.
                            {validationStatus === 'UNVERIFIED'
                              ? ' Cảnh báo UNVERIFIED và các findings sẽ được giữ nguyên trên bản lưu.'
                              : ''}
                          </Text>
                        </View>
                        <Text style={styles.label}>Tên giáo án</Text>
                        <TextInput
                          testID="wf-meal-plan-title-input"
                          accessibilityLabel="Tên giáo án"
                          value={templateNameInput}
                          onChangeText={setTemplateNameInput}
                          placeholder="Ví dụ: Thực đơn giữ cơ tuần 1"
                          placeholderTextColor={palette.textSecondary}
                          editable={!submitting}
                          style={styles.input}
                        />
                        {dirty ? (
                          <Text testID="wf-meal-plan-dirty-warning" style={styles.warningText}>
                            Bạn có chỉnh sửa chưa lưu vào bản nháp. Hãy bấm &quot;Cập nhật bản nháp&quot; và &quot;Tính &amp; kiểm chứng lại&quot; trước khi lưu bản tham khảo.
                          </Text>
                        ) : null}
                        {(() => {
                          const mealPlanSaveableStatus =
                            !mealPlanValidationPending &&
                            ((draft.status === 'DRAFT_READY' && validationStatus === 'VALIDATED') ||
                              ((draft.status === 'DRAFT_READY' || draft.status === 'NEEDS_INPUT') &&
                                validationStatus === 'UNVERIFIED'));
                          const mealPlanAcceptDisabled =
                            !mealPlanSaveableStatus ||
                            submitting ||
                            dirty;
                          return (
                            <>
                              <Pressable
                                testID="wf-meal-plan-accept-btn"
                                accessibilityRole="button"
                                accessibilityLabel="Lưu giáo án"
                                accessibilityState={{ disabled: mealPlanAcceptDisabled }}
                                disabled={mealPlanAcceptDisabled}
                                onPress={() => {
                                  if (mealPlanAcceptDisabled) return;
                                  const trimmedTitle = templateNameInput.trim() || undefined;
                                  void runCommand(
                                    'DECIDE',
                                    { action: 'ACCEPT', templateName: trimmedTitle },
                                    (key, rev, sig, scope) =>
                                      aiAgentApi.decideWorkflowDraft(
                                        draft.draftId,
                                        {
                                          expectedRevision: rev,
                                          commandKey: key,
                                          action: 'ACCEPT',
                                          templateName: trimmedTitle,
                                        },
                                        { signal: sig, scope },
                                      ),
                                  );
                                }}
                                style={[styles.primaryBtn, mealPlanAcceptDisabled && styles.disabled]}
                              >
                                <Text style={styles.primaryBtnText}>Lưu giáo án</Text>
                              </Pressable>
                              {!mealPlanSaveableStatus ? (
                                <Text testID="wf-meal-plan-save-blocked-caption" style={styles.caption}>
                                  {mealPlanValidationPending
                                    ? 'Bản nháp đã chỉnh sửa; cần bấm "Tính & kiểm chứng lại" trước khi lưu bản tham khảo.'
                                    : validationStatus === 'CONFLICT_DETECTED' || validationStatus === 'BLOCKED' || validationStatus === 'ERROR'
                                      ? `Không thể lưu khi đang có xung đột/lỗi (${validationStatus}). Hãy xử lý trước.`
                                      : 'Thực đơn cần ở trạng thái VALIDATED hoặc UNVERIFIED (đã kiểm chứng) để lưu bản tham khảo.'}
                                </Text>
                              ) : null}
                            </>
                          );
                        })()}
                      </View>
                    ) : (
                      <View testID="wf-meal-plan-save-boundary-notice" style={styles.noticeBox}>
                        <Text style={styles.caption}>
                          Bản nháp thực đơn đang ở chế độ xem trước &amp; chỉnh sửa (nutritionMealPlanSaveEnabled = false). Chức năng lưu thực đơn chính thức độc lập chưa được mở; các chỉnh sửa chỉ lưu trên bản nháp và không ghi vào Food Log, Nutrition Target hoặc Kho giáo án.
                        </Text>
                      </View>
                    )
                  ) : null}

                  {!isNutritionMealPlan && !isTerminal && !isNoOp && (draft.status === 'DRAFT_READY' || (isPlanRange && Object.keys(daysMap).length > 0)) ? (
                    <View style={{ gap: spacing.xs }}>
                      {editExpanded ? (
                        <>
                          <Text style={styles.label}>Tên giáo án khi lưu vào kho (tùy chọn)</Text>
                          <TextInput
                            testID="wf-template-name-input"
                            accessibilityLabel="Tên giáo án khi lưu vào kho"
                            value={templateNameInput}
                            onChangeText={setTemplateNameInput}
                            placeholder="Nhập tên giáo án"
                            placeholderTextColor={palette.textSecondary}
                            editable={!submitting}
                            style={styles.input}
                          />
                        </>
                      ) : (
                        <Text testID="wf-suggested-template-name" style={styles.caption}>
                          Tên bản lưu dự kiến: {templateNameInput.trim() || 'Tự động đặt tên khi lưu'}
                        </Text>
                      )}
                      {sourceVersions.sourceKind === 'TEMPLATE' && sourceVersions.templateKind === 'DATED_RANGE' ? (
                        <View style={styles.rowGap}>
                          <Pressable
                            testID="wf-save-mode-new"
                            accessibilityRole="button"
                            onPress={() => setSaveMode('SAVE_AS_NEW_TEMPLATE')}
                            style={[styles.dayTab, saveMode === 'SAVE_AS_NEW_TEMPLATE' && styles.dayTabActive]}
                          >
                            <Text style={styles.caption}>Lưu thành bản mới</Text>
                          </Pressable>
                          <Pressable
                            testID="wf-save-mode-update"
                            accessibilityRole="button"
                            onPress={() => setSaveMode('UPDATE_SOURCE_TEMPLATE')}
                            style={[styles.dayTab, saveMode === 'UPDATE_SOURCE_TEMPLATE' && styles.dayTabActive]}
                          >
                            <Text style={styles.caption}>Cập nhật bản nguồn</Text>
                          </Pressable>
                        </View>
                      ) : null}
                      {dirty ? (
                        <Text testID="wf-dirty-save-warning" style={styles.warningText}>
                          Bạn có chỉnh sửa chưa cập nhật. Hãy bấm &quot;Cập nhật bản nháp&quot; trước khi lưu vào kho.
                        </Text>
                      ) : null}
                      {(() => {
                        const saveEnabledByServer =
                          (draft.workflowType === 'PLAN_DAY_PATCH' && Boolean(capabilities?.planDayPatchSaveEnabled)) ||
                          (draft.workflowType === 'PLAN_RANGE_CREATE' && Boolean(capabilities?.planRangeSaveEnabled));
                        const rangeValidationReady =
                          draft.workflowType !== 'PLAN_RANGE_CREATE' ||
                          (draft.status === 'DRAFT_READY' && validationStatus === 'PASSED' && !wf22ValidationPending);
                        const acceptDisabled =
                          !saveEnabledByServer ||
                          !rangeValidationReady ||
                          (isPlanRange && rangeDaysMissingTime) ||
                          submitting ||
                          dirty;
                        return (
                          <>
                            {isPlanRange && rangeDaysMissingTime && !isTerminal ? (
                              <View testID="wf-range-quick-time-box" style={{ gap: 6, marginBottom: spacing.xs }}>
                                <Text style={styles.caption}>Chọn nhanh giờ tập mặc định để lưu vào kho:</Text>
                                <View style={styles.rowGap}>
                                  {['07:00', '18:00', '19:00'].map((t) => (
                                    <Pressable
                                      key={`wf-qtime-${t}`}
                                      testID={`wf-range-quick-time-${t}`}
                                      accessibilityRole="button"
                                      accessibilityLabel={`Đặt giờ ${t}`}
                                      disabled={submitting}
                                      onPress={() => {
                                        void runCommand('CLARIFY', { quickTime: t }, async (key, rev, sig, scope) => {
                                          let curRev = rev;
                                          let step = 0;
                                          for (const [iso, dayVal] of Object.entries(daysMap)) {
                                            const rDay = dayVal as unknown as PlanRangeDay | undefined;
                                            if (rDay && !rDay.isRestDay && Array.isArray(rDay.exercises) && rDay.exercises.length > 0) {
                                              const exerciseOps = rDay.exercises
                                                .filter((ex) => ex?.itemId && (!ex.time || String(ex.time).trim() === ''))
                                                .map((ex) => ({ op: 'UPDATE_ITEM', itemId: ex.itemId, time: t }));
                                              if (exerciseOps.length > 0) {
                                                const patched = await aiAgentApi.patchWorkflowDraft(
                                                  draft.draftId,
                                                  {
                                                    expectedRevision: curRev,
                                                    commandKey: `${key}-t${++step}`,
                                                    patchType: 'EDIT_PLAN_RANGE_DAY',
                                                    changes: { rangeDayUpdates: { date: iso, exerciseOps } },
                                                  },
                                                  { signal: sig, scope },
                                                );
                                                curRev = patched.revision;
                                              }
                                            }
                                          }
                                          return aiAgentApi.clarifyWorkflowDraft(
                                            draft.draftId,
                                            {
                                              expectedRevision: curRev,
                                              commandKey: `${key}-reval`,
                                              clarificationType: 'REVALIDATE_PLAN_RANGE',
                                              selection: {},
                                            },
                                            { signal: sig, scope },
                                          );
                                        });
                                      }}
                                      style={[styles.dayTab, submitting && styles.disabled]}
                                    >
                                      <Text style={styles.caption}>{t}</Text>
                                    </Pressable>
                                  ))}
                                </View>
                              </View>
                            ) : null}
                            <Pressable
                              testID="wf-accept-btn"
                              accessibilityRole="button"
                              accessibilityLabel="Xác nhận lưu vào kho"
                              accessibilityState={{ disabled: acceptDisabled }}
                              disabled={acceptDisabled}
                              onPress={() => {
                                if (acceptDisabled) return;
                                const trimmedName = templateNameInput.trim();
                                void runCommand(
                                  'DECIDE',
                                  { action: 'ACCEPT', saveMode, templateName: trimmedName || undefined },
                                  (key, rev, sig, scope) =>
                                    aiAgentApi.decideWorkflowDraft(
                                      draft.draftId,
                                      {
                                        expectedRevision: rev,
                                        commandKey: key,
                                        action: 'ACCEPT',
                                        saveMode,
                                        templateName: trimmedName || undefined,
                                      },
                                      { signal: sig, scope },
                                    ),
                                );
                              }}
                              style={[styles.primaryBtn, acceptDisabled && styles.disabled]}
                            >
                              <Text style={styles.primaryBtnText}>Xác nhận lưu vào kho</Text>
                            </Pressable>
                            {canToggleEdit ? (
                              <Pressable
                                testID="wf-toggle-edit-btn"
                                accessibilityRole="button"
                                accessibilityLabel="Chỉnh sửa thông số"
                                disabled={submitting}
                                onPress={() => setEditExpanded((prev) => !prev)}
                                style={[styles.secondaryBtn, submitting && styles.disabled]}
                              >
                                <Text style={styles.secondaryBtnText}>
                                  {editExpanded ? 'Ẩn chỉnh sửa' : 'Chỉnh sửa'}
                                </Text>
                              </Pressable>
                            ) : null}
                            {!saveEnabledByServer ? (
                              <Text testID="wf-save-disabled-caption" style={styles.caption}>
                                Tính năng lưu giáo án vào kho hiện đang tắt trên máy chủ.
                              </Text>
                            ) : !rangeValidationReady ? (
                              <Text testID="wf-save-validation-caption" style={styles.caption}>
                                Cần kiểm chứng lại giáo án đạt trạng thái hợp lệ trước khi lưu vào kho.
                              </Text>
                            ) : null}
                          </>
                        );
                      })()}
                    </View>
                  ) : null}

                </View>
              </>
            ) : null}
          </ScrollView>

          {confirmDiscardOpen ? (
            <View testID="wf-discard-confirm" style={styles.discardOverlay}>
              <View style={styles.discardBox}>
                <Text style={styles.sectionTitle}>Bỏ chỉnh sửa chưa lưu?</Text>
                <Text style={styles.caption}>
                  Các thay đổi bạn vừa nhập trên bản nháp chưa được gửi lên máy chủ.
                </Text>
                <View style={styles.rowGap}>
                  <Pressable
                    testID="wf-discard-stay"
                    accessibilityRole="button"
                    onPress={() => setConfirmDiscardOpen(false)}
                    style={[styles.secondaryBtn, { flex: 1 }]}
                  >
                    <Text style={styles.secondaryBtnText}>Tiếp tục sửa</Text>
                  </Pressable>
                  <Pressable
                    testID="wf-discard-leave"
                    accessibilityRole="button"
                    onPress={handleConfirmDiscard}
                    style={[styles.secondaryDangerBtn, { flex: 1 }]}
                  >
                    <Text style={styles.dangerBtnText}>Bỏ thay đổi</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.canvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
    backgroundColor: '#FFFFFF',
  },
  title: { ...typography.h3, color: palette.textPrimary },
  closeBtn: {
    minHeight: 44,
    minWidth: 64,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
  },
  closeBtnText: { ...typography.body, color: palette.primary, fontWeight: '600' },
  scrollContent: { padding: spacing.md, gap: spacing.md, paddingBottom: 40 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  noticeBox: {
    backgroundColor: '#F5F3FC',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.sm,
    gap: 4,
  },
  sectionTitle: { ...typography.label, color: palette.textPrimary, fontWeight: '600' },
  label: { ...typography.caption, color: palette.textPrimary, fontWeight: '600' },
  bodyText: { ...typography.bodySmall, color: palette.textPrimary },
  caption: { ...typography.caption, color: palette.textSecondary },
  warningText: { ...typography.bodySmall, color: '#9A5B00' },
  dangerText: { ...typography.bodySmall, color: palette.dangerText },
  centerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm },
  rowGap: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  dayTabs: { gap: spacing.xs, paddingVertical: 4 },
  dayTab: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.canvas,
  },
  dayTabActive: { borderColor: palette.primary, backgroundColor: '#F2EEFC' },
  itemRow: {
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: palette.border,
    gap: 2,
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    color: palette.textPrimary,
    backgroundColor: palette.canvas,
  },
  primaryBtn: {
    minHeight: 44,
    borderRadius: radius.sm,
    backgroundColor: palette.primary,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  primaryBtnText: { ...typography.bodySmall, color: '#FFFFFF', fontWeight: '600' },
  secondaryBtn: {
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.primary,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  secondaryBtnText: { ...typography.bodySmall, color: palette.primary, fontWeight: '600' },
  secondaryDangerBtn: {
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.dangerText,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  dangerBtnText: { ...typography.bodySmall, color: palette.dangerText, fontWeight: '600' },
  optionBtn: {
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.canvas,
    padding: spacing.sm,
    gap: 2,
  },
  optionBtnText: { ...typography.bodySmall, color: palette.textPrimary, fontWeight: '600' },
  disabled: { opacity: 0.45 },
  discardOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(37, 34, 58, 0.45)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  discardBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  popupOverlayRoot: {
    flex: 1,
    backgroundColor: '#25203880',
    justifyContent: 'center',
    alignItems: 'center',
  },
  popupSafeWrap: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  popupCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '86%',
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: colors.neutral[0],
  },
  popupHeader: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: 1,
    borderColor: colors.neutral[200],
  },
  popupTitle: {
    ...typography.h3,
    color: colors.neutral[900],
    flex: 1,
  },
  popupCloseBtn: {
    width: layout.minimumTouchTarget,
    height: layout.minimumTouchTarget,
    borderRadius: 22,
    backgroundColor: colors.neutral[50],
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupBody: {
    padding: 12,
    gap: 12,
    paddingBottom: 20,
  },
});
