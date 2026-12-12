import React, { ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { imageAttachmentPurpose, type AiImagePurpose } from '@/features/chatbot/imageAttachmentPurpose';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppIcon } from '@/design-system/components/AppIcon';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { useChatScroll } from '@/features/chat/useChatScroll';
import { radius } from '@/design-system/tokens/radius';
import { spacing } from '@/design-system/tokens/spacing';
import { typography } from '@/design-system/tokens/typography';
import { useAuth } from '@/features/auth/AuthContext';
import {
  AI_EXERCISE_IMAGE_MAX_BYTES,
  AI_EXERCISE_IMAGE_MAX_DIMENSION,
  AI_EXERCISE_IMAGE_MAX_PIXELS,
  aiAgentApi,
} from '@/services/aiAgentApi';
import { ApiError } from '@/services/apiClient';
import { countCodePoints, F01_QUESTION_MIN_LENGTH, F01_QUESTION_MAX_LENGTH } from '@/services/aiKnowledgeApi';
import { AiConversationSummary, AiConversationTurn, WorkflowCapabilitiesView, WorkflowDraftView, WorkflowType } from '@/types/aiAgent';
import { InbodyDraftReviewSheet } from '@/features/chatbot/InbodyDraftReviewSheet';
import { InlineWorkflowCard } from '@/features/chatbot/InlineWorkflowCard';
import { WorkflowDraftPreviewSheet } from '@/features/chatbot/WorkflowDraftPreviewSheet';
import { supersededPlanTurns, turnPresentation } from '@/features/chatbot/chatbotPresentation';

export interface AiAgentConversationScreenProps {
  initialConversationId?: string;
  subjectId?: string;
  actorRole?: 'STUDENT' | 'TRAINER';
  onBack?: () => void;
  onReviewProposal?: (recommendationId: string, proposalType: string) => void;
}

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function AiAgentConversationScreen(props: AiAgentConversationScreenProps = {}) {
  const { user, activeCapability } = useAuth();
  const canUseStudentImageFeature =
    Boolean(user?.capabilities?.hasStudentProfile) && activeCapability === 'STUDENT';
  const scopeKey = `${user?.id ?? 'anon'}:${activeCapability ?? 'none'}:${props.actorRole ?? 'STUDENT'}:${props.subjectId ?? 'self'}:${props.initialConversationId ?? 'new'}`;
  return (
    <AiAgentConversationInner
      key={scopeKey}
      currentUserId={user?.id}
      canUseStudentImageFeature={canUseStudentImageFeature}
      {...props}
    />
  );
}

interface AiAgentConversationInnerProps extends AiAgentConversationScreenProps {
  currentUserId?: string;
  canUseStudentImageFeature: boolean;
}

interface SelectedExerciseImage {
  uri: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png';
  fileSize?: number;
  uploadedMediaId?: string;
  uploadedPurpose?: AiImagePurpose;
}

function validatePickedExerciseImage(
  asset: Pick<ImagePicker.ImagePickerAsset, 'uri' | 'fileName' | 'mimeType' | 'fileSize' | 'width' | 'height'>,
): { ok: true; image: SelectedExerciseImage } | { ok: false; error: string } {
  const rawName = (asset.fileName || asset.uri.split('/').pop() || 'exercise-image').trim();
  const lowerName = rawName.toLowerCase();
  const rawMime = asset.mimeType?.trim().toLowerCase();

  if (
    rawMime === 'image/heic' ||
    rawMime === 'image/heif' ||
    rawMime === 'image/webp' ||
    /\.(heic|heif|webp)$/i.test(lowerName)
  ) {
    return {
      ok: false,
      error: 'Chỉ hỗ trợ ảnh JPEG hoặc PNG; không hỗ trợ định dạng HEIC/HEIF/WebP.',
    };
  }

  let mimeType: 'image/jpeg' | 'image/png' | null = null;
  if (rawMime === 'image/jpeg' || rawMime === 'image/jpg') {
    mimeType = 'image/jpeg';
  } else if (rawMime === 'image/png') {
    mimeType = 'image/png';
  } else if (!rawMime) {
    if (/\.png$/i.test(lowerName)) mimeType = 'image/png';
    else if (/\.jpe?g$/i.test(lowerName)) mimeType = 'image/jpeg';
  }

  if (!mimeType) {
    return { ok: false, error: 'Vui lòng chọn ảnh định dạng JPEG hoặc PNG hợp lệ.' };
  }

  if (asset.fileSize !== undefined && asset.fileSize <= 0) {
    return { ok: false, error: 'Tệp ảnh rỗng, vui lòng chọn ảnh khác.' };
  }
  if (asset.fileSize !== undefined && asset.fileSize > AI_EXERCISE_IMAGE_MAX_BYTES) {
    return { ok: false, error: 'Ảnh vượt quá giới hạn tối đa 10 MB.' };
  }
  if (
    typeof asset.width === 'number' &&
    typeof asset.height === 'number' &&
    asset.width > 0 &&
    asset.height > 0 &&
    (asset.width > AI_EXERCISE_IMAGE_MAX_DIMENSION ||
      asset.height > AI_EXERCISE_IMAGE_MAX_DIMENSION ||
      asset.width * asset.height > AI_EXERCISE_IMAGE_MAX_PIXELS)
  ) {
    return {
      ok: false,
      error: 'Kích thước ảnh vượt giới hạn an toàn (tối đa 4096×4096 / 16 MP).',
    };
  }

  const normalizedName = /\.(jpe?g|png)$/i.test(rawName)
    ? rawName
    : `${rawName}.${mimeType === 'image/png' ? 'png' : 'jpg'}`;

  return {
    ok: true,
    image: {
      uri: asset.uri,
      fileName: normalizedName,
      mimeType,
      fileSize: asset.fileSize,
    },
  };
}

function AiAgentConversationInner({
  initialConversationId,
  subjectId,
  actorRole = 'STUDENT',
  currentUserId,
  canUseStudentImageFeature,
  onBack,
  onReviewProposal,
}: AiAgentConversationInnerProps) {
  const isDark = useColorScheme() === 'dark';
  const theme = getSemanticColors(isDark);
  const effectiveActorRole: 'STUDENT' | 'TRAINER' =
    actorRole === 'TRAINER' && subjectId && subjectId !== currentUserId
      ? 'TRAINER'
      : 'STUDENT';
  const effectiveSubjectId = effectiveActorRole === 'TRAINER' ? subjectId : undefined;
  const canAttachExerciseImage =
    effectiveActorRole === 'STUDENT' && !effectiveSubjectId && canUseStudentImageFeature;

  const [conversationId, setConversationId] = useState<string | null>(
    initialConversationId ?? null,
  );
  const [turns, setTurns] = useState<AiConversationTurn[]>([]);
  const [turnsCursor, setTurnsCursor] = useState<string | null>(null);
  const [hasMoreTurns, setHasMoreTurns] = useState(false);
  const [loadingOlderTurns, setLoadingOlderTurns] = useState(false);
  const [input, setInput] = useState('');
  const [selectedImage, setSelectedImage] = useState<SelectedExerciseImage | null>(null);
  const [pickingImage, setPickingImage] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(Boolean(initialConversationId));
  const [historyFailed, setHistoryFailed] = useState(false);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [selectedConversationId, setSelectedConversationId] = useState(initialConversationId);
  const [showHistory, setShowHistory] = useState(false);
  const [conversations, setConversations] = useState<AiConversationSummary[]>([]);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [hasMoreHistory, setHasMoreHistory] = useState(false);
  const [loadingMoreHistory, setLoadingMoreHistory] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [previewDraft, setPreviewDraft] = useState<{ draftId: string; draftType?: WorkflowType } | null>(null);
  const [workflowCapabilities, setWorkflowCapabilities] = useState<WorkflowCapabilitiesView | null>(null);
  const [draftsById, setDraftsById] = useState<Record<string, WorkflowDraftView>>({});
  const [settledDraftIds, setSettledDraftIds] = useState<Record<string, boolean>>({});
  const fetchedDraftKeysRef = useRef<Set<string>>(new Set());
  const inputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const historyLoadAbortRef = useRef<AbortController | null>(null);
  const activeTurnRef = useRef<{ conversationId: string; turnId: string } | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    if (typeof aiAgentApi.getWorkflowCapabilities !== 'function') return;
    let active = true;
    void aiAgentApi
      .getWorkflowCapabilities()
      .then((caps) => {
        if (active && mountedRef.current) setWorkflowCapabilities(caps);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [currentUserId]);

  const superseded = useMemo(() => supersededPlanTurns(turns), [turns]);

  useEffect(() => {
    if (typeof aiAgentApi.getWorkflowDraft !== 'function') return;
    const requestedKeys = fetchedDraftKeysRef.current;
    const toFetch = new Map<string, string>();
    for (const turn of turns) {
      const summary = turn.workflowDraftSummary;
      if (!summary || superseded.has(turn)) continue;
      const existing = draftsById[summary.draftId];
      const stale = !existing || existing.revision !== summary.revision || existing.status !== summary.status;
      const fetchKey = `${summary.draftId}:${summary.revision}:${summary.status}`;
      if (stale && !requestedKeys.has(fetchKey)) {
        requestedKeys.add(fetchKey);
        toFetch.set(summary.draftId, `${summary.draftId}:${summary.revision}:${summary.status}`);
      }
    }
    if (toFetch.size === 0) return;
    let active = true;
    for (const [id] of toFetch) {
      void aiAgentApi
        .getWorkflowDraft(id)
        .then((view) => {
          if (active && mountedRef.current) {
            setDraftsById((prev) => ({ ...prev, [id]: view }));
          }
        })
        .catch(() => undefined)
        .finally(() => {
          toFetch.delete(id);
          if (active && mountedRef.current) {
            setSettledDraftIds((prev) => ({ ...prev, [id]: true }));
          }
        });
    }
    return () => {
      active = false;
      for (const key of toFetch.values()) requestedKeys.delete(key);
    };
  }, [turns, draftsById, superseded]);
  const [listAttempt, setListAttempt] = useState(0);
  const [failedRetry, setFailedRetry] = useState<{
    message: string;
    operationKey: string;
    turnId: string;
    mediaId?: string;
    recoveryConversationId?: string;
  } | null>(null);

  const orderedTurnIds = useMemo(() => turns.map((turn) => turn.turnId), [turns]);
  const {
    scrollRef,
    hasNewMessages,
    onScroll,
    onContentSizeChange,
    scrollToBottom,
    markLoadingOlder,
  } = useChatScroll(orderedTurnIds);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      historyLoadAbortRef.current?.abort();
    };
  }, []);

  const mergeTurnsChronological = (incoming: AiConversationTurn[], existing: AiConversationTurn[]) => {
    const byId = new Map<string, AiConversationTurn>();
    for (const item of existing) byId.set(item.turnId, item);
    for (const item of incoming) byId.set(item.turnId, item);
    return [...byId.values()].sort((a, b) => (a.turnIndex ?? 0) - (b.turnIndex ?? 0));
  };

  const mergeConversationsUnique = (existing: AiConversationSummary[], incoming: AiConversationSummary[]) => {
    const byId = new Map<string, AiConversationSummary>();
    for (const item of existing) byId.set(item.conversationId, item);
    for (const item of incoming) byId.set(item.conversationId, item);
    return [...byId.values()];
  };

  const filterScopedConversations = React.useCallback(
    (items: AiConversationSummary[]) =>
      items.filter((item) =>
        effectiveActorRole === 'TRAINER'
          ? item.actorRole === 'TRAINER' && item.subjectId === effectiveSubjectId
          : item.actorRole === 'STUDENT' &&
            (!item.subjectId || !currentUserId || item.subjectId === currentUserId),
      ),
    [effectiveActorRole, effectiveSubjectId, currentUserId],
  );

  useEffect(() => {
    if (!selectedConversationId) return;
    const controller = new AbortController();
    void aiAgentApi.getConversation(selectedConversationId, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) {
          setTurns((prev) => mergeTurnsChronological(detail.turns, prev));
          setTurnsCursor(detail.nextCursor ?? null);
          setHasMoreTurns(Boolean(detail.hasMore));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setHistoryFailed(true);
          setError('Không thể tải lịch sử hội thoại. Vui lòng thử lại.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingHistory(false);
      });
    return () => controller.abort();
  }, [selectedConversationId, historyAttempt]);

  useEffect(() => {
    if (!showHistory) return;
    const controller = new AbortController();
    const fetchPage = typeof aiAgentApi.listConversationsPage === 'function'
      ? aiAgentApi.listConversationsPage({ signal: controller.signal })
      : aiAgentApi.listConversations(controller.signal).then((items) => ({
          items,
          nextCursor: null,
          hasMore: false,
        }));
    void fetchPage
      .then((page) => {
        if (!controller.signal.aborted) {
          setConversations((prev) =>
            mergeConversationsUnique(prev, filterScopedConversations(page.items)),
          );
          setHistoryCursor(page.nextCursor ?? null);
          setHasMoreHistory(Boolean(page.hasMore));
        }
      })
      .catch(() => { if (!controller.signal.aborted) setListFailed(true); })
      .finally(() => { if (!controller.signal.aborted) setListLoading(false); });
    return () => controller.abort();
  }, [showHistory, listAttempt, filterScopedConversations]);

  const loadOlderTurns = () => {
    if (!selectedConversationId || !turnsCursor || loadingOlderTurns || !hasMoreTurns) return;
    markLoadingOlder();
    setLoadingOlderTurns(true);
    historyLoadAbortRef.current?.abort();
    const controller = new AbortController();
    historyLoadAbortRef.current = controller;
    void aiAgentApi.getConversation(selectedConversationId, {
      cursor: turnsCursor,
      signal: controller.signal,
    })
      .then((detail) => {
        if (!controller.signal.aborted && mountedRef.current) {
          setTurns((prev) => mergeTurnsChronological(detail.turns, prev));
          setTurnsCursor(detail.nextCursor ?? null);
          setHasMoreTurns(Boolean(detail.hasMore));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && mountedRef.current) {
          setError('Không thể tải thêm lượt cũ hơn. Vui lòng thử lại.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && mountedRef.current) {
          setLoadingOlderTurns(false);
        }
      });
  };

  const loadMoreConversations = () => {
    if (!historyCursor || loadingMoreHistory || !hasMoreHistory) return;
    setLoadingMoreHistory(true);
    const controller = new AbortController();
    historyLoadAbortRef.current?.abort();
    historyLoadAbortRef.current = controller;
    void aiAgentApi.listConversationsPage({ cursor: historyCursor, signal: controller.signal })
      .then((page) => {
        if (!controller.signal.aborted && mountedRef.current) {
          setConversations((prev) =>
            mergeConversationsUnique(prev, filterScopedConversations(page.items)),
          );
          setHistoryCursor(page.nextCursor ?? null);
          setHasMoreHistory(Boolean(page.hasMore));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && mountedRef.current) {
          setListFailed(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && mountedRef.current) {
          setLoadingMoreHistory(false);
        }
      });
  };

  const openConversation = (id?: string) => {
    historyLoadAbortRef.current?.abort();
    setShowHistory(false);
    setSelectedConversationId(id);
    setConversationId(id ?? null);
    setTurns([]);
    setTurnsCursor(null);
    setHasMoreTurns(false);
    setLoadingOlderTurns(false);
    setInput('');
    setSelectedImage(null);
    setUploadingImage(false);
    setPickingImage(false);
    setError(null);
    setFailedRetry(null);
    setHistoryFailed(false);
    setLoadingHistory(Boolean(id));
    setHistoryAttempt((value) => value + 1);
  };

  const handlePickExerciseImage = async () => {
    if (!canAttachExerciseImage || pickingImage || sending || uploadingImage || loadingHistory || historyFailed) {
      return;
    }
    setPickingImage(true);
    setError(null);
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
      });
      if (!mountedRef.current || picked.canceled || !picked.assets?.[0]) {
        return;
      }
      const checked = validatePickedExerciseImage(picked.assets[0]);
      if (!checked.ok) {
        setError(checked.error);
        return;
      }
      // Changing or replacing the image starts a fresh request identity rather than reusing an old operationKey.
      setFailedRetry(null);
      setSelectedImage(checked.image);
    } catch {
      if (mountedRef.current) {
        setError('Không thể truy cập thư viện ảnh lúc này. Vui lòng thử lại.');
      }
    } finally {
      if (mountedRef.current) {
        setPickingImage(false);
      }
    }
  };

  const handleRemoveImage = () => {
    if (sending || uploadingImage) return;
    setSelectedImage(null);
    setFailedRetry(null);
    setError(null);
  };

  const sendMessage = async (
    messageText: string,
    existingOperationKey?: string,
    existingTurnId?: string,
    existingMediaId?: string,
  ) => {
    const trimmed = messageText.trim();
    if (!trimmed || sending || uploadingImage || loadingHistory || historyFailed) return;
    const length = countCodePoints(trimmed);
    if (length < F01_QUESTION_MIN_LENGTH || length > F01_QUESTION_MAX_LENGTH) {
      setError(`Câu hỏi cần từ ${F01_QUESTION_MIN_LENGTH} đến ${F01_QUESTION_MAX_LENGTH} ký tự.`);
      setFailedRetry(null);
      return;
    }

    const operationKey = existingOperationKey ?? generateClientUuid();
    const clientTurnId = existingTurnId ?? generateClientUuid();

    setSending(true);
    setError(null);
    setFailedRetry(null);
    const controller = new AbortController();
    abortRef.current = controller;

    let resolvedMediaId = existingMediaId;
    const purpose = imageAttachmentPurpose(trimmed);
    let activeConvId = conversationId;

    try {
      if (!resolvedMediaId && selectedImage) {
        if (!canAttachExerciseImage) {
          setError('Chỉ tài khoản học viên tự hỏi đáp mới có thể đính kèm ảnh bài tập.');
          return;
        }
        if (purpose === 'INBODY' && !workflowCapabilities?.inbodyExtractEnabled) {
          setError('Tính năng đọc phiếu InBody hiện đang tắt trên máy chủ.');
          return;
        }
        if (selectedImage.uploadedMediaId && (selectedImage.uploadedPurpose ?? 'EXERCISE') === purpose) {
          resolvedMediaId = selectedImage.uploadedMediaId;
        } else {
          setUploadingImage(true);
          try {
            const uploaded = await (purpose === 'INBODY' ? aiAgentApi.uploadInbodyImage : aiAgentApi.uploadExerciseImage)(
              {
                fileUri: selectedImage.uri,
                fileName: selectedImage.fileName,
                mimeType: selectedImage.mimeType,
              },
              controller.signal,
            );
            if (!mountedRef.current || controller.signal.aborted) return;
            resolvedMediaId = uploaded.mediaId;
            setSelectedImage((prev) =>
              prev && prev.uri === selectedImage.uri
                ? { ...prev, uploadedMediaId: uploaded.mediaId, uploadedPurpose: purpose }
                : prev,
            );
          } finally {
            if (mountedRef.current) {
              setUploadingImage(false);
            }
          }
        }
      }

      if (!activeConvId) {
        const created = await aiAgentApi.createConversation({
          actorRole: effectiveActorRole,
          subjectId: effectiveSubjectId,
          title: trimmed.slice(0, 60),
        });
        activeConvId = created.conversationId;
        if (!mountedRef.current || controller.signal.aborted) return;
        setConversationId(activeConvId);
      }
      activeTurnRef.current = { conversationId: activeConvId, turnId: clientTurnId };

      const turn = await aiAgentApi.sendTurn(activeConvId, trimmed, controller.signal, {
        turnId: clientTurnId,
        operationKey,
        ...(resolvedMediaId ? { mediaId: resolvedMediaId } : {}),
      });
      if (!mountedRef.current || controller.signal.aborted) return;
      setTurns((prev) => mergeTurnsChronological([turn], prev));
      setInput('');
      setSelectedImage(null);
      scrollToBottom(true);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError') ||
        (typeof err === 'object' &&
          err !== null &&
          'name' in err &&
          (err as { name?: unknown }).name === 'AbortError')
      ) {
        setError('Đã hủy lượt hỏi đáp hiện tại.');
      } else if (err instanceof ApiError && err.status === 409) {
        setError('Xung đột mã yêu cầu (409): nội dung hoặc ảnh khác lượt trước. Vui lòng gửi lại như một lượt mới.');
        setFailedRetry(null);
      } else if (err instanceof ApiError && (err.status === 503 || err.status === 403) && (selectedImage || resolvedMediaId)) {
        setError('Tính năng nhận diện ảnh hiện đang tắt hoặc chưa được cấp quyền. Bạn có thể bỏ ảnh để tiếp tục hỏi đáp văn bản.');
        if (!controller.signal.aborted && resolvedMediaId) {
          setFailedRetry({
            message: trimmed,
            operationKey,
            turnId: clientTurnId,
            mediaId: resolvedMediaId,
            recoveryConversationId: activeConvId ?? undefined,
          });
        }
      } else if (err instanceof Error && (selectedImage && !resolvedMediaId)) {
        setError(err.message || 'Không thể tải ảnh lên. Vui lòng thử lại hoặc chọn ảnh khác.');
      } else {
        setError('Không thể xử lý yêu cầu lúc này. Vui lòng thử lại.');
        if (controller.signal.aborted) return;
        setFailedRetry({
          message: trimmed,
          operationKey,
          turnId: clientTurnId,
          ...(resolvedMediaId ? { mediaId: resolvedMediaId } : {}),
          ...(activeConvId ? { recoveryConversationId: activeConvId } : {}),
        });
      }
    } finally {
      abortRef.current = null;
      activeTurnRef.current = null;
      if (mountedRef.current) {
        setUploadingImage(false);
        setSending(false);
      }
    }
  };

  const handleSend = () => sendMessage(input);

  const handleRetry = () => {
    if (!failedRetry) return;
    void sendMessage(
      failedRetry.message,
      failedRetry.operationKey,
      failedRetry.turnId,
      failedRetry.mediaId,
    );
  };

  const handleRecoverFromHistory = () => {
    const targetConvId = failedRetry?.recoveryConversationId ?? conversationId;
    if (!targetConvId || sending) return;
    setLoadingHistory(true);
    setHistoryFailed(false);
    setError(null);
    setFailedRetry(null);
    setSelectedConversationId(targetConvId);
    setHistoryAttempt((value) => value + 1);
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    const active = activeTurnRef.current;
    if (active) {
      void aiAgentApi.cancelTurn(active.conversationId, active.turnId).catch(() => undefined);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.canvas }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <View style={styles.headerRow}>
          {onBack && (
            <Pressable accessibilityRole="button" onPress={onBack} style={styles.historyButton}>
              <Text style={[typography.caption, { color: theme.primary }]}>Quay lại</Text>
            </Pressable>
          )}
          <Text style={[typography.h3, { color: theme.textPrimary }]}>
            Trợ lý AI Huấn luyện
          </Text>
        </View>
        <Text style={[typography.caption, { color: theme.textSecondary }]}>
          Tham khảo có nguồn · Không tự áp dụng thay đổi
        </Text>
        <Text testID="ai-agent-context-badge" style={[typography.caption, { color: theme.textSecondary }]}>
          {effectiveActorRole === 'TRAINER' && effectiveSubjectId
            ? 'Ngữ cảnh học viên được chọn'
            : 'Ngữ cảnh kiến thức chung / cá nhân'}
        </Text>
        <View style={styles.headerRow}>
          <Pressable accessibilityRole="button" disabled={sending || loadingHistory}
            onPress={() => {
              setListLoading(true);
              setListFailed(false);
              setConversations([]);
              setHistoryCursor(null);
              setHasMoreHistory(false);
              setShowHistory((value) => !value);
            }} style={styles.historyButton}>
            <Text style={[typography.caption, { color: theme.primary }]}>{showHistory ? 'Đóng lịch sử' : 'Lịch sử'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={sending || loadingHistory}
            onPress={() => openConversation()} style={styles.historyButton}>
            <Text style={[typography.caption, { color: theme.primary }]}>Hội thoại mới</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.messagesWrap}>
      <ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onContentSizeChange={onContentSizeChange}
        style={styles.messages}
        contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
      >
        {showHistory && (
          <View style={{ gap: spacing.sm }}>
            <Text style={[typography.h3, { color: theme.textPrimary }]}>Hội thoại gần đây</Text>
            {listLoading && <ActivityIndicator accessibilityLabel="Đang tải danh sách hội thoại" color={theme.primary} />}
            {listFailed && (
              <View>
                <Text style={[typography.body, { color: theme.dangerText }]}>Không thể tải danh sách hội thoại.</Text>
                <Pressable accessibilityRole="button" onPress={() => {
                  setListLoading(true);
                  setListFailed(false);
                  setListAttempt((value) => value + 1);
                }} style={styles.historyButton}>
                  <Text style={[typography.caption, { color: theme.primary }]}>Tải lại danh sách</Text>
                </Pressable>
              </View>
            )}
            {!listLoading && !listFailed && conversations.length === 0 && (
              <Text style={[typography.body, { color: theme.textSecondary }]}>Chưa có hội thoại trong ngữ cảnh này.</Text>
            )}
            {conversations.map((item) => (
              <Pressable key={item.conversationId} accessibilityRole="button"
                accessibilityLabel={`Mở hội thoại: ${item.title || 'Hội thoại không có tiêu đề'}`}
                onPress={() => openConversation(item.conversationId)}
                style={[styles.historyItem, { borderColor: theme.border, backgroundColor: theme.surface }]}>
                <Text style={[typography.body, { color: theme.textPrimary }]}>{item.title || 'Hội thoại không có tiêu đề'}</Text>
                <Text style={[typography.caption, { color: theme.textSecondary }]}>{new Date(item.updatedAt).toLocaleString('vi-VN')}</Text>
              </Pressable>
            ))}
            {hasMoreHistory && (
              <Pressable
                testID="ai-history-load-more"
                accessibilityRole="button"
                disabled={loadingMoreHistory}
                onPress={loadMoreConversations}
                style={[styles.historyButton, { alignSelf: 'center' }]}
              >
                <Text style={[typography.caption, { color: theme.primary }]}>
                  {loadingMoreHistory ? 'Đang tải thêm...' : 'Tải thêm hội thoại'}
                </Text>
              </Pressable>
            )}
          </View>
        )}
        {hasMoreTurns && !loadingHistory && (
          <Pressable
            testID="ai-turns-load-older"
            accessibilityRole="button"
            disabled={loadingOlderTurns}
            onPress={loadOlderTurns}
            style={[styles.historyButton, { alignSelf: 'center' }]}
          >
            <Text style={[typography.caption, { color: theme.primary }]}>
              {loadingOlderTurns ? 'Đang tải lượt cũ...' : 'Tải lượt cũ hơn'}
            </Text>
          </Pressable>
        )}
        {loadingHistory && <ActivityIndicator accessibilityLabel="Đang tải lịch sử hội thoại" color={theme.primary} />}
        {!loadingHistory && !historyFailed && turns.length === 0 && (
          <Text style={[typography.body, { color: theme.textSecondary }]}>
            Hãy đặt câu hỏi về kỹ thuật tập luyện, tiến độ hoặc lịch tập của bạn.
          </Text>
        )}

        {turns.map((turn) => (
          <View key={turn.turnId} style={{ gap: spacing.xs }}>
            <View style={[styles.userBubble, { backgroundColor: theme.primary }]}>
              {turn.attachedMediaId && (
                <Text
                  testID={`turn-attached-media-${turn.turnId}`}
                  style={[typography.caption, { color: theme.textOnPrimary, marginBottom: 4 }]}
                >
                  {turn.workflowDraftSummary?.draftType === 'INBODY_EXTRACT'
                    ? 'Đã đính kèm ảnh phiếu InBody'
                    : 'Đã đính kèm ảnh bài tập'}
                </Text>
              )}
              <Text style={[typography.body, { color: theme.textOnPrimary }]}>{turn.userMessage}</Text>
            </View>

            <View
              style={[
                styles.assistantBubble,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              {(() => {
                const presentation = turnPresentation(turn, turn.workflowDraftSummary
                  ? draftsById[turn.workflowDraftSummary.draftId] : null);
                if (turn.resultType === 'CLARIFICATION_REQUIRED' && turn.clarificationQuestion) {
                  return (
                    <Text style={[typography.body, { color: theme.textPrimary }]}>
                      {turn.clarificationQuestion}
                    </Text>
                  );
                }
                if (turn.resultType === 'BLOCKED') {
                  return (
                    <Text style={[typography.body, { color: theme.dangerText }]}>
                      {presentation.body}
                    </Text>
                  );
                }
                if (turn.resultType === 'INSUFFICIENT_DATA') {
                  return (
                    <Text
                      style={[
                        typography.body,
                        { color: turn.status === 'FAILED' ? theme.dangerText : theme.textSecondary },
                      ]}
                    >
                      {turn.reasonCode === 'TIMEOUT'
                        ? (turn.attachedMediaId && turn.assistantMessage) || 'Hết thời gian xử lý yêu cầu. Vui lòng thử lại sau.'
                        : turn.status === 'FAILED' || turn.reasonCode === 'PROVIDER_ERROR'
                          ? (turn.attachedMediaId && turn.assistantMessage) || 'Hệ thống phân tích đang quá tải hoặc gặp gián đoạn kỹ thuật. Vui lòng thử lại sau.'
                          : presentation.body}
                    </Text>
                  );
                }
                return (
                  <Text style={[typography.body, { color: theme.textPrimary }]}>
                    {turn.assistantMessage ?? ''}
                  </Text>
                );
              })()}

              {turn.attachedMediaId && turn.resultType === 'INFORMATION' && (
                <View
                  testID={`image-recognition-limits-${turn.turnId}`}
                  style={[styles.limitsBox, { borderColor: theme.border, backgroundColor: theme.canvas }]}
                >
                  <Text style={[typography.caption, { color: theme.textSecondary }]}>
                    Gửi ảnh để nhận diện tên bài tập và biến thể. Nếu ảnh chưa đủ dấu hiệu, trợ lý sẽ đề nghị bạn gửi ảnh khác.
                  </Text>
                  <Text style={[typography.caption, { color: theme.textSecondary }]}>
                    Không đánh giá kỹ thuật, đếm số lần tập hoặc tự ghi nhận buổi tập/giáo án từ ảnh này.
                  </Text>
                </View>
              )}

              {turn.citations.length > 0 && (
                <View style={styles.citationsBox}>
                  <Text style={[typography.caption, { color: theme.textSecondary }]}>
                    Nguồn tham chiếu:
                  </Text>
                  {turn.citations.map((c, idx) => (
                    <Text
                      key={`${turn.turnId}-cit-${idx}`}
                      style={[typography.caption, { color: theme.textSecondary }]}
                    >
                      • {c.documentId} (v{c.version})
                    </Text>
                  ))}
                </View>
              )}

              {turn.proposalDraft && turn.proposalDraft.recommendationId && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    onReviewProposal?.(
                      turn.proposalDraft!.recommendationId!,
                      turn.proposalDraft!.proposalType,
                    )
                  }
                  style={[styles.proposalBtn, { borderColor: theme.primary }]}
                >
                  <Text style={[typography.caption, { color: theme.primary }]}>
                    Xem bản nháp đề xuất ({turn.proposalDraft.status})
                  </Text>
                </Pressable>
              )}

              {turn.workflowDraftSummary && !superseded.has(turn) && (
                <InlineWorkflowCard
                  draft={draftsById[turn.workflowDraftSummary.draftId] ?? null}
                  summary={turn.workflowDraftSummary}
                  capabilities={workflowCapabilities}
                  loadingDraft={
                    typeof aiAgentApi.getWorkflowDraft === 'function' &&
                    !draftsById[turn.workflowDraftSummary.draftId] &&
                    !settledDraftIds[turn.workflowDraftSummary.draftId]
                  }
                  onDraftUpdated={(updated) => {
                    setDraftsById((prev) => ({ ...prev, [updated.draftId]: updated }));
                    setTurns((prev) =>
                      prev.map((t) =>
                        t.workflowDraftSummary?.draftId === updated.draftId
                          ? {
                              ...t,
                              workflowDraftSummary: {
                                draftId: updated.draftId,
                                draftType: updated.workflowType,
                                revision: updated.revision,
                                status: updated.status,
                              },
                            }
                          : t,
                      ),
                    );
                  }}
                  onOpenDetails={(draftId, draftType) =>
                    setPreviewDraft({ draftId, draftType })
                  }
                  onRequestComposerFocus={() => {
                    inputRef.current?.focus?.();
                  }}
                />
              )}
            </View>
          </View>
        ))}

        {sending && (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={theme.primary} />
            <Text style={[typography.caption, { color: theme.textSecondary }]}>
              {uploadingImage ? 'Đang tải ảnh lên...' : 'Đang kiểm tra dữ liệu và nguồn...'}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Hủy lượt hỏi đáp hiện tại"
              onPress={handleCancel}
              style={styles.inlineActionBtn}
            >
              <Text style={[typography.caption, { color: theme.dangerText }]}>Hủy</Text>
            </Pressable>
          </View>
        )}

        {error && (
          <View style={styles.errorRow}>
            <Text style={[typography.caption, { color: theme.dangerText, flexShrink: 1 }]}>{error}</Text>
            {failedRetry && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Thử lại lượt hỏi đáp"
                onPress={handleRetry}
                style={styles.inlineActionBtn}
              >
                <Text style={[typography.caption, { color: theme.primary }]}>Thử lại</Text>
              </Pressable>
            )}
            {failedRetry?.recoveryConversationId && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Đồng bộ lịch sử hội thoại"
                onPress={handleRecoverFromHistory}
                style={styles.inlineActionBtn}
              >
                <Text style={[typography.caption, { color: theme.primary }]}>Kiểm tra lịch sử</Text>
              </Pressable>
            )}
            {historyFailed && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Thử tải lại lịch sử"
                onPress={() => {
                  setLoadingHistory(true);
                  setHistoryFailed(false);
                  setError(null);
                  setHistoryAttempt((value) => value + 1);
                }}
                style={styles.inlineActionBtn}
              >
                <Text style={[typography.caption, { color: theme.primary }]}>Thử tải lại</Text>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>
      {hasNewMessages && (
        <Pressable
          testID="ai-chat-scroll-to-bottom"
          accessibilityRole="button"
          accessibilityLabel="Cuộn xuống lượt mới nhất"
          onPress={() => scrollToBottom(true)}
          style={[styles.scrollBottomBtn, { backgroundColor: theme.primary }]}
        >
          <AppIcon name="down" color={theme.textOnPrimary} size={20} />
        </Pressable>
      )}
      </View>

      {canAttachExerciseImage && selectedImage && (
        <View
          testID="exercise-image-preview-card"
          style={[styles.previewCard, { borderTopColor: theme.border, backgroundColor: theme.surface }]}
        >
          <Image
            source={{ uri: selectedImage.uri }}
            accessibilityLabel="Xem trước ảnh bài tập đã chọn"
            style={[styles.previewThumb, { borderColor: theme.border }]}
          />
          <View style={styles.previewMeta}>
            <Text numberOfLines={1} style={[typography.caption, { color: theme.textPrimary }]}>
              {selectedImage.fileName}
            </Text>
            <Text style={[typography.caption, { color: theme.textSecondary }]}>
              {uploadingImage
                ? 'Đang tải ảnh lên...'
                : selectedImage.uploadedMediaId
                  ? 'Đã tải ảnh sẵn sàng'
                  : 'Sẵn sàng tải lên (JPEG/PNG ≤ 10 MB)'}
            </Text>
            {!input.trim() && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Điền nhanh câu hỏi nhận diện bài tập"
                disabled={sending || uploadingImage}
                onPress={() => setInput('Đây là bài tập gì trong ảnh?')}
                style={[styles.quickPromptChip, { borderColor: theme.border }]}
              >
                <Text style={[typography.caption, { color: theme.primary }]}>
                  Điền gợi ý: Đây là bài tập gì?
                </Text>
              </Pressable>
            )}
          </View>
          <View style={styles.previewActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đổi ảnh bài tập khác"
              disabled={sending || uploadingImage || pickingImage}
              onPress={handlePickExerciseImage}
              style={styles.inlineActionBtn}
            >
              <Text style={[typography.caption, { color: theme.primary }]}>Đổi ảnh</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Bỏ ảnh bài tập đã chọn"
              disabled={sending || uploadingImage}
              onPress={handleRemoveImage}
              style={styles.inlineActionBtn}
            >
              <Text style={[typography.caption, { color: theme.dangerText }]}>Bỏ ảnh</Text>
            </Pressable>
          </View>
        </View>
      )}

      <View style={[styles.composer, { borderTopColor: theme.border, backgroundColor: theme.surface }]}>
        {canAttachExerciseImage && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Chọn ảnh bài tập JPEG hoặc PNG"
            disabled={sending || uploadingImage || pickingImage || loadingHistory || historyFailed || showHistory}
            onPress={handlePickExerciseImage}
            style={[styles.attachBtn, { borderColor: theme.border }]}
          >
            <Text style={[typography.caption, { color: theme.primary }]}>Ảnh</Text>
          </Pressable>
        )}
        <TextInput
          ref={inputRef}
          value={input}
          onChangeText={setInput}
          placeholder="Nhập câu hỏi..."
          placeholderTextColor={theme.textSecondary}
          style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]}
          editable={!sending && !uploadingImage && !loadingHistory && !historyFailed && !showHistory}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Gửi câu hỏi"
          onPress={handleSend}
          disabled={sending || uploadingImage || loadingHistory || historyFailed || showHistory || !input.trim()}
          style={[
            styles.sendBtn,
            { backgroundColor: sending || uploadingImage || !input.trim() ? theme.border : theme.primary },
          ]}
        >
          <Text style={[typography.caption, { color: theme.textOnPrimary }]}>Gửi</Text>
        </Pressable>
      </View>
      <WorkflowDraftPreviewSheet
        visible={Boolean(previewDraft && previewDraft.draftType !== 'INBODY_EXTRACT')}
        draftId={previewDraft && previewDraft.draftType !== 'INBODY_EXTRACT' ? previewDraft.draftId : null}
        workflowType={previewDraft?.draftType}
        onClose={() => setPreviewDraft(null)}
        onDraftUpdated={(summary) => {
          setTurns((prev) =>
            prev.map((t) =>
              t.workflowDraftSummary?.draftId === summary.draftId
                ? { ...t, workflowDraftSummary: summary }
                : t,
            ),
          );
          if (typeof aiAgentApi.getWorkflowDraft === 'function') {
            void aiAgentApi
              .getWorkflowDraft(summary.draftId)
              .then((view) => {
                if (mountedRef.current) setDraftsById((prev) => ({ ...prev, [summary.draftId]: view }));
              })
              .catch(() => undefined);
          }
        }}
      />
      <InbodyDraftReviewSheet
        visible={Boolean(previewDraft && previewDraft.draftType === 'INBODY_EXTRACT')}
        draftId={previewDraft && previewDraft.draftType === 'INBODY_EXTRACT' ? previewDraft.draftId : null}
        onClose={() => setPreviewDraft(null)}
        onDraftUpdated={(summary, fullDraft) => {
          setTurns((prev) =>
            prev.map((t) =>
              t.workflowDraftSummary?.draftId === summary.draftId
                ? { ...t, workflowDraftSummary: summary }
                : t,
            ),
          );
          if (fullDraft) {
            setDraftsById((prev) => ({ ...prev, [summary.draftId]: fullDraft }));
          } else if (typeof aiAgentApi.getWorkflowDraft === 'function') {
            void aiAgentApi
              .getWorkflowDraft(summary.draftId)
              .then((view) => {
                if (mountedRef.current) setDraftsById((prev) => ({ ...prev, [summary.draftId]: view }));
              })
              .catch(() => undefined);
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    gap: 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  messagesWrap: { flex: 1, position: 'relative' },
  messages: { flex: 1 },
  scrollBottomBtn: {
    position: 'absolute',
    right: 16,
    bottom: 14,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  historyButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
  historyItem: { minHeight: 44, padding: spacing.sm, borderWidth: 1, borderRadius: radius.md, gap: spacing.xs },
  userBubble: {
    alignSelf: 'flex-end',
    padding: spacing.sm,
    borderRadius: radius.md,
    maxWidth: '85%',
  },
  assistantBubble: {
    alignSelf: 'flex-start',
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    maxWidth: '92%',
    gap: spacing.xs,
  },
  citationsBox: { marginTop: spacing.xs, gap: 2 },
  proposalBtn: {
    marginTop: spacing.xs,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  errorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  inlineActionBtn: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  limitsBox: {
    marginTop: spacing.xs,
    padding: spacing.xs,
    borderWidth: 1,
    borderRadius: radius.sm,
    gap: 2,
  },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    gap: spacing.sm,
  },
  previewThumb: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  previewMeta: {
    flex: 1,
    gap: 2,
  },
  previewActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  quickPromptChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    borderWidth: 1,
    borderRadius: radius.sm,
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  attachBtn: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    borderTopWidth: 1,
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  sendBtn: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
});
