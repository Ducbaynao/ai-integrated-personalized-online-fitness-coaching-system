import { OlderMessagesStatus } from './OlderMessagesStatus';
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
import { conversationRelationship, participantInitials, participantSearch, useChatRelationships } from './chatParticipants';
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
    {!concealed && !query.isError && visibleRows.map((row: ChatConversation) => { const relation = conversationRelationship(row, relationships.isError ? [] : relationships.data ?? [], actor, role); const name = relation?.counterparty.displayName || 'Hội thoại huấn luyện'; return <Pressable key={row.id} testID={`chat-conversation-${row.id}`} accessibilityRole="button" accessibilityLabel={conversationOpenLabel(row.updatedAt)} onPress={() => router.push(`/chat/${row.id}` as never)} style={messenger.row}><View style={messenger.avatar}><Text style={messenger.initials}>{participantInitials(relation?.counterparty.displayName ?? '')}</Text></View><View style={{ flex: 1, minWidth: 0 }}><Text style={messenger.name}>{name}</Text><Text style={messenger.meta}>{row.sendAllowed ? 'Hội thoại huấn luyện' : 'Lịch sử · Chỉ đọc'}</Text><Text style={messenger.meta}>Cập nhật {formatInstantVietnam(row.updatedAt) ?? UNKNOWN_TIME_LABEL}</Text></View><Text style={messenger.arrow}>›</Text></Pressable>; })}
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
type ConversationProps = { conversationId?: string; studentId?: string; expectedCoachingPeriodId?: string; coachName?: string; draftStore?: ChatDraftStore; onConversationCreated?: (id: string) => void };
export function ConversationScreen(props: ConversationProps) {
  const { actor, role } = useActor(); const binding = getAuthSessionBinding();
  return <ConversationContent key={[actor, role, binding.authEpoch, binding.capabilityEpoch, props.conversationId, props.studentId, props.expectedCoachingPeriodId].join(':')} {...props} />;
}
function ConversationContent({ conversationId, studentId, expectedCoachingPeriodId, coachName, draftStore, onConversationCreated }: ConversationProps) {
  const { actor, role } = useActor();
  useChatUpdates(actor, role, conversationId);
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
  const [showLinks, setShowLinks] = useState(false);
  const [pendingLink, setPendingLink] = useState<SendChatLinkedResource | null>(null);
  const downloading = useRef(false);
  const [downloadBusy, setDownloadBusy] = useState<string | null>(null);
  const deliveredOnDevice = useRef(new Set<string>());
  const resolvedThreadRef = useRef(conversationId ?? '');
  useEffect(() => { if (conversationId) resolvedThreadRef.current = conversationId; }, [conversationId]);
  const detail = useQuery({ queryKey: key(actor, role, 'detail', conversationId),
    gcTime: 0,
    enabled: !!actor && !!conversationId, queryFn: () => chatApi.conversation(conversationId!), refetchInterval: 15000 });
  const detailReadable = chatReadIsUsable(detail);
  const messages = useInfiniteQuery({ queryKey: key(actor, role, 'messages', conversationId),
    gcTime: 0,
    enabled: !!actor && !!conversationId && detailReadable,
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
  const { scrollRef, hasNewMessages, onScroll, onContentSizeChange, scrollToBottom, registerMessage, inspectMessage, retryOlder, historyScrollStyle, maintainVisibleContentPosition } = useChatScroll(orderedIds, {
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
  const plans = useQuery({ queryKey: key(actor, role, 'link-plans', targetStudent),
    enabled: showLinks && !!targetStudent, queryFn: () => workoutPlanApi.list(0, 20, targetStudent) });
  const workouts = useQuery({ queryKey: key(actor, role, 'link-workouts', targetStudent),
    enabled: showLinks && !!targetStudent, queryFn: () => role === 'TRAINER'
      ? workoutScheduleApi.listForTrainer(targetStudent!, linkWindow.from, linkWindow.until)
      : workoutScheduleApi.list(linkWindow.from, linkWindow.until) });
  const appointments = useQuery({ queryKey: key(actor, role, 'link-appointments', targetStudent),
    enabled: showLinks && !!targetStudent, queryFn: () => appointmentApi.appointments(linkWindow.from, linkWindow.until) });
  type Intent<T> = { body: T; target: string; period?: string; scope: typeof scope; live: () => boolean };
  const makeIntent = <T,>(body: T): Intent<T> => ({ body, target: targetStudent!, period: expectedCoachingPeriodId ?? detail.data?.coachingPeriodId, scope, live: isLive });
  const sent = async (result: ChatMessage, intent: Intent<unknown>) => {
    if (!intent.live()) return;
    await cache.invalidateQueries({ queryKey: ['chat', actor, role] });
    if (!intent.live()) return;
    scrollToBottom(true);
    if (!conversationId) { if (onConversationCreated) onConversationCreated(result.conversationId); else router.replace(`/chat/${result.conversationId}` as never); }
  };
  const period = expectedCoachingPeriodId ?? detail.data?.coachingPeriodId;
  const blocked = (error: unknown) => error instanceof ApiError && [403, 404, 409].includes(error.status);
  const sendLink = useMutation({ mutationFn: (intent: Intent<SendChatLinkedResource>) => chatApi.sendLinked(intent.target, intent.body, intent.scope),
    onSuccess: async (result, intent) => { if (!intent.live()) return; setPendingLink(null); setShowLinks(false); await sent(result, intent); },
    onError: (error, intent) => { if (!intent.live()) return; if (blocked(error)) { setPendingLink(null); setShowLinks(false); cache.removeQueries({ queryKey: ['chat', actor, role] }); } },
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
  const receipt = useMutation({ mutationFn: ({ id, kind, scope: receiptScope }: { id: string; kind: 'DELIVERED' | 'READ'; scope: typeof scope }) => chatApi.receipt(id, kind, receiptScope),
    onSuccess: (_result, intent) => { if (intent.scope.shouldContinue()) return cache.invalidateQueries({ queryKey: key(actor, role, 'messages', conversationId) }); },
  });
  // Receipt is explicit: opening the screen does not mark messages READ.
  useEffect(() => {
    if (!actor || detail.isError || messages.isError) return;
    for (const message of visibleMessages) {
      if (message.senderId === actor || message.deliveredAt || deliveredOnDevice.current.has(message.id)) continue;
      deliveredOnDevice.current.add(message.id);
      void chatApi.receipt(message.id, 'DELIVERED', scope).then(() => {
        if (!isLive()) return;
        void cache.invalidateQueries({ queryKey: key(actor, role, 'messages', conversationId) });
      }).catch(error => {
        if (!isLive()) return;
        deliveredOnDevice.current.delete(message.id);
        if (error instanceof ApiError && [403, 404].includes(error.status))
          cache.removeQueries({ queryKey: ['chat', actor, role] });
      });
    }
  }, [actor, role, conversationId, visibleMessages, detail.isError, messages.isError, cache, scope, isLive]);
  const concealed = detail.isError && detail.error instanceof ApiError && [403, 404].includes(detail.error.status);
  useEffect(() => { if (concealed) cache.removeQueries({ queryKey: ['chat', actor, role] }); }, [concealed, actor, role, cache]);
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
  const linksTray = showLinks ? (
    <ScrollView style={messenger.tools} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
      <Text style={[styles.label, { color: theme.textPrimary }]}>Chỉ chọn tài nguyên hai bên được xem trong kỳ huấn luyện hiện hành.</Text>
      {plans.isPending || workouts.isPending || appointments.isPending
        ? <CoachingState busy title="Đang tải tài nguyên" message="Vui lòng chờ." /> : null}
      {plans.isError || workouts.isError || appointments.isError
        ? <CoachingState title="Không thể tải tài nguyên" message="Kiểm tra quyền và thử lại."
          onRetry={() => { void plans.refetch(); void workouts.refetch(); void appointments.refetch(); }} /> : null}
      {!plans.isError && plans.data?.items.filter(plan => plan.currentVersionId && plan.currentVersionLockedAt).map(plan =>
        <CoachingButton key={plan.id} label={`Gửi phiên bản kế hoạch: ${plan.name}`} secondary
          disabled={sendLink.isPending} onPress={() => chooseLink({ type: 'WORKOUT_PLAN_VERSION',
            resourceId: plan.currentVersionId!, parentId: plan.id })} />)}
      {!workouts.isError && workouts.data?.items.map(workout =>
        <CoachingButton key={workout.occurrenceId} label={`Gửi lịch tập: ${formatRecordedScheduleTime(workout.plannedStartAt, workout.timezone) ?? UNKNOWN_TIME_LABEL}`}
          secondary disabled={sendLink.isPending} onPress={() => chooseLink({ type: 'PLANNED_WORKOUT',
            resourceId: workout.occurrenceId, parentId: null })} />)}
      {!appointments.isError && appointments.data?.items.filter(item => item.studentId === targetStudent).map(item =>
        <CoachingButton key={item.appointmentId} label={`Gửi lịch hẹn: ${formatRecordedScheduleTime(item.startAt, item.timezone) ?? UNKNOWN_TIME_LABEL}`}
          secondary disabled={sendLink.isPending} onPress={() => chooseLink({ type: 'APPOINTMENT',
            resourceId: item.appointmentId, parentId: null })} />)}
      {plans.data?.items.length === 0 && workouts.data?.items.length === 0 && appointments.data?.items.length === 0
        ? <CoachingState title="Chưa có tài nguyên" message="Không tìm thấy tài nguyên trong phạm vi đang xem." /> : null}
    </ScrollView>
  ) : null;
  const canSendNow = conversationId ? !!detail.data?.sendAllowed : !!targetStudent;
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
        onOpenResources={() => setShowLinks(value => !value)}
        resourcesOpen={showLinks}
        extraTrayContent={linksTray}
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
  if (coachName) return <View style={{ flex: 1, minHeight: 0, backgroundColor: theme.canvas }}>
    <AppButton label="Chi tiết cuộc trò chuyện" icon="info" variant="ghost" disabled={!conversationId || detail.isError} onPress={() => setInfo(true)} />{info && conversationId && detail.data && detailReadable ? <ConversationDetails target={contentTarget} actor={actor} role={role} title={peer?.counterparty.displayName || detail.data.counterpartyName || coachName || 'Hội thoại huấn luyện'} relationship="Huấn luyện" members={[{id:actor,displayName:user?.displayName || 'Bạn'}, ...(peer ? [{id:peer.counterparty.userId,displayName:peer.counterparty.displayName}] : [])]} profile={peer ? () => { setInfo(false); router.push(`/coaching/${peer.id}` as never); } : undefined} onClose={() => setInfo(false)} /> : null}
    <View style={messenger.messagesWrap}>
    <ScrollView ref={scrollRef} style={historyScrollStyle} maintainVisibleContentPosition={maintainVisibleContentPosition} testID="coach-chat-messages" onScroll={onScroll} scrollEventThrottle={16} onContentSizeChange={onContentSizeChange} contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
      <OlderMessagesStatus loading={messages.isFetchingNextPage} error={messages.isFetchNextPageError || detail.isError && detailReadable || messages.isError && messagesReadable}
        errorLabel={messages.isFetchNextPageError ? 'Chưa tải được tin nhắn trước' : 'Chưa cập nhật được hội thoại'}
        retryLabel={messages.isFetchNextPageError ? 'Thử tải lại tin nhắn trước' : 'Thử cập nhật hội thoại'}
        retry={messages.isFetchNextPageError ? retryOlder : () => { void detail.refetch({ cancelRefetch: false }); void messages.refetch({ cancelRefetch: false }); }} disabled={detail.isFetching || messages.isFetching} />
      {detail.isPending && conversationId || messages.isPending && conversationId ? <CoachingState busy title="Đang tải hội thoại" message="Vui lòng chờ." /> : null}
      {detail.isError && !detailReadable || messages.isError && !messagesReadable && !messages.isFetchNextPageError ? <CoachingState title="Không thể tải hội thoại" message={errorText(detail.error ?? messages.error)} onRetry={() => { void detail.refetch(); void messages.refetch(); }} /> : null}
      {!conversationId ? <Text style={messenger.emptyText}>Bắt đầu cuộc trò chuyện.</Text> : null}
      {!concealed && detailReadable && messagesReadable && chronologicalMessages.map((message, index) => <MessageBubble key={message.id} id={message.id} messageRef={registerMessage} mine={message.senderId === actor} sentAt={message.sentAt} previousSentAt={chronologicalMessages[index - 1]?.sentAt} onInspect={inspectMessage} interactive={Boolean(message.contentKind || message.attachmentId || message.linkedResourceType)} style={{ alignSelf: message.senderId === actor ? 'flex-end' : 'flex-start', maxWidth: '88%', padding: message.contentKind === 'PLAN' ? 0 : 12, borderRadius: 16, backgroundColor: message.contentKind ? 'transparent' : message.senderId === actor ? theme.primary : theme.brandSoft }} details={<>
        <Text style={{ ...typography.caption, fontSize: 11, marginTop: 6, color: theme.textSecondary }}>{messageStatus[message.status]}</Text>
        {message.senderId !== actor && !message.readAt ? <AppButton isDark={false} label="Đánh dấu đã đọc" variant="secondary" onPress={() => { if (isLive()) receipt.mutate({ id: message.id, kind: 'READ', scope }); }} /> : null}
      </>}>
        {!message.contentKind ? <Text style={{ ...typography.bodySmall, color: message.senderId === actor ? '#FFFFFF' : '#211B2C' }}>{message.body || (message.attachmentId ? 'Tệp đính kèm · mở trong lịch sử' : 'Tài nguyên được chia sẻ · mở trong lịch sử')}</Text> : null}
        {card(message)}
        {photoCaption(message)}
      </MessageBubble>)}
      {send.isError ? <Text accessibilityRole="alert" style={{ color: '#A72742' }}>{errorText(send.error)}</Text> : null}
      {detail.data && !detail.data.sendAllowed ? <Text>Hội thoại chỉ đọc. Lịch sử vẫn được giữ.</Text> : null}
    </ScrollView>
    {hasNewMessages ? (
      <Pressable
        testID="chat-scroll-to-bottom"
        accessibilityRole="button"
        accessibilityLabel="Cuộn xuống tin nhắn mới nhất"
        onPress={() => scrollToBottom(true)}
        style={messenger.scrollBottomBtn}
      >
        <AppIcon name="down" color="#FFFFFF" size={20} />
      </Pressable>
    ) : null}
    </View>{!concealed && detailReadable && (!conversationId || detail.data?.sendAllowed) ? <>{richComposer}</> : null}
  </View>;
  return <SafeAreaView edges={['top', 'bottom']} style={[styles.screen, { backgroundColor: theme.canvas }]}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={messenger.thread}>
    <View style={messenger.threadHead}><Pressable accessibilityRole="button" accessibilityLabel="Quay lại tin nhắn" onPress={() => router.canGoBack() ? router.back() : router.replace('/messages' as never)} style={messenger.icon}><AppIcon name="back" color={theme.primary} /></Pressable><View style={messenger.peer}><View style={[messenger.avatar, { width: 38, height: 38 }]}><Text style={messenger.initials}>{participantInitials(peer?.counterparty.displayName ?? detail.data?.counterpartyName ?? '')}</Text></View><View style={{flex:1,minWidth:0}}><Text numberOfLines={1} style={messenger.threadName}>{peer?.counterparty.displayName || detail.data?.counterpartyName || 'Hội thoại'}</Text><Text style={messenger.meta}>Huấn luyện{detail.data && !detail.data.sendAllowed ? ' · Chỉ đọc' : ''}</Text></View></View><Pressable accessibilityRole="button" accessibilityLabel="Chi tiết cuộc trò chuyện" disabled={!conversationId || detail.isError} onPress={() => setInfo(true)} style={messenger.icon}><AppIcon name="info" color={theme.primary} /></Pressable></View>
    {role === 'TRAINER' && user?.capabilities?.canCoach && peer?.status === 'ACTIVE' && detail.data?.sendAllowed ? <AppButton label="Thiết kế đề xuất cho học viên" variant="secondary" onPress={() => router.push(`/personalize?relationshipId=${encodeURIComponent(peer.id)}` as never)} /> : null}
    <View style={messenger.messagesWrap}>
    <ScrollView ref={scrollRef} maintainVisibleContentPosition={maintainVisibleContentPosition} testID="chat-conversation" onScroll={onScroll} scrollEventThrottle={16} onContentSizeChange={onContentSizeChange} style={[{ flex: 1 }, historyScrollStyle]} contentContainerStyle={messenger.messageContent} keyboardShouldPersistTaps="handled">
      <OlderMessagesStatus loading={messages.isFetchingNextPage} error={messages.isFetchNextPageError || detail.isError && detailReadable || messages.isError && messagesReadable}
        errorLabel={messages.isFetchNextPageError ? 'Chưa tải được tin nhắn trước' : 'Chưa cập nhật được hội thoại'}
        retryLabel={messages.isFetchNextPageError ? 'Thử tải lại tin nhắn trước' : 'Thử cập nhật hội thoại'}
        retry={messages.isFetchNextPageError ? retryOlder : () => { void detail.refetch({ cancelRefetch: false }); void messages.refetch({ cancelRefetch: false }); }} disabled={detail.isFetching || messages.isFetching} />
    {detail.isPending && conversationId ? <CoachingState busy title="Đang tải hội thoại" message="Vui lòng chờ." /> : null}
    {detail.isError && !detailReadable ? <CoachingState title="Không thể mở hội thoại" message={errorText(detail.error)} onRetry={() => detail.refetch()} /> : null}
    {messages.isPending && conversationId ? <CoachingState busy title="Đang tải tin nhắn" message="Vui lòng chờ." /> : null}
    {messages.isError && !messagesReadable && !messages.isFetchNextPageError ? <CoachingState title="Không thể tải tin nhắn" message={errorText(messages.error)} onRetry={() => messages.refetch()} /> : null}
    {!conversationId ? <Text style={messenger.emptyText}>Bắt đầu cuộc trò chuyện.</Text> : null}
    {conversationId && detail.data && !detail.data.sendAllowed ? <CoachingState title="Hội thoại chỉ đọc" message="Kỳ huấn luyện này không còn cho phép gửi tin. Lịch sử của bạn vẫn được giữ nguyên." /> : null}
    {!concealed && detailReadable && messagesReadable && chronologicalMessages.map((message, index) => <MessageBubble key={message.id} id={message.id} messageRef={registerMessage} mine={message.senderId === actor} sentAt={message.sentAt} previousSentAt={chronologicalMessages[index - 1]?.sentAt} onInspect={inspectMessage} interactive={Boolean(message.contentKind || message.attachmentId || message.linkedResourceType)} style={[messenger.bubble, message.senderId === actor && messenger.mine, message.contentKind && messenger.contentBubble]} details={<>
      <Text style={[styles.label, { ...typography.caption, color: theme.textSecondary }]}>{message.senderId === actor ? 'Bạn' : 'Đối phương'} · {messageStatus[message.status]}</Text>
      {message.senderId !== actor && !message.readAt ? <CoachingButton label="Đánh dấu đã đọc" secondary onPress={() => receipt.mutate({ id: message.id, kind: 'READ', scope })} /> : null}
    </>}>
      {!message.contentKind ? <Text style={[styles.body, { color: message.senderId === actor ? theme.textOnPrimary : theme.textPrimary }]}>{message.body}</Text> : null}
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
    {send.isError ? <CoachingState title="Chưa gửi được" message={errorText(send.error)} /> : null}
    {attachmentError ? <CoachingState title="Tệp đính kèm" message={attachmentError} /> : null}
    {sendFile.isError ? <CoachingState title="Chưa gửi được tệp" message={errorText(sendFile.error)} /> : null}
    {sendLink.isError ? <CoachingState title="Chưa gửi được liên kết" message={errorText(sendLink.error)}
      onRetry={pendingLink ? () => { if (isLive() && !sending.current) { sending.current = true; sendLink.mutate(makeIntent(pendingLink)); } } : undefined} /> : null}
    </ScrollView>
    {hasNewMessages ? (
      <Pressable
        testID="chat-scroll-to-bottom"
        accessibilityRole="button"
        accessibilityLabel="Cuộn xuống tin nhắn mới nhất"
        onPress={() => scrollToBottom(true)}
        style={messenger.scrollBottomBtn}
      >
        <AppIcon name="down" color="#FFFFFF" size={20} />
      </Pressable>
    ) : null}
    </View>{!concealed && detailReadable && (!conversationId || detail.data?.sendAllowed) ? <View style={{ backgroundColor: colors.neutral[0] }}>
      {pending && send.isError ? <View style={{ paddingHorizontal: 8, paddingTop: 6 }}><CoachingButton label="Sửa tin nhắn" secondary onPress={() => setPending(null)} /></View> : null}
      {attachment ? <View style={{ paddingHorizontal: 10, paddingVertical: 8, gap: 6, borderTopWidth: 1, borderColor: colors.neutral[200] }}>
        <Text style={[styles.body, { color: theme.textPrimary }]}>{attachment.name} · {Math.ceil(attachment.size / 1024)} KiB</Text>
        <CoachingButton label={sendFile.isError ? 'Thử gửi lại tệp' : 'Gửi tệp đính kèm'}
          busy={sendFile.isPending} disabled={sendFile.isPending}
          onPress={() => { if (isLive() && !sending.current) { sending.current = true; sendFile.mutate(makeIntent(attachment)); } }} />
        <CoachingButton label="Bỏ tệp đã chọn" secondary onPress={() => { discardPickedCopy(attachment.uri); setAttachment(null); setAttachmentError(''); }} />
      </View> : null}
      {richComposer}
    </View> : null}
  {info && conversationId && detail.data && detailReadable ? <ConversationDetails target={contentTarget} actor={actor} role={role} title={peer?.counterparty.displayName || detail.data.counterpartyName || coachName || 'Hội thoại huấn luyện'} relationship="Huấn luyện" members={[{id:actor,displayName:user?.displayName || 'Bạn'}, ...(peer ? [{id:peer.counterparty.userId,displayName:peer.counterparty.displayName}] : [])]} profile={peer ? () => { setInfo(false); router.push(`/coaching/${peer.id}` as never); } : undefined} onClose={() => setInfo(false)} /> : null}</KeyboardAvoidingView></SafeAreaView>;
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
  emptyText: { ...typography.bodySmall, color: colors.neutral[500], padding: 16, textAlign: 'center' },
  thread: { flex: 1, width: '100%', maxWidth: layout.prototypeContentMaxWidth, alignSelf: 'center', backgroundColor: colors.neutral[50] }, threadHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 12, gap: 4, backgroundColor: colors.neutral[0], borderBottomWidth: 1, borderColor: colors.neutral[200] }, peer: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 }, threadName: { ...typography.label, fontSize: 16, lineHeight: 22, flex: 1, fontWeight: '700', color: colors.neutral[900] }, messagesWrap: { flex: 1, position: 'relative' }, messageContent: { padding: 14, gap: 10, paddingBottom: 24 }, scrollBottomBtn: { position: 'absolute', right: 16, bottom: 14, width: 44, height: 44, borderRadius: 22, backgroundColor: colors.brand[500], alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }, composer: { padding: 8, gap: 8, backgroundColor: colors.neutral[0], borderTopWidth: 1, borderColor: colors.neutral[200] }, composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 }, composerInput: { ...typography.body, flex: 1, minWidth: 0, minHeight: 44, maxHeight: 104, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 24, borderWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.brand[50], color: colors.neutral[900] }, sendButton: { minWidth: 44, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand[500] }, tools: { maxHeight: 220 },
  search: { ...typography.body, minHeight: 48, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14 },
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.neutral[200] },
  avatar: { width: 49, height: 49, borderRadius: 25, backgroundColor: colors.brand[100], alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.neutral[0] },
  initials: { ...typography.label, color: colors.brand[600] }, name: { ...typography.label, color: colors.neutral[900] }, meta: { ...typography.caption, color: colors.neutral[500], marginTop: 4 }, arrow: { fontSize: 24, color: colors.brand[300] },
  icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  contentBubble: { backgroundColor: 'transparent', borderWidth: 0, padding: 0 }, bubble: { alignSelf: 'flex-start', maxWidth: '91%', padding: 13, gap: 8, borderRadius: 19, backgroundColor: '#F4EFFC', borderWidth: 1, borderColor: '#E7DCF2' }, mine: { alignSelf: 'flex-end', maxWidth: '83%', backgroundColor: colors.brand[500], borderColor: colors.brand[500] },
});
