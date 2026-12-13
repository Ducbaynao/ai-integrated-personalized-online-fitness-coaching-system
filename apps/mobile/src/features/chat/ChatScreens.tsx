import { ActionRow } from '@/features/coaching/components/ActionRow';
import { ConversationHeader, ConversationStatus, ChatAvatar, conversationUi as threadUi } from './ConversationUi';
import { OlderMessagesStatus } from './OlderMessagesStatus';
import { useCoachingReceipts } from './useCoachingReceipts';
import { chatReadIsUsable } from './chatReadState';
import { ConversationDetails } from "./ConversationDetails";
import { ChatTextEntry } from './ChatTextEntry';
import { screenBack } from '@/features/shared/screenBack';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View, Platform, Pressable, StyleSheet, KeyboardAvoidingView } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { ApiError } from '@/types/auth';
import { createCommandKey } from '@/services/coachingApi';
import { chatApi, ChatConversation, ChatMessage, ChatLinkedResource, SendChatBody, SendChatLinkedResource } from '@/services/chatApi';
import { workoutPlanApi } from '@/services/workoutPlanApi';
import { workoutScheduleApi } from '@/services/workoutScheduleApi';
import { appointmentApi } from '@/services/appointmentApi';
import { CoachingButton, CoachingCard, CoachingState, coachingUiStyles as styles } from '@/features/coaching/components/CoachingUi';
import { colors, getSemanticColors } from '@/design-system/tokens/colors';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { getAuthSessionBinding } from '@/services/apiClient';
import { ChatContentCard } from './ChatContentCard';
import { ChatContentComposer } from './ChatContentComposer';
import { useChatScroll } from './useChatScroll';
import { useChatUpdates } from './useChatUpdates';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { pushApi, PushDeliveryState } from '@/services/pushApi';
import { conversationRelationship, participantSearch, useChatRelationships } from './chatParticipants';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';
import { typography } from '@/design-system/tokens/typography';
import { formatInstantDateVietnam, formatInstantVietnam } from '@/localization/instantDisplay';
import { useChatDiagnosticTrace } from './chatDiagnostics';
import { MessageBubble } from './MessageBubble';
import { formatRecordedScheduleTime } from '@/features/workout-schedule/scheduleDisplay';

type PendingAttachment = { uri: string; name: string; mimeType: string; size: number; commandKey: string };
const attachmentTypes = ['image/jpeg', 'image/png', 'application/pdf'];

function discardPickedCopy(uri: string) {
  // DocumentPicker is configured to copy into its private cache. Never delete an external URI.
  if (!uri.startsWith('file://') || !uri.includes('/cache/DocumentPicker/')) return;
  try { new File(uri).delete(); } catch { /* Expo may revoke access to a picked cache file. */ }
}

const key = (actor: string, role: string, resource: string, id?: string) => ['chat', actor, role, resource, id];
const messageStatus: Record<ChatMessage['status'], string> = {
  SENT: 'Đã gửi', DELIVERED: 'Đã nhận', READ: 'Đã đọc',
};
/** Shown instead of a guessed time when a timestamp is missing, date-only, offset-less or unparsable. */
const UNKNOWN_TIME_LABEL = 'Chưa rõ thời điểm';
function conversationOpenLabel(updatedAt: unknown) {
  const day = formatInstantDateVietnam(updatedAt);
  return day ? `Mở hội thoại ngày ${day}` : 'Mở hội thoại';
}
function errorText(error: unknown) {
  if (error instanceof ApiError && [403, 404].includes(error.status)) return 'Không còn quyền xem nội dung này.';
  if (error instanceof ApiError && error.status === 409) return 'Kỳ huấn luyện hoặc người nhận đã thay đổi. Hãy đóng và mở lại từ quan hệ hiện tại.';
  if (error instanceof ApiError && error.status === 0) return 'Mất kết nối. Vui lòng thử lại.';
  return 'Không thể tải dữ liệu. Vui lòng thử lại.';
}
function useActor() {
  const { user, activeCapability } = useAuth();
  return { actor: user?.id ?? '', role: activeCapability ?? '' };
}

export function ChatInboxScreen({ tabPresentation = false }: { tabPresentation?: boolean } = {}) {
  const { actor, role } = useActor();
  useChatUpdates(actor, role);
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const query = useInfiniteQuery({
    queryKey: key(actor, role, 'conversations'), enabled: !!actor,
    gcTime: 0,
    initialPageParam: { page: 0, cursor: null as string | null },
    queryFn: ({ pageParam }) => chatApi.conversations(pageParam.page, undefined, pageParam.cursor),
    getNextPageParam: (last) => last.hasMore ? { page: last.page + 1, cursor: last.nextCursor ?? null } : undefined,
    refetchInterval: 15000,
  });
  const rows = [...new Map((query.data?.pages.flatMap(page => page.items) ?? []).map(row => [row.id, row])).values()];
  const relationships = useChatRelationships(actor, role);
  const [search, setSearch] = useState('');
  const [connections, setConnections] = useState(false);
  const shell = useStudentTabShell();
  useEffect(() => { if (!connections || !shell) return; shell.acquireSwipeLock('inbox-connections'); return () => shell.releaseSwipeLock('inbox-connections'); }, [connections, shell]);
  const visibleRows = rows.filter(row => participantSearch(conversationRelationship(row, relationships.isError ? [] : relationships.data ?? [], actor, role)?.counterparty.displayName ?? 'Hội thoại huấn luyện').includes(participantSearch(search.trim())));
  const concealed = query.isError && query.error instanceof ApiError && [403, 404].includes(query.error.status);
  const cache = useQueryClient();
  useEffect(() => { if (concealed) cache.removeQueries({ queryKey: ['chat', actor, role] }); }, [concealed, actor, role, cache]);
  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="chat-inbox" style={styles.screen} contentContainerStyle={[styles.content, { width: '100%', maxWidth: tabPresentation ? layout.prototypeContentMaxWidth : layout.mobileContentMaxWidth, alignSelf: 'center', paddingBottom: tabPresentation ? STUDENT_BOTTOM_NAV_CLEARANCE : spacing.xl }]}>
    <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}><Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary, flex: 1 }]}>Tin nhắn</Text>{tabPresentation ? <><Pressable accessibilityRole="button" accessibilityLabel="Quét QR huấn luyện" onPress={() => router.push('/coaching/qr' as never)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><AppIcon name="qr" color={theme.primary} /></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Quan hệ huấn luyện" onPress={() => router.push('/coaching' as never)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><AppIcon name="coaching" color={theme.primary} /></Pressable></> : null}</View>
    {!tabPresentation ? <Text style={[styles.body, { color: theme.textSecondary }]}>Lịch sử được kiểm tra quyền khi tải. Tin nhắn mới chỉ đến từ kỳ huấn luyện hiện hành.</Text> : null}
    {tabPresentation ? <><TextInput accessibilityLabel="Tìm người trò chuyện" placeholder="Tìm kiếm" value={search} onChangeText={setSearch} style={[messenger.search, { color: theme.textPrimary, backgroundColor: theme.surface, borderColor: theme.border }]} /><AppButton label="Kết nối" variant="secondary" onPress={() => setConnections(true)} /></> : null}
    <NavigationAction onPress={() => router.push('/notifications' as never)} title="Thông báo" accessibilityLabel="Thông báo" icon="bell" />
    {query.isPending ? <AppCard state="loading" title="Đang tải hội thoại" message="Vui lòng chờ." /> : null}
    {query.isError ? <AppCard state="error" title="Không thể tải hội thoại" message={errorText(query.error)} onRetry={() => query.refetch()} /> : null}
    {!query.isPending && !query.isError && rows.length === 0 ? <AppCard state="empty" title="Chưa có tin nhắn" message="Mở quan hệ huấn luyện hiện hành để gửi tin đầu tiên." /> : null}
    {!concealed && !query.isError && visibleRows.map((row: ChatConversation) => { const relation = conversationRelationship(row, relationships.isError ? [] : relationships.data ?? [], actor, role); const name = relation?.counterparty.displayName || 'Hội thoại huấn luyện'; return <Pressable key={row.id} testID={`chat-conversation-${row.id}`} accessibilityRole="button" accessibilityLabel={conversationOpenLabel(row.updatedAt)} onPress={() => router.push(`/chat/${row.id}` as never)} style={messenger.row}><ChatAvatar name={name} canCoach={row.counterpartyCanCoach === true} /><View style={{ flex: 1, minWidth: 0 }}><Text style={messenger.name}>{name}</Text><Text style={messenger.meta}>{row.sendAllowed ? 'Hội thoại huấn luyện' : 'Lịch sử · Chỉ đọc'}</Text><Text style={messenger.meta}>Cập nhật {formatInstantVietnam(row.updatedAt) ?? UNKNOWN_TIME_LABEL}</Text></View><Text style={messenger.arrow}>›</Text></Pressable>; })}
    {!query.isPending && !query.isError && rows.length > 0 && !visibleRows.length ? <Text style={messenger.meta}>Không có hội thoại khớp tên trong danh sách đã tải.</Text> : null}
    {query.hasNextPage && !query.isError ? <AppButton label="Tải thêm" variant="secondary" loading={query.isFetchingNextPage}
      disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} /> : null}
  </ScrollView>{connections ? <GymStarSheet title="Kết nối" onClose={() => setConnections(false)}><AppButton label="Quét QR huấn luyện" variant="secondary" onPress={() => { setConnections(false); router.push('/coaching/qr' as never); }} /><AppButton label="Mã QR của tôi" variant="secondary" onPress={() => { setConnections(false); router.push('/coaching/my-qr' as never); }} /><AppButton label="Quan hệ huấn luyện" variant="secondary" onPress={() => { setConnections(false); router.push('/coaching' as never); }} /><AppButton label="Tạo nhóm" disabled onPress={() => undefined} /><AppButton label="Thêm bạn bè" disabled onPress={() => undefined} /><Text style={messenger.meta}>Nhóm, bạn bè và cuộc gọi chưa được hỗ trợ. QR hiện dùng để kết nối huấn luyện.</Text></GymStarSheet> : null}</SafeAreaView>;
}

export function createChatDraftStore(owner: string): ChatDraftStore & { owner: string } {
  let value: ChatDraft = { text: '', pending: null };
  return { owner, read: () => value, write: (next: ChatDraft) => { value = next; } };
}
export type ChatDraft = { text: string; pending: SendChatBody | null };
export type ChatDraftStore = { read: () => ChatDraft; write: (value: ChatDraft) => void };
type ConversationProps = { backLabel?: string; conversationId?: string; studentId?: string; expectedCoachingPeriodId?: string; coachName?: string; draftStore?: ChatDraftStore; onConversationCreated?: (id: string) => void; onBack?: () => void };
// Keep the draft local to this route even when the first share creates a thread.
export function PeriodConversation({ studentId, periodId, backLabel }: {
  studentId: string; periodId?: string; backLabel?: string;
}) {
  const { actor, role } = useActor();
  const { authEpoch, capabilityEpoch } = getAuthSessionBinding();
  const owner = JSON.stringify([actor, role, authEpoch, capabilityEpoch, studentId, periodId]);
  return <PeriodThread key={owner} {...{ owner, actor, role, studentId, periodId, backLabel }} />;
}

function PeriodThread({ owner, actor, role, studentId, periodId, backLabel }: {
  owner: string; actor: string; role: string; studentId: string; periodId?: string; backLabel?: string;
}) {
  const router = useRouter();
  const [draftStore] = useState(() => createChatDraftStore(owner));
  const [created, setCreated] = useState<string>();
  const live = useDiaryScope(owner);
  const { authEpoch, capabilityEpoch } = getAuthSessionBinding();
  const lookup = useQuery({
    queryKey: ['period-thread', owner], gcTime: 0, staleTime: Infinity,
    enabled: !!periodId && !created,
    queryFn: async () => {
      let cursor: string | null = null;
      for (let page = 0; ; page++) {
        if (!live()) throw new Error('Phiên hội thoại đã thay đổi.');
        const result = await chatApi.conversations(page, { authEpoch, capabilityEpoch, shouldContinue: live }, cursor);
        const match = result.items.find(item => item.studentId === studentId && item.coachingPeriodId === periodId
          && (role === 'TRAINER' ? item.trainerId === actor : item.studentId === actor));
        if (match) return match.id;
        if (!result.hasMore) return null;
        cursor = result.nextCursor ?? null;
      }
    },
  });
  if (periodId && !created && (lookup.isPending || lookup.isError)) return <SafeAreaView style={styles.screen}>
    <ConversationHeader title="Hội thoại" subtitle="Huấn luyện" canCoach={false} back={() => router.canGoBack() ? router.back() : router.replace('/messages' as never)}
      detailsDisabled details={() => undefined} />
    {lookup.isPending ? <ConversationStatus busy title="Đang tải hội thoại" />
      : <ConversationStatus title="Chưa tải được hội thoại" onRetry={() => void lookup.refetch()} />}
  </SafeAreaView>;
  return <ConversationScreen backLabel={backLabel} studentId={studentId} expectedCoachingPeriodId={periodId}
    conversationId={created ?? lookup.data ?? undefined} draftStore={draftStore} onConversationCreated={setCreated} />;
}

export function ConversationScreen(props: ConversationProps) {
  const { actor, role } = useActor(); const binding = getAuthSessionBinding();
  return <ConversationAccess key={[actor, role, binding.authEpoch, binding.capabilityEpoch, props.conversationId, props.studentId, props.expectedCoachingPeriodId].join(':')} {...props} />;
}
// Unmount the private subtree on definitive read denial. Both queries have gcTime 0,
// so a later transport failure cannot resurrect the last successful page or draft.
function ConversationAccess(props: ConversationProps) {
  const router = useRouter();
  const [denied, setDenied] = useState(false);
  if (!denied) return <ConversationContent {...props} onDenied={setDenied} />;
  return <SafeAreaView style={styles.screen}>
    <ConversationHeader title="Hội thoại" subtitle="" canCoach={false} online={false}
      back={props.onBack || (() => router.canGoBack() ? router.back() : router.replace('/messages' as never))}
      details={() => undefined} detailsDisabled />
    <ConversationStatus title="Không thể mở hội thoại" message="Không còn quyền xem nội dung này." onRetry={() => setDenied(false)} />
  </SafeAreaView>;
}
function ConversationContent({ backLabel, conversationId, studentId, expectedCoachingPeriodId, coachName, draftStore, onConversationCreated, onBack, onDenied }: ConversationProps & { onDenied: (denied: boolean) => void }) {
  const { actor, role } = useActor();
  const online = useChatUpdates(actor, role, conversationId) ?? [];
  const router = useRouter();
  const cache = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const binding = getAuthSessionBinding();
  const isLive = useDiaryScope([actor, role, conversationId, studentId, expectedCoachingPeriodId].join(':'));
  const scope = useMemo(() => ({ authEpoch: binding.authEpoch, capabilityEpoch: binding.capabilityEpoch, shouldContinue: isLive }), [binding.authEpoch, binding.capabilityEpoch, isLive]);
  const sending = useRef(false); const picking = useRef(false);
  const [draft, setDraft] = useState(() => draftStore?.read().text ?? '');
  const [pending, setPending] = useState<SendChatBody | null>(() => draftStore?.read().pending ?? null);
  useEffect(() => { if (draftStore) { draftStore.write({ text: draft, pending }); } }, [draft, pending, draftStore]);
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [attachmentError, setAttachmentError] = useState('');
  const [info, setInfo] = useState(false);
  const [linkPage, setLinkPage] = useState<'menu' | ChatLinkedResource['type'] | null>(null);
  const [pendingLink, setPendingLink] = useState<SendChatLinkedResource | null>(null);
  const downloading = useRef(false);
  const [downloadBusy, setDownloadBusy] = useState<string | null>(null);
  const resolvedThreadRef = useRef(conversationId ?? '');
  useEffect(() => { if (conversationId) resolvedThreadRef.current = conversationId; }, [conversationId]);
  const detail = useQuery({ queryKey: key(actor, role, 'detail', conversationId),
    gcTime: 0,
    enabled: !!actor && !!conversationId, queryFn: () => chatApi.conversation(conversationId!), refetchInterval: 15000 });
  const detailReadable = chatReadIsUsable(detail);
  const messages = useInfiniteQuery({ queryKey: key(actor, role, 'messages', conversationId),
    gcTime: 0,
    enabled: !!actor && !!conversationId && detailReadable && !!detail.data,
    initialPageParam: { page: 0, cursor: null as string | null },
    queryFn: ({ pageParam }) => chatApi.messages(conversationId!, pageParam.page, pageParam.cursor),
    getNextPageParam: last => last.hasMore ? { page: last.page + 1, cursor: last.nextCursor ?? null } : undefined,
    refetchInterval: 15000 });
  const visibleMessages = useMemo(() => {
    const flat = messages.data?.pages.flatMap(page => page.items) ?? [];
    return [...new Map(flat.map(item => [item.id, item])).values()];
  }, [messages.data]);
  const chronologicalMessages = useMemo(() => [...visibleMessages].reverse(), [visibleMessages]);
  const orderedIds = useMemo(() => chronologicalMessages.map(message => message.id), [chronologicalMessages]);
  const { onLayout, onHistoryKeyDown, beginUserScroll, scrollRef, hasNewMessages, onScroll, onContentSizeChange, scrollToBottom, registerMessage, inspectMessage, retryOlder, historyScrollStyle, maintainVisibleContentPosition } = useChatScroll(orderedIds, {
    enabled: !!conversationId && detailReadable && chatReadIsUsable(messages), hasMore: !!messages.hasNextPage, isFetching: messages.isFetching,
    isError: messages.isFetchNextPageError, pageKey: JSON.stringify(messages.data?.pageParams?.at(-1) ?? null),
    fetchOlder: async () => {
      const count = messages.data?.pages.length ?? 0;
      const result = await messages.fetchNextPage({ cancelRefetch: false });
      return result.isFetchNextPageError || (result.data?.pages.length ?? 0) > count;
    },
  });
  const messagesReadable = chatReadIsUsable(messages);
  useChatDiagnosticTrace('COACHING', { rows: visibleMessages.length, pages: messages.data?.pages.length, fetching: detail.isFetching || messages.isFetching, pending: detail.isPending || messages.isPending, error: detail.isError || messages.isError, readable: detailReadable && messagesReadable });
  const targetStudent = conversationId ? detail.data?.studentId : studentId;
  const relations = useChatRelationships(actor, role);
  const peer = detail.data && detailReadable ? conversationRelationship(detail.data, relations.isError ? [] : relations.data ?? [], actor, role) : !conversationId && !relations.isError ? relations.data?.find(row => row.studentId === studentId && row.status === 'ACTIVE' && (role !== 'TRAINER' || row.trainerId === actor)) : undefined;
  const { user } = useAuth();
  const linkWindow = useMemo(() => {
    const from = new Date();
    from.setDate(from.getDate() - 7);
    const until = new Date();
    until.setDate(until.getDate() + 30);
    return { from: from.toISOString(), until: until.toISOString() };
  }, []);
  const period = expectedCoachingPeriodId ?? detail.data?.coachingPeriodId;
  const linkKey = (name: string) => [...key(actor, role, name, targetStudent), period, conversationId, scope.authEpoch, scope.capabilityEpoch];
  const plans = useQuery({ queryKey: linkKey('link-plans'),
    enabled: linkPage === 'WORKOUT_PLAN_VERSION' && !!targetStudent, queryFn: () => workoutPlanApi.list(0, 20, targetStudent) });
  const workouts = useQuery({ queryKey: linkKey('link-workouts'),
    enabled: linkPage === 'PLANNED_WORKOUT' && !!targetStudent, queryFn: () => role === 'TRAINER'
      ? workoutScheduleApi.listForTrainer(targetStudent!, linkWindow.from, linkWindow.until)
      : workoutScheduleApi.list(linkWindow.from, linkWindow.until) });
  const appointments = useQuery({ queryKey: linkKey('link-appointments'),
    enabled: linkPage === 'APPOINTMENT' && !!targetStudent, queryFn: () => appointmentApi.appointments(linkWindow.from, linkWindow.until) });
  type Intent<T> = { body: T; target: string; period?: string; scope: typeof scope; live: () => boolean };
  const makeIntent = <T,>(body: T): Intent<T> => ({ body, target: targetStudent!, period: expectedCoachingPeriodId ?? detail.data?.coachingPeriodId, scope, live: isLive });
  const sent = async (result: ChatMessage, intent: Intent<unknown>) => {
    if (!intent.live()) return;
    await cache.invalidateQueries({ queryKey: ['chat', actor, role] });
    if (!intent.live()) return;
    scrollToBottom(true);
    if (!conversationId) { if (onConversationCreated) onConversationCreated(result.conversationId); else router.replace(`/chat/${result.conversationId}` as never); }
  };
  const blocked = (error: unknown) => error instanceof ApiError && [403, 404, 409].includes(error.status);
  const sendLink = useMutation({ mutationFn: (intent: Intent<SendChatLinkedResource>) => chatApi.sendLinked(intent.target, intent.body, intent.scope),
    onSuccess: async (result, intent) => { if (!intent.live()) return; setPendingLink(null); setLinkPage(null); await sent(result, intent); },
    onError: (error, intent) => { if (!intent.live()) return; setLinkPage(null); if (blocked(error)) { setPendingLink(null); cache.removeQueries({ queryKey: ['chat', actor, role] }); } },
    onSettled: (_data, _error, intent) => { if (intent.live()) sending.current = false; },
  });
  const chooseLink = (link: ChatLinkedResource) => {
    if (!isLive() || sending.current || !targetStudent) return;
    sending.current = true;
    const body = { ...link, commandKey: createCommandKey(), ...(period ? { expectedCoachingPeriodId: period } : {}) };
    setPendingLink(body); sendLink.mutate(makeIntent(body));
  };
  const send = useMutation({ mutationFn: (intent: Intent<SendChatBody>) => chatApi.send(intent.target, intent.body, intent.scope),
    onSuccess: async (result, intent) => { if (!intent.live()) return; setPending(null); setDraft(''); if (draftStore) { draftStore.write({ text: '', pending: null }); } await sent(result, intent); },
    onError: (error, intent) => { if (!intent.live()) return; if (blocked(error)) { setPending(null); cache.removeQueries({ queryKey: ['chat', actor, role] }); } },
    onSettled: (_data, _error, intent) => { if (intent.live()) sending.current = false; },
  });
  const sendFile = useMutation({ mutationFn: (intent: Intent<PendingAttachment>) => chatApi.sendAttachment(intent.target, intent.body, intent.body.commandKey, intent.period, intent.scope),
    onSuccess: async (result, intent) => { discardPickedCopy(intent.body.uri); if (!intent.live()) return; setAttachment(null); setAttachmentError(''); await sent(result, intent); },
    onError: (error, intent) => { if (!intent.live()) return; if (blocked(error)) { discardPickedCopy(intent.body.uri); setAttachment(null); cache.removeQueries({ queryKey: ['chat', actor, role] }); } },
    onSettled: (_data, _error, intent) => { if (intent.live()) sending.current = false; },
  });
  const chooseAttachment = async () => {
    if (!isLive() || picking.current || sending.current) return;
    picking.current = true;
    let picked: Awaited<ReturnType<typeof DocumentPicker.getDocumentAsync>>;
    try { picked = await DocumentPicker.getDocumentAsync({ type: attachmentTypes, copyToCacheDirectory: true }); }
    catch { if (isLive()) setAttachmentError('Không thể mở bộ chọn tệp.'); return; }
    finally { if (isLive()) picking.current = false; }
    if (!isLive()) { if (!picked.canceled) picked.assets.forEach(file => discardPickedCopy(file.uri)); return; }
    if (picked.canceled) return;
    const file = picked.assets[0];
    const mimeType = file?.mimeType === 'image/jpg' ? 'image/jpeg' : file?.mimeType;
    if (!file || !mimeType || !attachmentTypes.includes(mimeType) || !file.size || file.size > 10 * 1024 * 1024) {
      if (file) discardPickedCopy(file.uri);
      setAttachmentError('Chỉ chọn JPEG, PNG hoặc PDF tối đa 10 MiB.');
      return;
    }
    if (attachment) discardPickedCopy(attachment.uri);
    setAttachmentError('');
    setAttachment({ uri: file.uri, name: file.name, mimeType, size: file.size, commandKey: createCommandKey() });
  };
  const openAttachment = async (message: ChatMessage) => {
    if (!isLive() || !message.attachmentId || downloading.current) return;
    downloading.current = true;
    setDownloadBusy(message.id); setAttachmentError('');
    const extension = message.attachmentContentType === 'application/pdf' ? '.pdf'
      : message.attachmentContentType === 'image/png' ? '.png' : '.jpg';
    let temporary: File | undefined;
    try {
      const bytes = await chatApi.attachmentContent(message.attachmentId);
      if (!isLive()) return;
      if (Platform.OS === 'web') {
        const type = extension === '.pdf' ? 'application/pdf' : extension === '.png' ? 'image/png' : 'image/jpeg';
        const blob = new Blob([Uint8Array.from(bytes).buffer], { type });
        const url = URL.createObjectURL(blob);
        try {
          const link = document.createElement('a');
          link.href = url;
          link.download = `chat-${message.attachmentId}${extension}`;
          document.body.appendChild(link);
          try { link.click(); } finally { link.remove(); }
        } finally {
          // Allow the browser to consume the download before releasing its bytes.
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
        return;
      }
      temporary = new File(Paths.cache, `chat-${message.attachmentId}${extension}`);
      temporary.create({ overwrite: true });
      await temporary.write(bytes);
      if (await Sharing.isAvailableAsync() && isLive()) await Sharing.shareAsync(temporary.uri, { mimeType: message.attachmentContentType ?? undefined });
      else if (isLive()) setAttachmentError('Thiết bị chưa hỗ trợ mở tệp.');
    } catch (error) {
      if (!isLive()) return;
      if (error instanceof ApiError && [403, 404].includes(error.status)) cache.removeQueries({ queryKey: ['chat', actor, role] });
      setAttachmentError(errorText(error));
    } finally {
      try { temporary?.delete(); } catch { /* Ephemeral cache cleanup. */ }
      downloading.current = false;
      if (isLive()) setDownloadBusy(null);
    }
  };
  const receipt = useCoachingReceipts(actor, visibleMessages, scope,
    !!conversationId && detail.isSuccess && messages.isSuccess);
  const deniedRead = [detail.error, messages.error].find(error =>
    error instanceof ApiError && [403, 404].includes(error.status));
  const concealed = !!deniedRead;
  useEffect(() => {
    if (!concealed) return;
    draftStore?.write({ text: '', pending: null });
    if (attachment) discardPickedCopy(attachment.uri);
    onDenied(true);
  }, [concealed, draftStore, attachment, onDenied]);
  const submit = (text = draft.trim()) => {
    if (!isLive() || sending.current || !targetStudent) return;
    const body = pending ?? { body: text, commandKey: createCommandKey(), ...(period ? { expectedCoachingPeriodId: period } : {}) };
    if (!body.body || body.body.length > 4000) return;
    sending.current = true; setPending(body); if (draftStore) { draftStore.write({ text: draft, pending: body }); } send.mutate(makeIntent(body));
  };
  const contentTarget = {channel:'COACHING' as const,thread:conversationId||'',live:isLive};
  const refreshContent = useCallback(() => {
    void cache.invalidateQueries({queryKey:['chat',actor,role]});
    if (isLive()) scrollToBottom(true);
  }, [cache, actor, role, isLive, scrollToBottom]);
  const ensureCoachingThread = useCallback(async () => {
    if (resolvedThreadRef.current) return resolvedThreadRef.current;
    if (!targetStudent || !period) {
      throw new Error('Chưa xác định được kỳ huấn luyện hiện hành.');
    }
    const opened = await chatApi.openCurrent(targetStudent, period, scope);
    resolvedThreadRef.current = opened.id;
    return opened.id;
  }, [targetStudent, period, scope]);
  const entry = <ChatTextEntry inputTestID="chat-draft" value={draft} onChange={setDraft} locked={!!pending} busy={send.isPending}
    retry={!!pending && send.isError} onEmoji={() => undefined} onSend={() => submit(draft.trim() || '👍')} />;
  const canSendNow = conversationId ? !!detail.data?.sendAllowed : !!targetStudent;
  const source = linkPage === 'APPOINTMENT' ? appointments : linkPage === 'PLANNED_WORKOUT' ? workouts : plans;
  const choices: { icon: 'summary' | 'workout' | 'calendar'; label: string; link: ChatLinkedResource }[] =
    linkPage === 'WORKOUT_PLAN_VERSION' ? (plans.data?.items ?? [])
      .filter(plan => plan.currentVersionId && plan.currentVersionLockedAt && plan.studentId === targetStudent && (!plan.coachingPeriodId || plan.coachingPeriodId === period))
      .map(plan => ({ icon: 'summary', label: plan.name, link: { type: linkPage, resourceId: plan.currentVersionId!, parentId: plan.id } }))
    : linkPage === 'PLANNED_WORKOUT' ? (workouts.data?.items ?? []).filter(item => item.studentId === targetStudent)
      .map(item => ({ icon: 'workout', label: `Gửi lịch tập: ${formatRecordedScheduleTime(item.plannedStartAt, item.timezone) ?? UNKNOWN_TIME_LABEL}`,
        link: { type: linkPage, resourceId: item.occurrenceId, parentId: null } }))
    : linkPage === 'APPOINTMENT' ? (appointments.data?.items ?? [])
      .filter(item => item.studentId === targetStudent && item.coachingPeriodId === period)
      .map(item => ({ icon: 'calendar', label: `Gửi lịch hẹn: ${formatRecordedScheduleTime(item.startAt, item.timezone) ?? UNKNOWN_TIME_LABEL}`,
        link: { type: linkPage, resourceId: item.appointmentId, parentId: null } })) : [];
  const linksTray = linkPage && !concealed && canSendNow ? (
    <GymStarSheet title="Gửi liên kết" onClose={() => setLinkPage(null)}>
      {pendingLink && sendLink.isError ? <CoachingState title="Chưa gửi được liên kết" message="Thử lại để gửi cùng liên kết."
        onRetry={() => {
          if (!isLive() || sending.current) return;
          sending.current = true;
          sendLink.mutate(makeIntent(pendingLink));
        }} /> : linkPage === 'menu' ? <>
        <ActionRow icon="summary" label="Kế hoạch huấn luyện" onPress={() => setLinkPage('WORKOUT_PLAN_VERSION')} />
        <ActionRow divider icon="workout" label="Buổi tập" onPress={() => setLinkPage('PLANNED_WORKOUT')} />
        <ActionRow divider icon="calendar" label="Lịch hẹn" onPress={() => setLinkPage('APPOINTMENT')} />
      </> : <>
        <ActionRow icon="back" label="Chọn loại khác" onPress={() => setLinkPage('menu')} />
        {source.isPending ? <Text style={{ color: theme.textSecondary }}>Đang tải…</Text>
          : source.isError ? source.error instanceof ApiError && source.error.status === 403
            ? <Text accessibilityRole="alert" style={{ color: theme.textSecondary }}>Bạn chưa có quyền xem nội dung này.</Text>
            : <CoachingState title="Không thể tải nội dung" message="Kiểm tra kết nối và thử lại." onRetry={() => void source.refetch()} />
          : !choices.length ? <Text style={{ color: theme.textSecondary }}>{linkPage === 'APPOINTMENT' ? 'Chưa có lịch hẹn để chia sẻ.' : linkPage === 'PLANNED_WORKOUT' ? 'Chưa có buổi tập để chia sẻ.' : 'Chưa có kế hoạch huấn luyện để chia sẻ.'}</Text>
          : choices.map(({ icon, label, link }) => <ActionRow key={link.resourceId} divider icon={icon} label={label}
            disabled={sendLink.isPending} onPress={() => chooseLink(link)} />)}
      </>}
    </GymStarSheet>
  ) : null;
  const richComposer = canSendNow
    ? <ChatContentComposer
        disabled={!!pending || send.isPending}
        target={contentTarget}
        recipient={detail.data?.counterpartyName || coachName || 'Hội thoại huấn luyện'}
        refresh={refreshContent}
        onInsertEmoji={(value) => setDraft(old => old + value)}
        ensureThread={conversationId ? undefined : ensureCoachingThread}
        onThreadResolved={(resolvedId) => {
          if (!conversationId && resolvedId) {
            if (onConversationCreated) onConversationCreated(resolvedId);
            else router.replace(`/chat/${resolvedId}` as never);
          }
        }}
        onPickDocument={() => { void chooseAttachment(); }}
        onOpenResources={() => setLinkPage('menu')}
        entry={entry}
      />
    : null;
  const card = (message: ChatMessage) => message.contentKind ? <ChatContentCard target={contentTarget} id={message.id} kind={message.contentKind} mine={message.senderId===actor} senderName={detail.data?.counterpartyName||coachName||'Đối phương'} revoked={message.revoked} onChange={refreshContent}/> : null;
  const photoCaption = (message: ChatMessage) =>
    message.contentKind === 'PHOTO' && !message.revoked && message.body && message.body.trim() !== '' && message.body.trim() !== 'Ảnh' ? (
      <View style={{ marginTop: 4, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: message.senderId === actor ? theme.primary : theme.brandSoft }}>
        <Text style={{ ...typography.bodySmall, color: message.senderId === actor ? '#FFFFFF' : '#211B2C' }}>{message.body}</Text>
      </View>
    ) : null;
  return <SafeAreaView edges={coachName ? [] : ['top', 'bottom']} style={[styles.screen, { backgroundColor: theme.canvas }]}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={threadUi.threadScreen}>
    <ConversationHeader title={detailReadable ? peer?.counterparty.displayName || detail.data?.counterpartyName || coachName || 'Hội thoại' : 'Hội thoại'}
      subtitle={detailReadable ? `Huấn luyện${detail.data && !detail.data.sendAllowed ? ' · Chỉ đọc' : ''}` : ''}
      canCoach={detailReadable && (detail.data?.counterpartyCanCoach === true || !conversationId && peer?.counterparty.canCoach === true)}
      online={detailReadable && !!detail.data && online.includes(detail.data.studentId === actor ? detail.data.trainerId : detail.data.studentId)}
      back={onBack || (() => router.canGoBack() ? router.back() : router.replace('/messages' as never))}
      backLabel={backLabel} details={() => setInfo(true)} detailsDisabled={!conversationId || !detailReadable} />
    <View style={threadUi.messagesWrap}>
    <ScrollView ref={scrollRef} onLayout={onLayout} onScrollBeginDrag={beginUserScroll} {...(Platform.OS === 'web' ? { tabIndex: 0, onKeyDown: onHistoryKeyDown, onWheel: beginUserScroll, onTouchStart: beginUserScroll, onPointerDown: beginUserScroll } : {})} maintainVisibleContentPosition={maintainVisibleContentPosition} testID={coachName ? "coach-chat-messages" : "chat-conversation"} onScroll={onScroll} scrollEventThrottle={16} onContentSizeChange={onContentSizeChange} style={[{ flex: 1 }, historyScrollStyle]} contentContainerStyle={threadUi.messages} keyboardShouldPersistTaps="handled">
      <OlderMessagesStatus loading={messages.isFetchingNextPage} error={messages.isFetchNextPageError || detail.isError && detailReadable || messages.isError && messagesReadable}
        errorLabel={messages.isFetchNextPageError ? 'Chưa tải được tin nhắn trước' : 'Chưa cập nhật được hội thoại'}
        retryLabel={messages.isFetchNextPageError ? 'Thử tải lại tin nhắn trước' : 'Thử cập nhật hội thoại'}
        retry={messages.isFetchNextPageError ? retryOlder : () => { void detail.refetch({ cancelRefetch: false }); void messages.refetch({ cancelRefetch: false }); }} disabled={detail.isFetching || messages.isFetching} />
    {conversationId && !detail.isError && (detail.isPending || messages.isPending) ? <ConversationStatus busy title="Đang tải hội thoại" /> : null}
    {detail.isError && !detailReadable ? <ConversationStatus title="Không thể mở hội thoại" message={errorText(detail.error)} onRetry={() => detail.refetch()} /> : null}
    {messages.isError && !messagesReadable && !messages.isFetchNextPageError ? <ConversationStatus title="Không thể tải tin nhắn" message={errorText(messages.error)} onRetry={() => messages.refetch()} /> : null}
    {!conversationId ? <Text style={threadUi.emptyText}>Bắt đầu cuộc trò chuyện.</Text> : null}
    {conversationId && detail.data && !detail.data.sendAllowed ? <ConversationStatus title="Hội thoại chỉ đọc" message="Kỳ huấn luyện này không còn cho phép gửi tin. Lịch sử của bạn vẫn được giữ nguyên." /> : null}
    {!concealed && detailReadable && messagesReadable && chronologicalMessages.map((message, index) => <MessageBubble key={message.id} id={message.id} messageRef={registerMessage} mine={message.senderId === actor} sentAt={message.sentAt} previousSentAt={chronologicalMessages[index - 1]?.sentAt} onInspect={inspectMessage} interactive={Boolean(message.contentKind || message.attachmentId || message.linkedResourceType)} style={[threadUi.bubble, message.senderId === actor && threadUi.mine, !!(message.attachmentId || message.linkedResourceType) && threadUi.resourceBubble, message.contentKind && threadUi.contentBubble]} details={<>
      <Text style={threadUi.messageTime}>{message.senderId === actor ? 'Bạn' : 'Đối phương'} · {messageStatus[message.status]}</Text>
      {receipt.canRead(message) ? <CoachingButton label="Đánh dấu đã đọc" secondary disabled={receipt.readPending || messages.isError || detail.isError} onPress={() => void receipt.read(message)} /> : null}
    </>}>
      {!message.contentKind && !!message.body?.trim() ? <Text style={[threadUi.messageBody,
        message.senderId === actor && !message.attachmentId && !message.linkedResourceType && { color: theme.textOnPrimary },
      ]}>{message.body}</Text> : null}
      {card(message)}
      {photoCaption(message)}
      {message.attachmentId && !message.contentKind ? <CoachingButton label={`Mở tệp ${message.attachmentName ?? 'đính kèm'}`}
        secondary busy={downloadBusy === message.id} disabled={!!downloadBusy}
        onPress={() => { void openAttachment(message); }} /> : null}
      {message.linkedResourceType ? message.linkedResourceAvailable
        ? <CoachingButton label="Mở tài nguyên được chia sẻ" secondary
          onPress={() => router.push(`/chat/linked/${message.id}` as never)} />
        : <Text style={[styles.body, { color: theme.textSecondary }]}>Tài nguyên không còn khả dụng.</Text> : null}
    </MessageBubble>)}
    {send.isError ? <ConversationStatus title="Chưa gửi được" message={errorText(send.error)} /> : null}
    {attachmentError ? <ConversationStatus title="Tệp đính kèm" message={attachmentError} /> : null}
    {sendFile.isError ? <ConversationStatus title="Chưa gửi được tệp" message={errorText(sendFile.error)} /> : null}
    {sendLink.isError ? <ConversationStatus title="Chưa gửi được liên kết" message={errorText(sendLink.error)}
      onRetry={pendingLink ? () => { if (isLive() && !sending.current) { sending.current = true; sendLink.mutate(makeIntent(pendingLink)); } } : undefined} /> : null}
    </ScrollView>
    {hasNewMessages ? (
      <Pressable
        testID="chat-scroll-to-bottom"
        accessibilityRole="button"
        accessibilityLabel="Cuộn xuống tin nhắn mới nhất"
        onPress={() => scrollToBottom(true)}
        style={threadUi.scrollBottomBtn}
      >
        <AppIcon name="down" color="#FFFFFF" size={20} />
      </Pressable>
    ) : null}
    </View>{!concealed && detailReadable && (!conversationId || detail.data?.sendAllowed) ? <View style={{ backgroundColor: colors.neutral[0] }}>
      {pending && send.isError ? <View style={{ paddingHorizontal: 8, paddingTop: 6 }}><CoachingButton label="Sửa tin nhắn" secondary onPress={() => setPending(null)} /></View> : null}
      {attachment ? <View style={{ paddingHorizontal: 10, paddingVertical: 8, gap: 6, borderTopWidth: 1, borderColor: colors.neutral[200] }}>
        <Text style={[styles.body, { color: theme.textPrimary }]} numberOfLines={2} ellipsizeMode="middle">{attachment.name} · {Math.ceil(attachment.size / 1024)} KiB</Text>
        <CoachingButton label={sendFile.isError ? 'Thử gửi lại tệp' : 'Gửi tệp đính kèm'}
          busy={sendFile.isPending} disabled={sendFile.isPending}
          onPress={() => { if (isLive() && !sending.current) { sending.current = true; sendFile.mutate(makeIntent(attachment)); } }} />
        <CoachingButton label="Bỏ tệp đã chọn" secondary onPress={() => { discardPickedCopy(attachment.uri); setAttachment(null); setAttachmentError(''); }} />
      </View> : null}
      {richComposer}
    </View> : null}
  {linksTray}
  {!concealed && info && conversationId && detail.data && detailReadable ? <ConversationDetails canCoach={detail.data.counterpartyCanCoach === true} target={contentTarget} actor={actor} role={role} title={peer?.counterparty.displayName || detail.data.counterpartyName || coachName || 'Hội thoại huấn luyện'} relationship="Huấn luyện" footer={role === 'TRAINER' && user?.capabilities?.canCoach && peer?.status === 'ACTIVE' && detail.data?.sendAllowed ? <AppButton label="Thiết kế đề xuất cho học viên" variant="secondary" onPress={() => { setInfo(false); router.push(`/personalize?relationshipId=${encodeURIComponent(peer.id)}` as never); }} /> : null} members={[{id:actor,displayName:user?.displayName || 'Bạn'}, ...(peer ? [{id:peer.counterparty.userId,displayName:peer.counterparty.displayName}] : [])]} profile={peer ? () => { setInfo(false); router.push(`/coaching/${peer.id}` as never); } : undefined} onClose={() => setInfo(false)} /> : null}</KeyboardAvoidingView></SafeAreaView>;
}

export function ChatLinkedResourceScreen({ messageId }: { messageId: string }) {
  const { actor, role } = useActor();
  const cache = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const router = useRouter();
  const link = useQuery({ queryKey: key(actor, role, 'linked-resource', messageId), gcTime: 0,
    enabled: !!actor && !!messageId, queryFn: () => chatApi.openLinked(messageId), refetchOnMount: 'always' });
  const source = useQuery({ queryKey: key(actor, role, 'linked-source', messageId), gcTime: 0,
    enabled: !!link.data && !link.isError,
    queryFn: async () => {
      const item = link.data!;
      if (item.type === 'WORKOUT_PLAN_VERSION') {
        if (!item.parentId) throw new Error('Thiếu mã kế hoạch');
        const plan = await workoutPlanApi.detail(item.parentId);
        const version = await workoutPlanApi.version(item.parentId, item.resourceId);
        return { title: plan.plan.name, summary: `Phiên bản ${version.version.versionNumber} · ${version.sessions.length} buổi tập` };
      }
      if (item.type === 'PLANNED_WORKOUT') {
        const workout = await workoutScheduleApi.detail(item.resourceId);
        return { title: 'Lịch tập', summary: formatRecordedScheduleTime(workout.plannedStartAt, workout.timezone) ?? UNKNOWN_TIME_LABEL };
      }
      const appointment = await appointmentApi.detail(item.resourceId);
      return { title: 'Lịch hẹn huấn luyện', summary: formatRecordedScheduleTime(appointment.startAt, appointment.timezone) ?? UNKNOWN_TIME_LABEL };
    },
  });
  const denied = [link.error, source.error].some(error => error instanceof ApiError && [403, 404].includes(error.status));
  useEffect(() => { if (denied) cache.removeQueries({ queryKey: ['chat', actor, role] }); }, [denied, cache, actor, role]);
  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}>
    <ScrollView testID="chat-linked-resource" contentContainerStyle={styles.content}>
      <Text style={[styles.title, { color: theme.textPrimary }]}>Tài nguyên được chia sẻ</Text>
      <CoachingButton label="Quay lại" secondary onPress={() => screenBack(router, '/messages')} />
      {link.isPending || source.isPending && !link.isError ? <CoachingState busy title="Đang kiểm tra quyền" message="Vui lòng chờ." /> : null}
      {denied ? <CoachingState title="Không còn quyền xem" message="Tài nguyên không còn khả dụng trong kỳ huấn luyện hiện hành." /> : null}
      {!denied && (link.isError || source.isError) ? <CoachingState title="Không thể mở tài nguyên" message="Kiểm tra kết nối và thử lại."
        onRetry={() => { void link.refetch(); void source.refetch(); }} /> : null}
      {!denied && !link.isError && !source.isError && source.data ? <CoachingCard>
        <Text style={[styles.h2, { color: theme.textPrimary }]}>{source.data.title}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>{source.data.summary}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>Dữ liệu hiện hành; quyền được kiểm tra mỗi lần mở.</Text>
      </CoachingCard> : null}
    </ScrollView>
  </SafeAreaView>;
}

export function NotificationsScreen() {
  const { actor, role } = useActor();
  useChatUpdates(actor, role);
  const router = useRouter();
  const cache = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const [delivery, setDelivery] = useState<{ actor: string; role: string; id: string; items: PushDeliveryState[] } | null>(null);
  const [deliveryFailure, setDeliveryFailure] = useState<{ actor: string; role: string; message: string } | null>(null);
  const query = useInfiniteQuery({ queryKey: key(actor, role, 'notifications'), enabled: !!actor,
    gcTime: 0,
    initialPageParam: 0, queryFn: ({ pageParam }) => chatApi.notifications(pageParam),
    getNextPageParam: last => last.hasMore ? last.page + 1 : undefined, refetchInterval: 15000 });
  const read = useMutation({ mutationFn: chatApi.readNotification,
    onSuccess: () => cache.invalidateQueries({ queryKey: key(actor, role, 'notifications') }),
    onError: error => {
      if (error instanceof ApiError && [403, 404].includes(error.status)) cache.removeQueries({ queryKey: ['chat', actor, role] });
    },
  });
  const rows = query.data?.pages.flatMap(page => page.items) ?? [];
  const concealed = query.isError && query.error instanceof ApiError && [403, 404].includes(query.error.status);
  const visibleDelivery = !concealed && delivery?.actor === actor && delivery.role === role ? delivery : null;
  const deliveryError = !concealed && deliveryFailure?.actor === actor && deliveryFailure.role === role ? deliveryFailure.message : '';
  useEffect(() => { if (concealed) {
    cache.removeQueries({ queryKey: ['chat', actor, role] });
    cache.removeQueries({ queryKey: ['push-preferences', actor, role] });
  } }, [concealed, actor, role, cache]);
  const showDelivery = async (id: string) => {
    setDeliveryFailure(null);
    try { setDelivery({ actor, role, id, items: await pushApi.deliveries(id) }); }
    catch (error) {
      setDelivery(null);
      if (error instanceof ApiError && [403, 404].includes(error.status)) {
        cache.removeQueries({ queryKey: ['chat', actor, role] });
        cache.removeQueries({ queryKey: ['push-preferences', actor, role] });
      }
      setDeliveryFailure({ actor, role, message: errorText(error) });
    }
  };
  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="chat-notifications" style={styles.screen} contentContainerStyle={[styles.content, { width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }]}>
    <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}><AppButton label="Quay lại" icon="back" variant="ghost" onPress={() => screenBack(router, '/messages')} /><AppIcon name="bell" color={theme.primary} /><Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary, flex: 1 }]}>Thông báo trong ứng dụng</Text></View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
<NavigationAction onPress={() => router.push('/chat' as never)} title="Mở tin nhắn" accessibilityLabel="Mở tin nhắn" icon="chat" tile />
    <NavigationAction onPress={() => router.push('/notifications/push' as never)} title="Tùy chọn thông báo đẩy" accessibilityLabel="Tùy chọn thông báo đẩy" icon="bell" tile />
</View>
    {query.isPending ? <AppCard state="loading" title="Đang tải thông báo" message="Vui lòng chờ." /> : null}
    {query.isError ? <AppCard state="error" title="Không thể tải thông báo" message={errorText(query.error)} onRetry={() => query.refetch()} /> : null}
    {deliveryError ? <AppCard state="error" title="Không thể xem trạng thái thông báo đẩy" message={deliveryError} /> : null}
    {!query.isPending && !query.isError && rows.length === 0 ? <AppCard state="empty" title="Chưa có thông báo" message="Tin nhắn và cập nhật lịch hẹn sẽ xuất hiện ở đây." /> : null}
    {!query.isError && rows.map(item => <AppCard key={item.id} title={item.title} icon="bell">
      <Text style={[styles.body, { color: theme.textSecondary }]}>{item.body}</Text>
      <Text style={[styles.label, { color: theme.textSecondary }]}>{formatInstantVietnam(item.createdAt) ?? UNKNOWN_TIME_LABEL}</Text>
      <AppButton icon="info" label="Xem trạng thái thông báo đẩy" variant="ghost" onPress={() => { void showDelivery(item.id); }} />
      {visibleDelivery?.id === item.id ? <Text style={[styles.body, { color: theme.textSecondary }]}>
        {visibleDelivery.items.length ? visibleDelivery.items.map(state => ({
          QUEUED: 'Đang chờ', TICKET_ACCEPTED: 'Expo đã nhận', PROVIDER_ACCEPTED: 'Nhà cung cấp đã nhận',
          DEVICE_ACKNOWLEDGED: 'Ứng dụng trên thiết bị đã xác nhận', FAILED: 'Gửi thất bại', SKIPPED: 'Không gửi do quyền/tùy chọn',
        }[state.status])).join(', ') : 'Không có thiết bị được bật thông báo đẩy khi sự kiện xảy ra.'}
      </Text> : null}
      {item.relatedEntityType === 'APPOINTMENT_REQUEST' && item.relatedEntityId
        ? <AppButton label="Xem yêu cầu lịch hẹn" variant="secondary" onPress={() => router.push(`/appointments/requests/${item.relatedEntityId}` as never)} /> : null}
      {item.relatedEntityType === 'APPOINTMENT' && item.relatedEntityId
        ? <AppButton label="Xem lịch hẹn" variant="secondary" onPress={() => router.push(`/appointments/${item.relatedEntityId}` as never)} /> : null}
      {role === 'TRAINER' && item.relatedEntityType === 'PLANNED_WORKOUT' && item.relatedEntityId
        ? <AppButton label="Mở không gian Học viên để xem buổi tập đã hủy" variant="secondary" onPress={() => router.push('/coaching' as never)} /> : null}
      {role === 'STUDENT' && item.relatedEntityType === 'PLANNED_WORKOUT' && item.relatedEntityId
        ? <AppButton label="Xem buổi tập đã lên lịch" variant="secondary" onPress={() => router.push(`/workouts/schedule/${item.relatedEntityId}` as never)} /> : null}
      {role === 'STUDENT' && item.relatedEntityType === 'WORKOUT_SCHEDULE_PROPOSAL' && item.relatedEntityId
        ? <AppButton label="Xem đề xuất lịch tập" variant="secondary" onPress={() => router.push(`/workout-schedule-proposals/${item.relatedEntityId}` as never)} /> : null}
      {role === 'STUDENT' && item.relatedEntityType === 'WORKOUT_CHANGE_PROPOSAL' && item.relatedEntityId
        ? <AppButton label="Xem đề xuất đổi lịch tập" variant="secondary" onPress={() => router.push(`/workout-change-proposals/${item.relatedEntityId}` as never)} /> : null}
      {role === 'STUDENT' && item.relatedEntityType === 'NUTRITION_STRATEGY_PROPOSAL'
        ? <AppButton label="Xem đề xuất dinh dưỡng" variant="secondary" onPress={() => router.push('/nutrition/strategy' as never)} /> : null}
      {role === 'STUDENT' && item.relatedEntityType === 'FITNESS_GOAL_PROPOSAL' && item.relatedEntityId
        ? <AppButton label="Xem đề xuất mục tiêu" variant="secondary" onPress={() => router.push(`/goal-proposals/${item.relatedEntityId}` as never)} /> : null}
      {item.relatedEntityType === 'COACHING_REQUEST' && item.relatedEntityId
        ? <AppButton label="Xem yêu cầu huấn luyện" variant="secondary" onPress={() => router.push(`/coaching/${item.relatedEntityId}` as never)} /> : null}
      {item.relatedEntityType === 'COACHING_RESUME_REQUEST'
        ? <AppButton label="Xem quan hệ huấn luyện" variant="secondary" onPress={() => router.push('/coaching' as never)} /> : null}
      {['WORKOUT_ATTENTION_SIGNAL', 'REVIEW_ATTENTION_SIGNAL', 'COACHING_REVIEW_TASK']
        .includes(item.relatedEntityType ?? '')
        ? <AppButton label={role === 'STUDENT' ? 'Xem tín hiệu và đánh giá' : 'Mở học viên để xem tín hiệu và đánh giá'}
          variant="secondary" onPress={() => router.push(role === 'STUDENT' ? '/attention' as never : '/coaching' as never)} /> : null}
      {!item.readAt ? <AppButton icon="check" label="Đánh dấu thông báo đã đọc" variant="ghost" onPress={() => read.mutate(item.id)} /> : null}
    </AppCard>)}
    {query.hasNextPage && !query.isError ? <AppButton label="Tải thêm" variant="secondary" onPress={() => query.fetchNextPage()} /> : null}
  </ScrollView></SafeAreaView>;
}

const messenger = StyleSheet.create({
  search: { ...typography.body, minHeight: 48, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14 },
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.neutral[200] },
  name: { ...typography.label, color: colors.neutral[900] },
  meta: { ...typography.caption, color: colors.neutral[500], marginTop: 4 },
  arrow: { fontSize: 24, color: colors.brand[300] },
});
