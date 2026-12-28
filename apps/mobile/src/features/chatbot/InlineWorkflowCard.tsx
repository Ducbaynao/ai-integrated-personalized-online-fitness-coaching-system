import { planCalendar, WorkoutPlanPreview } from './WorkoutPlanPreview';
import { ReplyGrid, equipment, limitations, rangeSelection, suggestions, type Reply, type Pick as ReplyOption } from './ChatReply';
import { useAppearance } from '@/design-system/appearance';
import { ActivityIndicator, Pressable, Text, TextInput, View } from '@/design-system/surfaces';
import React, { useRef, useState } from 'react';
import { queryClient } from '@/services/queryClient';
import { graphPrompt, rangePreferenceField, rangeDraftMessage, rangeCommandError, invalidGeneratedRange } from './rangeClarification';
import { pendingNotice, setQuickTime, waitForReceipt } from './workflowCommands';
import { DatePickerModal } from '@/components/ui/DatePickerModal';
import { RequestProgress } from './RequestProgress';
import { EquipmentChoices } from './EquipmentChoices';
import { LimitationsChoices } from './LimitationsChoices';
import { StyleSheet } from 'react-native';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { aiAgentApi } from '@/services/aiAgentApi';
import { ApiError, getAuthSessionBinding } from '@/services/apiClient';
import { createCommandKey } from '@/services/coachingApi';
import { formatDisplayDateVi, inclusiveEndFromExclusive } from './planRangeDateUtils';
import type {
  ClarificationOption,
  ExerciseReference,
  PlanDayPatchDiff,
  PlanDaySnapshot,
  PlanRangeDay,
  WorkflowCapabilitiesView,
  WorkflowCommandResponse,
  WorkflowDraftSummary,
  WorkflowDraftView,
  WorkflowType,
} from '@/types/aiAgent';

const pendingAcceptKeys = new Map<string, string>();

export interface InlineWorkflowCardProps {
  reply?: Reply;
  historical?: boolean;
  draft: WorkflowDraftView | null;
  summary: WorkflowDraftSummary;
  capabilities: WorkflowCapabilitiesView | null;
  loadingDraft?: boolean;
  suspended?: boolean;
  assistantText?: string;
  onDraftUpdated: (draft: WorkflowDraftView) => void;
  onOpenDetails: (draftId: string, draftType: WorkflowType) => void;
  onOpenLibrary?: (templateId?: string) => void;
  onRequestComposerFocus?: (hint?: string) => void;
  onPlanReply?: (text: string) => void;
}

type PendingCommand = {
  fingerprint: string;
  commandKey: string;
  expectedRevision: number;
};

function mapCommandToDraft(prev: WorkflowDraftView | null, resp: WorkflowCommandResponse): WorkflowDraftView {
  const nextSourceVersions =
    resp.sourceVersions && Object.keys(resp.sourceVersions).length > 0
      ? resp.sourceVersions
      : prev?.sourceVersions ?? {};
  const nextPayload =
    resp.payload && Object.keys(resp.payload).length > 0
      ? resp.payload
      : prev?.payload ?? {};
  return {
    draftId: resp.draftId,
    workflowType: resp.workflowType,
    conversationId: prev?.conversationId ?? '',
    actorId: prev?.actorId ?? '',
    actorRole: prev?.actorRole ?? 'STUDENT',
    subjectId: prev?.subjectId ?? '',
    coachingPeriodId: prev?.coachingPeriodId ?? null,
    coachingMode: prev?.coachingMode ?? 'SELF_DIRECTED',
    revision: resp.revision,
    latestRevision: resp.revision,
    status: resp.status,
    timeContext: resp.timeContext ?? prev?.timeContext ?? null,
    resolvedPeriod: resp.resolvedPeriod ?? prev?.resolvedPeriod ?? null,
    sourceVersions: nextSourceVersions,
    payload: nextPayload,
    explanation: resp.explanation ?? prev?.explanation ?? null,
    missingData: resp.missingData ?? [],
    clarification: resp.clarification ?? null,
    warnings: resp.warnings ?? [],
    references: resp.references ?? {},
    sourceTurnId: prev?.sourceTurnId ?? null,
    sourceAiRunId: resp?.aiRunId ?? prev?.sourceAiRunId ?? null,
    expiresAt: prev?.expiresAt ?? null,
    createdAt: prev?.createdAt ?? '',
    updatedAt: new Date().toISOString(),
  };
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function optionQuickLabel(opt: ClarificationOption): string {
  if (opt.source === 'CUSTOM') {
    return `${opt.displayName || 'Tự nhập'} (Ngoài thư viện)`;
  }
  if (opt.displayName) return opt.displayName;
  if (opt.templateName) return opt.templateName;
  if (opt.label) return opt.label;
  if (opt.sourceMonth) return `Lịch tháng ${opt.sourceMonth}`;
  if (opt.sourceKind === 'NEW_TEMPLATE') return 'Đề xuất giáo án mới';
  return 'Chọn';
}

type QuickChip = {
  key: string;
  label: string;
  kind: 'clarify' | 'date';
  clarificationType?: string;
  selection?: Record<string, unknown>;
};

function dayNames(value: unknown) {
  const days: Record<string, string> = {
    MONDAY: 'T2', TUESDAY: 'T3', WEDNESDAY: 'T4', THURSDAY: 'T5', FRIDAY: 'T6', SATURDAY: 'T7', SUNDAY: 'CN',
  };
  return Array.isArray(value) ? value.map(day => days[day]).join(', ') : '';
}

function buildQuickChips(
  draft: WorkflowDraftView,
  capabilities: WorkflowCapabilitiesView | null,
): QuickChip[] {
  const clar = draft.clarification;
  if (!clar) return [];
  const clarType = clar.clarificationType || '';

  if (clarType === 'SELECT_EXERCISE_MATCH' && Array.isArray(clar.options)) {
    return clar.options.slice(0, 4).map((opt, idx) => {
      const sel: Record<string, unknown> = {
        optionId: opt.optionId,
        source: opt.source,
      };
      if (opt.source === 'CUSTOM' && opt.displayName) {
        sel.displayName = opt.displayName;
      }
      return {
        key: `ex-${opt.optionId}-${idx}`,
        label: optionQuickLabel(opt),
        kind: 'clarify' as const,
        clarificationType: 'SELECT_EXERCISE_MATCH',
        selection: sel,
      };
    });
  }

  if (clarType === 'SELECT_PERIOD') {
    const opts: ClarificationOption[] = Array.isArray(clar.options) && clar.options.length > 0
      ? clar.options
      : (() => {
          const today = draft.timeContext?.localToday;
          if (!today) return [];
          return [
            { optionId: 'TODAY', label: 'Hôm nay', startDate: today },
            { optionId: 'TOMORROW', label: 'Ngày mai', startDate: addDaysIso(today, 1) },
          ];
        })();
    const chips: QuickChip[] = opts.slice(0, 3).map((opt, idx) => ({
      key: `period-${opt.optionId}-${idx}`,
      label: String(opt.label || opt.startDate || opt.optionId).replace(/\s*\(\d{4}-\d{2}-\d{2}\)$/, ''),
      kind: 'clarify',
      clarificationType: 'SELECT_PERIOD',
      selection: {
        optionId: opt.optionId,
        ...(opt.startDate ? { startDate: opt.startDate } : {}),
      },
    }));
    chips.push({
      key: 'period-pick',
      label: 'Chọn ngày',
      kind: 'date',
    });
    return chips.slice(0, 4);
  }

  if (clarType === 'PROVIDE_MISSING_TIME') {
    return ['07:00', '18:00', '19:00'].map((t) => ({
      key: `time-${t}`,
      label: t,
      kind: 'clarify' as const,
      clarificationType: 'PROVIDE_MISSING_TIME',
      selection: { time: t },
    }));
  }

  if (clarType === 'SELECT_SOURCE_TEMPLATE' && Array.isArray(clar.options)) {
    return clar.options.slice(0, 3).map((opt, idx) => {
      const sel: Record<string, unknown> = { optionId: opt.optionId };
      if (opt.sourceKind) sel.sourceKind = opt.sourceKind;
      if (opt.sourceTemplateId) sel.sourceTemplateId = opt.sourceTemplateId;
      if (typeof opt.sourceTemplateVersion === 'number') sel.sourceTemplateVersion = opt.sourceTemplateVersion;
      if (opt.sourceMonth) sel.sourceMonth = opt.sourceMonth;
      if (typeof opt.sourceMonthVersion === 'number') sel.sourceMonthVersion = opt.sourceMonthVersion;
      if (opt.expandRangeToIncludeTarget) sel.expandRangeToIncludeTarget = true;
      if (opt.legacyDuplicateDecision) sel.legacyDuplicateDecision = opt.legacyDuplicateDecision;
      return {
        key: `src-${opt.optionId}-${idx}`,
        label: optionQuickLabel(opt),
        kind: 'clarify' as const,
        clarificationType: 'SELECT_SOURCE_TEMPLATE',
        selection: sel,
      };
    });
  }

  if (clarType === 'PROVIDE_RANGE_PREFERENCES' && capabilities?.planRangeCreateEnabled) {
    const prefs = draft.payload?.preferences as Record<string, unknown> | undefined;
    if (Array.isArray(prefs?.pendingExclusions)) {
      const prior = Array.isArray(prefs.unavailableWeekdays) ? prefs.unavailableWeekdays : [];
      const next = prefs.pendingExclusions;
      return ['ADD', 'REPLACE'].flatMap(action => {
        const blocked = action === 'ADD' ? Array.from(new Set([...prior, ...next])) : next;
        const capacity = 7 - blocked.length;
        if (capacity < 1) return [];
        const reduce = Number(prefs.preferredDaysPerWeek) > capacity;
        const label = action === 'ADD' ? 'Thêm' : 'Thay';
        return [{
          kind: 'clarify' as const, key: action,
          label: label + ' · nghỉ ' + dayNames(blocked) + (reduce ? ', giảm còn ' + capacity + ' buổi/tuần' : ''),
          clarificationType: 'PROVIDE_RANGE_PREFERENCES',
          selection: { scheduleResolution: action, ...(reduce ? { preferredDaysPerWeek: capacity } : {}) },
        }];
      });
    }
    const field = rangePreferenceField(draft);
    if (field === 'preferredDaysPerWeek') {
      const capacity = 7 - (Array.isArray(prefs?.unavailableWeekdays) ? prefs.unavailableWeekdays.length : 0);
      const schedule = clar.graphAction === 'ASK_SCHEDULE';
      const available = schedule && typeof clar.availableDays === 'number' && Number.isInteger(clar.availableDays)
        ? Math.min(clar.availableDays, capacity) : capacity;
      const order = [1, 2, 3, 4, 5, 6, 7];
      return order.filter(d => d <= available).map((d) => ({
        key: `days-${d}`,
        label: `${d} buổi/tuần`,
        kind: 'clarify' as const,
        clarificationType: 'PROVIDE_RANGE_PREFERENCES',
        selection: { preferredDaysPerWeek: d },
      }));
    }
    if (field === 'preferredSessionMinutes') {
      return [30, 45, 60, 75].map((m) => ({
        key: `min-${m}`,
        label: `${m} phút`,
        kind: 'clarify' as const,
        clarificationType: 'PROVIDE_RANGE_PREFERENCES',
        selection: { preferredSessionMinutes: m },
      }));
    }
    // Equipment and limitations each have a multi-select control.
  }

  return [];
}

const reviewableCodes = new Set(['WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN',
  'WF22_CONSECUTIVE_SAME_PRIMARY_MUSCLE_REVIEW', 'WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW']);

export function isPlanReview(draft: WorkflowDraftView) {
  return draft.workflowType === 'PLAN_RANGE_CREATE' && draft.status === 'NEEDS_INPUT' &&
    !!draft.missingData?.length && draft.missingData.every(code => reviewableCodes.has(code));
}

export function needsWorkoutTime(draft: WorkflowDraftView): boolean {
  const daysMap = (draft.payload?.days ?? {}) as Record<string, PlanDaySnapshot>;
  return draft.workflowType === 'PLAN_RANGE_CREATE' && Object.values(daysMap).some((dayVal) => {
        const rDay = dayVal as unknown as PlanRangeDay | undefined;
        return (
          Boolean(rDay && !rDay.isRestDay && Array.isArray(rDay.exercises) && rDay.exercises.length > 0) &&
          rDay!.exercises.some((ex) => !ex?.time || String(ex.time).trim() === '')
        );
      });

}

export function InlineWorkflowCard({
  draft,
  summary,
  capabilities,
  loadingDraft = false,
  suspended = false,
  assistantText = '',
  onDraftUpdated,
  onOpenDetails,
  onRequestComposerFocus,
  onPlanReply, reply, historical,
}: InlineWorkflowCardProps) {
  const calendar = React.useMemo(() => draft &&
    (draft.workflowType === 'NUTRITION_MEAL_PLAN' || draft.workflowType === 'PLAN_RANGE_CREATE')
    ? planCalendar(draft) : null, [draft]);
  const { dark: appearanceDark } = useAppearance();
  const [minutes, setMinutes] = useState('');
  const [savingChanges, setSubmitting] = useState(false);
  const [dateTarget, setDateTarget] = useState<string | null>(null);
  const submitting = suspended || savingChanges;
  const [blockedRevision, setBlockedRevision] = useState<string | null>(null);
  const [savingAccept, setSavingAccept] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [, setSavedTemplateId] = useState<string | null>(null);
  const [savedTemplateName, setSavedTemplateName] = useState<string | null>(null);
  const pendingRef = useRef<PendingCommand | null>(null);
  const lockRef = useRef(false);
  const scopeRef = useRef(0);
  React.useEffect(() => () => { scopeRef.current++; }, [summary.draftId, summary.revision, summary.status]);

  const runAction = async (
    fingerprint: string,
    expectedRevision: number,
    exec: (commandKey: string, rev: number, shouldContinue: () => boolean) => Promise<WorkflowCommandResponse>,
    isAccept = false,
  ) => {
    if (suspended || lockRef.current) return;
    lockRef.current = true;
    setSubmitting(true);
    if (isAccept) setSavingAccept(true);
    setErrorMsg(null);
    const acceptKeyId = `${summary.draftId}:${expectedRevision}`;
    let pending = pendingRef.current;
    if (isAccept) {
      const existingKey = pendingAcceptKeys.get(acceptKeyId);
      const commandKey = existingKey ?? createCommandKey();
      pendingAcceptKeys.set(acceptKeyId, commandKey);
      pending = { fingerprint, commandKey, expectedRevision };
      pendingRef.current = pending;
    } else if (!pending || pending.fingerprint !== fingerprint || pending.expectedRevision !== expectedRevision) {
      pending = { fingerprint, commandKey: createCommandKey(), expectedRevision };
      pendingRef.current = pending;
    }
    const binding = getAuthSessionBinding();
    const scope = scopeRef.current;
    const stillCurrent = () => {
      const now = getAuthSessionBinding();
      return scopeRef.current === scope && now.authEpoch === binding.authEpoch && now.capabilityEpoch === binding.capabilityEpoch;
    };
    try {
      const { commandKey, expectedRevision: revision } = pending;
      const resp = await waitForReceipt(() => exec(commandKey, revision, () => stillCurrent() && lockRef.current), stillCurrent);
      if (!resp || !stillCurrent()) return;
      if (resp.operationStatus === 'IN_FLIGHT') {
        setErrorMsg(pendingNotice);
        return;
      }
      if (resp.status === 'MEAL_PLAN_SAVED' || resp.status === 'SAVED_TO_LIBRARY') {
        void queryClient.invalidateQueries({ queryKey: ['monthly-planner-templates', draft?.actorId, binding.authEpoch, binding.capabilityEpoch] });
      }
      pendingRef.current = null;
      if (isAccept) pendingAcceptKeys.delete(acceptKeyId);
      const updated = mapCommandToDraft(draft, resp);
      if (resp.domainResult && typeof resp.domainResult.templateId === 'string') {
        setSavedTemplateId(resp.domainResult.templateId);
      }
      if (resp.domainResult && typeof resp.domainResult.templateName === 'string') {
        setSavedTemplateName(resp.domainResult.templateName);
      }
      onDraftUpdated(updated);
    } catch (err) {
      if (!stillCurrent()) return;
      if (err instanceof ApiError) {
        const code = err.errorResponse?.errorCode;
        if (!isAccept && draft?.workflowType === 'PLAN_RANGE_CREATE' && invalidGeneratedRange(code)) {
          pendingRef.current = null;
          setErrorMsg(rangeCommandError(code));
          return;
        }
        if (draft?.workflowType === 'PLAN_RANGE_CREATE' &&
            (code === 'WF_SOURCE_VERSION_DRIFT' || code === 'WF_SOURCE_VERSION_CONFLICT' || code === 'WF_FEATURE_DISABLED')) {
          pendingRef.current = null;
          if (isAccept) pendingAcceptKeys.delete(acceptKeyId);
          setBlockedRevision(acceptKeyId);
          setErrorMsg(rangeCommandError(code));
          return;
        }
        if (err.status === 409 || code === 'WF_REVISION_CONFLICT' || code === 'WF_SOURCE_VERSION_CONFLICT') {
          pendingRef.current = null;
          if (isAccept) pendingAcceptKeys.delete(acceptKeyId);
          setErrorMsg('Đề xuất vừa được cập nhật. Vui lòng thử lại trên bản mới nhất.');
          if (typeof aiAgentApi.getWorkflowDraft === 'function') {
            void aiAgentApi.getWorkflowDraft(summary.draftId).then(view => { if (stillCurrent() && view.revision >= expectedRevision) onDraftUpdated(view); }).catch(() => undefined);
          }
          return;
        }
        if (err.status >= 400 && err.status < 500) {
          pendingRef.current = null;
          if (isAccept) pendingAcceptKeys.delete(acceptKeyId);
        }
        setErrorMsg(rangeCommandError(code) || 'Không thể lưu đề xuất lúc này.');
        return;
      }
      setErrorMsg('Lỗi kết nối. Bạn có thể bấm thử lại.');
    } finally {
      lockRef.current = false;
      setSubmitting(false);
      setSavingAccept(false);
    }
  };

  if (!draft) {
    if (suspended) return null;
    return (
      <View testID={`inline-workflow-loading-${summary.draftId}`} style={styles.card}>
        {loadingDraft ? (
          <View style={styles.row}>
            <ActivityIndicator size="small" color={palette.primary} />
            <Text style={styles.caption}>Đang tải đề xuất...</Text>
          </View>
        ) : (
          <Pressable
            testID={`open-workflow-draft-${summary.draftId}`}
            accessibilityRole="button"
            accessibilityLabel="Xem chi tiết đề xuất"
            disabled={submitting}
            onPress={() => onOpenDetails(summary.draftId, summary.draftType)}
            style={styles.secondaryBtn}
          >
            <Text style={styles.secondaryBtnText}>Xem chi tiết</Text>
          </Pressable>
        )}
      </View>
    );
  }

  const dateKey = [draft.draftId, draft.revision, draft.status].join(':');
  const measuring = draft.workflowType === 'INBODY_EXTRACT';
  const localDate = draft.timeContext?.localToday || undefined;
  const deferred = (type:string, selection:Record<string,unknown>) => () =>
    runAction('CLARIFY:'+type+':'+JSON.stringify(selection),draft.revision,(key,rev)=>
      aiAgentApi.clarifyWorkflowDraft(draft.draftId,{expectedRevision:rev,commandKey:key,clarificationType:type,selection}));
  const dateOption=(label:string,date:string):ReplyOption=>({
    key:'date-'+date,label,icon:'calendar',
    commit: measuring ? deferred('PROVIDE_INBODY_MEASURED_AT',{measuredAt:date})
      : draft.workflowType==='PLAN_DAY_PATCH' ? deferred('SELECT_PERIOD',{optionId:'EXPLICIT_DATE',startDate:date}) : undefined,
  });
  const pickDate:ReplyOption={key:'period-pick',label:'Chọn ngày',icon:'calendar',open:()=>setDateTarget(dateKey)};
  const datePicker = dateTarget === dateKey && !submitting ? (
    <DatePickerModal visible isDark={appearanceDark} value="" sessionKey={dateKey}
      title={measuring ? 'Ngày đo InBody' : 'Chọn ngày tập'}
      initialBrowseDate={localDate}
      maxDate={measuring ? localDate : undefined}
      onCancel={() => setDateTarget(null)}
      onConfirm={date => {
        setDateTarget(null);
        if(reply){reply.choose(dateOption(formatDisplayDateVi(date),date));return;}
        if (!measuring && draft.workflowType !== 'PLAN_DAY_PATCH') {
          // Other workflows only support the exact option IDs issued by the server.
          onPlanReply?.(formatDisplayDateVi(date));
          return;
        }
        const clarificationType = measuring ? 'PROVIDE_INBODY_MEASURED_AT' : 'SELECT_PERIOD';
        const selection = measuring ? { measuredAt: date } : { optionId: 'EXPLICIT_DATE', startDate: date };
        void runAction('CLARIFY:' + clarificationType + ':' + date, draft.revision, (key, rev) =>
          aiAgentApi.clarifyWorkflowDraft(draft.draftId, {
            expectedRevision: rev, commandKey: key, clarificationType, selection,
          }));
      }}
    />
  ) : null;

  const rendered = assistantText.trim().toLocaleLowerCase('vi');
  const alreadyShown = (text: string) => rendered.includes(text.trim().toLocaleLowerCase('vi'));
  const payload = (draft.payload ?? {}) as Record<string, unknown>;
  const isNoOp = Boolean(payload.noOp);
  const diff = (payload.diff ?? null) as PlanDayPatchDiff | null;
  const daysMap = (payload.days ?? {}) as Record<string, PlanDaySnapshot>;
  const targetDate = typeof payload.targetDate === 'string'
    ? payload.targetDate
    : draft.resolvedPeriod?.startDate ?? null;
  const resolvedRef = (payload.resolvedExerciseRef ?? null) as ExerciseReference | null;
  const proposed =
    (typeof payload.addedItemId === 'string' &&
      targetDate &&
      daysMap[targetDate]?.exercises?.find((e) => e.itemId === payload.addedItemId)) ||
    diff?.addedExercises?.[0] ||
    null;

  const mealPlanSaveable = draft.workflowType === 'NUTRITION_MEAL_PLAN' &&
    Boolean(capabilities?.nutritionMealPlanSaveEnabled) &&
    !payload.mealPlanValidationPending && payload.validatedRevision === draft.revision &&
    Object.keys(daysMap).length > 0 &&
    ((draft.status === 'DRAFT_READY' && payload.validationStatus === 'VALIDATED') ||
      ((draft.status === 'DRAFT_READY' || draft.status === 'NEEDS_INPUT') &&
        payload.validationStatus === 'UNVERIFIED'));

  const nextAction = graphPrompt(draft) ? draft.clarification?.graphAction : null;
  const replies = nextAction === 'ASK_GOAL' ? ['Tăng cơ', 'Giảm mỡ', 'Giữ cân', 'Ăn cân bằng']
    : nextAction === 'ASK_ALLERGY' ? ['Không dị ứng'] : [];
  const answers = historical ? null : reply && replies.length ? <ReplyGrid reply={reply}
    items={suggestions(nextAction==='ASK_ALLERGY'?'dị ứng':'mục tiêu')} multi={nextAction==='ASK_ALLERGY'}/> : onPlanReply && replies.length ? (
    <View style={styles.chipsWrap} testID="graph-replies">
      {replies.map(text => (
        <Pressable key={text} accessibilityRole="button" accessibilityLabel={text}
          style={styles.chipBtn} disabled={submitting} onPress={() => onPlanReply(text)}>
          <Text style={styles.chipText}>{text}</Text>
        </Pressable>
      ))}
      {nextAction === 'ASK_ALLERGY' && onRequestComposerFocus && (
        <Pressable accessibilityRole="button" style={styles.chipBtn} disabled={submitting}
          onPress={() => onRequestComposerFocus('Hãy nhập các thực phẩm bạn dị ứng.')}>
          <Text style={styles.chipText}>Có dị ứng</Text>
        </Pressable>
      )}
    </View>
  ) : null;
  const menu = draft.workflowType === 'NUTRITION_MEAL_PLAN';
  const isWorkoutPlan = draft.workflowType === 'PLAN_DAY_PATCH' || draft.workflowType === 'PLAN_RANGE_CREATE';

  if (mealPlanSaveable || (menu && (draft.status === 'MEAL_PLAN_SAVED' || draft.status === 'DRAFT_READY')) || (isWorkoutPlan && (draft.status === 'DRAFT_READY' || draft.status === 'SAVED_TO_LIBRARY' ||
    (draft.workflowType === 'PLAN_RANGE_CREATE' && draft.status === 'NEEDS_INPUT' &&
      !rangePreferenceField(draft) && Object.keys(daysMap).length > 0)))) {
    const startIso = draft.resolvedPeriod?.startDate ?? targetDate;
    const endExclIso = draft.resolvedPeriod?.endExclusive ?? null;
    const inclEndIso =
      draft.resolvedPeriod?.inclusiveEndDate ??
      (endExclIso ? inclusiveEndFromExclusive(endExclIso) : null);
    const totalDays =
      typeof draft.resolvedPeriod?.totalDays === 'number'
        ? draft.resolvedPeriod.totalDays
        : null;
    const sourceName =
      typeof draft.sourceVersions?.templateName === 'string'
        ? draft.sourceVersions.templateName.trim()
        : '';
    const payloadTemplateName =
      typeof payload.templateName === 'string'
        ? payload.templateName.trim()
        : '';
    const exName = proposed?.name?.trim() || resolvedRef?.displayName?.trim() || '';

    let planTitle = savedTemplateName || payloadTemplateName || '';
    if (!planTitle) {
      if (draft.workflowType === 'PLAN_DAY_PATCH') {
        if (sourceName) {
          planTitle = sourceName;
        } else if (exName && startIso) {
          planTitle = `Bổ sung ${exName} (${formatDisplayDateVi(startIso)})`;
        } else if (exName) {
          planTitle = `Đề xuất ${exName}`;
        } else {
          planTitle = 'Giáo án đề xuất';
        }
      } else if (startIso && totalDays) {
        planTitle = `Giáo án ${formatDisplayDateVi(startIso)} (${totalDays} ngày)`;
      } else {
        planTitle = 'Giáo án đề xuất';
      }
    }

    if (menu) planTitle = `Thực đơn ${totalDays || Object.keys(daysMap).length} ngày`;
    if (payload.combinedRequested && !savedTemplateName && !payloadTemplateName) planTitle = `Giáo án ${totalDays || Object.keys(daysMap).length} ngày`;
    let rangeText = '';
    if ((menu || draft.workflowType === 'PLAN_RANGE_CREATE') && startIso && inclEndIso) {
      rangeText = `${formatDisplayDateVi(startIso)} – ${formatDisplayDateVi(inclEndIso)}${
        totalDays && !planTitle.includes(String(totalDays) + ' ngày') ? ` · ${totalDays} ngày` : ''
      }`;
    } else if (startIso) {
      rangeText = `${formatDisplayDateVi(startIso)}${proposed?.time ? ` · ${proposed.time}` : ''}`;
    }

    const isSaved = draft.status === 'SAVED_TO_LIBRARY' || draft.status === 'MEAL_PLAN_SAVED';
    const validationStatus =
      typeof payload.validationStatus === 'string' ? payload.validationStatus : null;
    const wf22ValidationPending = Boolean(payload.wf22ValidationPending);
    const rangeDaysMissingTime = needsWorkoutTime(draft);
    const timeOption = (time: string): ReplyOption => ({
      key: 'qtime-' + time,
      label: time,
      commit: () => runAction('QTIME:' + time, draft.revision, (key, rev, shouldContinue) =>
        setQuickTime(draft.draftId, rev, key, daysMap, time, Boolean(capabilities?.rangeBatchTimeEnabled), {
          scope: { ...getAuthSessionBinding(), shouldContinue },
        })),
    });
    const saveEnabledByServer = menu ? Boolean(capabilities?.nutritionMealPlanSaveEnabled) : Boolean(
      draft.workflowType === 'PLAN_DAY_PATCH'
        ? capabilities?.planDayPatchSaveEnabled
        : capabilities?.planRangeSaveEnabled,
    );
    const rangeReadyForSave =
      draft.workflowType !== 'PLAN_RANGE_CREATE' ||
      (validationStatus === 'PASSED' && !wf22ValidationPending && !rangeDaysMissingTime);
    const report = payload.validationReport as Record<string, unknown> | undefined;
    const canReviewReference = isPlanReview(draft) && typeof report?.planDigest === 'string' && typeof report?.catalogMetadataDigest === 'string';
    const canSave = blockedRevision !== [draft.draftId, draft.revision].join(':') && draft.revision === (draft.latestRevision ?? draft.revision) && (menu ? mealPlanSaveable :
      draft.status === 'DRAFT_READY' && Boolean(capabilities) && saveEnabledByServer && !isNoOp && rangeReadyForSave &&
      (!payload.combinedRequested || Boolean(payload.nutritionPlan && capabilities?.nutritionMealPlanSaveEnabled)));
    const waitingForFood = payload.combinedRequested === true && validationStatus === 'PASSED' &&
      !['VALIDATED', 'UNVERIFIED'].includes(String((payload.nutritionPlan as Record<string, unknown> | undefined)?.validationStatus));
    const mealReason = draft.clarification?.reasonCode;
    const foodPrompt = mealReason === 'WF_UNKNOWN_ALLERGIES'
      ? 'Bạn có dị ứng thực phẩm nào không?'
      : mealReason === 'WF_MISSING_NUTRITION_TARGET'
        ? 'Bạn muốn thực đơn hỗ trợ mục tiêu gì?'
        : 'Đã giữ lịch tập. Nhắn “Thử lại phần ăn” để bổ sung thực đơn.';
    const saveDisabledReason = isSaved || !capabilities
      ? null
      : isNoOp
        ? 'Bài tập đã có trong ngày đích.'
        : waitingForFood ? foodPrompt
        : !saveEnabledByServer
          ? menu ? 'Chức năng lưu thực đơn hiện đang tắt.' : 'Chức năng lưu giáo án này hiện đang tắt.'
          : draft.workflowType === 'PLAN_RANGE_CREATE' && rangeDaysMissingTime
            ? 'Chọn giờ tập mặc định để hoàn tất lưu vào kho.'
            : !rangeReadyForSave
              ? rangeDraftMessage(draft)
              : null;

    const meal = menu ? payload : payload.nutritionPlan as Record<string, unknown> | undefined;
    const checkMeals = meal?.validationStatus === 'UNVERIFIED' && !/chưa (?:được )?xác minh|kiểm tra thành phần/.test(rendered);
    const preferred = (payload.preferences as Record<string, unknown> | undefined)?.preferredSessionMinutes;
    const estimates = draft.workflowType === 'PLAN_RANGE_CREATE'
      ? Object.values((payload.days ?? {}) as Record<string, PlanRangeDay>).flatMap(day =>
        !day?.isRestDay && typeof day?.estimatedDurationMinutes === 'number' &&
        Number.isFinite(day.estimatedDurationMinutes) && day.estimatedDurationMinutes > 0 ? [day.estimatedDurationMinutes] : [])
      : [];
    const compareDuration = typeof preferred === 'number' && preferred > 0 &&
      estimates.some(minutes => minutes !== preferred) && !/ước tính[^.]*phút|phút so với/.test(rendered);
    const saveLabel = isSaved
      ? 'Đã lưu'
      : savingAccept
        ? 'Đang lưu...'
        : menu ? 'Lưu thực đơn' : draft.workflowType === 'PLAN_RANGE_CREATE' ? 'Lưu vào kho giáo án' : 'Lưu giáo án';


    const saveAction = (
            <Pressable
              testID={`inline-save-draft-${draft.draftId}`}
              accessibilityRole="button"
              accessibilityLabel={saveLabel}
              accessibilityState={{ disabled: isSaved || !canSave || submitting }}
              disabled={isSaved || !canSave || submitting}
              onPress={() => {
                if (isSaved || !canSave || submitting) return;
                void runAction(
                  `ACCEPT:${draft.draftId}:${draft.revision}`,
                  draft.revision,
                  (key, rev) =>
                    aiAgentApi.decideWorkflowDraft(draft.draftId, {
                      expectedRevision: rev,
                      commandKey: key,
                      action: 'ACCEPT',
                      ...(menu ? {} : { saveMode: 'SAVE_AS_NEW_TEMPLATE' as const, templateName: planTitle }),
                    }),
                  true,
                );
              }}
              style={[
                isSaved ? styles.cardSavedBtn : styles.cardPrimaryBtn,
                !!calendar?.dates.length && styles.fullAction,
                !isSaved && (!canSave || submitting) && styles.disabled,
              ]}
            >
              {savingAccept ? <ActivityIndicator size="small" color={palette.textOnPrimary} /> : null}
              <Text style={isSaved ? styles.cardSavedBtnText : styles.cardPrimaryBtnText}>
                {saveLabel}
              </Text>
            </Pressable>
    );
    const prompts = <>
          {!historical && !isSaved && !waitingForFood && rangeDaysMissingTime && capabilities?.planRangeCreateEnabled ? reply ? (
            <ReplyGrid reply={reply} items={[timeOption('07:00'), timeOption('18:00'), timeOption('19:00')]}/>
          ) : (
            <View testID={`inline-quick-time-${draft.draftId}`} style={styles.chipsWrap}>
              {['07:00', '18:00', '19:00'].map((t) => (
                <Pressable
                  key={`qtime-${t}`}
                  testID={`inline-chip-qtime-${t}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Đặt giờ ${t}`}
                  disabled={submitting}
                  onPress={() => {
                    void timeOption(t).commit?.();
                  }}
                  style={[styles.chipBtn, submitting && styles.disabled]}
                >
                  <Text style={styles.chipText}>{t}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {waitingForFood || !rangeDaysMissingTime ? answers : null}
          {reply && waitingForFood && !replies.length && (
            <ReplyGrid reply={reply} multi={mealReason==='WF_UNKNOWN_ALLERGIES'} items={suggestions(foodPrompt)}/>
          )}
    </>;
    const returnGuidance = !alreadyShown('không dùng ngay mức tạ cũ') && Array.isArray(payload.limitations) &&
      payload.limitations.includes('Sau thời gian gián đoạn, hãy tập làm quen lại, không dùng ngay mức tạ cũ.');
    const guidance = <>
          {!isSaved && compareDuration && (
            <Text testID="inline-duration-guidance" style={styles.planCardMeta}>
              {Math.min(...estimates) === Math.max(...estimates)
                ? 'Thời lượng ước tính ' + estimates[0] + ' phút'
                : 'Thời lượng ước tính ' + Math.min(...estimates) + '–' + Math.max(...estimates) + ' phút'}
              {' so với ' + preferred + ' phút bạn chọn.'}
            </Text>
          )}
          {!isSaved && checkMeals && (
            <Text testID="inline-nutrition-guidance" style={styles.planCardMeta}>
              Dinh dưỡng chưa được xác minh đầy đủ. Hãy kiểm tra thành phần và khẩu phần trước khi lưu.
            </Text>
          )}
          {isSaved && !/lịch (?:cá nhân )?chưa thay đổi/.test(rendered) && (
            <Text style={styles.planCardMeta}>Lưu vào kho không tự thay đổi lịch cá nhân.</Text>
          )}
          {returnGuidance ? (
            <Text testID="inline-return-guidance" style={styles.planCardMeta}>
              Sau thời gian gián đoạn, hãy tập làm quen lại, không dùng ngay mức tạ cũ.
            </Text>
          ) : null}
    </>;
    const failure = errorMsg ? <Text accessibilityRole="alert" style={styles.dangerText}>{errorMsg}</Text> : null;
    if (calendar?.dates.length) {
      const reviewAction = <>
          {canReviewReference ? <View style={{ gap: 8 }}>
            <Text style={styles.planCardMeta}>Xem kỹ các lưu ý trước khi lưu bản tham khảo.</Text>
            <Pressable testID="range-review-reference" accessibilityRole="button" disabled={submitting}
              style={[styles.cardPrimaryBtn, styles.fullAction, submitting && styles.disabled]}
              onPress={() => { void runAction(`REVIEW:${draft.draftId}:${draft.revision}`, draft.revision,
                (key, rev) => aiAgentApi.clarifyWorkflowDraft(draft.draftId, {
                  expectedRevision: rev, commandKey: key, clarificationType: 'REVALIDATE_PLAN_RANGE', selection: {
                    reviewForReferenceSave: true, reviewedFindingCodes: draft.missingData,
                    reviewedPlanDigest: report!.planDigest, reviewedCatalogDigest: report!.catalogMetadataDigest,
                  },
                })); }}><Text style={styles.cardPrimaryBtnText}>Tôi đã xem các lưu ý</Text></Pressable>
          </View> : null}

      </>;
      const needsChat = !menu && !canReviewReference && (waitingForFood || rangeDaysMissingTime);
      const warning = !isSaved && !!(canReviewReference || compareDuration || checkMeals || saveDisabledReason || returnGuidance);
      return <View style={styles.planCardContainer} testID={(isSaved?'inline-workflow-saved-':'inline-workflow-ready-')+draft.draftId}>
        <WorkoutPlanPreview calendar={calendar} draft={draft} title={savedTemplateName || payloadTemplateName || (menu?'Thực đơn đề xuất':payload.combinedRequested?'Lịch tập và thực đơn':'Lịch tập đề xuất')}
          saved={isSaved} busy={submitting} reviewRequired={canReviewReference} hasWarning={warning}
          notes={<>{!isSaved && guidance}{!!saveDisabledReason && !(canReviewReference && Array.isArray(report?.findings) && report.findings.some(f=>f?.message)) && <Text style={styles.planCardMeta}>{saveDisabledReason}</Text>}</>}
          error={needsChat ? null : failure}
          action={canReviewReference ? reviewAction : needsChat && !isSaved ?
            <Text style={styles.caption}>Quay lại cuộc trò chuyện để bổ sung thông tin.</Text> :
            <>{saveAction}<Text style={[styles.caption,{textAlign:'center'}]}>Lưu vào kho không thay đổi lịch cá nhân.</Text></>}/>
        {needsChat && !isSaved && <>
          {!alreadyShown(saveDisabledReason ?? '') && !!saveDisabledReason && <Text style={styles.caption}>{saveDisabledReason}</Text>}
          {prompts}{failure}
        </>}
      </View>;
    }
    return (
      <View
        testID={isSaved ? `inline-workflow-saved-${draft.draftId}` : `inline-workflow-ready-${draft.draftId}`}
        style={styles.planCardContainer}
      >
        <View style={styles.planCard}>
          {savingChanges && !suspended && !savingAccept && (
            <RequestProgress label="Đang cập nhật bản nháp…" style={styles.caption} />
          )}
          {payload.generationProvider === 'SIMULATED' && <Text style={styles.caption}>Giáo án mô phỏng</Text>}
          <Text testID={`inline-plan-title-${draft.draftId}`} style={styles.planCardTitle}>
            {planTitle}
          </Text>
          {rangeText ? (
            <Text testID={`inline-plan-meta-${draft.draftId}`} style={styles.planCardMeta}>
              {rangeText}
            </Text>
          ) : null}

          {guidance}
          {prompts}
          {saveDisabledReason && !alreadyShown(saveDisabledReason) && !(waitingForFood && nextAction) ? (
            <Text testID={`inline-save-reason-${draft.draftId}`} style={styles.planCardMeta}>
              {saveDisabledReason}
            </Text>
          ) : null}

          {failure}
          <View style={styles.cardDualActionsRow}>
            <Pressable
              testID={`open-workflow-draft-${draft.draftId}`}
              accessibilityRole="button"
              accessibilityLabel="Xem chi tiết"
              disabled={submitting}
              onPress={() => onOpenDetails(draft.draftId, draft.workflowType)}
              style={styles.cardSecondaryBtn}
            >
              <Text style={styles.cardSecondaryBtnText}>Xem chi tiết</Text>
            </Pressable>

            {saveAction}
          </View>
        </View>
      </View>
    );
  }

  if (draft.workflowType === 'INBODY_EXTRACT') {
    const mergedFields = (payload.mergedFields ?? {}) as Record<string, unknown>;
    const validMetricCount = Object.entries(mergedFields).filter(
      ([k, v]) => k !== 'measuredAt' && v !== null && v !== undefined && String(v).trim() !== '',
    ).length;
    const extractionStatus =
      typeof payload.extractionStatus === 'string' ? payload.extractionStatus : undefined;
    const needsReupload =
      extractionStatus === 'NEEDS_BETTER_IMAGE' ||
      extractionStatus === 'NOT_INBODY_REPORT' ||
      validMetricCount === 0;

    if (needsReupload) {
      const reuploadMsg =
        extractionStatus === 'NOT_INBODY_REPORT'
          ? 'Ảnh vừa gửi không phải phiếu đo thành phần cơ thể InBody. Bạn gửi lại đúng ảnh phiếu InBody nhé.'
          : 'Ảnh chưa đủ rõ để đọc chỉ số. Bạn gửi lại ảnh rõ hơn nhé.';
      if (alreadyShown(reuploadMsg)) return null;
      return (
        <View testID={`inline-inbody-reupload-${draft.draftId}`} style={styles.planCardContainer}>
          <View style={styles.planCard}>
            <Text style={styles.bodyText}>{reuploadMsg}</Text>
          </View>
        </View>
      );
    }

    const inbodySummary = 'Đã đọc được ' + validMetricCount + ' chỉ số InBody.';
    const isSaved = draft.status === 'INBODY_SAVED';
    const measuredAt = typeof mergedFields.measuredAt === 'string' ? mergedFields.measuredAt.trim() : '';
    const missingMeasuredAt = !measuredAt;
    const sameDateBlocked = Boolean(
      payload.sameDateSessionConfirmationRequired && !payload.sameDateSessionConfirmed,
    );
    const saveEnabledByServer = menu ? Boolean(capabilities?.nutritionMealPlanSaveEnabled) : Boolean(capabilities?.inbodyConfirmSaveEnabled);
    const canAccept =
      !isSaved &&
      draft.status === 'DRAFT_READY' &&
      Boolean(capabilities) &&
      saveEnabledByServer &&
      !missingMeasuredAt &&
      !sameDateBlocked;
    const localToday = draft.timeContext?.localToday;
    const acceptLabel = isSaved ? 'Đã lưu' : savingAccept ? 'Đang lưu...' : 'Chấp nhận';
    const saveModeVal =
      typeof payload.saveMode === 'string' ? payload.saveMode : 'INBODY_NEW_VERSION';

    return (
      <View
        testID={isSaved ? `inline-workflow-saved-${draft.draftId}` : `inline-workflow-ready-${draft.draftId}`}
        style={styles.planCardContainer}
      >
        <View style={styles.planCard}>
          {!alreadyShown(inbodySummary) && (
            <Text testID={`inline-inbody-summary-${draft.draftId}`} style={styles.planCardTitle}>
              {inbodySummary}
            </Text>
          )}

          {!isSaved && missingMeasuredAt && !historical ? (
            <View testID={`inline-inbody-missing-date-${draft.draftId}`} style={{ gap: 6 }}>
              {datePicker}
              {!alreadyShown('Phiếu này đo ngày nào?') && <Text style={styles.bodyText}>Phiếu này đo ngày nào?</Text>}
              {reply ? <ReplyGrid reply={reply} items={localToday ?
                [dateOption('Hôm nay',localToday),dateOption('Hôm qua',addDaysIso(localToday,-1)),pickDate] : [pickDate]}/> : (
              <View style={styles.chipsWrap}>
                {localToday ? (
                  <>
                    <Pressable
                      testID={`inline-chip-inbody-today-${draft.draftId}`}
                      accessibilityRole="button"
                      disabled={submitting}
                      onPress={() => {
                        void runAction(
                          `CLARIFY:PROVIDE_INBODY_MEASURED_AT:${localToday}`,
                          draft.revision,
                          (key, rev) =>
                            aiAgentApi.clarifyWorkflowDraft(draft.draftId, {
                              expectedRevision: rev,
                              commandKey: key,
                              clarificationType: 'PROVIDE_INBODY_MEASURED_AT',
                              selection: { measuredAt: localToday },
                            }),
                        );
                      }}
                      style={[styles.chipBtn, submitting && styles.disabled]}
                    >
                      <Text style={styles.chipText}>Hôm nay</Text>
                    </Pressable>
                    <Pressable
                      testID={`inline-chip-inbody-yesterday-${draft.draftId}`}
                      accessibilityRole="button"
                      disabled={submitting}
                      onPress={() => {
                        const yesterday = addDaysIso(localToday, -1);
                        void runAction(
                          `CLARIFY:PROVIDE_INBODY_MEASURED_AT:${yesterday}`,
                          draft.revision,
                          (key, rev) =>
                            aiAgentApi.clarifyWorkflowDraft(draft.draftId, {
                              expectedRevision: rev,
                              commandKey: key,
                              clarificationType: 'PROVIDE_INBODY_MEASURED_AT',
                              selection: { measuredAt: yesterday },
                            }),
                        );
                      }}
                      style={[styles.chipBtn, submitting && styles.disabled]}
                    >
                      <Text style={styles.chipText}>Hôm qua</Text>
                    </Pressable>
                  </>
                ) : null}
                <Pressable
                  testID={`inline-chip-inbody-pick-date-${draft.draftId}`}
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={() => setDateTarget(dateKey)}
                  style={[styles.chipBtn, submitting && styles.disabled]}
                >
                  <Text style={styles.chipText}>Chọn ngày</Text>
                </Pressable>
              </View>)}
            </View>
          ) : null}

          {!isSaved && !missingMeasuredAt && sameDateBlocked ? (
            <Text style={styles.planCardMeta}>
              Phiếu cùng ngày đo khác giờ với phiếu trước. Mở chi tiết để xác nhận.
            </Text>
          ) : null}

          {!isSaved && capabilities && !saveEnabledByServer ? (
            <Text style={styles.planCardMeta}>
              Chức năng lưu phiếu InBody hiện đang tắt trên máy chủ.
            </Text>
          ) : null}

          {errorMsg ? <Text style={styles.dangerText}>{errorMsg}</Text> : null}

          <View style={styles.cardDualActionsRow}>
            <Pressable
              testID={`open-workflow-draft-${draft.draftId}`}
              accessibilityRole="button"
              accessibilityLabel="Xem chi tiết"
              disabled={submitting}
              onPress={() => onOpenDetails(draft.draftId, draft.workflowType)}
              style={styles.cardSecondaryBtn}
            >
              <Text style={styles.cardSecondaryBtnText}>Xem chi tiết</Text>
            </Pressable>

            <Pressable
              testID={`inline-save-draft-${draft.draftId}`}
              accessibilityRole="button"
              accessibilityLabel={acceptLabel}
              accessibilityState={{ disabled: isSaved || !canAccept || submitting }}
              disabled={isSaved || !canAccept || submitting}
              onPress={() => {
                if (isSaved || !canAccept || submitting) return;
                void runAction(
                  `ACCEPT:${draft.draftId}:${draft.revision}`,
                  draft.revision,
                  (key, rev) =>
                    aiAgentApi.decideWorkflowDraft(draft.draftId, {
                      expectedRevision: rev,
                      commandKey: key,
                      action: 'ACCEPT',
                      saveMode: saveModeVal as 'INBODY_NEW_VERSION' | 'INBODY_UPDATE_SAME_DATE',
                    }),
                  true,
                );
              }}
              style={[
                isSaved ? styles.cardSavedBtn : styles.cardPrimaryBtn,
                !isSaved && (!canAccept || submitting) && styles.disabled,
              ]}
            >
              {savingAccept ? <ActivityIndicator size="small" color={palette.textOnPrimary} /> : null}
              <Text style={isSaved ? styles.cardSavedBtnText : styles.cardPrimaryBtnText}>
                {acceptLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  if (draft.status === 'SAVED_TO_LIBRARY' || draft.status === 'INBODY_SAVED' || draft.status === 'MEAL_PLAN_SAVED') {
    const doneLabel = draft.status === 'INBODY_SAVED' ? 'Đã lưu.' : 'Đã lưu giáo án.';
    return (
      <View testID={`inline-workflow-saved-${draft.draftId}`} style={styles.card}>
        <Text style={styles.successText}>{doneLabel}</Text>

        <View style={styles.cardDualActionsRow}>
          <Pressable
            testID={`open-workflow-draft-${draft.draftId}`}
            accessibilityRole="button"
            accessibilityLabel="Xem chi tiết"
            disabled={submitting}
            onPress={() => onOpenDetails(draft.draftId, draft.workflowType)}
            style={styles.cardSecondaryBtn}
          >
            <Text style={styles.cardSecondaryBtnText}>Xem chi tiết</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: true }}
            disabled
            style={styles.cardSavedBtn}
          >
            <Text style={styles.cardSavedBtnText}>Đã lưu</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (draft.status === 'REJECTED' || draft.status === 'CANCELLED') {
    return (
      <View testID={`inline-workflow-closed-${draft.draftId}`} style={styles.card}>
        <Text style={styles.caption}>
          {draft.status === 'REJECTED' ? 'Đã bỏ đề xuất này.' : 'Đã hủy đề xuất.'}
        </Text>
      </View>
    );
  }

  if (draft.status === 'NEEDS_INPUT' && !mealPlanSaveable) {
    if(historical)return null;
    if (!reply && draft.workflowType === 'NUTRITION_MEAL_PLAN' && Object.keys(daysMap).length === 0) {
      // No preview yet. A V2 answer still goes through the normal scoped chat turn.
      return answers;
    }
    const rangeBlocked = draft.workflowType === 'PLAN_RANGE_CREATE' &&
      (!capabilities?.planRangeCreateEnabled || blockedRevision === [draft.draftId, draft.revision].join(':'));
    const preferences = (payload.preferences ?? {}) as Record<string, unknown>;
    const exclusions = Array.isArray(preferences.pendingExclusions);
    const field = rangePreferenceField(draft);
    const showMinutes = nextAction !== 'ASK_SCHEDULE' && !exclusions && !rangeBlocked && draft.workflowType === 'PLAN_RANGE_CREATE' &&
      draft.clarification?.clarificationType === 'PROVIDE_RANGE_PREFERENCES' &&
      (field === 'preferredDaysPerWeek' || field === 'preferredSessionMinutes') &&
      preferences.preferredSessionMinutes == null;
    const validMinutes = /^[0-9]{2,3}$/.test(minutes) && Number(minutes) >= 15 && Number(minutes) <= 180;
    const chips = rangeBlocked || nextAction === 'ASK_GOAL' || nextAction === 'ASK_ALLERGY'
      ? [] : buildQuickChips(draft, capabilities);
    const choosingEquipment = !exclusions && !rangeBlocked && draft.workflowType === 'PLAN_RANGE_CREATE' &&
      draft.clarification?.clarificationType === 'PROVIDE_RANGE_PREFERENCES' && rangePreferenceField(draft) === 'equipment';
    const choosingLimitations = !exclusions && !rangeBlocked && draft.workflowType === 'PLAN_RANGE_CREATE' &&
      draft.clarification?.clarificationType === 'PROVIDE_RANGE_PREFERENCES' && rangePreferenceField(draft) === 'limitations';

    if(reply&&!rangeBlocked){
      const preferenceOptions=(items:ReplyOption[], field:'equipment'|'limitations')=>{
        const commitGroup=(selected:ReplyOption[])=>
          deferred('PROVIDE_RANGE_PREFERENCES',rangeSelection(selected,field))();
        return items.map(item=>({...item,commitGroup}));
      };
      const options:ReplyOption[]=choosingEquipment ? preferenceOptions(equipment,'equipment') :
        choosingLimitations ? preferenceOptions(limitations,'limitations') :
        replies.length ? suggestions(nextAction==='ASK_ALLERGY'?'dị ứng':'mục tiêu') :
        chips.length ? chips.map(chip=>chip.kind==='date'?pickDate:{
          key:chip.key,label:chip.label,
          icon:chip.clarificationType==='SELECT_PERIOD'?'calendar':'sparkles',
          commit:chip.clarificationType && chip.selection ? deferred(chip.clarificationType,chip.selection):undefined,
        }) : suggestions(assistantText);
      return <View testID={'inline-workflow-clarify-'+draft.draftId} style={styles.clarification}>
        {datePicker}
        {exclusions && <Text style={styles.caption}>Ngày nghỉ cũ {dayNames(preferences.unavailableWeekdays)} · Mới {dayNames(preferences.pendingExclusions)}</Text>}
        <ReplyGrid reply={{...reply,busy:reply.busy||submitting}} items={options}
          multi={choosingEquipment||choosingLimitations||nextAction==='ASK_ALLERGY'}/>
        {!!errorMsg && <Text accessibilityRole="alert" style={styles.dangerText}>{errorMsg}</Text>}
        {!!Object.keys(daysMap).length && <Pressable accessibilityRole="button" disabled={submitting}
          style={styles.secondaryBtn} onPress={()=>onOpenDetails(draft.draftId,draft.workflowType)}>
          <Text style={styles.secondaryBtnText}>Xem chi tiết</Text></Pressable>}
      </View>;
    }
    return (
      <View testID={`inline-workflow-clarify-${draft.draftId}`} style={styles.clarification}>
        {rangeBlocked ? (
          <Text testID={`inline-range-disabled-${draft.draftId}`} style={styles.warningText}>
            Tính năng tạo giáo án nhiều ngày hiện đang tắt trên máy chủ. Đề xuất đã được giữ lại để bạn dùng sau.
          </Text>
        ) : (
          <>
            {savingChanges && !suspended && (
              <RequestProgress label="Đang cập nhật bản nháp…" style={styles.caption} />
            )}
            {answers}
            {datePicker}
            {exclusions && <Text style={styles.caption}>
              Ngày nghỉ cũ {dayNames(preferences.unavailableWeekdays)} · Mới {dayNames(preferences.pendingExclusions)}
              {'\n'}Chọn thêm hoặc thay để xác nhận lịch {String(preferences.preferredDaysPerWeek ?? 'chưa chốt')} buổi/tuần.
            </Text>}
            {choosingEquipment ? <EquipmentChoices key={`${draft.draftId}:${draft.revision}`}
              initial={(payload.preferences ?? {}) as Record<string, unknown>} busy={submitting}
              onSubmit={selection => { void runAction(`CLARIFY:EQUIPMENT:${JSON.stringify(selection)}`, draft.revision,
                (key, rev) => aiAgentApi.clarifyWorkflowDraft(draft.draftId, {
                  expectedRevision: rev, commandKey: key, clarificationType: 'PROVIDE_RANGE_PREFERENCES', selection,
                })); }} /> : choosingLimitations ? <LimitationsChoices key={`${draft.draftId}:${draft.revision}`}
              initial={(payload.preferences ?? {}) as Record<string, unknown>} busy={submitting}
              onSubmit={selection => { void runAction(`CLARIFY:LIMITATIONS:${JSON.stringify(selection)}`, draft.revision,
                (key, rev) => aiAgentApi.clarifyWorkflowDraft(draft.draftId, {
                  expectedRevision: rev, commandKey: key, clarificationType: 'PROVIDE_RANGE_PREFERENCES', selection,
                })); }} /> : chips.length > 0 ? (
              <View style={styles.chipsWrap}>
                {chips.map((chip) => (
                  <Pressable
                    key={chip.key}
                    testID={`inline-chip-${chip.key}`}
                    accessibilityRole="button"
                    disabled={submitting}
                    onPress={() => {
                      if (chip.kind === 'date') {
                        if (draft.workflowType === 'PLAN_DAY_PATCH' || onPlanReply) setDateTarget(dateKey);
                        else onRequestComposerFocus?.('Nhập ngày theo định dạng ngày/tháng/năm.');
                        return;
                      }
                      const clarType = chip.clarificationType!;
                      const sel = chip.selection!;
                      void runAction(
                        `CLARIFY:${clarType}:${JSON.stringify(sel)}`,
                        draft.revision,
                        (key, rev) =>
                          aiAgentApi.clarifyWorkflowDraft(draft.draftId, {
                            expectedRevision: rev,
                            commandKey: key,
                            clarificationType: clarType,
                            selection: sel,
                          }),
                      );
                    }}
                    style={({ pressed }) => [styles.chipBtn, pressed && styles.chipPressed, submitting && styles.disabled]}
                  >
                    <Text style={styles.chipText}>{chip.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {showMinutes && (
              <View style={styles.actionsRow}>
                <TextInput testID="wf-pref-minutes-input" keyboardType="number-pad" maxLength={3}
                  accessibilityLabel="Số phút mỗi buổi từ 15 đến 180" placeholder="15–180 phút"
                  value={minutes} onChangeText={setMinutes} editable={!submitting} style={styles.minutesInput} />
                <Pressable accessibilityRole="button" testID="wf-submit-range-prefs" style={[styles.secondaryBtn, (!validMinutes || submitting) && styles.disabled]}
                  disabled={!validMinutes || submitting} onPress={() => {
                    if (!validMinutes) return;
                    void runAction('CLARIFY:MINUTES:' + minutes, draft.revision, (key, rev) =>
                      aiAgentApi.clarifyWorkflowDraft(draft.draftId, {
                        expectedRevision: rev, commandKey: key, clarificationType: 'PROVIDE_RANGE_PREFERENCES',
                        selection: { preferredSessionMinutes: Number(minutes) },
                      }));
                  }}>
                  <Text style={styles.secondaryBtnText}>Đặt số phút</Text>
                </Pressable>
                {minutes && !validMinutes ? (
                  <Text accessibilityRole="alert" style={styles.warningText}>Nhập số nguyên từ 15 đến 180 phút.</Text>
                ) : null}
              </View>
            )}
          </>
        )}

      {errorMsg ? <Text style={styles.dangerText}>{errorMsg}</Text> : null}

        {!rangeBlocked && (Object.keys(daysMap).length > 0 || draft.workflowType === 'NUTRITION_MEAL_PLAN') &&
          (draft.workflowType !== 'PLAN_RANGE_CREATE' || rangePreferenceField(draft) === null) ? (
          <View style={styles.actionsRow}>
            <Pressable
              testID={`open-workflow-draft-${draft.draftId}`}
              accessibilityRole="button"
              accessibilityLabel={draft.workflowType === 'NUTRITION_MEAL_PLAN' && Object.keys(daysMap).length === 0
                ? 'Bổ sung thông tin ăn uống' : 'Xem chi tiết'}
              disabled={submitting}
              onPress={() => onOpenDetails(draft.draftId, draft.workflowType)}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>{draft.workflowType === 'NUTRITION_MEAL_PLAN' && Object.keys(daysMap).length === 0
                ? 'Bổ sung thông tin ăn uống' : 'Xem chi tiết'}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  // DRAFT_READY (non-workout, non-InBody workflows e.g. NUTRITION_MEAL_PLAN)
  const mealPlanReady =
    draft.workflowType !== 'NUTRITION_MEAL_PLAN' ||
    mealPlanSaveable;
  const acceptLabel = draft.workflowType === 'NUTRITION_MEAL_PLAN' ? 'Lưu thực đơn' : 'Chấp nhận';
  return (
    <View testID={`inline-workflow-ready-${draft.draftId}`} style={styles.card}>
      <Text style={styles.bodyText}>
        {draft.explanation || 'Đề xuất đã sẵn sàng để bạn xem và xác nhận.'}
      </Text>

      {errorMsg ? <Text style={styles.dangerText}>{errorMsg}</Text> : null}

      {draft.workflowType === 'NUTRITION_MEAL_PLAN' && payload.validationStatus === 'UNVERIFIED' ? (
        <Text style={styles.caption}>Thực đơn gợi ý. Hãy kiểm tra thành phần và khẩu phần trước khi lưu.</Text>
      ) : null}

      <View style={styles.cardDualActionsRow}>
        <Pressable
          testID={`open-workflow-draft-${draft.draftId}`}
          accessibilityRole="button"
          accessibilityLabel="Xem chi tiết"
          disabled={submitting}
          onPress={() => onOpenDetails(draft.draftId, draft.workflowType)}
          style={styles.cardSecondaryBtn}
        >
          <Text style={styles.cardSecondaryBtnText}>Xem chi tiết</Text>
        </Pressable>

        <Pressable
          testID={`inline-save-draft-${draft.draftId}`}
          accessibilityRole="button"
          accessibilityLabel={savingAccept ? 'Đang lưu...' : acceptLabel}
          accessibilityState={{ disabled: !mealPlanReady || submitting }}
          disabled={!mealPlanReady || submitting}
          onPress={() => {
            if (!mealPlanReady || submitting) return;
            void runAction(
              `ACCEPT:${draft.draftId}:${draft.revision}`,
              draft.revision,
              (key, rev) =>
                aiAgentApi.decideWorkflowDraft(draft.draftId, {
                  expectedRevision: rev,
                  commandKey: key,
                  action: 'ACCEPT',
                }),
              true,
            );
          }}
          style={[styles.cardPrimaryBtn, (!mealPlanReady || submitting) && styles.disabled]}
        >
          {savingAccept ? <ActivityIndicator size="small" color={palette.textOnPrimary} /> : null}
          <Text style={styles.cardPrimaryBtnText}>
            {savingAccept ? 'Đang lưu...' : acceptLabel}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  minutesInput: {
    ...typography.body, flexGrow: 1, flexBasis: 128, minWidth: 116, minHeight: 44,
    borderColor: palette.borderStrong, borderWidth: 1, borderRadius: 14,
    paddingHorizontal: 12, paddingVertical: 8, color: palette.textPrimary,
  },
  clarification: { gap: 10 },
  chipPressed: { backgroundColor: palette.brandSoft, borderColor: colors.brand[300] },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipBtn: {
    minHeight: 44,
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    backgroundColor: palette.surface,
    justifyContent: 'center',
  },
  chipText: {
    ...typography.bodySmall,
    color: palette.textPrimary,
    fontWeight: '500',
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 4,
  },
  primaryBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: palette.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryBtnText: {
    ...typography.caption,
    color: palette.textOnPrimary,
    fontWeight: '600',
  },
  secondaryBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.canvas,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryBtnText: {
    ...typography.bodySmall,
    color: palette.textPrimary,
    fontWeight: '600',
  },
  secondaryDangerBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.dangerText,
    justifyContent: 'center',
    alignItems: 'center',
  },
  label: {
    ...typography.label,
    color: palette.textPrimary,
  },
  bodyText: {
    ...typography.bodySmall,
    color: palette.textPrimary,
  },
  caption: {
    ...typography.caption,
    color: palette.textSecondary,
  },
  warningText: {
    ...typography.bodySmall,
    color: palette.dangerPressed,
  },
  successText: {
    ...typography.caption,
    color: palette.primary,
    fontWeight: '600',
  },
  dangerText: {
    ...typography.bodySmall,
    color: palette.dangerPressed,
    fontWeight: '600',
  },
  planCardContainer: {
    marginTop: spacing.xs,
    gap: 6,
    minWidth: 160,
    maxWidth: '100%',
  },
  planCard: {
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: 18,
    backgroundColor: palette.surface,
  },
  planCardTitle: {
    ...typography.label,
    color: colors.neutral[900],
    flexShrink: 1,
  },
  planCardMeta: {
    ...typography.bodySmall,
    color: colors.neutral[700],
  },
  cardDualActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: 2,
  },
  cardSecondaryBtn: {
    flexBasis: 110,
    flexGrow: 1,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brand[300],
    backgroundColor: colors.neutral[0],
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardSecondaryBtnText: {
    ...typography.label,
    color: colors.brand[600],
  },
  fullAction: { flexBasis: 'auto', flexGrow: 0, minHeight: 48, borderRadius: 15 },
  cardPrimaryBtn: {
    flexBasis: 110,
    flexGrow: 1,
    minHeight: 44,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.brand[600],
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardPrimaryBtnText: {
    flexShrink: 1,
    textAlign: 'center',
    ...typography.label,
    color: colors.neutral[0],
  },
  cardSavedBtn: {
    flexBasis: 110,
    flexGrow: 1,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.neutral[300],
    backgroundColor: colors.neutral[100],
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardSavedBtnText: {
    ...typography.label,
    color: colors.neutral[600],
  },
  disabled: {
    opacity: 0.5,
  },
});
