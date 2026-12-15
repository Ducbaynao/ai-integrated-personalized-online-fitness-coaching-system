import { QaDraft, QaNavigation, QaProgress, useQaCards, QaTurnCards, QaPendingStatus } from '@/features/chatbot/QaPlanner';
import { agentQa, liveQa } from '@/services/agentQa';
import React, { ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { imageAttachmentPurpose } from '@/features/chatbot/imageAttachmentPurpose';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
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
import { useFocusEffect, useRouter } from 'expo-router';
import { File, FileMode, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import {
  AI_EXERCISE_IMAGE_MAX_BYTES,
  AI_EXERCISE_IMAGE_MAX_DIMENSION,
  AI_EXERCISE_IMAGE_MAX_PIXELS,
  aiAgentApi,
  detectAllowedImageMagicMime,
} from '@/services/aiAgentApi';
import { createCommandKey } from '@/services/coachingApi';
import { MediaDraft } from '@/services/chatContentApi';
import {
  AiConversationSummary,
  AiConversationTurn,
  WorkflowCapabilitiesView,
  WorkflowDraftView,
  WorkflowType,
} from '@/types/aiAgent';
import { ApiError } from '@/types/auth';
import { AppIcon, AppIconName } from '@/design-system/components/AppIcon';
import { StudentBottomNav, STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { ChatCaptureModal } from '@/features/chat/ChatCapture';
import { releaseLocal } from '@/features/chat/chatMediaFiles';
import { prepareMediaPickerAssets } from '@/features/chat/InlinePhotoPicker';
import { usesChatSystemPhotoPicker } from '@/features/chat/chatPhotoEnvironment';
import { ChatbotSessionProvider, ChatbotTurn, useChatbotSession } from '@/features/chatbot/ChatbotSession';
import { ChatbotTurnImage } from '@/features/chatbot/ChatbotTurnImage';
import { InbodyDraftReviewSheet } from '@/features/chatbot/InbodyDraftReviewSheet';
import { InlineWorkflowCard } from '@/features/chatbot/InlineWorkflowCard';
import { WorkflowDraftPreviewSheet } from '@/features/chatbot/WorkflowDraftPreviewSheet';
import {
  answerPresentation,
  chatbotError,
  questionIssue,
  safeSourceUrl,
  supersededPlanTurns,
  currentDraft,
  processingMessage,
  turnPresentation,
} from '@/features/chatbot/chatbotPresentation';
import { useDiaryScope } from './useDiaryScope';
import { useStudentTabShell } from './StudentTabShellContext';

const suggestions = [
  'Nên phân bổ ngày tập và ngày nghỉ trong tuần như thế nào?',
  'Tôi nên khởi động thế nào trước khi tập sức mạnh?',
  'Tôi nên ăn gì trước buổi tập?',
];

type ChatbotImageAttachment = MediaDraft & {
  uploadedMediaId?: string;
  attachmentPurpose?: 'EXERCISE' | 'INBODY';
};

function validateAiImageDraft(
  draft: MediaDraft,
  dimensions?: { width?: number | null; height?: number | null },
): string | null {
  if (draft.mime !== 'image/jpeg' && draft.mime !== 'image/png') {
    return 'ChatGiHiHi hiện chỉ hỗ trợ ảnh JPEG hoặc PNG.';
  }
  const width = dimensions?.width ?? null;
  const height = dimensions?.height ?? null;
  if (
    (width && width > AI_EXERCISE_IMAGE_MAX_DIMENSION) ||
    (height && height > AI_EXERCISE_IMAGE_MAX_DIMENSION)
  ) {
    return `Ảnh vượt quá kích thước tối đa ${AI_EXERCISE_IMAGE_MAX_DIMENSION}px.`;
  }
  if (width && height && width * height > AI_EXERCISE_IMAGE_MAX_PIXELS) {
    return 'Độ phân giải ảnh vượt quá giới hạn cho phép.';
  }
  return null;
}

const HISTORY_PAGE_SIZE = 20;
const TURNS_PAGE_SIZE = 30;

function IconAction({
  name,
  label,
  onPress,
  disabled,
  iconColor = palette.textPrimary,
  style,
  testID,
}: {
  name: AppIconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  iconColor?: string;
  style?: object;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.icon, style, disabled && { opacity: 0.45 }]}
    >
      <AppIcon name={name} color={iconColor} size={25} />
    </Pressable>
  );
}

function mergeSortedConversations(
  existing: AiConversationSummary[],
  incoming: AiConversationSummary[],
): AiConversationSummary[] {
  const byId = new Map<string, AiConversationSummary>();
  for (const item of existing) byId.set(item.conversationId, item);
  for (const item of incoming) byId.set(item.conversationId, item);
  return [...byId.values()].sort((a, b) => {
    const tA = Date.parse(a.updatedAt || '');
    const tB = Date.parse(b.updatedAt || '');
    if (Number.isFinite(tB) && Number.isFinite(tA) && tB !== tA) {
      return tB - tA;
    }
    return 0;
  });
}

function mergeTurnsChronological(incoming: ChatbotTurn[], existing: ChatbotTurn[]): ChatbotTurn[] {
  const byId = new Map<string, ChatbotTurn>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) byId.set(item.id, item);
  return [...byId.values()].sort((a, b) => {
    const idxA = a.turnIndex ?? a.turn?.turnIndex ?? Number.MAX_SAFE_INTEGER;
    const idxB = b.turnIndex ?? b.turn?.turnIndex ?? Number.MAX_SAFE_INTEGER;
    return idxA - idxB;
  });
}

function mapPersistedTurn(turn: AiConversationTurn): ChatbotTurn {
  return {
    id: turn.turnId,
    turnIndex: turn.turnIndex,
    question: turn.userMessage,
    turn,
    waiting: turn.status === 'PENDING',
  };
}

function formatConversationTimestamp(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function useMountedChat(effect: () => void | (() => void)) {
  useEffect(effect, [effect]);
}
const useChatFocus = agentQa ? useMountedChat : useFocusEffect;

export function StudentChatbotTabScreen() {
  const { user, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  const sessionScopeKey = [user?.id ?? 'anon', activeCapability ?? 'none', binding.authEpoch, binding.capabilityEpoch].join(':');
  const session = useChatbotSession();
  return session ? (
    <ChatbotContent key={sessionScopeKey} />
  ) : (
    <ChatbotSessionProvider key={sessionScopeKey}>
      <ChatbotContent key={sessionScopeKey} />
    </ChatbotSessionProvider>
  );
}

function ChatbotContent() {
  const { state, setState } = useChatbotSession()!;
  const tabShell = useStudentTabShell();
  const router = useRouter();
  const { user, activeCapability, logout } = useAuth();
  const binding = getAuthSessionBinding();
  const live = useDiaryScope([user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch].join(':'));

  const operation = useRef(0);
  const activeRemoteTurn = useRef<{ conversationId: string; turnId: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const historyListAbort = useRef<AbortController | null>(null);
  const conversationAbort = useRef<AbortController | null>(null);
  const historyListGen = useRef(0);
  const conversationGen = useRef(0);
  const locked = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const draftInput = useRef<ComponentRef<typeof TextInput>>(null);
  const nearBottom = useRef(true);
  const suppressAutoBadge = useRef(false);

  const [newMessages, setNewMessages] = useState(false);
  const [draftFocused, setDraftFocused] = useState(false);
  const [inputHeight, setInputHeight] = useState(44);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [menu, setMenu] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureError, setCaptureError] = useState('');
  const [pickingImage, setPickingImage] = useState(false);
  const [selectedImage, setSelectedImage] = useState<ChatbotImageAttachment | null>(null);
  const selectedImageRef = useRef<ChatbotImageAttachment | null>(null);
  const [confirm, setConfirm] = useState<'NEW' | 'RETRY' | null>(null);
  const [retryQuestion, setRetryQuestion] = useState('');
  const [retryTurn, setRetryTurn] = useState<ChatbotTurn | null>(null);
  const [previewImageUri, setPreviewImageUri] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [retryAt, setRetryAt] = useState(0);
  const [cooldown, setCooldown] = useState(false);

  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [conversationLoading, setConversationLoading] = useState(false);
  const [conversationError, setConversationError] = useState<string | null>(null);
  const [loadingOlderTurns, setLoadingOlderTurns] = useState(false);
  const [previewDraft, setPreviewDraft] = useState<{ draftId: string; draftType?: WorkflowType } | null>(null);
  const [workflowCapabilities, setWorkflowCapabilities] = useState<WorkflowCapabilitiesView | null>(null);
  const [draftsById, setDraftsById] = useState<Record<string, WorkflowDraftView>>({});
  const [settledDraftIds, setSettledDraftIds] = useState<Record<string, boolean>>({});
  const [draftRetry, setDraftRetry] = useState(0);
  const fetchedDraftIdsRef = useRef<Set<string>>(new Set());

  const handleInlineDraftUpdated = useCallback((updated: WorkflowDraftView) => {
    if (!live()) return;
    setDraftsById((prev) => (prev[updated.draftId]?.revision ?? 0) > updated.revision
      ? prev : { ...prev, [updated.draftId]: updated });
    setState((current) => ({
      ...current,
      turns: current.turns.map((t) =>
        t.turn?.workflowDraftSummary?.draftId === updated.draftId && t.turn.workflowDraftSummary.revision <= updated.revision
          ? {
              ...t,
              turn: {
                ...t.turn,
                workflowDraftSummary: {
                  draftId: updated.draftId,
                  draftType: updated.workflowType,
                  revision: updated.revision,
                  status: updated.status,
                },
              },
            }
          : t,
      ),
    }));
  }, [setState, live]);

  const superseded = useMemo(() => supersededPlanTurns(state.turns.map(item => item.turn)), [state.turns]);
  useEffect(() => {
    if (typeof aiAgentApi.getWorkflowDraft !== 'function') return;
    const requestedKeys = fetchedDraftIdsRef.current;
    const toFetch = new Map<string, string>();
    for (const item of state.turns) {
      const summary = item.turn?.workflowDraftSummary;
      if (!summary || !item.turn || superseded.has(item.turn)) continue;
      const existing = draftsById[summary.draftId];
      const stale = !currentDraft(existing, summary);
      if (stale && !requestedKeys.has(`${summary.draftId}:${summary.revision}:${summary.status}`)) {
        requestedKeys.add(`${summary.draftId}:${summary.revision}:${summary.status}`);
        toFetch.set(summary.draftId, `${summary.draftId}:${summary.revision}:${summary.status}`);
      }
    }
    if (toFetch.size === 0) return;
    let active = true;
    for (const [id, requestKey] of toFetch) {
      void aiAgentApi
        .getWorkflowDraft(id)
        .then((view) => {
          if (active && live()) {
            setDraftsById((prev) => (prev[id]?.revision ?? 0) > view.revision ? prev : { ...prev, [id]: view });
          }
        })
        .catch(() => undefined)
        .finally(() => {
          toFetch.delete(id);
          if (active && live()) {
            setSettledDraftIds((prev) => ({ ...prev, [requestKey]: true }));
          }
        });
    }
    return () => {
      active = false;
      for (const key of toFetch.values()) requestedKeys.delete(key);
    };
  }, [state.turns, draftsById, live, superseded, draftRetry]);

  useEffect(() => {
    let active = true;
    if (agentQa) return;
    const currentBinding = getAuthSessionBinding();
    aiAgentApi
      .getWorkflowCapabilities({ scope: { ...currentBinding, shouldContinue: () => active && live() } })
      .then((caps) => {
        if (active && live()) setWorkflowCapabilities(caps);
      })
      .catch(() => {
        if (active && live()) setWorkflowCapabilities(null);
      });
    return () => {
      active = false;
    };
  }, [user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch, live]);

  const allowed =
    activeCapability === 'STUDENT'
      ? !!user?.capabilities?.hasStudentProfile
      : activeCapability === 'TRAINER' && !!user?.capabilities?.hasTrainerProfile;
  const waiting = state.turns.some((turn) => turn.waiting);
  const qaCards=useQaCards(state.conversationId,state.turns.map(t=>t.id+':'+Boolean(t.turn)).join('|'),liveQa&&!conversationLoading&&!waiting);

  const currentUserId = user?.id;
  const isOwnSelfScopedConversation = useCallback(
    (item: AiConversationSummary) =>
      !item.subjectId || !currentUserId || item.subjectId === currentUserId,
    [currentUserId],
  );

  const stop = useCallback((cancel = true) => {
    operation.current++;
    controller.current?.abort();
    controller.current = null;
    locked.current = false;
    const pendingRemote = activeRemoteTurn.current;
    activeRemoteTurn.current = null;
    if (cancel && pendingRemote) {
      void aiAgentApi.cancelTurn(pendingRemote.conversationId, pendingRemote.turnId).catch(() => undefined);
    }
    setState((current) => ({
      ...current,
      turns: current.turns.map((turn) =>
        turn.waiting
          ? {
              ...turn,
              waiting: false,
              mayBeProcessingOnServer: Boolean(pendingRemote),
              conversationId: pendingRemote?.conversationId ?? current.conversationId,
              error: 'Đã dừng chờ. Máy chủ có thể vẫn đang xử lý; không tự gửi lại khi quay về.',
            }
          : turn,
      ),
    }));
  }, [setState]);

  useEffect(() => {
    return () => {
      historyListAbort.current?.abort();
      conversationAbort.current?.abort();
    };
  }, []);

  useChatFocus(useCallback(() => {
    fetchedDraftIdsRef.current.clear();
    setSettledDraftIds({});
    setDraftsById({});
    return () => stop(false);
  }, [stop]));
  const releaseSwipeLock = tabShell?.releaseSwipeLock;
  useChatFocus(useCallback(() => () => releaseSwipeLock?.('chatbot-input'), [releaseSwipeLock]));

  useEffect(() => {
    if (!retryAt || retryAt <= Date.now()) return;
    const timer = setTimeout(() => setCooldown(false), retryAt - Date.now());
    return () => clearTimeout(timer);
  }, [retryAt]);

  useEffect(() => {
    if (typeof Keyboard?.addListener !== 'function') return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const s2 = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      s1?.remove?.();
      s2?.remove?.();
    };
  }, []);

  const modalOpen = menu || !!confirm || captureOpen;
  useEffect(() => {
    if (!tabShell) return;
    if (modalOpen) tabShell.acquireSwipeLock('chatbot-modal');
    else tabShell.releaseSwipeLock('chatbot-modal');
    return () => tabShell.releaseSwipeLock('chatbot-modal');
  }, [tabShell, modalOpen]);

  const loadHistoryFirstPage = useCallback(() => {
    if (!allowed || !live()) return;
    historyListAbort.current?.abort();
    const abort = new AbortController();
    historyListAbort.current = abort;
    const gen = ++historyListGen.current;
    const isCurrent = () => live() && gen === historyListGen.current && !abort.signal.aborted;
    const scope = { ...binding, shouldContinue: isCurrent };

    setHistoryLoading(true);
    setHistoryError(null);

    void aiAgentApi
      .listConversationsPage({ limit: HISTORY_PAGE_SIZE, signal: abort.signal, scope, retryOn401: false })
      .then((page) => {
        if (!isCurrent()) return;
        const filtered = page.items.filter(isOwnSelfScopedConversation);
        setState((prev) => ({
          ...prev,
          historyItems: mergeSortedConversations([], filtered),
          historyCursor: page.nextCursor ?? null,
          hasMoreHistory: Boolean(page.hasMore),
        }));
      })
      .catch((err) => {
        if (!isCurrent()) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setHistoryError('Không thể tải lịch sử trò chuyện. Vui lòng thử lại.');
      })
      .finally(() => {
        if (gen === historyListGen.current && live()) {
          setHistoryLoading(false);
        }
      });
  }, [allowed, binding, isOwnSelfScopedConversation, live, setState]);

  const loadMoreHistory = () => {
    if (!allowed || !live() || !state.historyCursor || historyLoadingMore || !state.hasMoreHistory) return;
    historyListAbort.current?.abort();
    const abort = new AbortController();
    historyListAbort.current = abort;
    const gen = ++historyListGen.current;
    const isCurrent = () => live() && gen === historyListGen.current && !abort.signal.aborted;
    const scope = { ...binding, shouldContinue: isCurrent };

    setHistoryLoadingMore(true);
    setHistoryError(null);

    void aiAgentApi
      .listConversationsPage({
        cursor: state.historyCursor,
        limit: HISTORY_PAGE_SIZE,
        signal: abort.signal,
        scope,
        retryOn401: false,
      })
      .then((page) => {
        if (!isCurrent()) return;
        const filtered = page.items.filter(isOwnSelfScopedConversation);
        setState((prev) => ({
          ...prev,
          historyItems: mergeSortedConversations(prev.historyItems, filtered),
          historyCursor: page.nextCursor ?? null,
          hasMoreHistory: Boolean(page.hasMore),
        }));
      })
      .catch((err) => {
        if (!isCurrent()) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setHistoryError('Không thể tải thêm lịch sử trò chuyện.');
      })
      .finally(() => {
        if (gen === historyListGen.current && live()) {
          setHistoryLoadingMore(false);
        }
      });
  };

  const openMenu = () => {
    setMenu(true);
    loadHistoryFirstPage();
  };

  const loadConversationDetail = useCallback(
    (targetConversationId: string) => {
      if (!allowed || !live()) return;
      conversationAbort.current?.abort();
      const abort = new AbortController();
      conversationAbort.current = abort;
      const gen = ++conversationGen.current;
      const isCurrent = () => live() && gen === conversationGen.current && !abort.signal.aborted;
      const scope = { ...binding, shouldContinue: isCurrent };

      setConversationLoading(true);
      setConversationError(null);

      void aiAgentApi
        .getConversation(targetConversationId, {
          limit: TURNS_PAGE_SIZE,
          signal: abort.signal,
          scope,
          retryOn401: false,
        })
        .then((detail) => {
          if (!isCurrent()) return;
          const mappedTurns = detail.turns.map(mapPersistedTurn);
          nearBottom.current = true;
          setNewMessages(false);
          setState((prev) => ({
            ...prev,
            conversationId: detail.conversationId,
            turns: mergeTurnsChronological(mappedTurns, []),
            turnsCursor: detail.nextCursor ?? null,
            hasMoreTurns: Boolean(detail.hasMore),
          }));
        })
        .catch((err) => {
          if (!isCurrent()) return;
          if (err instanceof Error && err.name === 'AbortError') return;
          setConversationError(chatbotError(err));
        })
        .finally(() => {
          if (gen === conversationGen.current && live()) {
            setConversationLoading(false);
          }
        });
    },
    [allowed, binding, live, setState],
  );

  const selectConversation = (item: AiConversationSummary) => {
    if (!live()) return;
    setMenu(false);
    setConfirm(null);
    setNotice('');
    if (
      state.conversationId === item.conversationId &&
      !conversationError &&
      (state.turns.length > 0 || conversationLoading)
    ) {
      return;
    }
    stop();
    nearBottom.current = true;
    setNewMessages(false);
    setState((prev) => ({
      ...prev,
      conversation: prev.conversation + 1,
      conversationId: item.conversationId,
      draft: '',
      turns: [],
      turnsCursor: null,
      hasMoreTurns: false,
    }));
    loadConversationDetail(item.conversationId);
  };

  const loadOlderTurns = () => {
    if (
      !allowed ||
      !live() ||
      !state.conversationId ||
      !state.turnsCursor ||
      loadingOlderTurns ||
      !state.hasMoreTurns
    ) {
      return;
    }
    conversationAbort.current?.abort();
    const abort = new AbortController();
    conversationAbort.current = abort;
    const gen = ++conversationGen.current;
    const isCurrent = () => live() && gen === conversationGen.current && !abort.signal.aborted;
    const scope = { ...binding, shouldContinue: isCurrent };

    setLoadingOlderTurns(true);
    suppressAutoBadge.current = true;

    void aiAgentApi
      .getConversation(state.conversationId, {
        cursor: state.turnsCursor,
        limit: TURNS_PAGE_SIZE,
        signal: abort.signal,
        scope,
        retryOn401: false,
      })
      .then((detail) => {
        if (!isCurrent()) return;
        const olderMapped = detail.turns.map(mapPersistedTurn);
        setState((prev) => ({
          ...prev,
          turns: mergeTurnsChronological(olderMapped, prev.turns),
          turnsCursor: detail.nextCursor ?? null,
          hasMoreTurns: Boolean(detail.hasMore),
        }));
      })
      .catch((err) => {
        suppressAutoBadge.current = false;
        if (!isCurrent()) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setNotice('Không thể tải thêm tin nhắn cũ. Vui lòng thử lại.');
      })
      .finally(() => {
        if (gen === conversationGen.current && live()) {
          setLoadingOlderTurns(false);
        }
      });
  };

  const replaceSelectedImage = useCallback((next: ChatbotImageAttachment | null) => {
    const previous = selectedImageRef.current;
    if (previous && (!next || previous.uri !== next.uri)) {
      previous.cleanup?.();
    }
    selectedImageRef.current = next;
    setSelectedImage(next);
  }, []);

  useEffect(() => {
    return () => {
      selectedImageRef.current?.cleanup?.();
      selectedImageRef.current = null;
    };
  }, []);

  const ask = async (
    question: string,
    attached?: ChatbotImageAttachment | null,
    retryTarget?: ChatbotTurn | null,
  ) => {
    if (!allowed || !live() || locked.current || cooldown || conversationLoading) return;
    let activeImage =
      attached !== undefined
        ? attached
        : retryTarget
          ? retryTarget.localImageUri || retryTarget.mediaId || retryTarget.turn?.attachedMediaId
            ? {
                key: retryTarget.id,
                uri: retryTarget.localImageUri ?? '',
                name: retryTarget.localImageName ?? 'exercise-image.jpg',
                mime: retryTarget.localImageMime ?? 'image/jpeg',
                uploadedMediaId: retryTarget.mediaId ?? retryTarget.turn?.attachedMediaId ?? undefined,
                cleanup: retryTarget.localImageCleanup,
                attachmentPurpose: retryTarget.localImagePurpose,
              }
            : null
          : selectedImageRef.current;
    const text = question.trim();
    if (activeImage) {
      const purpose = imageAttachmentPurpose(text, activeImage.attachmentPurpose);
      const purposeChanged = purpose !== (activeImage.attachmentPurpose ?? 'EXERCISE');
      if (purposeChanged && activeImage.uploadedMediaId && !activeImage.uri) {
        setNotice('Bạn chọn lại ảnh phiếu InBody để gửi đúng loại nhé.');
        return;
      }
      activeImage = { ...activeImage, attachmentPurpose: purpose,
        uploadedMediaId: purposeChanged ? undefined : activeImage.uploadedMediaId };
    }
    const issue = agentQa && text.length > 0 && text.length < 5 ? null : questionIssue(text);
    if (issue) {
      setNotice(issue);
      return;
    }
    if (activeImage && activeImage.uri && !activeImage.uploadedMediaId) {
      const imageIssue = validateAiImageDraft(activeImage);
      if (imageIssue) {
        setNotice(imageIssue);
        return;
      }
    }
    locked.current = true;
    const generation = ++operation.current;
    const convGen = conversationGen.current;
    const abort = new AbortController();
    controller.current = abort;
    const replaceTurnId = retryTarget?.id;
    const id = replaceTurnId ?? createCommandKey();
    const operationKey =
      retryTarget && !retryTarget.turn && retryTarget.operationKey
        ? retryTarget.operationKey
        : createCommandKey();
    const current = () =>
      live() && generation === operation.current && convGen === conversationGen.current && !abort.signal.aborted;
    const scope = { ...binding, shouldContinue: current };

    setNotice('');
    setConfirm(null);
    setRetryTurn(null);
    setPlusMenuOpen(false);
    nearBottom.current = true;
    setNewMessages(false);
    if (activeImage && activeImage.uri && selectedImageRef.current?.uri === activeImage.uri) {
      selectedImageRef.current = null;
      setSelectedImage(null);
    }
    setState((previous) => {
      const nextTurn: ChatbotTurn = {
        id,
        question: text,
        waiting: true,
        operationKey,
        localImageUri: activeImage?.uri || undefined,
        localImageMime: activeImage?.mime as 'image/jpeg' | 'image/png' | undefined,
        localImageName: activeImage?.name,
        localImagePurpose: activeImage?.attachmentPurpose,
        mediaId: activeImage?.uploadedMediaId,
        localImageCleanup: activeImage?.cleanup,
      };
      return {
        ...previous,
        draft: retryTarget ? previous.draft : '',
        turns: replaceTurnId
          ? previous.turns.map((turn) => (turn.id === replaceTurnId ? nextTurn : turn))
          : [...previous.turns, nextTurn],
      };
    });

    let activeConvId = state.conversationId;
    let createdSummary: AiConversationSummary | null = null;
    let imageUploadStage = false;
    let sendTurnDispatched = false;
    try {
      let mediaId = activeImage?.uploadedMediaId;
      if (activeImage && !mediaId) {
        const isInbody = activeImage.attachmentPurpose === 'INBODY';
        if (isInbody && !workflowCapabilities?.inbodyExtractEnabled) {
          setNotice('Tính năng đọc phiếu InBody hiện đang tắt trên máy chủ.');
          locked.current = false;
          return;
        }
        imageUploadStage = true;
        const uploaded = await (isInbody
          ? aiAgentApi.uploadInbodyImage
          : aiAgentApi.uploadExerciseImage)(
          {
            fileUri: activeImage.uri,
            fileName: activeImage.name,
            mimeType: activeImage.mime as 'image/jpeg' | 'image/png',
          },
          abort.signal,
          { scope, retryOn401: false },
        );
        if (!current()) return;
        mediaId = uploaded.mediaId;
        imageUploadStage = false;
        setState((previous) => ({
          ...previous,
          turns: previous.turns.map((turn) =>
            turn.id === id ? { ...turn, mediaId } : turn,
          ),
        }));
      }

      if (!activeConvId) {
        createdSummary = await aiAgentApi.createConversation(
          {
            actorRole: activeCapability === 'TRAINER' ? 'TRAINER' : 'STUDENT',
            title: text.slice(0, 60),
          },
          { signal: abort.signal, scope, retryOn401: false },
        );
        if (!current()) return;
        activeConvId = createdSummary.conversationId;
        const summaryForState = createdSummary;
        setState((previous) => ({
          ...previous,
          conversationId: activeConvId,
          historyItems: mergeSortedConversations(previous.historyItems, [summaryForState]),
        }));
      }

      activeRemoteTurn.current = { conversationId: activeConvId, turnId: id };
      sendTurnDispatched = true;
      const persistedTurn = await aiAgentApi.sendTurn(activeConvId, text, abort.signal, {
        turnId: id,
        operationKey,
        mediaId,
        scope,
        retryOn401: false,
      });
      if (!current()) return;
      activeRemoteTurn.current = null;

      const failed = persistedTurn.status === 'FAILED';
      const existingSummary =
        createdSummary ??
        state.historyItems.find((item) => item.conversationId === activeConvId) ?? {
          conversationId: activeConvId,
          actorRole: activeCapability === 'TRAINER' ? 'TRAINER' : 'STUDENT',
          subjectId: user?.id ?? null,
          title: text.slice(0, 60),
          status: 'ACTIVE' as const,
          updatedAt: persistedTurn.createdAt || new Date().toISOString(),
        };
      const updatedSummary: AiConversationSummary = {
        ...existingSummary,
        updatedAt: persistedTurn.createdAt || new Date().toISOString(),
      };

      const persistedMediaId = persistedTurn.attachedMediaId ?? mediaId;
      if (!failed && activeImage && persistedMediaId) {
        activeImage.cleanup?.();
      }

      setState((previous) => ({
        ...previous,
        conversationId: activeConvId,
        draft: previous.draft,
        historyItems: mergeSortedConversations(previous.historyItems, [updatedSummary]),
        turns: previous.turns.map((turn) =>
          turn.id === id
            ? {
                ...turn,
                id: persistedTurn.turnId || id,
                turnIndex: persistedTurn.turnIndex,
                turn: persistedTurn,
                mediaId: persistedMediaId,
                localImageUri: !failed && persistedMediaId ? undefined : turn.localImageUri,
                localImageCleanup: !failed && persistedMediaId ? undefined : turn.localImageCleanup,
                mayBeProcessingOnServer: false,
                conversationId: activeConvId,
                error: failed
                  ? turnPresentation(persistedTurn).body
                  : undefined,
                waiting: false,
              }
            : turn,
        ),
      }));
    } catch (error) {
      activeRemoteTurn.current = null;
      if (!current()) return;
      const isLocalImageError =
        imageUploadStage &&
        !(error instanceof ApiError) &&
        error instanceof Error &&
        error.name !== 'AbortError' &&
        Boolean(error.message.trim());
      const mayBeProcessingOnServer =
        sendTurnDispatched &&
        ((error instanceof ApiError && (error.status === 504 || error.status === 0)) ||
          (error instanceof Error && error.name === 'AbortError'));
      const errorMessage =
        imageUploadStage && error instanceof ApiError && (error.status === 503 || error.status === 403)
          ? 'Tính năng nhận diện ảnh hiện đang tắt hoặc chưa được cấp quyền. Bạn có thể bỏ ảnh để tiếp tục hỏi đáp văn bản.'
          : isLocalImageError
            ? error.message
            : error instanceof ApiError && error.status === 403 && !activeImage &&
              user?.capabilities?.hasTrainerProfile && !user.capabilities.hasStudentProfile &&
              /giáo án|lịch tập|kế hoạch/i.test(text)
              ? 'Hãy hoàn thiện hồ sơ cá nhân để lập lịch tập cho mình.'
              : chatbotError(error);
      setState((previous) => ({
        ...previous,
        turns: previous.turns.map((turn) =>
          turn.id === id
            ? {
                ...turn,
                waiting: false,
                mayBeProcessingOnServer,
                conversationId: activeConvId ?? turn.conversationId,
                error: errorMessage,
              }
            : turn,
        ),
      }));
      if (error instanceof ApiError && error.status === 429) {
        const until = Date.now() + (error.retryAfterSeconds ?? 30) * 1000;
        setRetryAt(until);
        setCooldown(true);
      }
    } finally {
      if (generation === operation.current) {
        locked.current = false;
        controller.current = null;
        activeRemoteTurn.current = null;
      }
    }
  };

  const checkPendingTurnResult = async (targetTurn: ChatbotTurn) => {
    const targetConvId = targetTurn.conversationId ?? state.conversationId;
    if (!allowed || !live() || locked.current || !targetConvId) return;
    const convGen = conversationGen.current;
    const scope = { ...binding, shouldContinue: () => live() && convGen === conversationGen.current };
    setNotice('');
    try {
      const detail = await aiAgentApi.getConversation(targetConvId, {
        limit: TURNS_PAGE_SIZE,
        scope,
        retryOn401: false,
      });
      if (!live() || convGen !== conversationGen.current) return;
      const found =
        detail.turns.find((item) => item.turnId === targetTurn.id) ??
        detail.turns.find(
          (item) =>
            item.userMessage.trim() === targetTurn.question.trim() &&
            (!targetTurn.mediaId || item.attachedMediaId === targetTurn.mediaId),
        );
      if (!found) {
        setNotice('Chưa thấy lượt này trên máy chủ. Bạn có thể bấm Tra cứu lại bằng lượt mới.');
        return;
      }
      if (found.status === 'PENDING') {
        setNotice('Máy chủ vẫn đang xử lý lượt này. Vui lòng thử kiểm tra lại sau giây lát.');
        return;
      }
      const failed = found.status === 'FAILED';
      const persistedMediaId = found.attachedMediaId ?? targetTurn.mediaId;
      if (!failed && persistedMediaId) {
        targetTurn.localImageCleanup?.();
      }
      setState((previous) => ({
        ...previous,
        turns: previous.turns.map((turn) =>
          turn.id === targetTurn.id
            ? {
                ...turn,
                id: found.turnId || turn.id,
                turnIndex: found.turnIndex,
                turn: found,
                mediaId: persistedMediaId,
                localImageUri: !failed && persistedMediaId ? undefined : turn.localImageUri,
                localImageCleanup: !failed && persistedMediaId ? undefined : turn.localImageCleanup,
                mayBeProcessingOnServer: false,
                error: failed ? turnPresentation(found).body : undefined,
                waiting: false,
              }
            : turn,
        ),
      }));
    } catch (error) {
      if (!live() || convGen !== conversationGen.current) return;
      setNotice(chatbotError(error));
    }
  };

  const submit = () => {
    if (!live() || locked.current || waiting || cooldown || conversationLoading) return;
    const question = state.draft.trim();
    const activeImage = selectedImageRef.current;
    const issue = agentQa && question.length > 0 && question.length < 5 ? null : questionIssue(question);
    if (issue) {
      setNotice(issue);
      return;
    }
    const previous = state.turns[state.turns.length - 1];
    if (previous?.error && previous.question === question && !activeImage) {
      setRetryQuestion(question);
      setConfirm('RETRY');
      return;
    }
    void ask(question, activeImage);
  };

  const openCameraCapture = () => {
    setPlusMenuOpen(false);
    if (!allowed || !live() || waiting || cooldown || conversationLoading) return;
    setCaptureError('');
    setNotice('');
    setCaptureOpen(true);
  };

  const openGalleryPicker = async (purpose: 'EXERCISE' | 'INBODY' = 'EXERCISE') => {
    setPlusMenuOpen(false);
    if (!allowed || !live() || waiting || cooldown || conversationLoading || pickingImage) return;
    if (purpose === 'INBODY' && !workflowCapabilities?.inbodyExtractEnabled) {
      setNotice('Tính năng đọc phiếu InBody hiện đang tắt trên máy chủ.');
      return;
    }
    setPickingImage(true);
    try {
      // In Expo Go and web, usesChatSystemPhotoPicker() is true and we always open the
      // OS system photo picker directly without requesting full expo-media-library permission.
      const useSystemPicker = usesChatSystemPhotoPicker() || Platform.OS !== 'web';
      const result = useSystemPicker
        ? await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: false,
            quality: 0.9,
          })
        : { canceled: true as const, assets: null };
      if (!live() || result.canceled || !result.assets?.length) {
        return;
      }
      const asset = result.assets[0];
      const prepared = await prepareMediaPickerAssets([asset]);
      if (!live()) {
        prepared.forEach((item) => item.cleanup?.());
        return;
      }
      const draft = prepared[0];
      if (!draft) return;
      const imageIssue = validateAiImageDraft(draft, {
        width: asset.width,
        height: asset.height,
      });
      if (imageIssue) {
        draft.cleanup?.();
        setNotice(imageIssue);
        return;
      }
      setNotice('');
      replaceSelectedImage({ ...draft, attachmentPurpose: purpose });
    } catch {
      if (live()) {
        setNotice('Chưa thể mở thư viện ảnh trên thiết bị này.');
      }
    } finally {
      if (live()) {
        setPickingImage(false);
      }
    }
  };

  const attachCapturedPhoto = async (draft: MediaDraft): Promise<boolean> => {
    if (!allowed || !live()) return false;
    const imageIssue = validateAiImageDraft(draft);
    if (imageIssue) {
      setCaptureError(imageIssue);
      return false;
    }

    let attachedDraft: ChatbotImageAttachment = draft;
    if (Platform.OS !== 'web' && !/^(blob:|data:|https?:)/i.test(draft.uri)) {
      try {
        const srcFile = new File(draft.uri);
        if (srcFile.exists) {
          if (srcFile.size <= 0) {
            setCaptureError('Ảnh vừa chụp không có dữ liệu hợp lệ. Vui lòng chụp lại.');
            return false;
          }
          if (srcFile.size > AI_EXERCISE_IMAGE_MAX_BYTES) {
            setCaptureError('Ảnh vượt quá giới hạn 10 MB.');
            return false;
          }
          let headerBytes: Uint8Array;
          if (typeof srcFile.open === 'function') {
            const handle = srcFile.open(FileMode.ReadOnly);
            try {
              headerBytes = await handle.readBytes(8);
            } finally {
              handle.close();
            }
          } else {
            headerBytes = (await srcFile.bytes()).subarray(0, 8);
          }
          const detectedMime = detectAllowedImageMagicMime(headerBytes);
          if (!detectedMime) {
            setCaptureError('Định dạng thực tế của ảnh chụp không phải JPEG hoặc PNG hợp lệ.');
            return false;
          }
          const ext = detectedMime === 'image/png' ? 'png' : 'jpg';
          const destFile = new File(
            Paths.cache,
            `chatbot-cam-${Date.now()}-${draft.key || 'photo'}.${ext}`,
          );
          await srcFile.copy(destFile);
          if (!destFile.exists || destFile.size <= 0) {
            setCaptureError('Không thể lưu bản sao ảnh vừa chụp. Vui lòng chụp lại.');
            return false;
          }
          draft.cleanup?.();
          attachedDraft = {
            ...draft,
            uri: destFile.uri,
            mime: detectedMime,
            cleanup: () => releaseLocal(destFile.uri),
          };
        } else if (process.env.NODE_ENV !== 'test') {
          setCaptureError('Không thể đọc ảnh vừa chụp. Vui lòng chụp lại.');
          return false;
        }
      } catch {
        setCaptureError('Không thể đọc ảnh vừa chụp. Vui lòng chụp lại.');
        return false;
      }
    }

    if (!live()) {
      attachedDraft.cleanup?.();
      return false;
    }
    setCaptureError('');
    setNotice('');
    replaceSelectedImage(attachedDraft);
    setCaptureOpen(false);
    return true;
  };

  const reset = () => {
    stop();
    conversationGen.current++;
    conversationAbort.current?.abort();
    nearBottom.current = true;
    setNewMessages(false);
    setPlusMenuOpen(false);
    setCaptureOpen(false);
    setCaptureError('');
    replaceSelectedImage(null);
    setConversationLoading(false);
    setConversationError(null);
    setLoadingOlderTurns(false);
    setState((previous) => {
      previous.turns.forEach((turn) => turn.localImageCleanup?.());
      return {
        ...previous,
        conversation: previous.conversation + 1,
        conversationId: null,
        draft: '',
        turns: [],
        turnsCursor: null,
        hasMoreTurns: false,
      };
    });
    setMenu(false);
    setConfirm(null);
    setNotice('');
  };

  const newConversation = () => {
    if (!live()) return;
    setPlusMenuOpen(false);
    if (waiting || state.draft.trim()) {
      setConfirm('NEW');
    } else if (state.conversationId || state.turns.length > 0 || selectedImageRef.current) {
      reset();
    } else {
      setMenu(false);
      setNotice('Đã sẵn sàng cho cuộc trò chuyện mới.');
    }
  };

  if (!allowed) return null;

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View
          testID="student-chatbot-tab-screen"
          style={[
            styles.page,
            { paddingBottom: keyboardVisible || agentQa ? spacing.sm : STUDENT_BOTTOM_NAV_CLEARANCE },
          ]}
        >
          <View style={styles.header}>
            <IconAction name="menu" label="Mở menu ChatGiHiHi" onPress={openMenu} />
            <View style={{flex:1,minWidth:0}}>
              <Text accessibilityRole="header" style={[styles.brand,{flexShrink:0}]}>ChatGiHiHi</Text>
              {liveQa&&<Text style={{fontSize:11,color:palette.primary}}>LIVE QA</Text>}
            </View>
            <IconAction name="compose" label="Cuộc trò chuyện mới" onPress={newConversation} />
            {liveQa&&<QaNavigation compact onExit={()=>void logout()}/>}
            {agentQa && !liveQa && <Pressable accessibilityRole="button" accessibilityLabel="Đăng xuất QA" onPress={() => void logout()} style={{padding:10}}>
              <Text style={{color:palette.primary}}>Thoát</Text>
            </Pressable>}
          </View>

          {agentQa && !liveQa && <QaNavigation/>}
          <ScrollView
            ref={scroll}
            testID="chatbot-messages"
            style={{ flex: 1, minHeight: 0 }}
            contentContainerStyle={styles.messages}
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={100}
            onScroll={(event) => {
              const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
              nearBottom.current =
                contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
              if (nearBottom.current) setNewMessages(false);
            }}
            onContentSizeChange={() => {
              if (suppressAutoBadge.current) {
                suppressAutoBadge.current = false;
                return;
              }
              if (nearBottom.current) scroll.current?.scrollToEnd({ animated: false });
              else setNewMessages(true);
            }}
          >
            {state.hasMoreTurns && !conversationLoading && (
              <Pressable
                testID="chatbot-load-older"
                accessibilityRole="button"
                accessibilityLabel="Tải thêm tin nhắn cũ"
                disabled={loadingOlderTurns}
                onPress={loadOlderTurns}
                style={[styles.menuAction, { alignSelf: 'center', marginBottom: spacing.xs }]}
              >
                <Text style={styles.link}>
                  {loadingOlderTurns ? 'Đang tải tin nhắn cũ...' : 'Tải thêm tin nhắn cũ'}
                </Text>
              </Pressable>
            )}

            {conversationLoading ? (
              <View style={styles.assistant}>
                <ActivityIndicator color={palette.primary} />
                <Text style={styles.note}>Đang tải cuộc trò chuyện...</Text>
              </View>
            ) : conversationError ? (
              <View style={styles.assistant}>
                <Text accessibilityRole="alert" style={styles.message}>
                  {conversationError}
                </Text>
                {state.conversationId ? (
                  <Pressable
                    testID="chatbot-conversation-retry"
                    accessibilityRole="button"
                    accessibilityLabel="Thử tải lại cuộc trò chuyện"
                    onPress={() => state.conversationId && loadConversationDetail(state.conversationId)}
                    style={styles.textAction}
                  >
                    <Text style={styles.link}>Thử lại</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : !state.turns.length ? (
              <Text style={styles.note}>
                {agentQa ? 'Dữ liệu mẫu · Chỉ lưu và áp dụng trong QA.' : 'Hôm nay bạn muốn làm gì?'}
              </Text>
            ) : null}

            {state.turns.map((turn) => (
              <View key={turn.id} style={{ gap: 18 }}>
                <View style={styles.userMessage}>
                  <ChatbotTurnImage
                    mediaId={turn.mediaId ?? turn.turn?.attachedMediaId}
                    mediaPurpose={
                      turn.localImagePurpose === 'INBODY' ||
                      turn.turn?.workflowDraftSummary?.draftType === 'INBODY_EXTRACT' ||
                      turn.turn?.reasonCode === 'WF_INBODY_MISSING_MEASURED_AT' ||
                      turn.turn?.reasonCode === 'WF_INBODY_PARTIAL_EXTRACTION' ||
                      turn.turn?.reasonCode === 'WF_NEEDS_BETTER_IMAGE' ||
                      turn.turn?.reasonCode === 'WF_NOT_INBODY_REPORT'
                        ? 'INBODY'
                        : 'EXERCISE'
                    }
                    localUri={turn.localImageUri}
                    authScopeKey={`${user?.id ?? 'anon'}:${binding.authEpoch}:${binding.capabilityEpoch}`}
                    onPressImage={(uri) => setPreviewImageUri(uri)}
                  />
                  <Text selectable style={styles.message}>
                    {turn.question}
                  </Text>
                </View>

                {turn.waiting ? (
                  <View style={styles.assistant}>
                    <ActivityIndicator color={palette.primary} />
                    {agentQa && state.conversationId && <QaProgress chat={state.conversationId}/>}
                    <Text accessibilityLiveRegion="polite" style={styles.note}>
                      {agentQa && /^(đồng ý|ok|tạo|xếp lịch|chốt)/i.test(turn.question) ? 'Đang tạo giáo án…' : processingMessage(turn.question, state.turns.some(item =>
                        item.turn?.workflowDraftSummary?.status === 'NEEDS_INPUT' ||
                        item.turn?.workflowDraftSummary?.status === 'DRAFT_READY'))}
                    </Text>
                  </View>
                ) : turn.error ? (
                  <View style={styles.assistant}>
                    <Text accessibilityRole="alert" style={styles.message}>
                      {turn.error}
                    </Text>
                    {turn.mayBeProcessingOnServer && (turn.conversationId || state.conversationId) ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Kiểm tra lại kết quả từ máy chủ"
                        onPress={() => void checkPendingTurnResult(turn)}
                        style={styles.textAction}
                      >
                        <Text style={styles.link}>Kiểm tra lại kết quả</Text>
                      </Pressable>
                    ) : null}
                    {(!agentQa||!turn.mayBeProcessingOnServer)&&<Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Xem lựa chọn tra cứu lại"
                      onPress={() => {
                        if (!live() || locked.current) return;
                        setRetryTurn(turn);
                        setRetryQuestion(turn.question);
                        setConfirm('RETRY');
                      }}
                      style={styles.textAction}
                    >
                      <Text style={styles.link}>{agentQa?'Thử lại có xác nhận':'Tra cứu lại bằng lượt mới'}</Text>
                    </Pressable>}
                  </View>
                ) : turn.turn ? (
                  (() => {
                    const summary = turn.turn.workflowDraftSummary;
                    const view = summary && !superseded.has(turn.turn)
                      ? currentDraft(draftsById[summary.draftId], summary) : null;
                    const presentation = turnPresentation(turn.turn, view, workflowCapabilities?.planRangeCreateEnabled === true);
                    const citations = presentation.information ? (turn.turn.citations ?? []) : [];
                    return (
                      <View style={styles.assistant}>
                        {turn.turn.provenance === 'SIMULATED' && <Text style={styles.label}>Câu trả lời mô phỏng</Text>}
                        {presentation.title !== presentation.provenance ? (
                          <Text style={styles.label}>{presentation.title}</Text>
                        ) : null}
                        <Text selectable accessibilityLiveRegion="polite" style={styles.message}>
                          {presentation.body}
                        </Text>
                        {!agentQa && turn.turn.reasonCode === 'WF_PLAN_SCOPE' && workflowCapabilities?.planRangeCreateEnabled !== false && turn === state.turns[state.turns.length - 1] && (
                          <Pressable accessibilityRole="button" testID="plan-scope-workout" disabled={waiting}
                            onPress={() => void ask('Tôi muốn chỉ tập', null)}>
                            <Text style={styles.label}>Chỉ tập</Text>
                          </Pressable>
                        )}
                        {turn.turn?.workflowDraftSummary && !superseded.has(turn.turn) ? (() => {
                          const wfDraft = turn.turn.workflowDraftSummary;
                          const requestKey = `${wfDraft.draftId}:${wfDraft.revision}:${wfDraft.status}`;
                          if (!waiting && !view && settledDraftIds[requestKey]) {
                            return (
                              <Pressable
                                accessibilityRole="button"
                                testID="retry-workflow-draft"
                                onPress={() => {
                                  fetchedDraftIdsRef.current.delete(requestKey);
                                  setDraftRetry(value => value + 1);
                                  setSettledDraftIds(prev => ({ ...prev, [requestKey]: false }));
                                }}
                              >
                                <Text style={styles.message}>Chưa tải được đề xuất. Bấm để thử lại.</Text>
                              </Pressable>
                            );
                          }
                          return (
                            <InlineWorkflowCard
                              key={wfDraft.draftId + ':' + wfDraft.revision}
                              draft={waiting ? null : view}
                              summary={wfDraft}
                              capabilities={workflowCapabilities}
                              loadingDraft={
                                waiting || (typeof aiAgentApi.getWorkflowDraft === 'function' && !view && !settledDraftIds[requestKey])
                              }
                              onDraftUpdated={handleInlineDraftUpdated}
                              onOpenDetails={(draftId, draftType) =>
                                setPreviewDraft({ draftId, draftType })
                              }
                              onOpenLibrary={() => {
                                router?.push?.('/(app)/planner-library');
                              }}
                              onRequestComposerFocus={(hint) => {
                                if (hint) setNotice(hint);
                                draftInput.current?.focus?.();
                              }}
                            />
                          );
                        })() : null}
                        {citations.map((citation, index) => {
                          const url = safeSourceUrl(citation.locator?.sourcePath);
                          const excerpt = citation.quoteOrExcerpt;
                          return (
                            <View key={index} style={styles.source}>
                              <Text style={styles.label}>
                                Nguồn {index + 1}
                                {citation.locator?.heading ? ' · ' + citation.locator.heading : ''}
                              </Text>
                              {excerpt ? (
                                <Text selectable style={styles.note}>
                                  {excerpt}
                                </Text>
                              ) : null}
                              {url ? (
                                <Pressable
                                  accessibilityRole="link"
                                  accessibilityLabel={'Mở nguồn tham khảo ' + (index + 1)}
                                  onPress={() => {
                                    void Linking.openURL(url).catch(() => {
                                      if (live()) setNotice('Chưa mở được nguồn tham khảo.');
                                    });
                                  }}
                                  style={styles.textAction}
                                >
                                  <Text style={styles.link}>Mở nguồn tham khảo</Text>
                                </Pressable>
                              ) : null}
                            </View>
                          );
                        })}
                      </View>
                    );
                  })()
                ) : turn.response ? (
                  (() => {
                    const result = turn.response;
                    const presentation = answerPresentation(result);
                    return (
                      <View style={styles.assistant}>
                        {presentation.title !== presentation.provenance ? (
                          <Text style={styles.label}>{presentation.title}</Text>
                        ) : null}
                        <Text selectable accessibilityLiveRegion="polite" style={styles.message}>
                          {presentation.body}
                        </Text>
                        {(result.limitations ?? []).map((item, index) => (
                          <Text key={'limit-' + index} style={styles.note}>
                            Giới hạn: {item}
                          </Text>
                        ))}
                        {(result.missingData ?? []).map((item, index) => (
                          <Text key={'missing-' + index} style={styles.note}>
                            Còn thiếu: {item}
                          </Text>
                        ))}
                        {(presentation.information ? result.citations ?? [] : []).map((citation, index) => {
                          const url = safeSourceUrl(citation.locator?.sourcePath);
                          return (
                            <View key={index} style={styles.source}>
                              <Text style={styles.label}>
                                Nguồn {index + 1}
                                {citation.locator?.heading ? ' · ' + citation.locator.heading : ''}
                              </Text>
                              {citation.quoteOrExcerpt ? (
                                <Text selectable style={styles.note}>
                                  {citation.quoteOrExcerpt}
                                </Text>
                              ) : null}
                              {url ? (
                                <Pressable
                                  accessibilityRole="link"
                                  accessibilityLabel={'Mở nguồn tham khảo ' + (index + 1)}
                                  onPress={() => {
                                    void Linking.openURL(url).catch(() => {
                                      if (live()) setNotice('Chưa mở được nguồn tham khảo.');
                                    });
                                  }}
                                  style={styles.textAction}
                                >
                                  <Text style={styles.link}>Mở nguồn tham khảo</Text>
                                </Pressable>
                              ) : null}
                            </View>
                          );
                        })}
                      </View>
                    );
                  })()
                ) : null}
                {liveQa&&state.conversationId&&<QaTurnCards chat={state.conversationId} turnId={turn.id} data={qaCards.data}
                  confirm={()=>void ask('Tạo giáo án cho tôi',null)}
                  edit={()=>{setNotice('Bạn muốn điều chỉnh gì?');draftInput.current?.focus?.();}}
                  onChanged={qaCards.refresh}/>}
              </View>
            ))}
            {liveQa&&state.conversationId&&!waiting&&<QaPendingStatus data={qaCards.data}
              view={()=>void ask('Cho xem yêu cầu đang chờ',null)}
              cancel={()=>void ask('Hủy',null)}
              proceed={()=>{setNotice('Bạn muốn điều chỉnh hoặc tiếp tục yêu cầu nào?');draftInput.current?.focus?.();}}/>}
            {agentQa && !liveQa && state.conversationId && !waiting && !conversationLoading && state.turns.length>0 &&
              <QaDraft key={state.conversationId+':'+state.turns.at(-1)?.id} chat={state.conversationId}
                confirm={()=>void ask('Tạo giáo án cho tôi', null)}
                edit={()=>{setNotice('Bạn muốn điều chỉnh gì?');draftInput.current?.focus?.();}}/>}
          </ScrollView>

          {newMessages ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đi tới tin mới"
              style={styles.textAction}
              onPress={() => {
                nearBottom.current = true;
                scroll.current?.scrollToEnd({ animated: true });
                setNewMessages(false);
              }}
            >
              <Text style={styles.link}>Tin mới ↓</Text>
            </Pressable>
          ) : null}

          {!state.turns.length && !conversationLoading && !conversationError ? (
            <View style={styles.suggestions}>
              {suggestions.map((question, index) => (
                <Pressable
                  key={question}
                  testID={'chatbot-suggestion-' + index}
                  accessibilityRole="button"
                  accessibilityLabel={'Điền câu hỏi: ' + question}
                  onPress={() => {
                    if (live() && !locked.current) {
                      setState((previous) => ({ ...previous, draft: question }));
                      setNotice('');
                      draftInput.current?.focus?.();
                    }
                  }}
                  style={styles.suggestion}
                >
                  <AppIcon
                    name={index ? 'knowledge' : 'calendar'}
                    color={palette.primary}
                    size={22}
                  />
                  <Text
                    style={[
                      styles.message,
                      { ...typography.bodySmall, flex: 1, color: palette.textPrimary },
                    ]}
                  >
                    {['Sắp xếp lịch tập', 'Hướng dẫn tập luyện', 'Hỏi đáp dinh dưỡng'][index]}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {notice ? (
            <Text accessibilityRole="alert" style={styles.notice}>
              {notice}
            </Text>
          ) : null}
          {cooldown ? <Text style={styles.note}>Đang chờ giới hạn gửi được mở lại.</Text> : null}

          {plusMenuOpen ? (
            <Pressable
              testID="chatbot-plus-backdrop"
              accessibilityRole="button"
              accessibilityLabel="Đóng menu đính kèm"
              onPress={() => setPlusMenuOpen(false)}
              style={styles.plusBackdrop}
            />
          ) : null}

          <View style={styles.composerZone}>
            {plusMenuOpen ? (
              <View testID="chatbot-plus-menu" style={styles.plusPopover}>
                <Pressable
                  testID="chatbot-plus-camera"
                  accessibilityRole="button"
                  accessibilityLabel="Máy ảnh"
                  onPress={openCameraCapture}
                  style={({ pressed }) => [
                    styles.plusMenuItem,
                    pressed && styles.plusMenuItemPressed,
                  ]}
                >
                  <AppIcon name="camera" size={20} color={palette.textPrimary} />
                  <Text style={styles.plusMenuLabel}>Máy ảnh</Text>
                </Pressable>
                <Pressable
                  testID="chatbot-plus-gallery"
                  accessibilityRole="button"
                  accessibilityLabel="Hình ảnh"
                  disabled={pickingImage}
                  onPress={() => {
                    void openGalleryPicker();
                  }}
                  style={({ pressed }) => [
                    styles.plusMenuItem,
                    pressed && styles.plusMenuItemPressed,
                  ]}
                >
                  <AppIcon name="photo" size={20} color={palette.textPrimary} />
                  <Text style={styles.plusMenuLabel}>Hình ảnh</Text>
                </Pressable>
                <Pressable
                  testID="chatbot-plus-inbody"
                  accessibilityRole="button"
                  accessibilityLabel="Phiếu InBody"
                  disabled={pickingImage}
                  onPress={() => {
                    void openGalleryPicker('INBODY');
                  }}
                  style={({ pressed }) => [
                    styles.plusMenuItem,
                    pressed && styles.plusMenuItemPressed,
                  ]}
                >
                  <AppIcon name="photo" size={20} color={palette.textPrimary} />
                  <Text style={styles.plusMenuLabel}>
                    {workflowCapabilities?.inbodyExtractEnabled ? 'Phiếu InBody' : 'Phiếu InBody (Đang tắt)'}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {selectedImage && !waiting ? (
              <View testID="chatbot-selected-image-preview" style={styles.selectedImageCard}>
                <Image
                  source={{ uri: selectedImage.uri }}
                  accessibilityLabel="Ảnh bài tập đã chọn"
                  onError={() => {
                    replaceSelectedImage(null);
                    setNotice('Không thể hiển thị ảnh đã chọn. Vui lòng chụp hoặc chọn lại ảnh.');
                  }}
                  style={styles.selectedImageThumb}
                />
                <View style={styles.selectedImageMeta}>
                  <Text numberOfLines={1} style={styles.selectedImageTitle}>
                    Ảnh bài tập đã chọn
                  </Text>
                  <Text numberOfLines={1} style={styles.selectedImageHint}>
                    Nhập câu hỏi rồi nhấn gửi
                  </Text>
                </View>
                <Pressable
                  testID="chatbot-image-remove"
                  accessibilityRole="button"
                  accessibilityLabel="Bỏ ảnh đã chọn"
                  onPress={() => replaceSelectedImage(null)}
                  style={styles.selectedImageRemove}
                >
                  <AppIcon name="close" size={16} color={palette.textSecondary} />
                </Pressable>
              </View>
            ) : null}

            <View style={styles.composer}>
              {!agentQa && <IconAction
                testID="chatbot-plus-button"
                name="plus"
                label={
                  activeCapability === 'STUDENT'
                    ? 'Đính kèm ảnh cho ChatGiHiHi'
                    : 'Khả năng đính kèm tệp'
                }
                iconColor={plusMenuOpen ? palette.primary : palette.textSecondary}
                style={[styles.tool, plusMenuOpen && styles.toolActive]}
                onPress={() => {
                  if (activeCapability === 'STUDENT') {
                    setPlusMenuOpen((open) => !open);
                  } else {
                    setNotice('Hỏi đáp này chưa hỗ trợ đọc tệp đính kèm. Chưa chọn hoặc tải tệp nào.');
                  }
                }}
              />}
              <TextInput
                ref={draftInput}
                testID="chatbot-draft"
                accessibilityLabel="Tin nhắn cho ChatGiHiHi"
                placeholder="Hỏi ChatGiHiHi"
                placeholderTextColor={palette.textSecondary}
                value={state.draft}
                editable={!conversationLoading}
                multiline
                maxLength={2000}
                onFocus={() => {
                  setPlusMenuOpen(false);
                  setDraftFocused(true);
                  tabShell?.acquireSwipeLock('chatbot-input');
                }}
                onBlur={() => { setDraftFocused(false); tabShell?.releaseSwipeLock('chatbot-input'); }}
                onChangeText={(draft) => {
                  if (live()) {
                    setState((previous) => ({ ...previous, draft }));
                  }
                }}
                onContentSizeChange={(event) =>
                  setInputHeight(Math.max(44, Math.min(120, event.nativeEvent.contentSize.height)))
                }
                onKeyPress={(event) => {
                  const key = event.nativeEvent as typeof event.nativeEvent & {
                    shiftKey?: boolean;
                    isComposing?: boolean;
                  };
                  if (
                    Platform.OS === 'web' &&
                    key.key === 'Enter' &&
                    !key.shiftKey &&
                    !key.isComposing
                  ) {
                    event.preventDefault();
                    submit();
                  }
                }}
                scrollEnabled={inputHeight >= 120}
                style={[styles.input, { height: state.draft ? inputHeight : 44 }, draftFocused && Platform.OS === 'web' && { outlineColor: palette.primary, outlineWidth: 2, outlineStyle: 'solid' }]}
              />
              <IconAction
                name="microphone"
                label="Khả năng nhập bằng giọng nói"
                iconColor={palette.textSecondary}
                style={styles.tool}
                onPress={() =>
                  setNotice('Nhập giọng nói chưa được hỗ trợ. Hãy nhập câu hỏi bằng chữ.')
                }
              />
              {waiting ? (
                <IconAction
                  testID="chatbot-stop"
                  name="close"
                  label="Dừng chờ kết quả"
                  iconColor={palette.textOnPrimary}
                  style={[styles.send, { backgroundColor: palette.primary }]}
                  onPress={() => stop()}
                />
              ) : (
                <IconAction
                  testID="chatbot-send"
                  name={state.draft.trim() || selectedImage ? 'send' : 'voice'}
                  label={
                    state.draft.trim() || selectedImage
                      ? 'Gửi câu hỏi'
                      : 'Khả năng trò chuyện giọng nói'
                  }
                  disabled={cooldown || conversationLoading}
                  iconColor={
                    state.draft.trim() || selectedImage ? palette.textOnPrimary : palette.primary
                  }
                  style={[
                    styles.send,
                    state.draft.trim() || selectedImage
                      ? { backgroundColor: palette.primary }
                      : { backgroundColor: palette.brandSoft },
                  ]}
                  onPress={() =>
                    state.draft.trim() || selectedImage
                      ? submit()
                      : setNotice('Trò chuyện giọng nói chưa được hỗ trợ. Hãy nhập câu hỏi bằng chữ.')
                  }
                />
              )}
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>

      {!agentQa && !tabShell?.hostedInTabs ? <StudentBottomNav activeTab="chatbot" variant="light" /> : null}

      {activeCapability === 'STUDENT' ? (
        <ChatCaptureModal
          visible={captureOpen}
          sending={false}
          error={captureError}
          onResetError={() => setCaptureError('')}
          onClose={() => {
            setCaptureOpen(false);
            setCaptureError('');
          }}
          onSend={attachCapturedPhoto}
        />
      ) : null}

      <Modal
        visible={Boolean(previewImageUri)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImageUri(null)}
      >
        <View style={styles.lightboxBackdrop}>
          <SafeAreaView style={styles.lightboxSafe} edges={['top', 'bottom']}>
            <View style={styles.lightboxHeader}>
              <Pressable
                testID="chatbot-image-lightbox-close"
                accessibilityRole="button"
                accessibilityLabel="Đóng ảnh xem lớn"
                onPress={() => setPreviewImageUri(null)}
                style={styles.lightboxCloseBtn}
              >
                <AppIcon name="close" color={palette.textOnPrimary} size={22} />
                <Text style={styles.lightboxCloseText}>Đóng</Text>
              </Pressable>
            </View>
            {previewImageUri ? (
              <Image
                source={{ uri: previewImageUri }}
                resizeMode="contain"
                accessibilityLabel="Ảnh bài tập phóng to"
                style={styles.lightboxImage}
              />
            ) : null}
          </SafeAreaView>
        </View>
      </Modal>

      <Modal
        visible={menu || !!confirm}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setMenu(false);
          setConfirm(null);
        }}
      >
        <View style={styles.backdrop}>
          <View accessibilityViewIsModal style={styles.dialog}>
            <View style={[styles.header, confirm === 'NEW' && styles.confirmNewHeader]}>
              <Text
                accessibilityRole="header"
                style={confirm === 'NEW' ? styles.confirmNewTitle : styles.label}
              >
                {confirm === 'NEW'
                  ? 'Cuộc trò chuyện mới'
                  : confirm === 'RETRY'
                    ? 'Tra cứu lại bằng lượt mới?'
                    : 'ChatGiHiHi'}
              </Text>
              <IconAction
                name="close"
                label="Đóng menu hoặc xác nhận ChatGiHiHi"
                onPress={() => {
                  setMenu(false);
                  setConfirm(null);
                }}
              />
            </View>
            {confirm ? (
              <View style={styles.confirmBody}>
                {confirm === 'RETRY' ? (
                  <Text style={styles.message}>
                    Kết quả lượt trước có thể chưa rõ. Tra cứu lại tạo lượt xử lý mới.
                  </Text>
                ) : null}
                <Pressable
                  testID="chatbot-confirm"
                  accessibilityRole="button"
                  accessibilityLabel={
                    confirm === 'NEW'
                      ? 'Xác nhận cuộc trò chuyện mới'
                      : 'Xác nhận tạo lượt tra cứu mới'
                  }
                  disabled={confirm === 'RETRY' && (waiting || cooldown)}
                  onPress={() => {
                    if (!live()) return;
                    if (confirm === 'NEW') reset();
                    else void ask(retryQuestion, undefined, retryTurn);
                  }}
                  style={styles.menuAction}
                >
                  <Text style={styles.label}>
                    {confirm === 'NEW' ? 'Tạo cuộc trò chuyện mới' : 'Tạo lượt tra cứu mới'}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Giữ nguyên hội thoại"
                  onPress={() => setConfirm(null)}
                  style={styles.menuAction}
                >
                  <Text style={styles.message}>Giữ nguyên</Text>
                </Pressable>
              </View>
            ) : (
              <ScrollView contentContainerStyle={{ gap: 12 }}>
                  <Pressable
                    testID="chatbot-menu-new"
                    accessibilityRole="button"
                    accessibilityLabel="Tạo cuộc trò chuyện mới từ menu"
                    onPress={newConversation}
                    style={styles.menuAction}
                  >
                    <Text style={styles.label}>＋ Cuộc trò chuyện mới</Text>
                  </Pressable>

                  <Text style={styles.historySectionTitle}>Lịch sử trò chuyện</Text>

                  {historyLoading ? (
                    <View style={styles.historyStatusBox}>
                      <ActivityIndicator color={palette.primary} />
                      <Text style={styles.note}>Đang tải lịch sử trò chuyện...</Text>
                    </View>
                  ) : historyError ? (
                    <View style={styles.historyStatusBox}>
                      <Text accessibilityRole="alert" style={styles.note}>
                        {historyError}
                      </Text>
                      <Pressable
                        testID="chatbot-history-retry"
                        accessibilityRole="button"
                        accessibilityLabel="Thử tải lại lịch sử trò chuyện"
                        onPress={loadHistoryFirstPage}
                        style={styles.textAction}
                      >
                        <Text style={styles.link}>Thử lại</Text>
                      </Pressable>
                    </View>
                  ) : state.historyItems.length === 0 ? (
                    <Text testID="chatbot-history-empty" style={styles.emptyHistoryText}>
                      Chưa có cuộc trò chuyện
                    </Text>
                  ) : (
                    <View style={{ gap: 8 }}>
                      {state.historyItems.map((item) => {
                        const isActive = item.conversationId === state.conversationId;
                        const titleText = item.title?.trim() || 'Cuộc trò chuyện mới';
                        const tsText = formatConversationTimestamp(item.updatedAt);
                        return (
                          <Pressable
                            key={item.conversationId}
                            testID={`chatbot-history-item-${item.conversationId}`}
                            accessibilityRole="button"
                            accessibilityLabel={`Mở cuộc trò chuyện: ${titleText}`}
                            accessibilityState={{ selected: isActive }}
                            onPress={() => selectConversation(item)}
                            style={[
                              styles.historyRow,
                              isActive && styles.historyRowActive,
                            ]}
                          >
                            <View style={styles.historyRowTop}>
                              <Text numberOfLines={1} style={[styles.historyTitle, isActive && styles.historyTitleActive]}>
                                {titleText}
                              </Text>
                              {isActive ? (
                                <Text testID="chatbot-history-active-badge" style={styles.activeBadge}>
                                  Đang mở
                                </Text>
                              ) : null}
                            </View>
                            {tsText ? <Text style={styles.historyTime}>{tsText}</Text> : null}
                          </Pressable>
                        );
                      })}
                      {state.hasMoreHistory ? (
                        <Pressable
                          testID="chatbot-history-load-more"
                          accessibilityRole="button"
                          accessibilityLabel="Tải thêm cuộc trò chuyện"
                          disabled={historyLoadingMore}
                          onPress={loadMoreHistory}
                          style={styles.menuAction}
                        >
                          <Text style={styles.link}>
                            {historyLoadingMore ? 'Đang tải thêm...' : 'Tải thêm cuộc trò chuyện'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
      <WorkflowDraftPreviewSheet
        visible={Boolean(previewDraft && previewDraft.draftType !== 'INBODY_EXTRACT')}
        draftId={previewDraft && previewDraft.draftType !== 'INBODY_EXTRACT' ? previewDraft.draftId : null}
        workflowType={previewDraft?.draftType}
        onClose={() => setPreviewDraft(null)}
        onDraftUpdated={(summary) => {
          setState((current) => ({
            ...current,
            turns: current.turns.map((t) =>
              t.turn?.workflowDraftSummary?.draftId === summary.draftId && t.turn.workflowDraftSummary.revision <= summary.revision
                ? { ...t, turn: { ...t.turn, workflowDraftSummary: summary } }
                : t,
            ),
          }));
          if (typeof aiAgentApi.getWorkflowDraft === 'function') {
            void aiAgentApi
              .getWorkflowDraft(summary.draftId)
              .then((view) => {
                if (live()) handleInlineDraftUpdated(view);
              })
              .catch(() => undefined);
          }
        }}
      />
      <InbodyDraftReviewSheet
        visible={Boolean(previewDraft && previewDraft.draftType === 'INBODY_EXTRACT')}
        draftId={previewDraft && previewDraft.draftType === 'INBODY_EXTRACT' ? previewDraft.draftId : null}
        onClose={() => setPreviewDraft(null)}
        onRequestReuploadInbody={() => {
          void openGalleryPicker('INBODY');
        }}
        onDraftUpdated={(summary) => {
          setState((current) => ({
            ...current,
            turns: current.turns.map((t) =>
              t.turn?.workflowDraftSummary?.draftId === summary.draftId && t.turn.workflowDraftSummary.revision <= summary.revision
                ? { ...t, turn: { ...t.turn, workflowDraftSummary: summary } }
                : t,
            ),
          }));
          if (typeof aiAgentApi.getWorkflowDraft === 'function') {
            void aiAgentApi
              .getWorkflowDraft(summary.draftId)
              .then((view) => {
                if (live()) handleInlineDraftUpdated(view);
              })
              .catch(() => undefined);
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.canvas },
  page: {
    flex: 1,
    width: '100%',
    maxWidth: layout.mobileContentMaxWidth,
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
  },
  brand: { ...typography.label, color: palette.textPrimary, fontSize: 16 },
  icon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tool: { backgroundColor: 'transparent', borderWidth: 0, width: 44, height: 44 },
  send: { backgroundColor: palette.primary, borderWidth: 0, width: 44, height: 44 },
  messages: { paddingHorizontal: 4, paddingVertical: 18, gap: 22 },
  message: {
    fontFamily: fontFamily.regular,
    fontWeight: '400',
    fontSize: 16,
    lineHeight: 26,
    color: palette.textPrimary,
  },
  label: { ...typography.label, color: palette.textPrimary },
  note: { ...typography.caption, color: palette.textSecondary, lineHeight: 19 },
  userMessage: {
    alignSelf: 'flex-end',
    maxWidth: '87%',
    borderRadius: 22,
    backgroundColor: palette.brandSoft,
    borderWidth: 1,
    borderColor: palette.border,
    paddingVertical: 10,
    paddingHorizontal: 16,
    gap: 8,
  },
  assistant: { alignSelf: 'flex-start', width: '95%', gap: 10 },
  source: {
    padding: 12,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 12,
    gap: 8,
  },
  suggestions: { gap: 10, paddingBottom: 16 },
  suggestion: {
    minHeight: 44,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
  },
  composerZone: {
    position: 'relative',
    zIndex: 20,
    gap: 8,
  },
  plusBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 15,
  },
  plusPopover: {
    position: 'absolute',
    left: 0,
    bottom: '100%',
    marginBottom: 10,
    minWidth: 168,
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
    shadowColor: '#252038',
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
    zIndex: 30,
  },
  plusMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.md,
  },
  plusMenuItemPressed: {
    backgroundColor: palette.surfaceSubtle,
  },
  plusMenuLabel: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 15,
    lineHeight: 20,
    color: palette.textPrimary,
  },
  toolActive: {
    backgroundColor: palette.brandSoft,
    borderRadius: 22,
  },
  selectedImageCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
  },
  selectedImageThumb: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: palette.surfaceSubtle,
  },
  selectedImageMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  selectedImageTitle: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 13,
    lineHeight: 18,
    color: palette.textPrimary,
  },
  selectedImageHint: {
    fontFamily: fontFamily.regular,
    fontWeight: '400',
    fontSize: 12,
    lineHeight: 16,
    color: palette.textSecondary,
  },
  selectedImageRemove: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surfaceSubtle,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    borderRadius: 32,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontFamily: fontFamily.regular,
    fontWeight: '400',
    color: palette.textPrimary,
    fontSize: 17,
    lineHeight: 24,
    paddingVertical: 9,
  },
  notice: { ...typography.bodySmall, color: palette.warningText, paddingVertical: 8 },
  textAction: { minHeight: 44, justifyContent: 'center', paddingVertical: 8 },
  link: { ...typography.bodySmall, color: palette.primary },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(37, 32, 56, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  dialog: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '88%',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    padding: 20,
  },
  confirmNewHeader: {
    marginBottom: 14,
  },
  confirmNewTitle: {
    flex: 1,
    fontFamily: fontFamily.semiBold,
    fontWeight: '600',
    fontSize: 21,
    lineHeight: 28,
    color: palette.textPrimary,
  },
  confirmBody: {
    gap: 10,
  },
  menuAction: {
    minHeight: 48,
    backgroundColor: palette.surfaceSubtle,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 12,
    padding: 13,
    justifyContent: 'center',
  },
  historySectionTitle: {
    ...typography.label,
    color: palette.textSecondary,
    fontSize: 13,
    marginTop: 4,
  },
  historyStatusBox: {
    paddingVertical: 12,
    alignItems: 'center',
    gap: 8,
  },
  emptyHistoryText: {
    ...typography.bodySmall,
    color: palette.textSecondary,
    paddingVertical: 14,
    textAlign: 'center',
  },
  historyRow: {
    minHeight: 48,
    backgroundColor: palette.surfaceSubtle,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 13,
    gap: 4,
  },
  historyRowActive: {
    backgroundColor: palette.brandSoft,
    borderColor: palette.primary,
  },
  historyRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  historyTitle: {
    ...typography.bodySmall,
    color: palette.textPrimary,
    fontWeight: '500',
    flex: 1,
  },
  historyTitleActive: {
    fontWeight: '700',
    color: palette.primary,
  },
  activeBadge: {
    fontFamily: fontFamily.medium, fontWeight: '500',
    fontSize: 11,
    color: palette.primary,
  },
  historyTime: {
    fontFamily: fontFamily.regular, fontWeight: '400',
    fontSize: 11,
    color: palette.textSecondary,
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
  },
  lightboxSafe: {
    flex: 1,
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  lightboxHeader: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  lightboxCloseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  lightboxCloseText: {
    ...typography.bodySmall,
    color: palette.textOnPrimary,
    fontFamily: fontFamily.medium, fontWeight: '500',
  },
  lightboxImage: {
    flex: 1,
    width: '100%',
  },
});
