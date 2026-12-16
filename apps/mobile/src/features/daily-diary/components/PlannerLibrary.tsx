import { previewSchedule } from '../previewSchedule';
import { aiAgentApi } from '@/services/aiAgentApi';
import { usePlannerSession } from '../PlannerSession';
import { templateSubtitle } from '../templatePeriod';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, Modal, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { createCommandKey } from '@/services/coachingApi';
import { monthlyPlannerApi, type PlannerTemplate } from '@/services/monthlyPlannerApi';
import { applyRangeAt, applyContentScope, plannerDisplayName } from '../plannerPresentation';
import { plannerLibraryApi } from '@/services/plannerLibraryApi';
import { PlannerDaySummary } from './PlannerDaySummary';
import { ApiError } from '@/types/auth';
import { DatePickerModal } from '@/components/ui/DatePickerModal';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { spacing, layout, iconSize } from '@/design-system/tokens/spacing';
import { radius } from '@/design-system/tokens/radius';
import { normalizeTemplateDay, readOnlyTimeline, richPlannerMeal, withPlannerMealTimes, type PlannerDayDraft } from '../plannerDraft';
import {
  hasPlannerContent,
  plannerTemplateDaysError,
  resolveDatedApplyScopePreview,
  resolveTemplateSelectionState,
} from '../monthlyPlanner';
import { monthlyPlannerErrorMessage, plannerOperationErrorMessage } from '../monthlyPlannerErrors';
import { getTodayInTimezone, resolveDiaryTimezone } from '../dailyDiaryCalendar';
import {
  addDaysIso,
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
  | { id: string; kind: 'apply'; source?: 'NUTRITION'; body: Parameters<typeof monthlyPlannerApi.apply>[1] };

const workoutOnly = (template: PlannerTemplate) =>
  template.librarySource !== 'NUTRITION' && applyContentScope(template) === 'lịch tập';

function workoutRange(template: PlannerTemplate, timezone: string, chosen?: string) {
  const dated = template.templateKind === 'DATED_RANGE';
  const zone = resolveDiaryTimezone(dated ? template.timezone ?? timezone : timezone);
  const today = getTodayInTimezone(zone);
  const remaining = !chosen && dated && !!template.startDate && template.startDate < today &&
    Object.entries(template.days).some(([date,day])=>date >= today && hasPlannerContent(day));
  const start = chosen || (remaining || !dated ? today : template.startDate || '');
  return { start, remaining, zone, today, valid:start >= today && !!applyRangeAt(template,start,remaining) };
}

async function checkApply(template:PlannerTemplate, start:string, remaining:boolean, zone:string,
  currentMonth:string, live:()=>boolean) {
  const range = applyRangeAt(template,start,remaining);
  if (!range?.endExclusive || start < getTodayInTimezone(resolveDiaryTimezone(zone))) {
    throw new Error('Chọn ngày bắt đầu hợp lệ.');
  }
  const binding = getAuthSessionBinding();
  const scope = resolveDatedApplyScopePreview(range, currentMonth, start);
  const [months,selection,source,schedule] = await Promise.all([
    Promise.all(scope.affectedMonths.map(month=>monthlyPlannerApi.month(month,binding))),
    monthlyPlannerApi.activeSelection(binding),
    plannerLibraryApi.detail(template,binding),
    previewSchedule(start,range.endExclusive,zone,{...binding,shouldContinue:live}),
  ]);
  if (!live()) throw new Error('Phiên đã thay đổi.');
  if (schedule.blocked.length) throw new Error('Đã có buổi đang tập hoặc hoàn thành ngày '+
    schedule.blocked.map(formatDisplayDateVi).join(', ')+'. Chọn khoảng khác.');
  if (source.version !== template.version || source.id !== template.id) {
    throw new Error('Giáo án đã thay đổi. Mở lại kho để cập nhật.');
  }
  const missing = workoutOnly(template) ? [] : Object.values(range.days).flatMap(day => day.meals
    .filter(meal => !meal.time && (meal.food || meal.kcal || day.nutritionDay))
    .map(meal => meal.suggestedTime || richPlannerMeal(day,meal.itemId)?.suggestedTime));
  if (missing.some(time=>!time)) throw new Error('Chưa có giờ gợi ý. Hãy chỉnh giờ trong kho hoặc cập nhật máy chủ.');
  const busyDays=source.sourceMetadata?.busyDays;
  if (source.sourceMetadata?.qaPreview && Array.isArray(busyDays) && Object.entries(range.days).some(([date,day])=>
    day.exercises.length && busyDays.includes(new Date(Date.parse(date)).getUTCDay() || 7))) {
    throw new Error('Lịch tập trùng ngày bận. Hãy chọn ngày bắt đầu khác.');
  }
  return {
    conflicts:template.librarySource === 'NUTRITION' ? months.flatMap(month=>Object.entries(month.days ?? {}).flatMap(([key,day])=>{
      const date=month.month+'-'+key.padStart(2,'0');
      return date>=start && date<range.endExclusive! && hasPlannerContent(day) ? [date] : [];
    })).sort() : [],
    needsTimes:missing.length > 0, versions:Object.fromEntries(months.map(m=>[m.month,m.version])),
    selectionVersion:selection.active ? selection.selectionVersion : 0,
  };
}

const previewFailure = (error:unknown) => error instanceof Error && !(error instanceof ApiError)
  ? error.message : plannerOperationErrorMessage(error,'preview');

export function usePlannerLibrary({
  onApplied, onRangeCommitted,
}: {
  onRangeCommitted?: (start: string, end: string, first: string, months: string[]) => void;
  onApplied: (month: string, affectedMonths?: string[], appliedStartDate?: string) => void;
}) {
  const { user, activeCapability } = useAuth();
  const session = usePlannerSession();
  const selectedStudent = !!session?.relationshipId || (!!session?.subject && session.subject !== user?.id);
  const client = useQueryClient();
  const binding = getAuthSessionBinding();
  const live = useDiaryScope(`${user?.id}:${activeCapability}:library:${session?.relationshipId}:${session?.subject}`);
  const key = ['monthly-planner-templates', user?.id, binding.authEpoch, binding.capabilityEpoch, 'unified'];
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => plannerLibraryApi.list(binding, activeCapability === 'STUDENT', signal), gcTime: 0 });
  const capabilities = useQuery({
    queryKey: [...key, 'workflow-capabilities'],
    queryFn: ({ signal }) => aiAgentApi.getWorkflowCapabilities({ scope: binding, signal }),
    enabled: activeCapability === 'STUDENT' && !!user?.id,
    gcTime: 0,
    retry: false,
  });
  const datedApply = capabilities.isSuccess && !capabilities.isFetching &&
    capabilities.data?.datedPlannerApplyEnabled === true;
  const timezone = resolveDiaryTimezone(user?.timezone);
  const currentMonth = getTodayInTimezone(timezone).slice(0, 7);
  const activeSelectionQuery = useActivePlannerSelection(user?.id ?? '', activeCapability === 'STUDENT');
  const owner = `${user?.id}:${activeCapability}:${binding.authEpoch}:${binding.capabilityEpoch}`;
  const [detailOwner, setDetailOwner] = useState(owner);
  const [storedDetail, setDetail] = useState<PlannerTemplate | null>(null);
  const detail = detailOwner === owner ? storedDetail : null;
  const [discard, setDiscard] = useState(false);
  const viewedKey = useRef<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [loadingOwner, setLoadingOwner] = useState<string | null>(null);
  const loadingDetail = loadingOwner === owner;
  const detailRequest = useRef(0);
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [storedApplyConfirm, setStoredApplyConfirm] = useState<{ owner: string; template: PlannerTemplate } | null>(null);
  const applyConfirm = storedApplyConfirm?.owner === owner ? storedApplyConfirm.template : null;
  const setApplyConfirm = useCallback((template: PlannerTemplate | null) => setStoredApplyConfirm(template ? { owner, template } : null), [owner]);
  const [keepRemaining, setKeepRemaining] = useState(false);
  const [applyStartDate, setApplyStartDate] = useState('');
  const [startPickerOpen, setStartPickerOpen] = useState(false);
  const [applyAttempt, setApplyAttempt] = useState(0);
  const [useSuggestedTimes, setUseSuggestedTimes] = useState(false);
  const [storedApplyPreview, setApplyPreview] = useState<{ signature: string; needsTimes: boolean; conflicts: string[]; versions: Record<string, number>; selectionVersion: number } | null>(null);
  const [storedPreviewError, setApplyPreviewError] = useState<{ signature: string; message: string } | null>(null);
  const applySignature = JSON.stringify([owner, applyConfirm?.id, applyStartDate, keepRemaining, applyAttempt]);
  const shiftedApply = useMemo(() => applyConfirm ? applyRangeAt(applyConfirm, applyStartDate, keepRemaining) : null, [applyConfirm, applyStartDate, keepRemaining]);
  const applyPreview = storedApplyPreview?.signature === applySignature ? storedApplyPreview : null;
  const applyPreviewError = storedPreviewError?.signature === applySignature ? storedPreviewError.message : null;
  const applyZone = applyConfirm?.templateKind === 'DATED_RANGE' && applyConfirm.timezone ? applyConfirm.timezone : timezone;
  const startValid = Boolean(shiftedApply && applyStartDate >= getTodayInTimezone(resolveDiaryTimezone(applyZone)));
  const [chosenStart,chooseStart] = useState<{key:string;date:string}>();
  const workoutKey = JSON.stringify([owner,detail?.id,detail?.version]);
  const range = detail && workoutOnly(detail) ? workoutRange(detail,timezone,
    chosenStart?.key === workoutKey ? chosenStart.date : undefined) : null;
  useEffect(() => {
    let current = true;
    if (!startValid || !applyConfirm) return;
    void checkApply(applyConfirm,applyStartDate,keepRemaining,applyZone,currentMonth,()=>current && live())
      .then(preview=>{if(current && live()) setApplyPreview({...preview,signature:applySignature});})
      .catch(error=>{if(current && live()) setApplyPreviewError({signature:applySignature,message:previewFailure(error)});});
    return () => { current = false; };
  },[applySignature,startValid,applyConfirm,applyStartDate,keepRemaining,applyZone,currentMonth,live]);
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
  const [savedNotice, setSavedNotice] = useState<{ owner: string; id: string } | null>(null);
  useEffect(() => {
    if (!savedNotice) return;
    const timer = setTimeout(() => setSavedNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [savedNotice]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const pendingRef = useRef<Operation | null>(null);
  const [pending, setPending] = useState<Operation | null>(null);
  const setOperation = (operation: Operation | null) => { pendingRef.current = operation; setPending(operation); };

  const hasUnsavedChanges = useMemo(() => {
    if (!detail || !savedSnapshot) return false;
    if (!detail.version && detail.templateKind === "DATED_RANGE") return true;
    return JSON.stringify({ name: detail.name, days: detail.days, startDate: detail.startDate, endExclusive: detail.endExclusive, templateKind: detail.templateKind }) !== savedSnapshot;
  }, [detail, savedSnapshot]);

  const getApplyBlockedReason = useCallback((template: PlannerTemplate, fromDetail = false): string | null => {
    if (!datedApply) return 'Chưa thể áp dụng giáo án theo khoảng ngày.';
    if (selectedStudent) return 'Chọn Lịch của tôi trong Cá nhân hóa để áp dụng giáo án cá nhân.';
    if (activeCapability !== 'STUDENT') {
      return 'Hoàn thiện hồ sơ cá nhân để áp dụng giáo án.';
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
    return null;
  }, [datedApply, selectedStudent, activeCapability, activeSelectionQuery.isPending, activeSelectionQuery.isError, hasUnsavedChanges]);

  const requestApply = (template: PlannerTemplate, fromDetail = false) => {
    if (lock.current || pendingRef.current || !live()) return;
    const reason = getApplyBlockedReason(template, fromDetail);
    if (reason) {
      setMessage(reason);
      return;
    }
    if (workoutOnly(template)) {
      if (!range?.valid || template.id !== detail?.id) { setMessage('Chọn ngày bắt đầu mới cho giáo án.'); return; }
      return run('apply',template);
    }
    setMessage(null);
    setApplyAttempt(value => value + 1);
    const today = getTodayInTimezone(resolveDiaryTimezone(template.templateKind === 'DATED_RANGE' && template.timezone ? template.timezone : timezone));
    setKeepRemaining(false);
    setApplyStartDate(template.templateKind === 'DATED_RANGE' && template.startDate ? template.startDate : today);
    setUseSuggestedTimes(false);
    setApplyConfirm(template);
  };

  const run = async (action: 'save' | 'apply', template: PlannerTemplate) => {
    if (lock.current || !live()) return;
    if (action === 'apply' && !datedApply) return;
    if (!pendingRef.current && action === 'save') {
      const error = plannerTemplateDaysError(template.days, template.templateKind === 'DATED_RANGE');
      if (!template.name.trim() || error) { setMessage(error ?? 'Nhập tên giáo án.'); return; }
    }
    lock.current = true; setBusy(true); setMessage(null); setSavedNotice(null);
    try {
      if (!pendingRef.current) {
        if (action === 'apply') {
          const effectiveTimezone = template.templateKind === 'DATED_RANGE' && template.timezone ? template.timezone : timezone;
          const direct = workoutOnly(template);
          const start = direct ? range?.start : applyStartDate;
          const remaining = direct ? !!range?.remaining : keepRemaining;
          const shifted = start && applyRangeAt(template,start,remaining);
          if (!shifted || !start || start < getTodayInTimezone(effectiveTimezone)) {
            setMessage('Chọn ngày bắt đầu hợp lệ.'); return;
          }
          let preview = applyPreview;
          if (direct) {
            try {
              const checked = await checkApply(template,start,remaining,effectiveTimezone,currentMonth,live);
              if (!live()) return;
              preview = {...checked,signature:applySignature};
            } catch (error) {
              if (live()) {
                setMessage(previewFailure(error));
                void client.invalidateQueries({queryKey:key});
                void client.invalidateQueries({queryKey:['monthly-planner-month']});
              }
              return;
            }
          }
          if (!preview || preview.signature !== applySignature || (preview.needsTimes && !useSuggestedTimes)) return;
          const primaryMonth = resolveDatedApplyScopePreview(shifted,currentMonth,start).affectedMonths[0];
          const expectedMonthVersions = preview.versions;
          const primaryExpectedVersion = expectedMonthVersions[primaryMonth] ?? 0;
          const expectedSelectionVersion = preview.selectionVersion;
          setOperation({
            kind: 'apply',
            source: template.librarySource,
            id: template.id,
            body: {
              expectedVersion: primaryExpectedVersion,
              templateVersion: template.version,
              month: primaryMonth,
              timezone: effectiveTimezone,
              commandKey: createCommandKey(),
              expectedSelectionVersion,
              expectedMonthVersions,
              scopeMode: remaining ? 'FROM_TODAY' : 'REPLACE_ALL', startDate: start, replaceConfirmed: true,
              ...(preview.needsTimes ? { useSuggestedTimes: true } : {}),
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
        const applied = await plannerLibraryApi.apply(operation.id, operation.body, operation.source);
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
        await client.invalidateQueries({ queryKey: ['planner-proposals'] });
        if (live()) {
          const start = applied.activeSelection?.appliedStartDate;
          const range = operation.body.startDate && applyRangeAt(template, operation.body.startDate, operation.body.scopeMode === 'FROM_TODAY');
          if (onRangeCommitted && range && range.startDate && range.endExclusive) {
            const keys = Object.keys(range.days).sort();
            const first = keys.find(date => range.days[date].exercises.length || range.days[date].meals.some(meal => meal.food || meal.time || meal.kcal)) ??
              keys.find(date => hasPlannerContent(range.days[date]));
            onRangeCommitted(range.startDate, range.endExclusive, first ?? range.startDate, updatedMonths.map(m => m.month));
          } else if (operation.body.startDate && start) onApplied(applied.month, updatedMonths.map(item => item.month), start);
          else onApplied(applied.month, updatedMonths.map(item => item.month));
        }
      } else {
        const saved = await monthlyPlannerApi.saveTemplate(operation.id, operation.body);
        if (saved.id !== operation.id || saved.version !== operation.body.expectedVersion + 1) {
          throw new Error('Unexpected planner save receipt');
        }
        if (!live()) return;
        setOperation(null);
        if (operation.body.expectedVersion > 0) {
          restoreView(saved);
          setSavedSnapshot(JSON.stringify({ name: saved.name, days: saved.days, startDate: saved.startDate, endExclusive: saved.endExclusive, templateKind: saved.templateKind }));
        } else {
          setSelectedKey(null);
          setDayDraft(null);
          setDetail(null);
          setSavedSnapshot(null);
          setEditing(false);
        }
        setSavedNotice({ owner, id: saved.id });
        client.setQueryData<PlannerTemplate[]>(key, previous => {
          const rest = (previous ?? []).filter(item => item.id !== saved.id);
          return [saved, ...rest];
        });
        void client.invalidateQueries({ queryKey: key });
        void client.invalidateQueries({ queryKey: ['monthly-planner-active-selection'] });
      }
    } catch (error) {
      if (!live()) return;
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408) {
        setOperation(null);
        if (action === 'apply') {
          setMessage(plannerOperationErrorMessage(error, 'apply'));
          if (error.status === 409) setApplyAttempt(value => value + 1);
        }
        if (error.status === 409) {
          setMessage(action === 'apply' ? plannerOperationErrorMessage(error, 'apply') : 'Giáo án đã thay đổi. Bản đang sửa được giữ lại.');
          void client.invalidateQueries({ queryKey: ['monthly-planner-active-selection'] });
          void client.invalidateQueries({ queryKey: ['monthly-planner-month'] });
          void client.invalidateQueries({ queryKey: key });
        } else if (action !== 'apply') {
          setMessage(error.status === 404 ? 'Không tìm thấy giáo án. Vui lòng tải lại kho.'
            : monthlyPlannerErrorMessage(error));
        }
      } else {
        const reason = error instanceof ApiError && error.status >= 500 ? 'Máy chủ gặp lỗi.' : 'Chưa thể xác nhận với máy chủ.';
        setMessage(action === 'apply' ? plannerOperationErrorMessage(error, 'apply')
          : `${reason} Chưa xác định thao tác đã hoàn tất. Bấm Thử lại để kiểm tra cùng thao tác.`);
      }
    } finally {
      lock.current = false;
      if (live()) setBusy(false);
    }
  };

  const canClose = () => !lock.current && !pendingRef.current;
  const frozen = busy || Boolean(pending);

  const [queryText, setQueryText] = useState({ owner, value: '' });
  const search = queryText.owner === owner ? queryText.value : '';
  const setSearch = (value: string) => setQueryText({ owner, value });
  const createTemplate = () => {
    detailRequest.current++;
    setLoadingOwner(null);
    setDetailOwner(owner);
    viewedKey.current = null; setDiscard(false);
    setEditing(true);
    const empty: PlannerTemplate = { id: createCommandKey(), name: '', version: 0, days: {} };
    setDetail(empty);
    setSavedSnapshot(JSON.stringify({ name: empty.name, days: empty.days, startDate: empty.startDate, endExclusive: empty.endExclusive, templateKind: empty.templateKind }));
    setSelectedKey(null);
    setDayDraft(null);
    setMessage(null);
  };

  const openTemplate = async (template: PlannerTemplate, edit = false) => {
    const requestId = ++detailRequest.current;
    setLoadingOwner(owner);
    setMessage(null);
    try {
      const loaded = plannerLibraryApi.needsDetail(template) ? await plannerLibraryApi.detail(template, binding) : template;
      if (!live() || requestId !== detailRequest.current) return;
      const cloned = JSON.parse(JSON.stringify(loaded)) as PlannerTemplate;
      setDetailOwner(owner);
      viewedKey.current = null; setDiscard(false);
      setDetail(cloned);
      setEditing(edit);
      setSavedSnapshot(JSON.stringify({ name: cloned.name, days: cloned.days, startDate: cloned.startDate, endExclusive: cloned.endExclusive, templateKind: cloned.templateKind }));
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
    viewedKey.current = dayKey;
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
  }, [setLoadingOwner,setEditing,setDetail,setSavedSnapshot]);

  const closeDayEditor = useCallback(() => {
    setSelectedKey(null);
    setDayDraft(null);
    setMessage(null);
  }, []);

  function restoreView(plan: PlannerTemplate) {
    const key = viewedKey.current;
    setDetail(plan);
    setSelectedKey(key);
    setDayDraft(key ? normalizeTemplateDay(plan.days[key], createCommandKey) : null);
    setEditing(false);
    setDiscard(false);
    setMessage(null);
  }

  function leaveEdit() {
    setOperation(null);
    if (detail && savedSnapshot && detail.version > 0) restoreView({ ...detail, ...JSON.parse(savedSnapshot) });
    else backToList();
  }

  function back() {
    if (lock.current) return;
    if (startPickerOpen) return setStartPickerOpen(false);
    if (applyConfirm) return setApplyConfirm(null);
    if (discard) return setDiscard(false);
    if (editing && dayDraft) return closeDayEditor();
    if (editing && detail && detail.version > 0) {
      if (hasUnsavedChanges) return setDiscard(true);
      return leaveEdit();
    }
    backToList();
  }

  const retryPending = () => {
    const operation = pendingRef.current;
    if (!operation) return;
    const template = detail ?? query.data?.find(row => row.id === operation.id);
    if (template) void run(operation.kind === 'apply' ? 'apply' : 'save', template);
  };

  const updateDayDraft = useCallback((nextDraft: PlannerDayDraft) => {
    nextDraft = withPlannerMealTimes(nextDraft);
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
  }, [selectedKey,setDetail]);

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
  }, [live,setDetail]);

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
  }, [live,setDetail]);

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
    canShareWithStudent: Boolean(user?.capabilities?.canCoach),
    activeCapability,
    timezone,
    query,
    selectedStudent,
    activeSelectionQuery,
    detail,
    editing,
    discard, setDiscard, leaveEdit, back,
    beginEdit: () => {
      setDayDraft(null);
      setEditing(true);
    },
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
    useSuggestedTimes, setUseSuggestedTimes, applyStartDate, setApplyStartDate, keepRemaining, setKeepRemaining, startPickerOpen, setStartPickerOpen, applyPreview, applyPreviewError, setApplyAttempt, startValid, shiftedApply, applySignature,
    requestApply, range, workoutKey, chooseStart,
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
    search, setSearch,
    openTemplate,
    backToList,
    closeDayEditor,
    setMessage,
    retryPending,
    savedNotice: savedNotice?.owner === owner ? savedNotice : null,
    isScopeLive: live,
    editorProps,
  };
}

export type PlannerLibraryController = ReturnType<typeof usePlannerLibrary>;

export function PlannerLibraryContent({
  controller,
  showBackToList = false,
  embeddedInSheet = false,
  onDraggingChange,
  cancelDragRef,
}: {
  controller: PlannerLibraryController;
  showDetailHeading?: boolean;
  showBackToList?: boolean;
  embeddedInSheet?: boolean;
  onDraggingChange?: (dragging: boolean) => void;
  cancelDragRef?: React.MutableRefObject<(() => void) | null>;
}) {
  const {
    activeCapability,
    query,
    selectedStudent,
    activeSelectionQuery,
    detail,
    editing,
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
    useSuggestedTimes, setUseSuggestedTimes, applyStartDate, setApplyStartDate, keepRemaining, setKeepRemaining, startPickerOpen, setStartPickerOpen, applyPreview, applyPreviewError, setApplyAttempt, startValid, shiftedApply, applySignature,
    confirmApply,
    cancelApply,
    getApplyBlockedReason,
    hasUnsavedChanges,
    message,
    busy,
    pending,
    frozen,
    search, setSearch,
    openTemplate,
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
  const { height: windowHeight, width: windowWidth, fontScale } = useWindowDimensions();
  const [menuId, setMenuId] = useState<string | null>(null);
  const menuItem = query.data?.find(item => item.id === menuId);
  const term = normalizeSearch(search);
  const results = query.data?.filter(item => normalizeSearch(plannerDisplayName(item)).includes(term));
  const stackedCards = fontScale > 1.3 || windowWidth < 360;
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
    if (datesInMonth.join() !== visibleDatedKeysRef.current.join()) {
      visibleDatedKeysRef.current = datesInMonth;
      dragController.refreshLayout();
    }
  }, [dragController]);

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

  const personalOnly = selectedStudent || activeCapability !== 'STUDENT';
  const selectionReady = !selectedStudent && activeCapability === 'STUDENT' && !activeSelectionQuery.isPending && !activeSelectionQuery.isError && Boolean(activeSelectionQuery.data);
  const detailSelectionMatch =
    detail && selectionReady ? resolveTemplateSelectionState(detail, activeSelectionQuery.data) : { isSelected: false, inSync: false, statusNote: null };
  const toast = controller.savedNotice && !editing && !applyConfirm &&
    (!detail || controller.savedNotice.id === detail.id) ? (
      <View testID="planner-save-toast" accessibilityRole="alert" style={styles.savedToast}>
        <AppIcon name="check" size={iconSize.medium} color={palette.primary} />
        <Text style={styles.appliedBadgeText}>Đã lưu giáo án</Text>
      </View>
    ) : null;
  const detailApplyReason = detail ? getApplyBlockedReason(detail, true) : null;

  return (
    <View ref={rootRef} collapsable={false} style={styles.root} testID="planner-library">
      {!detail ? toast : null}
      {message && !detail && !applyConfirm ? <Text accessibilityRole="alert" style={styles.note}>{message}</Text> : null}
      {loadingDetail ? <ActivityIndicator accessibilityLabel="Đang tải giáo án" /> : null}
      {pending && !busy && !applyConfirm && !editing && !detail ? <AppButton label="Thử lại" onPress={retryPending} /> : null}
      {detail ? <LibraryDetailShell footer={<LibraryFooter controller={controller} dragging={Boolean(dragState)} />} editing={editing || Boolean(applyConfirm) || embeddedInSheet} title="Chi tiết giáo án" action={<EditAction controller={controller} />} onClose={controller.back}>
        {toast}
        {message && !editing && !applyConfirm ? <Text testID="planner-detail-error" accessibilityRole="alert" style={styles.note}>{message}</Text> : null}
        <View pointerEvents={frozen ? 'none' : 'auto'} style={styles.detailForm}>
          {editing ? <PlannerField
            label="Tên giáo án"
            labelStyle={styles.templateNameLabel}
            value={detail.name}
            editable={!frozen}
            onChange={name => { if (!frozen) { controller.setMessage(null); setDetail({ ...detail, name }); } }}
          /> : <Text accessibilityRole="header" style={styles.detailHeading}>{plannerDisplayName(detail)}</Text>}
          {!editing && controller.range && !controller.selectedStudent && controller.activeCapability === 'STUDENT' && <>
            <Pressable testID="planner-apply-start-date" accessibilityRole="button" style={[styles.rangeButton,{minHeight:44}]}
              disabled={frozen} onPress={() => setStartPickerOpen(true)}>
              <AppIcon name="calendar" color={palette.primary} />
              <Text style={styles.syncNote}>{controller.range.valid ?
                (controller.range.remaining ? 'Giữ lịch còn lại từ ' : 'Bắt đầu ngày ') + formatDisplayDateVi(controller.range.start)
                : 'Giáo án đã hết hạn. Chọn ngày bắt đầu mới'}</Text>
            </Pressable>
            {startPickerOpen && <DatePickerModal visible title="Ngày bắt đầu" value={controller.range.valid ? controller.range.start : controller.range.today}
              minDate={controller.range.today} maxDate="2100-12-31" sessionKey={controller.workoutKey}
              onConfirm={date=>{controller.chooseStart({key:controller.workoutKey,date});setStartPickerOpen(false);}} onCancel={()=>setStartPickerOpen(false)} />}
          </>}
          {editing && (!detail.version || isDetailDatedRange) && <TemplatePeriod controller={controller} detail={detail} />}
          {detail.nutritionReference?.validationStatus === 'UNVERIFIED' || Object.values(detail.days).some(day => day.nutritionDay?.validationStatus === 'UNVERIFIED') ? <Text style={styles.note}>Dinh dưỡng chưa xác minh</Text> : null}
          {!editing && Boolean(detail.version) && isDetailDatedRange && detail.startDate && detail.endExclusive && templateSubtitle({ ...detail, name: plannerDisplayName(detail) }) ? (
            <Text testID="planner-dated-range-period" style={styles.note}>
              {`${formatDisplayDateVi(detail.startDate)} → ${formatDisplayDateVi(inclusiveEndFromExclusive(detail.endExclusive) ?? detail.endExclusive)} (${datedRangeDates.length} ngày)`}
            </Text>
          ) : null}
          {editing && <Text style={styles.note}>Chọn ngày để thêm bài tập hoặc bữa ăn.</Text>}
          {dragState ? <View testID="template-drag-shade" pointerEvents="none" style={styles.dragShade} /> : null}
          {isDetailDatedRange && datedStart && datedEnd ? (
            <DatedRangeCalendar
              startDate={datedStart}
              endExclusive={datedEnd}
              plannedByDate={datedPlannedByDate}
              selectedDate={selectedKey}
              drag={editing ? datedDragBindings : undefined}
              readOnly={!editing}
              showLegend={false}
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
        {hasUnsavedChanges ? (
          <Text testID="planner-unsaved-notice" style={styles.unsavedNote}>
            Có thay đổi chưa lưu.
          </Text>
        ) : null}
        {dragState ? <View ref={trashRef} collapsable={false} testID="template-drag-trash" onLayout={dragController.measureTrash}
          accessibilityLabel="Thả vào đây để xóa kế hoạch ngày đang kéo" accessibilityState={{ selected: dragState.overTrash }}
          style={[styles.trashTarget, { top: trashTop }, dragState.overTrash && styles.trashTargetActive]}>
          <AppIcon name="trash" color={dragState.overTrash ? palette.surface : palette.dangerText} size={iconSize.medium} />
          <Text style={[styles.trashLabel, dragState.overTrash && styles.trashLabelActive]}>{dragState.overTrash ? 'Thả tay để xác nhận xóa' : 'Kéo vào đây để xóa ngày'}</Text>
        </View> : null}
        {editing ? null : detailSelectionMatch.isSelected && detailSelectionMatch.inSync && !hasUnsavedChanges ? (
          <View
            testID={`template-detail-applied-${detail.id}`}
            accessibilityRole="text"
            accessibilityLabel={`${plannerDisplayName(detail)} đang sử dụng cho ${applyContentScope(detail)}`}
            style={styles.appliedBadge}
          >
            <AppIcon name="check" size={iconSize.small} color={palette.primary} />
            <Text style={styles.appliedBadgeText}>{`Đang sử dụng · ${applyContentScope(detail)}`}</Text>
          </View>
        ) : (
          <>
            {detailSelectionMatch.statusNote ? (
              <Text testID={`template-detail-sync-note-${detail.id}`} style={styles.syncNote}>
                {detailSelectionMatch.statusNote}
              </Text>
            ) : null}
            {detailApplyReason ? (
              <Text testID={`template-detail-apply-reason-${detail.id}`} style={styles.disabledReason}>
                {detailApplyReason}
              </Text>
            ) : null}
          </>
        )}
        {!editing && controller.canShareWithStudent && !applyConfirm && detail.librarySource !== 'NUTRITION' ?
          <AppButton label="Chia sẻ qua Tin nhắn" variant="secondary" disabled={busy} onPress={() => {
            controller.back();
            router.push('/(app)/(tabs)/messages' as never);
          }} /> : null}
        {!controller.editorProps && (editing || showBackToList) ? <AppButton label={editing ? 'Hủy' : 'Quay lại kho'} variant="secondary" disabled={busy || Boolean(dragState)} onPress={controller.back} /> : null}
        {controller.discard ? <GymStarSheet title="Bỏ thay đổi?" onClose={() => controller.setDiscard(false)}>
          <AppButton label="Tiếp tục sửa" onPress={() => controller.setDiscard(false)} />
          <AppButton label="Bỏ thay đổi" variant="secondary" onPress={controller.leaveEdit} />
        </GymStarSheet> : null}
      </LibraryDetailShell> : <>
        {personalOnly ? <Text testID="personal-library-context" style={styles.note}>{selectedStudent ? 'Chọn Lịch của tôi để áp dụng cho bạn.' : 'Hoàn thiện hồ sơ cá nhân để áp dụng.'}</Text> : null}
        <View style={styles.rangeButton}>
          <AppIcon name="search" color={palette.primary} />
          <TextInput accessibilityLabel="Tìm giáo án" placeholder="Tìm giáo án" value={search} onChangeText={setSearch}
            style={{flex: 1, minWidth: 0, color: palette.textPrimary, minHeight: 44}} />
          {search.length > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm" style={styles.iconButton} onPress={() => setSearch('')}>
            <AppIcon name="close" color={palette.primary} />
          </Pressable>}
        </View>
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
            <AppIcon name="calendar" color={palette.primary} />
            <Text style={styles.emptyText}>Chưa có giáo án</Text>
          </View>
        ) : query.data?.length && !results?.length ? <Text style={styles.note}>Không tìm thấy giáo án phù hợp.</Text> : results?.length ? results.map(template => {
          const isDatedRange = template.templateKind === 'DATED_RANGE';
          const selectionMatch = selectionReady
            ? resolveTemplateSelectionState(template, activeSelectionQuery.data)
            : { isSelected: false, inSync: false, statusNote: null };
          const isAppliedInSync = selectionMatch.isSelected && selectionMatch.inSync;
          return (
            <View key={template.id} style={styles.rowCard}>
                <Pressable
                  testID={`template-open-${template.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Xem giáo án ${plannerDisplayName(template)}`}
                  disabled={frozen}
                  onPress={() => { void openTemplate(template); }}
                  style={{flex:1, minWidth:0, padding:spacing.sm}}>
              <View testID={`template-row-${template.id}`} style={[styles.rowTop, (stackedCards || isAppliedInSync) && styles.rowTopStacked]}>
                <View style={[styles.rowBody, (stackedCards || isAppliedInSync) && {flex: 0, flexBasis: "auto"}]}>
                  <AppIcon name="calendar" color={palette.primary} />
                  <View style={styles.text}>
                    <Text numberOfLines={2} style={styles.name}>{plannerDisplayName(template)}</Text>
                    {isDatedRange && templateSubtitle({ ...template, name: plannerDisplayName(template) }) ? (
                      <Text style={styles.note}>{templateSubtitle({ ...template, name: plannerDisplayName(template) })}</Text>
                    ) : !isDatedRange ? <Text style={styles.note}>30 ngày</Text> : null}
                  </View>

                </View>
                {personalOnly ? null : isAppliedInSync ? (
                  <View
                    testID={`template-applied-${template.id}`}
                    accessibilityRole="text"
                    accessibilityLabel={`${plannerDisplayName(template)} đang sử dụng cho ${applyContentScope(template)}`}
                    style={styles.appliedBadge}
                  >
                    <AppIcon name="check" size={iconSize.small} color={palette.primary} />
                    <Text style={styles.appliedBadgeText}>{`Đang sử dụng · ${applyContentScope(template)}`}</Text>
                  </View>
                ) : null}
              </View>
              {selectionMatch.isSelected && !selectionMatch.inSync ? (
                <View testID={`template-applied-out-of-sync-${template.id}`} style={styles.outOfSyncRow}>
                  <Text style={styles.outOfSyncBadge}>Đang sử dụng · Chưa đồng bộ</Text>

                </View>
              ) : null}
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={'Tùy chọn ' + plannerDisplayName(template)}
                  disabled={frozen || loadingDetail} onPress={() => setMenuId(template.id)} style={styles.iconButton}>
                  <AppIcon name="more" color={palette.primary} />
                </Pressable>
            </View>
          );
        }) : null}
        {menuItem && <GymStarSheet title="Tùy chọn giáo án" onClose={() => setMenuId(null)}>
          <Text style={styles.name}>{plannerDisplayName(menuItem)}</Text>
          <AppButton label="Chỉnh sửa giáo án" icon="edit" onPress={() => {
            setMenuId(null);
            void openTemplate(menuItem, true);
          }} />
        </GymStarSheet>}
      </>}
      {applyConfirm ? (() => {
        return (
          <GymStarSheet title="Áp dụng giáo án" onClose={cancelApply} footer={
              <View style={[styles.swapActions, {padding: spacing.md}]}>
                <AppButton style={styles.halfButton} label="Hủy" variant="secondary" disabled={busy} onPress={cancelApply} />
                <AppButton style={styles.halfButton}
                  testID="planner-confirm-apply-btn"
                  label={busy ? 'Đang áp dụng…' : 'Áp dụng'}
                  loading={busy}
                  disabled={busy || !!getApplyBlockedReason(applyConfirm) || Boolean(pending) || Boolean(applyPreview?.needsTimes && !useSuggestedTimes) || !startValid || applyPreview?.signature !== applySignature}
                  onPress={confirmApply}
                />
              </View>
          }>
            <View testID="planner-apply-confirm-sheet" style={styles.confirmContent}>
              <Text numberOfLines={2} style={styles.name}>{plannerDisplayName(applyConfirm)}</Text>
              {message ? <Text testID="planner-apply-error" accessibilityRole="alert" style={styles.disabledReason}>{message}</Text> : null}
              {pending && !busy ? <AppButton label="Thử lại" onPress={retryPending} /> : null}
              {applyConfirm.startDate && applyConfirm.startDate < getTodayInTimezone(resolveDiaryTimezone(applyConfirm.timezone ?? controller.timezone)) &&
                Object.entries(applyConfirm.days).some(([date, day]) => date >= getTodayInTimezone(resolveDiaryTimezone(applyConfirm.timezone ?? controller.timezone)) && hasPlannerContent(day)) &&
                <AppButton label="Giữ lịch còn lại" variant={keepRemaining ? 'primary' : 'secondary'} disabled={busy || !!pending}
                  onPress={() => { setUseSuggestedTimes(false); setKeepRemaining(true); setApplyStartDate(getTodayInTimezone(resolveDiaryTimezone(applyConfirm.timezone ?? controller.timezone))); }} />}
              {applyConfirm.startDate && applyStartDate !== applyConfirm.startDate && applyConfirm.startDate >= getTodayInTimezone(resolveDiaryTimezone(applyConfirm.timezone ?? controller.timezone)) &&
                <AppButton label="Giữ ngày gốc" variant="secondary" disabled={busy || !!pending} onPress={() => { setUseSuggestedTimes(false); setApplyStartDate(applyConfirm.startDate!); }} />}
              <Text style={styles.note}>{keepRemaining ? 'Giữ ngày gốc từ hôm nay · Chạm để dời lịch' : 'Dời lịch · Chọn ngày bắt đầu'}</Text>
              <Pressable testID="planner-apply-start-date" accessibilityRole="button" style={styles.rangeButton}
                disabled={busy || Boolean(pending)} onPress={() => setStartPickerOpen(true)}>
                <AppIcon name="calendar" color={palette.primary} />
                <Text testID="planner-apply-confirm-scope" style={[styles.syncNote, styles.text]}>
                  {shiftedApply?.endExclusive ? [formatDisplayDateVi(applyStartDate), formatDisplayDateVi(inclusiveEndFromExclusive(shiftedApply.endExclusive) ?? shiftedApply.endExclusive)].join(' → ') : 'Chọn ngày bắt đầu'}
                </Text>
                <Text style={styles.name}>›</Text>
              </Pressable>
              <DatePickerModal visible={startPickerOpen} title="Ngày bắt đầu" value={applyStartDate}
                minDate={getTodayInTimezone(resolveDiaryTimezone(applyConfirm.timezone ?? controller.timezone))} maxDate="2100-12-31"
                sessionKey={applySignature} onConfirm={date => { setUseSuggestedTimes(false); setKeepRemaining(false); setApplyStartDate(date); setStartPickerOpen(false); }} onCancel={() => setStartPickerOpen(false)} />
              {!startValid ? <Text accessibilityRole="alert" style={styles.disabledReason}>{shiftedApply ? 'Ngày bắt đầu đã qua. Hãy chọn cách áp dụng.' : 'Khoảng ngày không hợp lệ. Hãy chọn ngày bắt đầu khác.'}</Text> : null}
              {applyPreviewError ? <><Text accessibilityRole="alert" style={styles.disabledReason}>{applyPreviewError}</Text><AppButton label="Thử lại kiểm tra lịch" variant="secondary" onPress={() => setApplyAttempt(value => value + 1)} /></> : null}
              {startValid && !applyPreview && !applyPreviewError ? <ActivityIndicator accessibilityLabel="Đang kiểm tra lịch" /> : null}
              {applyConfirm.librarySource === 'NUTRITION' && <>
                <Text style={styles.syncNote}>Thay toàn bộ lịch tập và ăn trong khoảng đã chọn, kể cả ngày nghỉ. Giữ buổi đã xác nhận với HLV.</Text>
                {applyPreview?.conflicts.length ? <Text style={styles.disabledReason}>{'Ngày có lịch sẽ bị thay thế · ' + applyPreview.conflicts.map(formatDisplayDateVi).join(', ')}</Text> : null}
              </>}
              {startValid && shiftedApply && <ApplyDays plan={shiftedApply} />}
              {applyPreview?.needsTimes ? <Pressable testID="planner-use-suggestions" style={styles.rangeButton}
                accessibilityRole="checkbox" accessibilityState={{ checked: useSuggestedTimes }} disabled={busy || Boolean(pending)}
                onPress={() => setUseSuggestedTimes(value => !value)}>
                <Text style={styles.syncNote}>Dùng giờ gợi ý</Text><Text style={styles.name}>{useSuggestedTimes ? '☑' : '☐'}</Text>
              </Pressable> : null}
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
  date?: string; days?: Record<string, PlannerDayDraft>; onClose: () => void; onApplied: (month: string, affectedMonths?: string[], appliedStartDate?: string) => void;
}) {
  const controller = usePlannerLibrary({ onApplied });
  const [dragging, setDragging] = useState(false);
  const cancelDragRef = useRef<(() => void) | null>(null);
  const close = () => {
    if (dragging) {
      cancelDragRef.current?.();
      return;
    }
    if (controller.detail || controller.applyConfirm) controller.back();
    else if (controller.canClose()) onClose();
  };
  if (controller.editorProps) return <PlannerDayEditor {...controller.editorProps} />;
  return (
    <GymStarSheet
      title={controller.detail && !controller.editing ? 'Chi tiết giáo án' : controller.editing ? (controller.detail?.version === 0 ? 'Tạo giáo án' : 'Chỉnh sửa giáo án') : 'Kho giáo án'}
      footer={<LibraryFooter controller={controller} dragging={dragging} />}
      headerAction={controller.detail && !controller.editing ? <EditAction controller={controller} /> : <CreateAction controller={controller} />}
      onClose={close}
      scrollEnabled={!dragging}
    >
      <PlannerLibraryContent
        controller={controller}
        showBackToList
        embeddedInSheet
        onDraggingChange={setDragging}
        cancelDragRef={cancelDragRef}
      />
    </GymStarSheet>
  );
}

function ApplyDays({plan}: {plan: PlannerTemplate}) {
  const dates = enumerateIsoRange(plan.startDate!, plan.endExclusive!);
  const active = dates.filter(date => plan.days[date] && hasPlannerContent(plan.days[date]));
  const workouts = active.filter(date => plan.days[date].exercises.length > 0);
  return <View style={{gap:spacing.sm}}>
    <Text style={styles.name}>{dates.length} ngày · {workouts.length ? workouts.length + ' ngày tập' : active.length + ' ngày có lịch'}</Text>
    {workouts.length > 0 && workouts[0] !== plan.startDate && <Text style={styles.note}>Buổi tập đầu tiên · {formatDisplayDateVi(workouts[0])}</Text>}
    {active.map(date => {
      const day = plan.days[date];
      return <View key={date} testID={'apply-preview-' + date}>
        <Text style={styles.name}>{formatDisplayDateVi(date)} {day.title}</Text>
        {readOnlyTimeline(day).map(item => (
          <Text key={item.kind + item.itemId} style={styles.note}>
            {item.kind === 'meal' && !item.meal.time && item.time ? 'Gợi ý ' : ''}
            {item.time || 'Chưa chọn giờ'} · {item.kind === 'exercise' ? item.exercise.name : [item.meal.name, item.meal.food].filter(Boolean).join(' ')}
          </Text>
        ))}
      </View>;
    })}
  </View>;
}

function TemplatePeriod({ controller, detail }: { controller: PlannerLibraryController; detail: PlannerTemplate }) {
  const [picker, setPicker] = useState<'start' | 'end' | null>(null);
  const dated = detail.templateKind === 'DATED_RANGE';
  const hasDays = detail.version > 0 || Object.keys(detail.days).length > 0;
  const locked = controller.frozen || hasDays;
  const start = detail.startDate ?? getTodayInTimezone(controller.timezone);
  const end = inclusiveEndFromExclusive(detail.endExclusive) ?? addDaysIso(start, 29) ?? start;
  const limit = addDaysIso(start, 89) ?? start;
  const update = (first: string, last: string) => {
    const exclusive = addDaysIso(last, 1);
    if (controller.frozen || (hasDays && (!dated || first !== start || last < end)) || !exclusive || last < first || last > (addDaysIso(first, 89) ?? first)) return;
    controller.setDetail({ ...detail, templateKind: 'DATED_RANGE', schemaVersion: 2,
      startDate: first, endExclusive: exclusive, timezone: detail.timezone ?? controller.timezone });
  };
  return <View style={{gap: spacing.sm}}>
    {!detail.version && <View style={styles.swapActions}>
      <AppButton style={styles.halfButton} label="30 ngày" disabled={locked || !dated}
        variant={dated ? 'secondary' : 'primary'} onPress={() => controller.setDetail({ id: detail.id, name: detail.name, version: 0, days: {} })} />
      <AppButton style={styles.halfButton} label="Khoảng ngày" disabled={locked || dated}
        variant={dated ? 'primary' : 'secondary'} onPress={() => update(start, end)} />
    </View>}
    {dated && <View style={styles.swapActions}>
      <AppButton style={styles.halfButton} variant="secondary" label={'Từ ' + formatDisplayDateVi(start)} disabled={locked} onPress={() => setPicker('start')} />
      <AppButton style={styles.halfButton} variant="secondary" label={'Đến ' + formatDisplayDateVi(end)} disabled={controller.frozen || (hasDays && end >= limit)} onPress={() => setPicker('end')} />
    </View>}
    {locked && !controller.frozen && <Text style={styles.note}>{!dated ? 'Giữ lịch 30 ngày để bảo toàn hoạt động đã thêm.' : end >= limit ? 'Đã đủ 90 ngày. Giữ ngày bắt đầu để bảo toàn lịch.' : 'Có thể kéo dài đến 90 ngày.'}</Text>}
    {picker && <DatePickerModal visible title={picker === 'start' ? 'Ngày bắt đầu' : 'Ngày kết thúc'}
      value={picker === 'start' ? start : end} sessionKey={detail.id + picker}
      minDate={picker === 'start' ? '2000-01-01' : hasDays ? end : start}
      maxDate={picker === 'start' || limit > '2100-12-31' ? '2100-12-31' : limit}
      onCancel={() => setPicker(null)} onConfirm={date => {
        if (picker === 'start') update(date, date > end || end > (addDaysIso(date, 89) ?? date) ? date : end);
        else update(start, date);
        setPicker(null);
      }} />}
  </View>;
}

function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').trim().replace(/\s+/g, ' ');
}

export function CreateAction({ controller }: { controller: PlannerLibraryController }) {
  if (controller.detail) return null;
  return <Pressable accessibilityRole="button" accessibilityLabel="Tạo giáo án" style={styles.iconButton}
    disabled={controller.frozen} onPress={controller.createTemplate}>
    <AppIcon name="plus" color={palette.primary} />
  </Pressable>;
}

export function LibraryFooter({ controller, dragging }: { controller: PlannerLibraryController; dragging: boolean }) {
  const { detail, editing, activeCapability, selectedStudent, activeSelectionQuery, frozen, busy, pending, run, requestApply } = controller;
  if (!detail || controller.editorProps || controller.applyConfirm) return null;
  const personalOnly = selectedStudent || activeCapability !== 'STUDENT';
  const selectionReady = !selectedStudent && activeCapability === 'STUDENT' && !activeSelectionQuery.isPending && !activeSelectionQuery.isError && Boolean(activeSelectionQuery.data);
  const detailSelectionMatch =
    detail && selectionReady ? resolveTemplateSelectionState(detail, activeSelectionQuery.data) : { isSelected: false, inSync: false, statusNote: null };
  if (!editing && (personalOnly || (detailSelectionMatch.isSelected && detailSelectionMatch.inSync))) return null;
  const detailApplyReason = controller.getApplyBlockedReason(detail, true);
  return <View style={{paddingHorizontal: spacing.md, paddingVertical: spacing.sm}}>
        {editing && controller.message ? <Text testID="planner-save-error" accessibilityRole="alert" style={styles.saveError}>{controller.message}</Text> : null}
        {!editing && pending?.kind === 'apply' && !busy && <AppButton label="Thử lại" onPress={controller.retryPending} />}
        {editing && pending?.kind === 'save' && !busy ? <AppButton label="Thử lại" onPress={controller.retryPending} /> : null}
        {editing ? <AppButton label={busy && pending?.kind !== 'apply' ? 'Đang lưu…' : 'Lưu giáo án'} loading={busy && pending?.kind !== 'apply'} disabled={frozen || dragging} onPress={() => void run('save', detail)} /> : null}
            {!editing && <AppButton
              testID={`template-detail-apply-${detail.id}`}
              label={busy && !editing ? 'Đang áp dụng…' : 'Áp dụng'}
              variant="secondary"
              disabled={frozen || dragging || Boolean(detailApplyReason) || controller.range?.valid === false}
              loading={busy && !editing}
              onPress={() => requestApply(detail, true)}
            />}
  </View>;
}

function EditAction({ controller }: { controller: PlannerLibraryController }) {
  return <Pressable testID="planner-library-edit" accessibilityRole="button" accessibilityLabel="Chỉnh sửa giáo án"
    disabled={controller.frozen} onPress={controller.beginEdit}
    style={{ minHeight: 44, flexDirection: 'row', gap: spacing.xs, alignItems: 'center' }}>
    <AppIcon name="edit" size={16} color={palette.primary} />
    <Text style={styles.syncNote}>Chỉnh sửa</Text>
  </Pressable>;
}

function LibraryDetailShell({ footer, editing, title, action, onClose, children }: { footer: React.ReactNode; action: React.ReactNode; editing: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  return editing ? <>{children}</> : <GymStarSheet title={title} footer={footer} headerAction={action} onClose={onClose}>{children}</GymStarSheet>;
}

const styles = StyleSheet.create({
  iconButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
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
  halfButton: { flexGrow: 1, flexBasis: '42%' },
  rangeButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  swapActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  templateNameLabel: { ...typography.label, color: palette.textSecondary },
  planHeading: { ...typography.bodySmall, color: palette.textSecondary },
  unsavedNote: { ...typography.caption, color: palette.primary, fontFamily: fontFamily.medium, fontWeight: '500' },
  note: { ...typography.bodySmall, color: palette.textSecondary },
  emptyState: { flex: 1, minHeight: 160, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xl },
  emptyText: { ...typography.bodySmall, color: palette.textSecondary, textAlign: 'center' },
  rowCard: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: palette.border, borderRadius: radius.md, backgroundColor: palette.surface },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowTopStacked: { flexDirection: 'column', alignItems: 'stretch' },
  rowBody: { flex: 1, minHeight: layout.minimumTouchTarget, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  text: { flex: 1, minWidth: 0 },
  name: { ...typography.label, color: palette.textPrimary },
  apply: { paddingHorizontal: spacing.md },
  appliedBadge: {
    flexShrink: 1,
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
  savedToast: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, backgroundColor: palette.brandSoft, borderRadius: radius.md },
  saveError: { ...typography.body, color: palette.dangerText },
  appliedBadgeText: { ...typography.label, flexShrink: 1, color: palette.primary },
  outOfSyncRow: { gap: spacing.xxs, paddingTop: spacing.xxs },
  outOfSyncBadge: { ...typography.caption, fontFamily: fontFamily.semiBold, fontWeight: '600', color: palette.primary },
  syncNote: { ...typography.caption, color: palette.primary },
  disabledReason: { ...typography.caption, color: palette.textSecondary },
  selectionErrorBanner: { gap: spacing.xs, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surfaceSubtle },
  confirmContent: { gap: spacing.md },
});
