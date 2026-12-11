import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import { useAuth } from '@/features/auth/AuthContext';
import { InbodyField, inbodyFields, inbodyGroups } from '@/features/measurements/inbodySchema';
import { aiAgentApi } from '@/services/aiAgentApi';
import { ApiError, getAuthSessionBinding } from '@/services/apiClient';
import { createCommandKey } from '@/services/coachingApi';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import {
  InbodyDraftPayload,
  InbodyExtractionStatus,
  InbodyHistoryRow,
  InbodySaveMode,
  WorkflowCommandResponse,
  WorkflowDraftSummary,
  WorkflowDraftView,
} from '@/types/aiAgent';

export const INBODY_BASIC_ANTHROPOMETRIC_FIELDS: InbodyField[] = [
  { group: 'basic', key: 'weightKg', label: 'Cân nặng', unit: 'kg', type: 'number', basic: true },
  { group: 'basic', key: 'heightCm', label: 'Chiều cao', unit: 'cm', type: 'number', basic: true },
];

export const TOTAL_INBODY_REVIEW_FIELDS =
  INBODY_BASIC_ANTHROPOMETRIC_FIELDS.length + inbodyFields.length;

const PRIORITY_METRIC_KEYS = [
  'weightKg',
  'heightCm',
  'bmi',
  'skeletalMuscleKg',
  'bodyFatPercent',
  'bodyFatMassKg',
] as const;

const PRIORITY_KEY_SET = new Set<string>(PRIORITY_METRIC_KEYS);

const ALL_FIELD_DEFS: InbodyField[] = [
  ...INBODY_BASIC_ANTHROPOMETRIC_FIELDS,
  ...inbodyFields,
];

const FIELD_BY_KEY = new Map<string, InbodyField>(
  ALL_FIELD_DEFS.map((field) => [field.key, field]),
);

const VALID_ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?$/;
const VALID_NUMBER_RE = /^-?\d+(?:\.\d+)?$/;

export interface InbodyDraftReviewSheetProps {
  visible: boolean;
  draftId: string | null;
  onClose: () => void;
  onDraftUpdated?: (summary: WorkflowDraftSummary, draft?: WorkflowDraftView) => void;
  onRequestReuploadInbody?: () => void;
  onOpenInbody?: () => void;
}

type PendingCommand = {
  fingerprint: string;
  commandKey: string;
  expectedRevision: number;
  payload: Record<string, unknown>;
};

const TERMINAL_STATUSES = new Set([
  'INBODY_SAVED',
  'SAVED_TO_LIBRARY',
  'REJECTED',
  'CANCELLED',
  'FAILED',
]);

function bytesToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += chars[(triplet >> 18) & 63];
    out += chars[(triplet >> 12) & 63];
    out += i + 1 < bytes.length ? chars[(triplet >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? chars[triplet & 63] : '=';
  }
  return out;
}

function mapInbodyApiError(err: unknown): {
  message: string;
  isConflict: boolean;
  blocked: boolean;
} {
  if (err instanceof ApiError) {
    const code = err.errorResponse?.errorCode;
    if (err.status === 409 || code === 'WF_REVISION_CONFLICT' || code === 'WF_COMMAND_CONFLICT') {
      return {
        message: 'Dữ liệu vừa được cập nhật. Vui lòng tải lại trước khi sửa tiếp.',
        isConflict: true,
        blocked: false,
      };
    }
    if (err.status === 403 || code === 'WF_ACCESS_DENIED' || code === 'ACCOUNT_UNAVAILABLE') {
      return {
        message: 'Bạn không còn quyền truy cập nội dung này.',
        isConflict: false,
        blocked: true,
      };
    }
    if (err.status === 410 || code === 'WF_DRAFT_EXPIRED') {
      return {
        message: 'Đề xuất đã hết hạn.',
        isConflict: false,
        blocked: true,
      };
    }
    return {
      message: err.message || 'Không thể cập nhật chỉ số lúc này.',
      isConflict: false,
      blocked: false,
    };
  }
  return {
    message: err instanceof Error ? err.message : 'Đã xảy ra lỗi kết nối.',
    isConflict: false,
    blocked: false,
  };
}

function parseInbodyPayload(raw: Record<string, unknown> | undefined): InbodyDraftPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    saveMode: (raw.saveMode as InbodySaveMode) ?? 'INBODY_NEW_VERSION',
    extractionStatus: (raw.extractionStatus as InbodyExtractionStatus) ?? 'PARTIAL',
    measuredAt: typeof raw.measuredAt === 'string' ? raw.measuredAt : null,
    extractedFields: (raw.extractedFields as Record<string, string>) ?? {},
    observedFields: (raw.observedFields as InbodyDraftPayload['observedFields']) ?? {},
    userEditedFields: (raw.userEditedFields as Record<string, string>) ?? {},
    userClearedFields: Array.isArray(raw.userClearedFields) ? raw.userClearedFields.map(String) : [],
    preservedPriorFields: (raw.preservedPriorFields as Record<string, string>) ?? {},
    mergedFields: (raw.mergedFields as Record<string, string>) ?? {},
    fieldOrigins: (raw.fieldOrigins as InbodyDraftPayload['fieldOrigins']) ?? {},
    historyRows: Array.isArray(raw.historyRows) ? (raw.historyRows as InbodyHistoryRow[]) : [],
    unreadableFields: Array.isArray(raw.unreadableFields) ? raw.unreadableFields.map(String) : [],
    warnings: Array.isArray(raw.warnings) ? (raw.warnings as InbodyDraftPayload['warnings']) : [],
    sameDateSessionConfirmationRequired: Boolean(raw.sameDateSessionConfirmationRequired),
    sameDateSessionConfirmed: Boolean(raw.sameDateSessionConfirmed),
    provenance: (raw.provenance as InbodyDraftPayload['provenance']) ?? undefined,
  };
}

function isValidDisplayValue(field: InbodyField, rawVal: unknown): rawVal is string {
  if (rawVal === null || rawVal === undefined) return false;
  const trimmed = String(rawVal).trim();
  if (!trimmed) return false;
  if (field.type === 'number') {
    const normalized = trimmed.replace(',', '.');
    if (!VALID_NUMBER_RE.test(normalized)) return false;
    const num = Number(normalized);
    if (!Number.isFinite(num)) return false;
    if (!field.signed && num < 0) return false;
    if (field.positive && num <= 0) return false;
    if (typeof field.max === 'number' && num > field.max) return false;
    return true;
  }
  if (field.type === 'datetime-local') {
    return VALID_ISO_DATETIME_RE.test(trimmed);
  }
  if (field.type === 'select' && field.options?.length) {
    return field.options.some(([code]) => code === trimmed);
  }
  return true;
}

function formatDisplayValue(field: InbodyField, value: string): string {
  if (field.type === 'select' && field.options?.length) {
    const match = field.options.find(([code]) => code === value);
    return match ? match[1] : value;
  }
  return field.unit ? `${value} ${field.unit}` : value;
}

function formatDisplayDateTime(iso: string): string {
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return iso;
  const [, y, mo, d, h, mi] = m;
  return h === '00' && mi === '00' ? `${d}/${mo}/${y}` : `${d}/${mo}/${y} · ${h}:${mi}`;
}

function normalizeMeasuredAtInput(raw: string): { value?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { error: 'Vui lòng nhập ngày đo.' };
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { value: `${trimmed}T00:00` };
  }
  if (VALID_ISO_DATETIME_RE.test(trimmed)) {
    return { value: trimmed.replace(' ', 'T').slice(0, 16) };
  }
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[T\s]+(\d{1,2}):(\d{2}))?$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const mo = Number(dmy[2]);
    const y = Number(dmy[3]);
    const h = dmy[4] ? Number(dmy[4]) : 0;
    const mi = dmy[5] ? Number(dmy[5]) : 0;
    const dt = new Date(Date.UTC(y, mo - 1, d, h, mi));
    if (
      dt.getUTCFullYear() !== y ||
      dt.getUTCMonth() + 1 !== mo ||
      dt.getUTCDate() !== d ||
      h > 23 ||
      mi > 59
    ) {
      return { error: 'Ngày đo không hợp lệ.' };
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    return { value: `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}` };
  }
  return { error: 'Nhập ngày theo dạng DD/MM/YYYY hoặc YYYY-MM-DD.' };
}

function validateFieldInput(field: InbodyField, rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed) return `${field.label}: vui lòng nhập giá trị hợp lệ.`;
  if (field.type === 'number') {
    const normalized = trimmed.replace(',', '.');
    if (!VALID_NUMBER_RE.test(normalized)) {
      return `${field.label}: vui lòng nhập số hợp lệ.`;
    }
    const num = Number(normalized);
    if (!field.signed && num < 0) {
      return `${field.label}: không chấp nhận số âm.`;
    }
    if (field.positive && num <= 0) {
      return `${field.label}: giá trị phải lớn hơn 0.`;
    }
    if (typeof field.max === 'number' && num > field.max) {
      return `${field.label}: vượt quá giới hạn cho phép (${field.max}).`;
    }
  } else if (field.type === 'datetime-local') {
    const res = normalizeMeasuredAtInput(trimmed);
    if (res.error) return res.error;
  } else if (field.type === 'select' && field.options?.length) {
    const allowed = new Set(field.options.map(([v]) => v));
    if (!allowed.has(trimmed)) {
      return `${field.label}: lựa chọn không hợp lệ.`;
    }
  } else if (field.maxLength && trimmed.length > field.maxLength) {
    return `${field.label}: tối đa ${field.maxLength} ký tự.`;
  }
  return null;
}

function isValidHistoryRow(row: InbodyHistoryRow): boolean {
  if (!row.at || !VALID_ISO_DATETIME_RE.test(row.at.trim())) return false;
  return [row.weightKg, row.smmKg, row.pbf].some(
    (v) => typeof v === 'string' && v.trim() !== '' && VALID_NUMBER_RE.test(v.trim().replace(',', '.')),
  );
}

export function InbodyDraftReviewSheet({
  visible,
  draftId,
  onClose,
  onDraftUpdated,
}: InbodyDraftReviewSheetProps) {
  const { user, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  const scopeKey = `${user?.id ?? 'anon'}:${activeCapability ?? 'NONE'}:${binding.authEpoch}:${binding.capabilityEpoch}`;

  const [draft, setDraft] = useState<WorkflowDraftView | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [hasConflict, setHasConflict] = useState(false);
  const [accessBlocked, setAccessBlocked] = useState(false);
  const [busy, setBusy] = useState(false);

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);

  const [showPhoto, setShowPhoto] = useState(false);
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const accessBlockedRef = useRef(false);
  const pendingCommandRef = useRef<PendingCommand | null>(null);
  const scopeRef = useRef(scopeKey);
  const mountedRef = useRef(true);
  const onDraftUpdatedRef = useRef(onDraftUpdated);
  const loadRequestRef = useRef(0);

  useEffect(() => {
    onDraftUpdatedRef.current = onDraftUpdated;
  }, [onDraftUpdated]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const resetAllState = useCallback(() => {
    accessBlockedRef.current = false;
    setDraft(null);
    setLoadError(null);
    setActionError(null);
    setHasConflict(false);
    setAccessBlocked(false);
    setBusy(false);
    setEditingKey(null);
    setEditingValue('');
    setConfirmCloseOpen(false);
    setShowPhoto(false);
    setImageUri(null);
    setImageError(null);
    pendingCommandRef.current = null;
    inFlightRef.current = false;
  }, []);

  const blockAccess = useCallback(() => {
    accessBlockedRef.current = true;
    setAccessBlocked(true);
    setDraft(null);
    setEditingKey(null);
    setEditingValue('');
    setImageUri(null);
    setShowPhoto(false);
    pendingCommandRef.current = null;
  }, []);

  useEffect(() => {
    if (scopeRef.current !== scopeKey) {
      scopeRef.current = scopeKey;
      resetAllState();
    }
  }, [scopeKey, resetAllState]);

  const payload = useMemo(() => parseInbodyPayload(draft?.payload), [draft?.payload]);

  const loadDraft = useCallback(async () => {
    if (!visible || !draftId) return;
    const expectedScope = scopeKey;
    const requestId = ++loadRequestRef.current;
    const currentBinding = getAuthSessionBinding();
    const shouldContinue = () =>
      mountedRef.current && scopeRef.current === expectedScope && loadRequestRef.current === requestId;
    setLoading(true);
    setLoadError(null);
    setHasConflict(false);
    try {
      const view = await aiAgentApi.getWorkflowDraft(draftId, {
        scope: { ...currentBinding, shouldContinue },
      });
      if (!shouldContinue()) return;
      setDraft(view);
      accessBlockedRef.current = false;
      setAccessBlocked(false);
      onDraftUpdatedRef.current?.(
        {
          draftId: view.draftId,
          draftType: view.workflowType,
          revision: view.revision,
          status: view.status,
        },
        view,
      );
    } catch (err) {
      if (!shouldContinue()) return;
      const mapped = mapInbodyApiError(err);
      setLoadError(mapped.message);
      if (mapped.blocked) blockAccess();
    } finally {
      if (shouldContinue()) setLoading(false);
    }
  }, [visible, draftId, scopeKey, blockAccess]);

  useEffect(() => {
    if (!visible || !draftId) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadDraft();
      }
    });
    return () => {
      active = false;
      loadRequestRef.current += 1;
    };
  }, [visible, draftId, loadDraft]);

  const sourceMediaId = useMemo(() => {
    if (payload?.provenance?.mediaId) return payload.provenance.mediaId;
    const refs = draft?.references as { mediaIds?: string[] } | undefined;
    return Array.isArray(refs?.mediaIds) && refs.mediaIds.length > 0 ? refs.mediaIds[0] : null;
  }, [payload, draft?.references]);

  useEffect(() => {
    if (!visible || !showPhoto || !sourceMediaId || accessBlocked || imageUri) return;
    const expectedScope = scopeRef.current;
    const abort = new AbortController();
    const isLive = () =>
      mountedRef.current && scopeRef.current === expectedScope && !abort.signal.aborted;
    void (async () => {
      await Promise.resolve();
      if (!isLive()) return;
      setImageLoading(true);
      setImageError(null);
      try {
        const bytes = await aiAgentApi.downloadInbodyImageBytes(sourceMediaId, isLive, abort.signal);
        if (!isLive()) return;
        const isPng = bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50;
        const mime = isPng ? 'image/png' : 'image/jpeg';
        setImageUri(`data:${mime};base64,${bytesToBase64(bytes)}`);
      } catch (err) {
        if (!isLive()) return;
        const mapped = mapInbodyApiError(err);
        if (mapped.blocked) {
          blockAccess();
          setActionError(mapped.message);
        }
        setImageError('Không thể tải ảnh phiếu InBody.');
      } finally {
        if (isLive()) setImageLoading(false);
      }
    })();
    return () => {
      abort.abort();
    };
  }, [visible, showPhoto, sourceMediaId, accessBlocked, imageUri, blockAccess]);

  const isMutable = Boolean(draft && !TERMINAL_STATUSES.has(draft.status) && !accessBlocked);

  const hasUnsavedInlineEdit = useMemo(() => {
    if (!editingKey || !payload) return false;
    const original = payload.mergedFields?.[editingKey] ?? '';
    return editingValue.trim() !== original.trim();
  }, [editingKey, editingValue, payload]);

  const applyCommandResponse = useCallback(
    (resp: WorkflowCommandResponse) => {
      const nextView: WorkflowDraftView = {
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
        sourceAiRunId: resp.aiRunId ?? draft?.sourceAiRunId ?? null,
        expiresAt: draft?.expiresAt ?? null,
        createdAt: draft?.createdAt ?? new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setDraft(nextView);
      setHasConflict(false);
      onDraftUpdated?.(
        {
          draftId: resp.draftId,
          draftType: resp.workflowType,
          revision: resp.revision,
          status: resp.status,
        },
        nextView,
      );
    },
    [draft, onDraftUpdated],
  );

  const patchDraftFields = useCallback(
    async (changes: Record<string, unknown>) => {
      if (!draft || !isMutable || accessBlockedRef.current || inFlightRef.current) return false;
      const fingerprint = JSON.stringify({ rev: draft.revision, changes });
      const existing = pendingCommandRef.current;
      const cmd: PendingCommand =
        existing && existing.fingerprint === fingerprint
          ? existing
          : {
              fingerprint,
              commandKey: createCommandKey(),
              expectedRevision: draft.revision,
              payload: changes,
            };
      pendingCommandRef.current = cmd;

      inFlightRef.current = true;
      setBusy(true);
      setActionError(null);
      const expectedScope = scopeRef.current;
      const currentBinding = getAuthSessionBinding();
      const shouldContinue = () => mountedRef.current && scopeRef.current === expectedScope;
      try {
        const resp = await aiAgentApi.patchWorkflowDraft(
          draft.draftId,
          {
            expectedRevision: cmd.expectedRevision,
            commandKey: cmd.commandKey,
            patchType: 'INBODY_EDIT',
            changes: cmd.payload,
          },
          { scope: { ...currentBinding, shouldContinue }, retryOn401: false },
        );
        if (!shouldContinue()) return false;
        pendingCommandRef.current = null;
        applyCommandResponse(resp);
        return true;
      } catch (err) {
        if (!shouldContinue()) return false;
        const mapped = mapInbodyApiError(err);
        setActionError(mapped.message);
        if (mapped.isConflict) {
          setHasConflict(true);
          pendingCommandRef.current = null;
        }
        if (mapped.blocked) blockAccess();
        return false;
      } finally {
        inFlightRef.current = false;
        if (shouldContinue()) setBusy(false);
      }
    },
    [draft, isMutable, applyCommandResponse, blockAccess],
  );

  const handleSaveSingleField = useCallback(async () => {
    if (!editingKey) return;
    const fieldDef =
      editingKey === 'measuredAt'
        ? FIELD_BY_KEY.get('measuredAt') ?? {
            group: 'meta',
            key: 'measuredAt',
            label: 'Ngày đo',
            unit: '',
            type: 'datetime-local',
          }
        : FIELD_BY_KEY.get(editingKey);
    if (!fieldDef) return;

    const err = validateFieldInput(fieldDef, editingValue);
    if (err) {
      setActionError(err);
      return;
    }

    let normalized = editingValue.trim();
    if (fieldDef.type === 'number') {
      normalized = normalized.replace(',', '.');
    } else if (fieldDef.type === 'datetime-local') {
      const parsed = normalizeMeasuredAtInput(normalized);
      if (!parsed.value) {
        setActionError(parsed.error ?? 'Ngày đo không hợp lệ.');
        return;
      }
      normalized = parsed.value;
    }

    const ok = await patchDraftFields({ userEditedFields: { [editingKey]: normalized } });
    if (ok) {
      setEditingKey(null);
      setEditingValue('');
      setConfirmCloseOpen(false);
    }
  }, [editingKey, editingValue, patchDraftFields]);

  const handleAttemptClose = useCallback(() => {
    if (hasUnsavedInlineEdit && !confirmCloseOpen) {
      setConfirmCloseOpen(true);
      return;
    }
    setEditingKey(null);
    setEditingValue('');
    setConfirmCloseOpen(false);
    onClose();
  }, [hasUnsavedInlineEdit, confirmCloseOpen, onClose]);

  const startEditField = (key: string, currentValue: string) => {
    if (!isMutable || busy) return;
    setActionError(null);
    setConfirmCloseOpen(false);
    setEditingKey(key);
    setEditingValue(currentValue);
  };

  const validMeasuredAt = useMemo(() => {
    const raw = payload?.mergedFields?.measuredAt;
    if (!raw || !VALID_ISO_DATETIME_RE.test(raw.trim())) return null;
    return raw.trim();
  }, [payload]);

  const priorityFields = useMemo(() => {
    if (!payload?.mergedFields) return [];
    const items: { field: InbodyField; value: string }[] = [];
    for (const key of PRIORITY_METRIC_KEYS) {
      const field = FIELD_BY_KEY.get(key);
      const rawVal = payload.mergedFields[key];
      if (field && isValidDisplayValue(field, rawVal)) {
        items.push({ field, value: String(rawVal).trim() });
      }
    }
    return items;
  }, [payload]);

  const groupedOtherFields = useMemo(() => {
    if (!payload?.mergedFields) return [];
    const sections: { groupId: string; title: string; items: { field: InbodyField; value: string }[] }[] = [];
    for (const [groupId, title] of inbodyGroups) {
      const items: { field: InbodyField; value: string }[] = [];
      for (const field of inbodyFields) {
        if (field.group !== groupId) continue;
        if (field.key === 'measuredAt' || PRIORITY_KEY_SET.has(field.key)) continue;
        const rawVal = payload.mergedFields[field.key];
        if (isValidDisplayValue(field, rawVal)) {
          items.push({ field, value: String(rawVal).trim() });
        }
      }
      if (items.length > 0) {
        sections.push({ groupId, title, items });
      }
    }
    return sections;
  }, [payload]);

  const validHistoryRows = useMemo(
    () => (payload?.historyRows ?? []).filter(isValidHistoryRow),
    [payload],
  );

  const renderMetricRow = (field: InbodyField, value: string) => {
    const isEditingThis = editingKey === field.key;
    return (
      <View key={field.key} style={styles.metricRowContainer} testID={`inbody-field-${field.key}`}>
        <Pressable
          accessibilityRole={isMutable ? 'button' : 'text'}
          accessibilityLabel={`${field.label}: ${formatDisplayValue(field, value)}`}
          disabled={!isMutable || busy}
          onPress={() => startEditField(field.key, value)}
          style={styles.metricRow}
        >
          <Text style={styles.metricLabel}>{field.label}</Text>
          <View style={styles.metricValueWrap}>
            <Text style={styles.metricValue}>{formatDisplayValue(field, value)}</Text>
            {isMutable ? (
              <AppIcon name="edit" size={14} color={palette.textSecondary} />
            ) : null}
          </View>
        </Pressable>

        {isEditingThis ? (
          <View style={styles.inlineEditor} testID={`inbody-inline-editor-${field.key}`}>
            {field.type === 'select' && field.options ? (
              <View style={styles.optionRow}>
                {field.options.map(([optVal, optLabel]) => (
                  <Pressable
                    key={optVal}
                    disabled={busy}
                    onPress={() => setEditingValue(optVal)}
                    style={[
                      styles.optionChip,
                      editingValue === optVal && styles.optionChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.optionChipText,
                        editingValue === optVal && styles.optionChipTextActive,
                      ]}
                    >
                      {optLabel}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <TextInput
                editable={!busy}
                value={editingValue}
                onChangeText={setEditingValue}
                keyboardType={field.type === 'number' ? 'decimal-pad' : 'default'}
                maxLength={field.maxLength ?? 100}
                accessibilityLabel={`Sửa ${field.label}`}
                style={styles.input}
              />
            )}
            <View style={styles.inlineEditorActions}>
              <Pressable
                testID={`inbody-edit-cancel-${field.key}`}
                disabled={busy}
                onPress={() => {
                  setEditingKey(null);
                  setEditingValue('');
                  setActionError(null);
                }}
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>Hủy</Text>
              </Pressable>
              <Pressable
                testID={`inbody-edit-save-${field.key}`}
                disabled={busy}
                onPress={() => void handleSaveSingleField()}
                style={[styles.primaryBtn, busy && styles.btnDisabled]}
              >
                <Text style={styles.primaryBtnText}>{busy ? 'Đang lưu...' : 'Lưu'}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleAttemptClose}>
      <SafeAreaView style={styles.root}>
        <KeyboardAvoidingView
          style={styles.root}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Chỉ số InBody</Text>
            <Pressable
              testID="inbody-review-close"
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              onPress={handleAttemptClose}
              style={styles.closeBtn}
            >
              <AppIcon name="close" size={22} color={palette.textPrimary} />
            </Pressable>
          </View>

          {confirmCloseOpen ? (
            <View style={styles.warningBanner} testID="inbody-unsaved-confirm">
              <Text style={styles.warningText}>
                Bạn có thay đổi chưa lưu. Đóng ngay sẽ giữ nguyên dữ liệu trước đó.
              </Text>
              <View style={styles.inlineEditorActions}>
                <Pressable
                  onPress={() => setConfirmCloseOpen(false)}
                  style={styles.secondaryBtn}
                >
                  <Text style={styles.secondaryBtnText}>Tiếp tục sửa</Text>
                </Pressable>
                <Pressable
                  testID="inbody-discard-and-close"
                  onPress={() => {
                    setEditingKey(null);
                    setEditingValue('');
                    setConfirmCloseOpen(false);
                    onClose();
                  }}
                  style={styles.dangerBtn}
                >
                  <Text style={styles.dangerBtnText}>Thoát không lưu</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {loading ? <ActivityIndicator size="small" color={palette.primary} /> : null}

            {loadError ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{loadError}</Text>
                <Pressable onPress={() => void loadDraft()} style={styles.secondaryBtn}>
                  <Text style={styles.secondaryBtnText}>Tải lại</Text>
                </Pressable>
              </View>
            ) : null}

            {actionError ? (
              <View style={styles.errorBox} testID="inbody-action-error">
                <Text style={styles.errorText}>{actionError}</Text>
                {hasConflict ? (
                  <Pressable
                    testID="inbody-reload-conflict"
                    onPress={() => void loadDraft()}
                    style={styles.secondaryBtn}
                  >
                    <Text style={styles.secondaryBtnText}>Tải lại bản mới nhất</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {draft && payload ? (
              <>
                {validMeasuredAt || isMutable ? (
                  <View style={styles.sectionCard} testID="inbody-measured-at-card">
                    <Pressable
                      accessibilityRole={isMutable ? 'button' : 'text'}
                      accessibilityLabel={
                        validMeasuredAt
                          ? `Ngày đo: ${formatDisplayDateTime(validMeasuredAt)}`
                          : 'Nhập ngày đo'
                      }
                      disabled={!isMutable || busy}
                      onPress={() =>
                        startEditField('measuredAt', validMeasuredAt ?? '')
                      }
                      style={styles.metricRow}
                    >
                      <Text style={styles.metricLabel}>Ngày đo</Text>
                      <View style={styles.metricValueWrap}>
                        <Text style={styles.metricValue}>
                          {validMeasuredAt ? formatDisplayDateTime(validMeasuredAt) : 'Bổ sung ngày đo'}
                        </Text>
                        {isMutable ? (
                          <AppIcon name="edit" size={14} color={palette.textSecondary} />
                        ) : null}
                      </View>
                    </Pressable>
                    {editingKey === 'measuredAt' ? (
                      <View style={styles.inlineEditor} testID="inbody-inline-editor-measuredAt">
                        <TextInput
                          editable={!busy}
                          value={editingValue}
                          onChangeText={setEditingValue}
                          placeholder="DD/MM/YYYY hoặc YYYY-MM-DD"
                          placeholderTextColor={palette.textSecondary}
                          accessibilityLabel="Sửa ngày đo"
                          style={styles.input}
                        />
                        <View style={styles.inlineEditorActions}>
                          <Pressable
                            disabled={busy}
                            onPress={() => {
                              setEditingKey(null);
                              setEditingValue('');
                              setActionError(null);
                            }}
                            style={styles.secondaryBtn}
                          >
                            <Text style={styles.secondaryBtnText}>Hủy</Text>
                          </Pressable>
                          <Pressable
                            testID="inbody-edit-save-measuredAt"
                            disabled={busy}
                            onPress={() => void handleSaveSingleField()}
                            style={[styles.primaryBtn, busy && styles.btnDisabled]}
                          >
                            <Text style={styles.primaryBtnText}>
                              {busy ? 'Đang lưu...' : 'Lưu'}
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {payload.sameDateSessionConfirmationRequired &&
                !payload.sameDateSessionConfirmed &&
                isMutable ? (
                  <Pressable
                    testID="inbody-same-date-confirm"
                    disabled={busy}
                    onPress={() =>
                      void patchDraftFields({ sameDateSessionConfirmed: true })
                    }
                    style={styles.warningBanner}
                  >
                    <Text style={styles.warningText}>
                      ☐ Xác nhận cùng ngày đo nhưng khác giờ với phiếu trước
                    </Text>
                  </Pressable>
                ) : null}

                {priorityFields.length > 0 ? (
                  <View style={styles.sectionCard} testID="inbody-priority-group">
                    <Text style={styles.sectionTitle}>Chỉ số chính</Text>
                    {priorityFields.map(({ field, value }) => renderMetricRow(field, value))}
                  </View>
                ) : null}

                {groupedOtherFields.map((section) => (
                  <View
                    key={section.groupId}
                    style={styles.sectionCard}
                    testID={`inbody-group-${section.groupId}`}
                  >
                    <Text style={styles.sectionTitle}>{section.title}</Text>
                    {section.items.map(({ field, value }) => renderMetricRow(field, value))}
                  </View>
                ))}

                {validHistoryRows.length > 0 ? (
                  <View style={styles.sectionCard} testID="inbody-history-group">
                    <Text style={styles.sectionTitle}>Lịch sử đo trên phiếu</Text>
                    {validHistoryRows.map((row, idx) => (
                      <View key={`hist-${idx}`} style={styles.historyRow}>
                        <Text style={styles.metricLabel}>
                          {formatDisplayDateTime(row.at!)}
                        </Text>
                        <Text style={styles.metricValue}>
                          {[
                            row.weightKg ? `${row.weightKg} kg` : null,
                            row.smmKg ? `Cơ ${row.smmKg} kg` : null,
                            row.pbf ? `Mỡ ${row.pbf}%` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {sourceMediaId ? (
                  <View style={styles.sectionCard}>
                    <Pressable
                      testID="inbody-toggle-photo"
                      accessibilityRole="button"
                      onPress={() => setShowPhoto((v) => !v)}
                      style={styles.photoToggleBtn}
                    >
                      <Text style={styles.photoToggleText}>
                        {showPhoto ? 'Ẩn ảnh phiếu gốc' : 'Xem ảnh phiếu gốc'}
                      </Text>
                    </Pressable>
                    {showPhoto ? (
                      <View style={styles.photoPreviewBox}>
                        {imageLoading ? (
                          <ActivityIndicator size="small" color={palette.primary} />
                        ) : imageUri ? (
                          <Image
                            source={{ uri: imageUri }}
                            accessibilityLabel="Ảnh phiếu InBody đã tải lên"
                            style={styles.sourceImage}
                            resizeMode="contain"
                          />
                        ) : imageError ? (
                          <Text style={styles.mutedText}>{imageError}</Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.canvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  headerTitle: { ...typography.h2, color: palette.textPrimary },
  closeBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xl },
  sectionCard: {
    backgroundColor: palette.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.sm,
    gap: spacing.xs,
  },
  sectionTitle: { ...typography.label, color: palette.textPrimary, marginBottom: 2 },
  metricRowContainer: {
    borderTopWidth: 1,
    borderTopColor: palette.border,
    paddingVertical: 8,
    gap: 8,
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  metricLabel: { ...typography.bodySmall, color: palette.textSecondary, flex: 1 },
  metricValueWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metricValue: { ...typography.bodySmall, fontWeight: '600', color: palette.textPrimary },
  inlineEditor: {
    gap: 8,
    paddingTop: 4,
  },
  inlineEditorActions: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: palette.textPrimary,
    backgroundColor: palette.canvas,
  },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  optionChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.canvas,
  },
  optionChipActive: { borderColor: palette.primary, backgroundColor: palette.brandSoft },
  optionChipText: { ...typography.caption, color: palette.textPrimary },
  optionChipTextActive: { color: palette.primary, fontWeight: '600' },
  historyRow: {
    borderTopWidth: 1,
    borderTopColor: palette.border,
    paddingVertical: 6,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  photoToggleBtn: {
    paddingVertical: 6,
    alignItems: 'center',
  },
  photoToggleText: {
    ...typography.caption,
    fontWeight: '600',
    color: palette.primary,
  },
  photoPreviewBox: {
    marginTop: 6,
    alignItems: 'center',
  },
  sourceImage: {
    width: '100%',
    height: 180,
    borderRadius: radius.sm,
    backgroundColor: palette.canvas,
  },
  mutedText: { ...typography.caption, color: palette.textSecondary },
  warningBanner: {
    backgroundColor: '#FEF3C7',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#F59E0B',
    padding: spacing.sm,
    gap: 8,
  },
  warningText: { ...typography.caption, color: '#92400E' },
  errorBox: {
    backgroundColor: '#FEE2E2',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#EF4444',
    padding: spacing.sm,
    gap: 8,
  },
  errorText: { ...typography.caption, color: '#991B1B' },
  primaryBtn: {
    flex: 1,
    backgroundColor: palette.primary,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  primaryBtnText: { ...typography.caption, fontWeight: '600', color: '#FFFFFF' },
  secondaryBtn: {
    flex: 1,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  secondaryBtnText: { ...typography.caption, fontWeight: '600', color: palette.textPrimary },
  dangerBtn: {
    flex: 1,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#EF4444',
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  dangerBtnText: { ...typography.caption, fontWeight: '600', color: '#991B1B' },
  btnDisabled: { opacity: 0.45 },
});
