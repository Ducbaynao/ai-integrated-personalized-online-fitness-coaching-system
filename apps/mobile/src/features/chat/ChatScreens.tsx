import { AnimatedView, SafeAreaView, ScrollView, Text, TextInput, View, Pressable, KeyboardAvoidingView } from '@/design-system/surfaces';
import {Reveal,useArrivals,useChatMotion} from './ChatMotion';
import {Starters,useThreadTools} from './ThreadTools';
import { calendarPath } from './connectionData';
import { connectionLabel, destination, connectionNotice, scheduleNotice, scheduleText } from './chatBannerState';
import { readPlannerProposals } from '@/features/workout-schedule-proposals/studentProposalReads';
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
import { Animated, Platform, StyleSheet } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';

import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { PeriodBannerThread } from './ModalChat';
import { type InfiniteData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { ApiError } from '@/types/auth';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import { chatApi, ChatConversation, ChatMessage, ChatLinkedResource, SendChatBody, SendChatLinkedResource } from '@/services/chatApi';
import { workoutPlanApi } from '@/services/workoutPlanApi';
import { workoutScheduleApi } from '@/services/workoutScheduleApi';
import { CoachingButton, CoachingCard, CoachingState, coachingUiStyles as styles } from '@/features/coaching/components/CoachingUi';
import { colors, getSemanticColors } from '@/design-system/tokens/colors';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { getAuthSessionBinding } from '@/services/apiClient';
import { ChatContentCard } from './ChatContentCard';
import { ChatContentComposer } from './ChatContentComposer';
import { useChatScroll } from './useChatScroll';
import { notificationKey } from './NotificationBell';
import { usePlannerClock } from '@/features/daily-diary/usePlannerClock';
import { useChatUpdates } from './useChatUpdates';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { pushApi, PushDeliveryState } from '@/services/pushApi';
import { conversationRelationship, participantSearch, useChatRelationships } from './chatParticipants';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { useTabCommands } from '@/features/daily-diary/StudentTabShellContext';
import { typography } from '@/design-system/tokens/typography';
import { formatInstantDateVietnam, formatInstantVietnam, ORDINARY_INSTANT_TIMEZONE, parseExactInstant } from '@/localization/instantDisplay';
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
function unavailableReply(error: unknown) {
  return error instanceof ApiError && error.errorResponse?.errorCode === 'CHAT_REPLY_NOT_AVAILABLE';
}
function errorText(error: unknown) {
  if (unavailableReply(error)) return 'Tin gốc không còn khả dụng. Hãy hủy trả lời hoặc chọn tin khác.';
  if (error instanceof ApiError && [403, 404].includes(error.status)) return 'Không còn quyền xem nội dung này.';
  if (error instanceof ApiError && error.status === 409) return 'Kỳ huấn luyện hoặc người nhận đã thay đổi. Hãy đóng và mở lại từ quan hệ hiện tại.';
  if (error instanceof ApiError && error.status === 0) return 'Mất kết nối. Vui lòng thử lại.';
  return 'Không thể tải dữ liệu. Vui lòng thử lại.';
}
function useActor() {
  const { user, activeCapability, sessionCapability } = useAuth();
  return { actor: user?.id ?? '', role: sessionCapability ?? activeCapability ?? '' };
}

export const ChatInboxScreen = React.memo(ChatInboxContent);
function ChatInboxContent({ tabPresentation = false }: { tabPresentation?: boolean } = {}) {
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
  const shell = useTabCommands();
  useEffect(() => { if (!connections || !shell) return; shell.acquireSwipeLock('inbox-connections'); return () => shell.releaseSwipeLock('inbox-connections'); }, [connections, shell]);
  const visibleRows = rows.filter(row => participantSearch(conversationRelationship(row, relationships.isError ? [] : relationships.data ?? [], actor, role)?.counterparty.displayName ?? 'Hội thoại huấn luyện').includes(participantSearch(search.trim())));
  const concealed = query.isError && query.error instanceof ApiError && [403, 404].includes(query.error.status);
  const cache = useQueryClient();
  useEffect(() => { if (concealed) cache.removeQueries({ queryKey: ['chat', actor, role] }); }, [concealed, actor, role, cache]);
  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="chat-inbox" style={styles.screen} contentContainerStyle={[styles.content, { width: '100%', maxWidth: tabPresentation ? layout.prototypeContentMaxWidth : layout.mobileContentMaxWidth, alignSelf: 'center', paddingBottom: tabPresentation ? STUDENT_BOTTOM_NAV_CLEARANCE : spacing.xl }]}>
    <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}><Text accessibilityRole="header" style={[styles.title, { color: theme.textPrimary, flex: 1 }]}>Tin nhắn</Text>{tabPresentation ? <><Pressable accessibilityRole="button" accessibilityLabel="Quan hệ huấn luyện" onPress={() => router.push('/coaching' as never)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><AppIcon name="coaching" color={theme.primary} /></Pressable></> : null}</View>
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
  </ScrollView>{connections ? <GymStarSheet title="Kết nối" onClose={() => setConnections(false)}><AppButton label="Quan hệ huấn luyện" variant="secondary" onPress={() => { setConnections(false); router.push('/coaching' as never); }} /><AppButton label="Quét QR" onPress={() => { setConnections(false); router.push('/messages?qr=1' as never); }} /></GymStarSheet> : null}</SafeAreaView>;
}

export function createChatDraftStore(owner: string): ChatDraftStore & { owner: string } {
  let value: ChatDraft = { text: '', pending: null };
  return { owner, read: () => value, write: (next: ChatDraft) => { value = next; } };
}
export type ChatDraft = { replyId?:string; text: string; pending: SendChatBody | null };
export type ChatDraftStore = { read: () => ChatDraft; write: (value: ChatDraft) => void };
type ConversationProps = { firstSentId?:string; backLabel?: string; conversationId?: string; studentId?: string; expectedCoachingPeriodId?: string; coachName?: string; draftStore?: ChatDraftStore; onConversationCreated?: (id: string, firstId?:string) => void; onPhotoDraftChange?: (active: boolean) => void; onBack?: () => void };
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
  const [firstSentId,setFirstSentId]=useState<string>();
  const live = useDiaryScope(owner);
  const { authEpoch, capabilityEpoch } = getAuthSessionBinding();
  const lookup = useQuery({
    queryKey: ['period-thread', owner, actor], gcTime: 0, staleTime: Infinity,
    refetchInterval: query => query.state.data === null ? 45000 : false,
    enabled: !!periodId && !created,
    queryFn: async () => {
      let cursor: string | null = null;
      for (let page = 0; ; page++) {
        if (!live()) throw new Error('Phiên hội thoại đã thay đổi.');
        const result = await chatApi.conversations(page, { authEpoch, capabilityEpoch, shouldContinue: live }, cursor);
        const match = result.items.find(item => item.studentId === studentId && item.coachingPeriodId === periodId
          && (role === 'TRAINER' ? item.trainerId === actor : item.studentId === actor));
        if (match) return match.id;
        if (!result.hasMore) {
          // A new period may already have a dialogue from friendship or an earlier period.
          const scope = {authEpoch,capabilityEpoch,shouldContinue:live};
          const pairs = await chatApi.dialogues(scope);
          const peerId = role==='TRAINER' ? studentId : (await coachingApi.getCurrentContext(scope)).relationship?.trainerId;
          if (pairs.some(d=>d.peer===peerId)) {
            return (await chatApi.openCurrent(studentId,periodId!,scope)).id;
          }
          return null;
        }
        cursor = result.nextCursor ?? null;
      }
    },
  });
  const publishThread = React.useContext(PeriodBannerThread);
  const resolvedThread = created ?? lookup.data ?? undefined;
  useFocusEffect(useCallback(() => {
    publishThread(resolvedThread);
    return () => publishThread(undefined);
  }, [publishThread, resolvedThread]));
  if (periodId && !created && (lookup.isPending || (lookup.isError && lookup.data === undefined))) return <SafeAreaView style={styles.screen}>
    <ConversationHeader title="Hội thoại" subtitle="Huấn luyện" canCoach={false} back={() => router.canGoBack() ? router.back() : router.replace('/messages' as never)}
      detailsDisabled details={() => undefined} />
    {lookup.isPending ? <ConversationStatus busy title="Đang tải hội thoại" />
      : <ConversationStatus title="Chưa tải được hội thoại" onRetry={() => void lookup.refetch()} />}
  </SafeAreaView>;
  return <ConversationScreen backLabel={backLabel} studentId={studentId} expectedCoachingPeriodId={periodId}
    conversationId={created ?? lookup.data ?? undefined} draftStore={draftStore} firstSentId={firstSentId} onConversationCreated={(id,firstId)=>{setFirstSentId(firstId);setCreated(id);}} />;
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
function ConversationContent({ firstSentId, backLabel, conversationId, studentId, expectedCoachingPeriodId, coachName, draftStore, onConversationCreated, onPhotoDraftChange, onBack, onDenied }: ConversationProps & { onDenied: (denied: boolean) => void }) {
  const { actor, role } = useActor();
  const { privateGate } = useAuth();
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
    enabled: !privateGate && !!actor && !!conversationId, queryFn: () => chatApi.conversation(conversationId!), refetchInterval: 15000 });
  const detailReadable = chatReadIsUsable(detail);
  const messages = useInfiniteQuery({ queryKey: key(actor, role, 'messages', conversationId),
    gcTime: 0,
    enabled: !privateGate && !!actor && !!conversationId && detailReadable && !!detail.data,
    initialPageParam: { page: 0, cursor: null as string | null },
    queryFn: ({ pageParam }) => chatApi.messages(conversationId!, pageParam.page, pageParam.cursor),
    getNextPageParam: last => last.hasMore ? { page: last.page + 1, cursor: last.nextCursor ?? null } : undefined,
    refetchInterval: 15000 });
  const visibleMessages = useMemo(() => {
    const flat = messages.data?.pages.flatMap(page => page.items) ?? [];
    return [...new Map(flat.map(item => [item.id, item])).values()];
  }, [messages.data]);
  const chronologicalMessages = useMemo(() => [...visibleMessages].reverse(), [visibleMessages]);
  const arrivals=useArrivals(chronologicalMessages,messages.isSuccess && !!conversationId);
  const orderedIds = useMemo(() => chronologicalMessages.map(message => message.id), [chronologicalMessages]);
  const { rememberPosition, jumpToMessage, onLayout, onHistoryKeyDown, beginUserScroll, scrollRef, hasNewMessages, onScroll, onContentSizeChange, scrollToBottom, registerMessage, inspectMessage, retryOlder, historyScrollStyle, maintainVisibleContentPosition } = useChatScroll(orderedIds, {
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
  const peer = detail.data && detailReadable ? conversationRelationship(detail.data, relations.isError ? [] : relations.data ?? [], actor, role) : !conversationId && !relations.isError ? relations.data?.find(row => row.studentId === studentId && (!row.periodId || row.periodId===expectedCoachingPeriodId) && row.status === 'ACTIVE' && (role !== 'TRAINER' || row.trainerId === actor)) : undefined;
  const tools=useThreadTools(chronologicalMessages,actor,peer?.counterparty.displayName || detail.data?.counterpartyName || 'Đối phương',jumpToMessage,draftStore?.read().replyId,{more:!!messages.hasNextPage,busy:messages.isFetching,failed:messages.isFetchNextPageError,load:retryOlder,rememberPosition});
  const replyId=tools.replyId;
  useEffect(()=>{draftStore?.write({text:draft,pending,replyId});},[draft,pending,replyId,draftStore]);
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
  type Intent<T> = { body: T; target: string; period?: string; scope: typeof scope; live: () => boolean };
  const makeIntent = <T,>(body: T): Intent<T> => ({ body, target: targetStudent!, period: expectedCoachingPeriodId ?? detail.data?.coachingPeriodId, scope, live: isLive });
  const sent = async (result: ChatMessage, intent: Intent<unknown>) => {
    if (!intent.live()) return;
    await cache.invalidateQueries({ queryKey: ['chat', actor, role] });
    if (!intent.live()) return;
    scrollToBottom(true);
    if (!conversationId) { if (onConversationCreated) onConversationCreated(result.conversationId,result.id); else router.replace(`/chat/${result.conversationId}` as never); }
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
    onSuccess: async (result, intent) => { if (!intent.live()) return; setPending(null); tools.reply(undefined); setDraft(''); if (draftStore) { draftStore.write({ text: '', pending: null }); } await sent(result, intent); },
    onError: (error, intent) => { if (!intent.live()) return; if (unavailableReply(error)) { setPending(null); return; } if (blocked(error)) { setPending(null); cache.removeQueries({ queryKey: ['chat', actor, role] }); } },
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
  const [contentCovered, setContentCovered] = useState(false);
  const [composerCovered, setComposerCovered] = useState(false);
  const refreshInbox = useCallback(() => {
    void cache.invalidateQueries({queryKey:['chat',actor,role,binding.authEpoch,binding.capabilityEpoch,'inbox','dialogues']});
    void cache.invalidateQueries({queryKey:['chat',actor,role,binding.authEpoch,binding.capabilityEpoch,'inbox','coaching-threads']},
      {cancelRefetch:false});
  }, [cache, actor, role, binding.authEpoch, binding.capabilityEpoch]);
  const receipt = useCoachingReceipts(actor, visibleMessages, scope,
    !privateGate && !!conversationId && detail.isSuccess && messages.isSuccess,
    info || tools.open || !!linkPage || composerCovered || contentCovered, refreshInbox);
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
    const body = pending ?? { body: text, ...(replyId ? {replyToMessageId: replyId} : {}), commandKey: createCommandKey(), ...(period ? { expectedCoachingPeriodId: period } : {}) };
    if (!body.body || body.body.length > 4000) return;
    sending.current = true; setPending(body); if (draftStore) { draftStore.write({ text: draft, pending: body,replyId }); } send.mutate(makeIntent(body));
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
    if (!isLive() || !opened.id || !opened.sendAllowed || opened.studentId !== targetStudent ||
        opened.coachingPeriodId !== period || (role === 'TRAINER' ? opened.trainerId : opened.studentId) !== actor) {
      throw new Error('Phiên hội thoại đã thay đổi.');
    }
    resolvedThreadRef.current = opened.id;
    return opened.id;
  }, [targetStudent, period, scope, isLive, role, actor]);
  const entry = <ChatTextEntry focusRef={tools.focusRef} inputTestID="chat-draft" value={draft} onChange={setDraft} locked={!!pending} busy={send.isPending}
    retry={!!pending && send.isError} onEmoji={() => undefined} onSend={() => submit(draft.trim() || '👍')} />;
  const canSendNow = conversationId ? !!detail.data?.sendAllowed : !!targetStudent;
  const source = linkPage === 'PLANNED_WORKOUT' ? workouts : plans;
  const choices: { icon: 'summary' | 'workout' | 'calendar'; label: string; link: ChatLinkedResource }[] =
    linkPage === 'WORKOUT_PLAN_VERSION' ? (plans.data?.items ?? [])
      .filter(plan => plan.currentVersionId && plan.currentVersionLockedAt && plan.studentId === targetStudent && (!plan.coachingPeriodId || plan.coachingPeriodId === period))
      .map(plan => ({ icon: 'summary', label: plan.name, link: { type: linkPage, resourceId: plan.currentVersionId!, parentId: plan.id } }))
    : linkPage === 'PLANNED_WORKOUT' ? (workouts.data?.items ?? []).filter(item => item.studentId === targetStudent)
      .map(item => ({ icon: 'workout', label: `${item.sessionSummary?.name || 'Buổi tập'} · ${formatRecordedScheduleTime(item.plannedStartAt, item.timezone) ?? UNKNOWN_TIME_LABEL}`,
        link: { type: linkPage, resourceId: item.occurrenceId, parentId: null } }))
    : [];
  const linksTray = linkPage && !concealed && canSendNow ? (
    <GymStarSheet title={linkPage==='PLANNED_WORKOUT'?'Gửi buổi tập':'Gửi liên kết'} onClose={() => setLinkPage(null)}>
      {pendingLink && sendLink.isError ? <CoachingState title="Chưa gửi được liên kết" message="Thử lại để gửi cùng liên kết."
        onRetry={() => {
          if (!isLive() || sending.current) return;
          sending.current = true;
          sendLink.mutate(makeIntent(pendingLink));
        }} /> : linkPage === 'menu' ? <>
        <ActionRow icon="summary" label="Kế hoạch huấn luyện" onPress={() => setLinkPage('WORKOUT_PLAN_VERSION')} />
        <ActionRow divider icon="workout" label="Buổi tập" onPress={() => setLinkPage('PLANNED_WORKOUT')} />
      </> : <>
        <ActionRow icon="back" label="Chọn loại khác" onPress={() => setLinkPage('menu')} />
        {source.isPending ? <Text style={{ color: theme.textSecondary }}>Đang tải…</Text>
          : source.isError ? source.error instanceof ApiError && source.error.status === 403
            ? <Text accessibilityRole="alert" style={{ color: theme.textSecondary }}>Bạn chưa có quyền xem nội dung này.</Text>
            : <CoachingState title="Không thể tải nội dung" message="Kiểm tra kết nối và thử lại." onRetry={() => void source.refetch()} />
          : !choices.length ? <Text style={{ color: theme.textSecondary }}>{linkPage === 'PLANNED_WORKOUT' ? 'Chưa có buổi tập để chia sẻ.' : 'Chưa có kế hoạch huấn luyện để chia sẻ.'}</Text>
          : choices.map(({ icon, label, link }) => <ActionRow key={link.resourceId} divider icon={icon} label={label}
            disabled={sendLink.isPending} onPress={() => chooseLink(link)} />)}
      </>}
    </GymStarSheet>
  ) : null;
  const richComposer = canSendNow
    ? <ChatContentComposer onCoverChange={setComposerCovered}
        disabled={!!pending || send.isPending}
        target={contentTarget}
        recipient={detail.data?.counterpartyName || coachName || 'Hội thoại huấn luyện'}
        refresh={refreshContent}
        onInsertEmoji={(value) => setDraft(old => old + value)}
        ensureThread={conversationId ? undefined : ensureCoachingThread}
        onPhotoDraftChange={conversationId ? undefined : onPhotoDraftChange}
        onThreadResolved={(resolvedId) => {
          if (!conversationId && resolvedId) {
            if (onConversationCreated) onConversationCreated(resolvedId);
            else router.replace(`/chat/${resolvedId}` as never);
          }
        }}
        onPickDocument={() => { void chooseAttachment(); }}
        trainer={role==='TRAINER'}
        onWorkout={()=>setLinkPage('PLANNED_WORKOUT')}
        onOpenResources={() => setLinkPage('menu')}
        entry={entry}
      />
    : null;
  const active = !concealed && detailReadable && canSendNow && peer?.status==='ACTIVE' && !!period && period===peer.periodId;
  const calendar = active && peer && (role==='STUDENT' || (peer.workoutAccess && user?.capabilities?.canCoach))
    ? () => router.push((role==='TRAINER'?calendarPath(peer):'/personalize') as never) : undefined;
  const lastMessage = chronologicalMessages.at(-1);
  const lastSent = lastMessage?.senderId===actor ? lastMessage : undefined;
  const card = (message: ChatMessage) => message.contentKind ? <ChatContentCard quoted={tools.quoted.has(message.id)} preview={tools.preview} onCoverChange={setContentCovered} target={{...contentTarget,channel:message.social?'SOCIAL':'COACHING',thread:message.conversationId||contentTarget.thread}} id={message.id} kind={message.contentKind} mine={message.senderId===actor} senderName={detail.data?.counterpartyName||coachName||'Đối phương'} revoked={message.revoked} onChange={refreshContent}/> : null;
  const photoCaption = (message: ChatMessage) =>
    message.contentKind === 'PHOTO' && !message.revoked && message.body && message.body.trim() !== '' && message.body.trim() !== 'Ảnh' ? (
      <View style={{ marginTop: 4, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: message.senderId === actor ? theme.primary : theme.brandSoft }}>
        <Text style={{ ...typography.bodySmall, color: message.senderId === actor ? '#FFFFFF' : '#211B2C' }}>{message.body}</Text>
      </View>
    ) : null;
  return <SafeAreaView edges={coachName ? [] : ['top', 'bottom']} style={[styles.screen, { backgroundColor: theme.canvas }]}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={threadUi.threadScreen}>
    <ConversationHeader title={detailReadable ? peer?.counterparty.displayName || detail.data?.counterpartyName || coachName || 'Hội thoại' : 'Hội thoại'}
      search={conversationId && detailReadable && messagesReadable && !privateGate ? tools.showSearch:undefined}
      calendar={calendar}
      subtitle={detailReadable ? `${active ? (role==='TRAINER'?'Học viên của bạn':'HLV của bạn') : 'Huấn luyện'}${detail.data && !detail.data.sendAllowed ? ' · Chỉ đọc' : ''}` : ''}
      canCoach={detailReadable && (detail.data?.counterpartyCanCoach === true || !conversationId && peer?.counterparty.canCoach === true)}
      online={detailReadable && !!detail.data && online.includes(detail.data.studentId === actor ? detail.data.trainerId : detail.data.studentId)}
      back={onBack || (() => router.canGoBack() ? router.back() : router.replace('/messages' as never))}
      backLabel={backLabel} details={() => setInfo(true)} detailsDisabled={conversationId ? !detailReadable : !peer} />
    {!privateGate && detailReadable && messagesReadable && tools.search(!!messages.hasNextPage,messages.isFetching,messages.isFetchNextPageError,retryOlder)}
    <View style={threadUi.messagesWrap}>
    <ScrollView keyboardDismissMode={Platform.OS==='ios'?'interactive':Platform.OS==='android'?'on-drag':'none'} ref={scrollRef} onLayout={event=>{receipt.layout(event);onLayout();}} onScrollBeginDrag={beginUserScroll} {...(Platform.OS === 'web' ? { tabIndex: 0, onKeyDown: onHistoryKeyDown, onWheel: beginUserScroll, onTouchStart: beginUserScroll, onPointerDown: beginUserScroll } : {})} maintainVisibleContentPosition={maintainVisibleContentPosition} testID={coachName ? "coach-chat-messages" : "chat-conversation"} onScroll={event=>{receipt.scroll(event.nativeEvent);onScroll(event);}} scrollEventThrottle={16} onContentSizeChange={onContentSizeChange} style={[{ flex: 1 }, historyScrollStyle]} contentContainerStyle={threadUi.messages} keyboardShouldPersistTaps="handled">
      <OlderMessagesStatus loading={messages.isFetchingNextPage} error={messages.isFetchNextPageError || detail.isError && detailReadable || messages.isError && messagesReadable}
        errorLabel={messages.isFetchNextPageError ? 'Chưa tải được tin nhắn trước' : 'Chưa cập nhật được hội thoại'}
        retryLabel={messages.isFetchNextPageError ? 'Thử tải lại tin nhắn trước' : 'Thử cập nhật hội thoại'}
        retry={messages.isFetchNextPageError ? retryOlder : () => { void detail.refetch({ cancelRefetch: false }); void messages.refetch({ cancelRefetch: false }); }} disabled={detail.isFetching || messages.isFetching} />
    {conversationId && !detail.isError && (detail.isPending || messages.isPending) ? <ConversationStatus busy title="Đang tải hội thoại" /> : null}
    {detail.isError && !detailReadable ? <ConversationStatus title="Không thể mở hội thoại" message={errorText(detail.error)} onRetry={() => detail.refetch()} /> : null}
    {messages.isError && !messagesReadable && !messages.isFetchNextPageError ? <ConversationStatus title="Không thể tải tin nhắn" message={errorText(messages.error)} onRetry={() => messages.refetch()} /> : null}
    {!concealed && canSendNow && !draft && !pending && (!conversationId || messages.isSuccess && !chronologicalMessages.length) && <Starters trainer={role==='TRAINER'} choose={submit}/>}
    {conversationId && detail.data && !detail.data.sendAllowed ? <ConversationStatus title="Hội thoại chỉ đọc" message="Kỳ huấn luyện này không còn cho phép gửi tin. Lịch sử của bạn vẫn được giữ nguyên." /> : null}
    {!concealed && detailReadable && messagesReadable && chronologicalMessages.map((message, index) => <MessageBubble grouped={chronologicalMessages[index-1]?.senderId===message.senderId} onReply={canSendNow && !pending && !send.isPending ? tools.startReply(message):undefined} arrive={arrivals.has(message.id)||message.id===firstSentId} key={message.id} id={message.id} messageRef={registerMessage} onRowLayout={message.receiptAllowed && message.senderId!==actor ? event=>receipt.row(message.id,event) : undefined} mine={message.senderId === actor} sentAt={message.sentAt} previousSentAt={chronologicalMessages[index - 1]?.sentAt} highlighted={tools.selected===message.id} onInspect={inspectMessage} interactive={Boolean(message.replyToMessageId || message.contentKind || message.attachmentId || message.linkedResourceType)} style={[threadUi.bubble, message.senderId === actor && threadUi.mine, !!(message.attachmentId || message.linkedResourceType) && threadUi.resourceBubble, message.contentKind && threadUi.contentBubble]} details={<>
      {message.senderId===actor && message!==lastSent && <Text style={threadUi.messageTime}>{messageStatus[message.status]}</Text>}
    </>}>
      {message.linkedResourceType==='PLANNED_WORKOUT' && message.linkedResourceAvailable && <View style={{flexDirection:'row',gap:6,alignItems:'center'}}>
        <AppIcon name="calendar" size={18} color={theme.primary}/><Text style={{color:theme.primary,fontWeight:'600'}}>Buổi tập</Text>
      </View>}
      {tools.quote(message)}
      {!message.contentKind && !!message.body?.trim() ? <Text style={[threadUi.messageBody,
        message.senderId === actor && !message.attachmentId && !message.linkedResourceType && { color: theme.textOnPrimary },
      ]}>{message.body}</Text> : null}
      {card(message)}
      {photoCaption(message)}
      {message.attachmentId && !message.contentKind ? <CoachingButton label={`Mở tệp ${message.attachmentName ?? 'đính kèm'}`}
        secondary busy={downloadBusy === message.id} disabled={!!downloadBusy}
        onPress={() => { void openAttachment(message); }} /> : null}
      {message.linkedResourceType ? message.linkedResourceAvailable
        ? <CoachingButton label={message.linkedResourceType==='PLANNED_WORKOUT'?'Xem buổi tập':message.linkedResourceType==='APPOINTMENT'?'Xem liên kết cũ':'Xem kế hoạch huấn luyện'} secondary
          onPress={() => router.push(`/chat/linked/${message.id}` as never)} />
        : <Text style={[styles.body, { color: theme.textSecondary }]}>Tài nguyên không còn khả dụng.</Text> : null}
    </MessageBubble>)}
    {!concealed && messagesReadable && detailReadable && <>
      {lastSent && <Reveal key={lastSent.status} duration={150}><Text style={[threadUi.messageTime,{alignSelf:'flex-end'}]}>{messageStatus[lastSent.status]}</Text></Reveal>}
    </>}
    {attachmentError ? <ConversationStatus title="Tệp đính kèm" message={attachmentError} /> : null}
    {sendFile.isError ? <ConversationStatus title="Chưa gửi được tệp" message={errorText(sendFile.error)} /> : null}
    {sendLink.isError ? <ConversationStatus title="Chưa gửi được liên kết" message={errorText(sendLink.error)}
      onRetry={pendingLink ? () => { if (isLive() && !sending.current) { sending.current = true; sendLink.mutate(makeIntent(pendingLink)); } } : undefined} /> : null}
    </ScrollView>
    {tools.backButton}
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
      {send.isPending && <Text accessibilityLiveRegion="polite" style={[threadUi.messageTime,{textAlign:'right',padding:6}]}>Đang gửi…</Text>}
      {send.isError && <ConversationStatus title="Chưa gửi được" message={errorText(send.error)} onRetry={pending ? ()=>submit() : undefined}/>}
      {pending && send.isError ? <View style={{ paddingHorizontal: 8, paddingTop: 6 }}><CoachingButton label="Sửa tin nhắn" secondary onPress={() => {setPending(null);send.reset();}} /></View> : null}
      {attachment ? <View style={{ paddingHorizontal: 10, paddingVertical: 8, gap: 6, borderTopWidth: 1, borderColor: colors.neutral[200] }}>
        <Text style={[styles.body, { color: theme.textPrimary }]} numberOfLines={2} ellipsizeMode="middle">{attachment.name} · {Math.ceil(attachment.size / 1024)} KiB</Text>
        <CoachingButton label={sendFile.isError ? 'Thử gửi lại tệp' : 'Gửi tệp đính kèm'}
          busy={sendFile.isPending} disabled={sendFile.isPending}
          onPress={() => { if (isLive() && !sending.current) { sending.current = true; sendFile.mutate(makeIntent(attachment)); } }} />
        <CoachingButton label="Bỏ tệp đã chọn" secondary onPress={() => { discardPickedCopy(attachment.uri); setAttachment(null); setAttachmentError(''); }} />
      </View> : null}
      {tools.banner(!!pending || send.isPending)}
      {richComposer}
    </View> : null}
  {linksTray}
  {!concealed && info && (conversationId ? detail.data && detailReadable : peer) ? <ConversationDetails
    search={conversationId?()=>{setInfo(false);tools.showSearch();}:undefined}
    coachingId={peer?.id} friend={peer ? {id:peer.counterparty.userId,displayName:peer.counterparty.displayName} : undefined}
    canCoach={detail.data?.counterpartyCanCoach === true || peer?.counterparty.canCoach===true} target={contentTarget} actor={actor} role={role} title={peer?.counterparty.displayName || detail.data?.counterpartyName || coachName || 'Hội thoại huấn luyện'} relationship={active?(role==='TRAINER'?'Học viên của bạn':'HLV chính thức'):'Huấn luyện'} footer={role === 'TRAINER' && user?.capabilities?.canCoach && peer?.status === 'ACTIVE' && detail.data?.sendAllowed ? <AppButton label="Thiết kế đề xuất cho học viên" variant="secondary" onPress={() => { setInfo(false); router.push(`/personalize?relationshipId=${encodeURIComponent(peer.id)}` as never); }} /> : null} members={[{id:actor,displayName:user?.displayName || 'Bạn'}, ...(peer ? [{id:peer.counterparty.userId,displayName:peer.counterparty.displayName}] : [])]} onClose={() => setInfo(false)} /> : null}</KeyboardAvoidingView></SafeAreaView>;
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
        return { title: workout.sessionSummary?.name || 'Buổi tập', summary: [workout.planSummary?.planName,formatRecordedScheduleTime(workout.plannedStartAt, workout.timezone) ?? UNKNOWN_TIME_LABEL].filter(Boolean).join(' · ') };
      }
      return { title: 'Liên kết cũ', summary: 'Nội dung này không còn được hỗ trợ.' };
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

type InboxPage = Awaited<ReturnType<typeof chatApi.notifications>>;
const notificationTime = new Intl.DateTimeFormat('vi-VN', { timeZone: ORDINARY_INSTANT_TIMEZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function NotificationsScreen() {
  const { actor, role } = useActor();
  return <NotificationInbox key={notificationKey(actor, role).join(':')} actor={actor} role={role} />;
}

function UnreadDot({ fresh }: { fresh: boolean }) {
  const motion = useChatMotion();
  const [size] = useState(() => new Animated.Value(fresh ? 1 : 0));
  useEffect(() => {
    if (!motion || fresh) {
      size.setValue(fresh ? 1 : 0);
      return;
    }
    const hide = Animated.timing(size, {toValue: 0, duration: 120, useNativeDriver: Platform.OS !== 'web', isInteraction: false});
    hide.start();
    return () => hide.stop();
  }, [fresh, motion, size]);
  return <AnimatedView style={[inbox.dot, { opacity: size, transform: [{scale: size}] }]} />;
}

function NotificationInbox({ actor, role }: { actor: string; role: string }) {
  useChatUpdates(actor, role);
  const router = useRouter();
  const cache = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const [unread, setUnread] = useState(false);
  const notice=useLocalSearchParams?.<{notice?:string}>()?.notice;
  const [open, setOpen] = useState<string | null>(notice ?? null);
  const prefix = notificationKey(actor, role);
  const query = useInfiniteQuery({
    queryKey: [...prefix, 'list', unread], enabled: !!actor, gcTime: 0,
    initialPageParam: 0, queryFn: ({ pageParam }) => chatApi.notifications(pageParam, unread),
    getNextPageParam: last => last.hasMore ? last.page + 1 : undefined, refetchInterval: 15000,
  });
  const read = useMutation({
    mutationFn: chatApi.readNotification,
    onSuccess: item => {
      cache.setQueryData<number>([...prefix, 'count'], old => old == null ? old : Math.max(0, old - 1));
      void cache.invalidateQueries({queryKey: [...prefix, 'count']});
      // Keep the expanded row readable until collapse, even in the unread filter.
      cache.setQueriesData<InfiniteData<InboxPage>>({ queryKey: [...prefix, 'list'] }, data => {
        if (!data?.pages.some(page => page.items.some(row => row.id === item.id && !row.readAt))) return data;
        return { ...data, pages: data.pages.map(page => ({
          ...page, unreadCount: page.unreadCount == null ? undefined : Math.max(0, page.unreadCount - 1),
          items: page.items.map(row => row.id === item.id ? item : row),
        })) };
      });
      void cache.invalidateQueries({ queryKey: prefix, refetchType: unread ? 'none' : 'active' });
    },
    onError: error => {
      if (error instanceof ApiError && [403, 404].includes(error.status)) {
        setOpen(null);
        cache.removeQueries({ queryKey: prefix });
        void query.refetch();
      }
    },
  });
  const bulk=useMutation({
    mutationFn:(through:string)=>chatApi.readAllNotifications(through),
    onSuccess:async()=>{setOpen(null);await cache.invalidateQueries({queryKey:prefix});},
  });
  const openedViaBell=useRef<string|undefined>(undefined);
  useEffect(()=>{
    if (!notice || openedViaBell.current===notice || query.isError) return;
    const item=query.data?.pages.flatMap(p=>p.items).find(n=>n.id===notice);
    if (!item) return;
    openedViaBell.current=notice;
    if(!item.readAt) read.mutate(item.id);
  },[notice,query.data,query.isError,read]);
  const [delivery, setDelivery] = useState<{ id: string; items: PushDeliveryState[] } | null>(null);
  const [deliveryError, setDeliveryError] = useState('');
  const showDelivery = async (id: string) => {
    setDeliveryError('');
    try { setDelivery({ id, items: await pushApi.deliveries(id) }); }
    catch (error) { setDelivery(null); setDeliveryError(errorText(error)); }
  };
  const pages = query.isError ? undefined : query.data?.pages;
  const items = pages?.flatMap(page => page.items) ?? [];
  const rows = [...new Map(items.map(item => [item.id, item])).values()].filter(item => !unread || !item.readAt || open === item.id);
  const binding = getAuthSessionBinding();
  const { privateGate } = useAuth();
  const ids = role === 'STUDENT' && !privateGate ? rows.filter(scheduleNotice).map(row=>row.relatedEntityId!) : [];
  const schedules = useQuery({
    queryKey: [...prefix,'proposal-names',ids], enabled: !!actor && ids.length > 0,
    gcTime: 0, retry: false, refetchOnReconnect:'always',
    queryFn: async ({signal}) => {
      const proposals = await readPlannerProposals(actor,binding,signal,ids);
      return new Map(proposals.map(p=>[p.proposalId,p]));
    },
  });
  const count = pages?.[0]?.unreadCount ?? (pages && !query.hasNextPage ? rows.filter(row => !row.readAt).length : null);
  const now = usePlannerClock().getTime();
  const today = formatInstantDateVietnam(new Date(now).toISOString());
  const yesterday = formatInstantDateVietnam(new Date(now - 86400000).toISOString());
  return <SafeAreaView edges={['top']} style={inbox.screen}>
    <ScrollView testID="chat-notifications" style={inbox.scroll} contentContainerStyle={inbox.content}>
      <View style={inbox.gradient} pointerEvents="none" />
      <View style={inbox.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" style={inbox.back}
          onPress={() => screenBack(router, '/(app)/(tabs)')}><AppIcon name="back" color={colors.neutral[0]} size={22} /></Pressable>
        <Text accessibilityRole="header" style={[inbox.title,{flex:1}]}>Thông báo</Text>
      </View>
      <View style={inbox.box}>
        <View style={inbox.filters}>{[false, true].map(filter =>
          <Pressable key={String(filter)} testID={filter ? 'notifications-unread' : 'notifications-all'}
            accessibilityRole="button" accessibilityState={{ selected: unread === filter }}
            onPress={() => { setOpen(null); setUnread(filter); }} style={[inbox.filter, unread === filter && inbox.active]}>
            <Text style={[inbox.name, unread === filter && inbox.purple]}>{filter ? 'Chưa đọc' : 'Tất cả'}</Text>
            {filter && count != null && <Text style={inbox.count} accessibilityLiveRegion="polite">{count}</Text>}
          </Pressable>)}</View>
        {!!count && rows.length>0 && <Pressable accessibilityRole="button" disabled={bulk.isPending||read.isPending}
          testID="notifications-read-all" style={[inbox.filter,{alignSelf:'flex-end'}]}
          onPress={()=>bulk.mutate(rows[0].createdAt)}>
          <AppIcon name="tick" color={colors.brand[600]} size={17}/>
          <Text style={inbox.purple}>{bulk.isPending?'Đang cập nhật…':'Đánh dấu tất cả đã đọc'}</Text>
        </Pressable>}
        {bulk.isError && <Text accessibilityRole="alert" style={inbox.error}>Chưa cập nhật được. Hãy thử lại.</Text>}
        {query.isPending && <AppCard state="loading" title="Đang tải thông báo" message="Vui lòng chờ." />}
        {query.isError && <AppCard state="error" title="Không thể tải thông báo" message={errorText(query.error)} onRetry={() => query.refetch()} />}
        {read.isError && <Text accessibilityRole="alert" style={inbox.error}>{errorText(read.error)}</Text>}
        {!query.isPending && !query.isError && !rows.length && !query.hasNextPage &&
          <Text style={inbox.empty}>{unread ? 'Bạn đã đọc hết thông báo.' : 'Chưa có thông báo'}</Text>}
        {rows.map((item, i) => {
          const date = formatInstantDateVietnam(item.createdAt);
          const timestamp = parseExactInstant(item.createdAt);
          const first = i === 0 || date !== formatInstantDateVietnam(rows[i-1].createdAt);
          const expanded = open === item.id;
          const schedule = role === 'STUDENT' && scheduleNotice(item);
          const title = schedule ? 'Đề xuất lịch tập' : connectionLabel(item);
          const body = schedule ? scheduleText(item, !privateGate && schedules.isSuccess
            ? schedules.data.get(item.relatedEntityId!) : undefined,actor) ?? 'Bạn có đề xuất lịch tập từ HLV' : item.body;
          const chat = item.eventType === 'CHAT_MESSAGE';
          const time = timestamp === null ? UNKNOWN_TIME_LABEL : notificationTime.format(timestamp);
          const fresh = !item.readAt;
          return <View key={item.id}>
            {first && date && <Text accessibilityRole="header" style={inbox.day}>{date === today ? 'Hôm nay' : date === yesterday ? 'Hôm qua' : date}</Text>}
            <Pressable accessibilityRole="button" accessibilityState={{expanded}} testID={'notification-' + item.id}
              accessibilityLabel={`${fresh ? 'Chưa đọc' : 'Đã đọc'}. ${title}. ${body}. ${time}`}
              onPress={() => {
                setOpen(expanded ? null : item.id);
                setDeliveryError('');
                if (!expanded && fresh) read.mutate(item.id);
                if (unread && expanded && !fresh) void query.refetch();
              }} style={[inbox.row, !first && inbox.line]}>
              <View style={[inbox.kind, chat && inbox.chat]}>
                <AppIcon name={chat ? 'chat' : 'calendar'} size={19} color={chat ? colors.dashboard.weight : colors.brand[700]} />
              </View>
              <View style={{flex: 1, gap: 4}}>
                <View style={inbox.rowHead}>
                  <Text style={[inbox.name, {flex: 1}, fresh && inbox.bold]}>{title}</Text>
                  <UnreadDot fresh={fresh} />
                </View>
                <Text style={inbox.body}>{body}</Text>
                <View style={inbox.rowHead}><Text style={inbox.time}>{time}</Text>
                  <View style={{transform: [{rotate: expanded ? '-90deg' : '90deg'}]}}><AppIcon name="chevron" size={16} color={colors.dashboard.trendText} /></View>
                </View>
              </View>
            </Pressable>
            {expanded && <View style={inbox.details}>
              {deliveryError ? <Text accessibilityRole="alert" style={inbox.error}>{deliveryError}</Text> : null}
              {chat && <AppButton label="Mở tin nhắn" variant="secondary" onPress={() => router.push((item.chat ? `/${item.chat.channel === 'SOCIAL' ? 'social-chat' : 'chat'}/${item.chat.conversationId}` : '/chat') as never)} />}
              {item.eventType === 'FRIEND_REQUEST' && item.relatedEntityId && <AppButton label="Xem lời mời" onPress={() => router.push(`/messages?invitation=${encodeURIComponent(item.relatedEntityId!)}&invitationType=friend` as never)} />}

              {delivery?.id === item.id ? <Text style={[styles.body, { color: theme.textSecondary }]}>
                {delivery.items.length ? delivery.items.map(state => ({
                  QUEUED: 'Đang chờ', TICKET_ACCEPTED: 'Expo đã nhận', PROVIDER_ACCEPTED: 'Nhà cung cấp đã nhận',
                  DEVICE_ACKNOWLEDGED: 'Ứng dụng trên thiết bị đã xác nhận', FAILED: 'Gửi thất bại', SKIPPED: 'Không gửi do quyền/tùy chọn',
                }[state.status])).join(', ') : 'Không có thiết bị được bật thông báo đẩy khi sự kiện xảy ra.'}
              </Text> : null}
              {role === 'TRAINER' && item.relatedEntityType === 'PLANNED_WORKOUT' && item.relatedEntityId
                ? <AppButton label="Mở không gian Học viên để xem buổi tập đã hủy" variant="secondary" onPress={() => router.push('/coaching' as never)} /> : null}
              {role === 'STUDENT' && item.relatedEntityType === 'PLANNED_WORKOUT' && item.relatedEntityId
                ? <AppButton label="Xem buổi tập đã lên lịch" variant="secondary" onPress={() => router.push(`/workouts/schedule/${item.relatedEntityId}` as never)} /> : null}
              {role === 'STUDENT' && item.relatedEntityType === 'WORKOUT_SCHEDULE_PROPOSAL' && item.relatedEntityId
                ? <AppButton label="Xem đề xuất lịch tập" variant="secondary" onPress={() => router.push(`/workout-schedule-proposals/${item.relatedEntityId}` as never)} /> : null}
              {role === 'STUDENT' && item.relatedEntityType === 'WORKOUT_CHANGE_PROPOSAL' && item.relatedEntityId
                ? <AppButton label="Xem đề xuất đổi lịch tập" variant="secondary" onPress={() => router.push(`/workout-change-proposals/${item.relatedEntityId}` as never)} /> : null}
              {item.relatedEntityType === 'COACHING_REQUEST' && item.relatedEntityId
                ? <AppButton label="Xem yêu cầu huấn luyện" variant="secondary" onPress={() => router.push((connectionNotice(item)?destination(item):`/coaching/${item.relatedEntityId}`) as never)} /> : null}
              {item.relatedEntityType === 'COACHING_RESUME_REQUEST'
                ? <AppButton label="Xem quan hệ huấn luyện" variant="secondary" onPress={() => router.push('/coaching' as never)} /> : null}
              <Pressable accessibilityRole="button" style={{minHeight:44,justifyContent:'center',alignSelf:'center'}} onPress={()=>void showDelivery(item.id)}>
                <Text style={inbox.time}>Thông tin gửi đến thiết bị</Text>
              </Pressable>
              {fresh && read.isError && <AppButton label="Đánh dấu thông báo đã đọc" onPress={() => read.mutate(item.id)} />}
            </View>}
          </View>;
        })}
        {query.hasNextPage && !query.isError && <AppButton label="Tải thêm" variant="secondary" disabled={query.isFetching || read.isPending}
          onPress={async () => {
            // Read items leave the unread feed, shifting subsequent page offsets.
            if (unread && items.some(item => item.readAt)) {
              const fresh = await query.refetch();
              if (fresh.isError || !fresh.data?.pages.at(-1)?.hasMore) return;
            }
            await query.fetchNextPage();
          }} />}
      </View>

    </ScrollView>
  </SafeAreaView>;
}

const inbox = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.brand[500] },
  scroll: { flex: 1, backgroundColor: colors.neutral[50] },
  content: { width: '100%', maxWidth: layout.prototypeContentMaxWidth, alignSelf: 'center', padding: 18, paddingTop: 12, paddingBottom: 44, gap: 14 },
  gradient: { position: 'absolute', top: 0, left: 0, right: 0, height: 265, backgroundImage: `linear-gradient(180deg, ${colors.brand[500]} 0%, ${colors.dashboard.gradientTop} 24%, ${colors.dashboard.gradientMid} 52%, ${colors.dashboard.gradientEnd} 80%, ${colors.neutral[50]} 100%)` },
  header: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.dashboard.bellSurface, alignItems: 'center', justifyContent: 'center' },
  title: { ...typography.h2, color: colors.neutral[0] },
  box: { borderRadius: 20, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 12, backgroundColor: colors.neutral[0] },
  filters: { flexDirection: 'row', gap: 22, flexWrap: 'wrap', borderBottomWidth: 1, borderColor: colors.neutral[200] },
  filter: { flexDirection: 'row', alignItems: 'center', minHeight: 46, gap: 6, borderBottomWidth: 2, borderColor: 'transparent' },
  active: { borderColor: colors.brand[500] },
  purple: { color: colors.brand[700] },
  count: { ...typography.caption, paddingHorizontal: 7, paddingVertical: 2, backgroundColor: colors.brand[50], color: colors.brand[700], borderRadius: 12, overflow: 'hidden' },
  day: { ...typography.label, fontSize: 13, color: colors.dashboard.trendText, marginTop: 18 },
  row: { flexDirection: 'row', gap: 10, paddingVertical: 14 },
  line: { borderTopWidth: 1, borderColor: colors.neutral[200] },
  kind: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand[50] },
  chat: { backgroundColor: colors.dashboard.weightSoft },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  name: { ...typography.label, fontSize: 15, color: colors.neutral[700] },
  bold: { fontWeight: '700', color: colors.neutral[900] },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brand[500] },
  body: { ...typography.bodySmall, color: colors.neutral[700] },
  time: { ...typography.caption, color: colors.dashboard.trendText },
  details: { gap: 6, paddingBottom: 8 },
  empty: { ...typography.bodySmall, color: colors.dashboard.trendText, paddingVertical: 28, textAlign: 'center' },
  error: { ...typography.bodySmall, color: colors.danger[700], paddingVertical: 10 },
});

const messenger = StyleSheet.create({
  search: { ...typography.body, minHeight: 48, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14 },
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.neutral[200] },
  name: { ...typography.label, color: colors.neutral[900] },
  meta: { ...typography.caption, color: colors.neutral[500], marginTop: 4 },
  arrow: { fontSize: 24, color: colors.brand[300] },
});
