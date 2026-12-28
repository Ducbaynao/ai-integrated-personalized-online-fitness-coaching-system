import { SafeAreaView, ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import {FilterRail,Reveal,ThreadRow,useArrivals} from './ChatMotion';
import { useCoachingReceipts } from './useCoachingReceipts';
import { CoachingActions } from '../coaching/CoachingActions';
import { FriendCoaching } from './FriendCoaching';
import {useReadingFocus} from './useReadViewport';
import {useInboxMarks} from './InboxMarks';
import {Starters,useThreadTools} from './ThreadTools';
import { clearPendingCoachingQrIntent } from '@/features/coaching/pendingQrIntent';
import { ContactCard, InvitationCard, coachingInvite, type Invite, type Decision } from './ConnectionCards';
import { inboxTime } from './chatMessageTime';
import { InvitationContext, matchesConversation, usableContact, useConnectionList, useDelayedName, reconcileConnections } from './connectionData';
import { sharingNotice } from '@/features/coaching/coachingMessages';
import { spacing } from '@/design-system/tokens/spacing';
import { ConversationHeader, ConversationStatus, ChatAvatar as Avatar, conversationUi as threadUi } from './ConversationUi';
import { OlderMessagesStatus } from './OlderMessagesStatus';
import { chatReadIsUsable } from './chatReadState';
import { ConversationDetails, UnblockButton } from "./ConversationDetails";
import { ChatTextEntry } from './ChatTextEntry';
import { useChatScroll } from './useChatScroll';
import { ApiError } from '@/types/auth';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet } from 'react-native';

import { useLocalSearchParams, useFocusEffect, useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useFrozenAction } from '@/features/shared/useFrozenAction';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { lightSemanticColors as c } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { socialChatApi as api, type Identification, type SocialPerson, type SocialConnection, type SocialThread, type SocialMessage } from '@/services/socialChatApi';
import { formatInstantVietnam } from '@/localization/instantDisplay';
import type { CoachingPeriod, CoachingRelationship } from '@/types/coaching';
import { chatApi, type ChatConversation } from '@/services/chatApi';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { CoachingQrMatrixView } from '@/features/coaching/components/CoachingQrMatrixView';
import { parseScannedQr, encodeQrMatrixToPngBytes } from '@/features/coaching/coachingQrCodec';
import { useCoachingQrImageExport } from '@/features/coaching/useCoachingQrImageExport';
import { useChatDiagnosticTrace } from './chatDiagnostics';
import { queryReadScope } from '@/features/shared/queryReadScope';
import { participantSearch } from './chatParticipants';
import { ChatContentCard } from './ChatContentCard';
import { ChatContentComposer } from './ChatContentComposer';
import { useChatUpdates } from './useChatUpdates';
import { MessageBubble } from './MessageBubble';

function normalizeSearch(value: string) {
  return participantSearch(value).trim().replace(/\s+/g, ' ');
}
function useSession(subject: string) {
  const { user, activeCapability } = useAuth(); const b = getAuthSessionBinding();
  const actor = user?.id ?? ''; const role = activeCapability ?? 'STUDENT';
  const identity = `${actor}:${role}:${b.authEpoch}:${b.capabilityEpoch}`;
  const live = useDiaryScope(`social:${identity}:${subject}`);
  const key = useMemo(() => ['social', actor, b.authEpoch, b.capabilityEpoch, subject] as const,
    [actor, b.authEpoch, b.capabilityEpoch, subject]);
  return { actor, role, identity, live, binding: b, key };
}
export function MessengerScreen() {
  const { user, activeCapability } = useAuth(); const b = getAuthSessionBinding();
  return <MessengerSession key={`${user?.id}:${activeCapability}:${b.authEpoch}:${b.capabilityEpoch}`} />;
}
// Count in server cursor order before filtering. Appending an overlapping page
// must not renumber an earlier result or merge periods belonging to one person.
function historyMarkers(rows: ChatConversation[], periods: CoachingPeriod[], actor: string) {
  const byPeriod = new Map(periods.map(period => [period.id, period]));
  const counts = new Map<string, number>();
  const markers = new Map<string, string>();
  for (const row of rows) {
    if (row.sendAllowed) continue;
    const period = byPeriod.get(row.coachingPeriodId);
    const start = row.studentId === actor && period?.mode === 'HUMAN_COACH' && period.trainerId === row.trainerId
      ? formatInstantVietnam(period.startedAt) : null;
    const created = formatInstantVietnam(row.createdAt);
    const updated = formatInstantVietnam(row.updatedAt);
    const stamp = start ? 'Bắt đầu kỳ ' + start : created ? 'Tạo hội thoại ' + created : updated ? 'Cập nhật ' + updated : '';
    const bucket = JSON.stringify([normalizeSearch(row.counterpartyName || 'Hội thoại huấn luyện'), stamp]);
    const ordinal = (counts.get(bucket) ?? 0) + 1;
    counts.set(bucket, ordinal);
    markers.set(row.id, stamp ? stamp + (ordinal > 1 ? ' · Số ' + ordinal : '') : 'Hội thoại ' + ordinal);
  }
  return markers;
}

function acceptedDirect(row: SocialThread, actor: string, friendIds: Set<string>) {
  if (row.kind !== 'DIRECT') return false;
  const peers = row.members.filter(person => person.id !== actor);
  return peers.length === 1 && friendIds.has(peers[0].id);
}

function MessengerSession() {
  const session = useSession('inbox'); const { actor, role, live } = session;
  const router = useRouter(); const cache = useQueryClient();
  const dialogues = useQuery({queryKey:['chat',actor,role,...session.key.slice(2),'dialogues'],
    queryFn:()=>chatApi.dialogues({...session.binding,shouldContinue:live}),gcTime:0,refetchInterval:15000,enabled:!!actor});
  const pairs = !dialogues.isError && Array.isArray(dialogues.data) ? dialogues.data : [];
  const marks=useInboxMarks(actor,role,session.binding,live,pairs);
  const online = useChatUpdates(actor, role, undefined, marks.onInbox) ?? [];
  const [search, setSearch] = useState('');
  const { user, sessionCapability } = useAuth();
  const canCoach = (sessionCapability ?? role) === 'TRAINER' && user?.capabilities?.canCoach === true;
  const [selection, select] = useState('Tất cả');
  const category = selection === 'Học viên' && !canCoach ? 'Tất cả' : selection;
  const { qr, code, invitation, invitationType } = useLocalSearchParams<{ qr?: string; code?: string; invitation?: string; invitationType?:string }>();
  const [panel, setPanel] = useState<'qr' | 'friends' | null>(null);
  const [focusId,focusInvite] = useState<string>();
  type InvitationType = 'friend' | 'coaching' | 'unknown';
  const [focusType,setFocusType] = useState<InvitationType>('unknown');
  const [sent,showSent] = useState(false);
  const [cancelId,prepareCancel]=useState<string>();
  const [decision,confirm] = useState<Decision>();
  const [connected,setConnected] = useState<{id:string;name:string}>();
  const [feedback,notify] = useState('');
  const [sentId,setSentId]=useState<string>();
  const [sentAt,recordSent]=useState(0);
  const openInvites = (outgoing:boolean, id?:string, kind:InvitationType='coaching') => {
    setFocusType(kind);
    focusInvite(id); showSent(outgoing); setPanel('friends');
  };
  const [lastInvite,setLastInvite] = useState<string>();
  if (invitation !== lastInvite) {
    setLastInvite(invitation);
    if (typeof invitation==='string' && /^[a-f0-9-]{36}$/i.test(invitation)) {
      openInvites(false,invitation,invitationType==='friend'||invitationType==='coaching'?invitationType:'unknown');
    }
  }
  useEffect(()=>{
    if(invitation) router.setParams({invitation:undefined,invitationType:undefined});
  },[invitation,router]);
  useEffect(()=>{
    if(!feedback && !connected && !sentId) return;
    const timer=setTimeout(()=>{notify('');setConnected(undefined);setSentId(undefined);},6000);
    return ()=>clearTimeout(timer);
  },[feedback,connected,sentId]);
  const [external, setExternal] = useState<string>();
  const [scannerId, setScannerId] = useState(0);
  const consumed = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (qr !== '1') { consumed.current = null; return; }
    const incoming = code === undefined ? undefined
      : typeof code === 'string' && /^(?:[A-Za-z0-9_-]{32}|[0-9a-f]{48})$/.test(code) ? code : 'invalid';
    if (consumed.current === (incoming ?? 'camera')) return;
    consumed.current = incoming ?? 'camera';
    clearPendingCoachingQrIntent();
    setExternal(incoming);
    setScannerId(id => id + 1);
    setPanel('qr');
    // Consume once so opening the same link again starts a fresh preview.
    router.setParams({qr: undefined, code: undefined});
  }, [qr, code, router]);
  const action = useFrozenAction(live);
  const threads = useInfiniteQuery({
    queryKey: [...session.key, 'threads'],
    initialPageParam: { page: 0, cursor: null as string | null },
    queryFn: ({ pageParam }) => api.threads(pageParam.cursor ? pageParam : pageParam.page, live),
    getNextPageParam: page => page.hasMore ? { page: page.page + 1, cursor: page.nextCursor ?? null } : undefined,
    enabled: !!actor, gcTime: 0, refetchInterval: 15000,
  });
  const friends = useQuery({ queryKey: [...session.key, 'connections'], queryFn: () => api.connections(live), enabled: !!actor, gcTime: 0, refetchInterval: 15000 });
  useFocusEffect(useCallback(() => {
    void cache.invalidateQueries({queryKey: ['social', actor]});
  }, [cache, actor]));
  const coach = useQuery({ queryKey: [...session.key, 'coach-current'], queryFn: ({ signal }) => coachingApi.getCurrentContext(queryReadScope(session.binding, signal)), enabled: !!actor && !canCoach && role === 'STUDENT', gcTime: 0 });
  const coachingThreads = useInfiniteQuery({
    queryKey: ['chat', actor, role, ...session.key.slice(2), 'coaching-threads'],
    initialPageParam: { page: 0, cursor: null as string | null },
    queryFn: ({ pageParam, signal }) => chatApi.conversations(pageParam.page, queryReadScope(session.binding, signal), pageParam.cursor),
    getNextPageParam: page => page.hasMore ? { page: page.page + 1, cursor: page.nextCursor ?? null } : undefined,
    enabled: !!actor, gcTime: 0, refetchInterval: 15000,
  });
  const connections = chatReadIsUsable(friends) ? friends.data ?? [] : [];
  const accepted = connections.filter(row => row.status === 'ACCEPTED');
  const candidates = useQuery({
    queryKey: [...session.key, 'find', search.trim()], gcTime: 0,
    enabled: category === 'Bạn bè' && search.trim().length >= 3,
    queryFn: () => api.people(search.trim(), live),
  });
  const pending = connections.filter(row => row.status === 'PENDING');
  const scopeRole = canCoach ? 'TRAINER' : role;
  const received = useConnectionList(actor,scopeRole,'INCOMING');
  const outgoing = useConnectionList(actor,scopeRole,'OUTGOING');
  const term = useDelayedName(canCoach ? search : '');
  const directory = useConnectionList(actor,scopeRole,'contacts',term);
  // Untyped links from earlier versions may refer to a social connection.
  const coachingTarget = !!focusId && panel==='friends' && (focusType==='coaching' ||
    (focusType==='unknown' && !friends.isError && !!friends.data && !friends.isFetching &&
      !connections.some(friend=>friend.id===focusId)));
  const target = useQuery({
    queryKey:['connection-target',actor,session.identity,focusType,focusId],gcTime:0,retry:false,
    enabled: coachingTarget,
    queryFn:({signal})=>coachingApi.getRelationship(focusId!,queryReadScope(session.binding,signal)),
  });
  const targetRow=!coachingTarget || target.isError || !focusId || target.data?.relationship?.id!==focusId?null:target.data.relationship;
  const resolvedInvite = targetRow && targetRow.status !== 'PENDING' ? targetRow : null;
  const acceptedRow=directory.rows.find(r=>r.id===sentId && usableContact(r,actor));
  if(acceptedRow && acceptedRow.id!==connected?.id){
    setConnected({id:acceptedRow.id,name:acceptedRow.counterparty.displayName});setSentId(undefined);notify('');
  }
  if(sentId && outgoing.dataUpdatedAt>sentAt && !outgoing.isFetching && !outgoing.isError &&
    !outgoing.hasNextPage && !outgoing.rows.some(r=>r.id===sentId) && feedback) notify('');
  const requests = [...received.rows, ...outgoing.rows].filter(r=>r.status==='PENDING' &&
    !directory.rows.some(active=>active.id===r.id && active.status==='ACTIVE' && active.version>=r.version) &&
    !(coachingTarget && focusId===r.id));
  // Eligibility can change without a relationship version change.
  const listed = coachingTarget ? [...received.rows,...outgoing.rows].find(r=>r.id===focusId) : undefined;
  if(targetRow?.status==='PENDING' && (!listed || listed.version<=targetRow.version) &&
    !directory.rows.some(active=>active.id===focusId && active.version>=targetRow.version)) {
    const denied=target.isFetching || (listed?.canAccept===false && listed.version===targetRow.version);
    requests.unshift(denied?{...targetRow,canAccept:false}:targetRow);
  }
  const invites: Invite[] = [
    ...requests.map(r=>coachingInvite(r,actor)),
    ...pending.map(friend=>({friend,id:friend.id,name:friend.person.displayName,incoming:friend.incoming,coach:!!friend.person.canCoach})),
  ];
  const incoming = invites.filter(r=>r.incoming).sort((a,b)=>Number(a.relation?.canAccept===false)-Number(b.relation?.canAccept===false));
  const sentRows = invites.filter(r=>!r.incoming);
  const highlighted = incoming[0] ?? sentRows.find(r=>r.id===sentId) ?? sentRows[0];
  const cancellation=cancelId && sentRows.find(item=>item.id===cancelId);
  if(cancellation && !decision){
    prepareCancel(undefined);
    confirm({row:cancellation,action:'cancel'});
  }
  const {visible} = React.useContext(InvitationContext);
  const shown = !panel && !decision ? highlighted?.id : panel==='friends' && !sent ? focusId ?? incoming[0]?.id : '';
  useEffect(()=>{visible(shown??'');return ()=>visible('');},[visible,shown]);
  const badge = received.hasNextPage || received.isError || friends.isError ? (incoming.length ? '•' : '') : incoming.length || '';
  const shownInvites = [...(sent ? sentRows : incoming)].sort((a,b)=>Number(b.id===focusId)-Number(a.id===focusId));
  const invitePage=sent?outgoing:received;
  const bySource = new Map(pairs.flatMap(pair=>pair.sources.map(source=>[source,pair] as const)));
  function unified<T extends ChatConversation|SocialThread>(row:T):T {
    const pair=bySource.get(row.id);
    return pair ? {...row,lastMessage:pair.lastMessage,lastMessageAt:pair.lastMessageAt,unread:pair.unread} : row;
  }
  const rawRows = chatReadIsUsable(threads) ? [...new Map((threads.data?.pages.flatMap(page => page.items) ?? []).map(row => [row.id, row])).values()] : [];
  const rows = rawRows.map(unified);
  const refresh = async () => { await Promise.all([
    cache.invalidateQueries({ queryKey: ['social', actor] }),
    cache.invalidateQueries({ queryKey: ['chat', actor, role, 'notifications'] }),
  ]); };
  const open = (person: SocialPerson) => { const body = { userId: person.id, commandKey: createCommandKey() }; action.run(() => api.open(body, live), async result => { await refresh(); if (live()) { setPanel(null); router.push(`/social-chat/${result.id}` as never); } }); };
  const decide = (row: SocialConnection, decision: string) => {
    const body = { action: decision, expectedVersion: row.version, commandKey: createCommandKey() };
    action.run(async () => {
      try { return await api.decide(row.id, body, live); }
      finally { if (live()) void refresh(); }
    }, () => undefined);
  };
  const commitDecision = ({row,action:choice}:Decision) => {
    const current = invites.find(item=>item.id===row.id);
    if (!current || current.incoming!==row.incoming || current.relation?.version!==row.relation?.version ||
        current.friend?.version!==row.friend?.version || (choice==='accept' && current.relation && !current.relation.canAccept)) {
      confirm(undefined);notify('Lời mời đã thay đổi.');return;
    }
    if (row.friend) { decide(row.friend,choice.toUpperCase());confirm(undefined);return; }
    const rel=row.relation!;
    const key=createCommandKey();
    const scope={...session.binding,shouldContinue:live};
    action.run(async()=>{
      try {
        // A successful write is authoritative. Background reads refresh the period and grants separately.
        return await coachingApi.relationshipAction(rel.id,choice,rel.version,undefined,key,scope);
      } catch(error) {
        if(!live())throw error;
        const fresh=await coachingApi.getRelationship(rel.id,scope).catch(()=>null);
        if(!fresh?.relationship || fresh.relationship.id!==rel.id || fresh.relationship.status==='PENDING') throw error;
        return fresh;
      } finally { if(live()) reconcileConnections(cache,actor); }
    },result=>{
      if(!live())return;
      confirm(undefined); setPanel(null);focusInvite(undefined);
      setSentId(undefined);
      if(result.relationship?.id===rel.id && result.relationship.status==='ACTIVE') {
        setConnected({id:rel.id,name:row.name});notify('');
      }
      else notify(result.relationship?.status==='CANCELLED'?'Đã hủy lời mời':result.relationship?.status==='REJECTED'?'Đã từ chối':'Lời mời đã thay đổi.');
    });
  };
  const request = (person: SocialPerson) => {
    const body = { userId: person.id, commandKey: createCommandKey() };
    action.run(() => api.request(body, live), async () => {
      await refresh();
      if (live()) openInvites(true,undefined,'friend');
    });
  };
  const filter = normalizeSearch(search);
  const friendIds = new Set(accepted.map(connection => connection.person.id));
  const followOnly=category==='Cần phản hồi';
  const unreadOnly = category === 'Chưa đọc' || followOnly;
  const markKey=(row:ChatConversation|SocialThread)=>('kind' in row?'social.':'coach.')+(bySource.get(row.id)?.id??row.id);
  const socialMatches = category === 'Học viên' || category === 'HLV' ? [] : rows
    .filter(row => followOnly ? marks.has(markKey(row),'follow') : unreadOnly ? !!row.unread : category === 'Tất cả' || acceptedDirect(row, actor, friendIds))
    .filter(row => normalizeSearch(row.title).includes(filter)
    || row.members.some(person => person.id !== actor && normalizeSearch(person.displayName).includes(filter)));
  const coachingPages = chatReadIsUsable(coachingThreads) ? coachingThreads.data?.pages : undefined;
  const loadedCoaching = useMemo(() => [...new Map((coachingPages?.flatMap(page => page.items) ?? [])
    .map(row => [row.id, row])).values()], [coachingPages]);
  const available = new Set([...loadedCoaching,...rows].map(row=>row.id));
  const preferred = (id:string) => {
    const pair=bySource.get(id);
    return !pair || (available.has(pair.id)?pair.id:pair.sources.find(source=>available.has(source)))===id;
  };
  const coachingRows = loadedCoaching.map(unified);
  const historyIds = coachingRows.filter(row => !row.sendAllowed && row.studentId === actor).map(row => row.coachingPeriodId);
  // /periods/me is student-only. Never block the inbox on this optional metadata.
  const periodHistory = useQuery<CoachingPeriod[]>({
    queryKey: ['chat', actor, role, ...session.key.slice(2), 'inbox-periods', historyIds],
    enabled: !!actor && role === 'STUDENT' && historyIds.length > 0,
    staleTime: 60000, gcTime: 0, retry: false,
    // MessengerSession remounts on account, role or auth epoch change.
    placeholderData: previous => previous,
    queryFn: async ({signal}) => {
      const scope = queryReadScope(session.binding, signal);
      const missing = new Set(historyIds);
      const result: CoachingPeriod[] = [];
      // Bound lookups even if an older period is unavailable.
      for (let page = 0; missing.size && page < (coachingPages?.length ?? 0); page++) {
        const {items} = await coachingApi.getPeriods(page, 100, scope);
        for (const period of items) if (missing.delete(period.id)) result.push(period);
        if (items.length < 100) break;
      }
      return result;
    },
  });
  const periods = chatReadIsUsable(periodHistory) ? periodHistory.data : undefined;
  const markers = historyMarkers(coachingRows, periods ?? [], actor);
  const matchingPeriods = coachingRows.filter(row=>preferred(row.id)).filter(row => followOnly ? marks.has(markKey(row),'follow') : unreadOnly ? !!row.unread : category === 'Tất cả' || (category === 'Học viên' && row.trainerId === actor) || (category === 'HLV' && row.studentId === actor)).filter(row => normalizeSearch(row.counterpartyName || 'Hội thoại huấn luyện').includes(filter));
  const currentCoach = !canCoach && !coach.isError && coach.data?.relationship?.status === 'ACTIVE' &&
    coach.data.relationship.studentId===actor && coach.data.currentPeriod?.relationshipId===coach.data.relationship.id &&
    coach.data.currentPeriod.mode === 'HUMAN_COACH' && !coach.data.currentPeriod.endedAt
    && coach.data.currentPeriod.trainerId === coach.data.relationship.trainerId ? coach.data.relationship.counterparty : null;
  const contacts = friends.isError ? [] : accepted.map(row => row.person);
  const directContacts = new Set(rows.filter(row => row.kind === 'DIRECT').flatMap(row => row.members.filter(person => person.id !== actor).map(person => person.id)));
  // Connections are independent of inbox pagination. A real thread takes
  // precedence as soon as its page arrives, without revealing hidden history.
  const restricted = category === 'Tất cả'
    ? connections.filter(row => row.status === 'BLOCKED' && row.blockedByMe
      && !directContacts.has(row.person.id) && normalizeSearch(row.person.displayName).includes(filter))
    : [];
  const eligible=directory.rows.filter(row=>usableContact(row,actor));
  const official = new Map(eligible.map(row=>[row.counterparty.userId,row]));
  const officialIds = new Set([...official.keys(),...coachingRows.filter(r=>r.sendAllowed).map(r=>actor===r.studentId?r.trainerId:r.studentId)]);
  if(currentCoach) officialIds.add(currentCoach.userId);
  const contactMatches = unreadOnly || category === 'Học viên' || category === 'HLV' ? [] : contacts.filter(person => !officialIds.has(person.id) && !directContacts.has(person.id) && !pairs.some(p=>p.peer===person.id && p.sources.some(source=>available.has(source))) && normalizeSearch(person.displayName).includes(filter));
  const coachingMatches=matchingPeriods.filter(row=>row.sendAllowed || unreadOnly ||
    !bySource.has(row.id) || !officialIds.has(row.studentId===actor?row.trainerId:row.studentId));
  const justConnected = eligible.find(r=>r.studentId!==actor && r.id===connected?.id && !coachingRows.some(thread=>matchesConversation(r,thread)));
  const newContacts = eligible.filter(row=>(category==='Tất cả' || category==='Học viên' && row.trainerId===actor ||
      category==='HLV' && row.studentId===actor) && normalizeSearch(row.counterparty.displayName).includes(filter)
      && !coachingRows.some(thread=>matchesConversation(row,thread)));
  const showCoachCard = (category === 'Tất cả' || category==='HLV') && !!currentCoach &&

    !coachingRows.some(row => row.coachingPeriodId === coach.data?.currentPeriod?.id && row.studentId===actor && row.trainerId===currentCoach.userId)
    && normalizeSearch(currentCoach.displayName).includes(filter);
  const threadOnline = (members: SocialPerson[]) => members.some(person => person.id !== actor && online.includes(person.id));
  const coachPerson = (category === 'Tất cả' || category==='HLV') && currentCoach && { id: currentCoach.userId, displayName: currentCoach.displayName };
  const allContacts = coachPerson && !contacts.some(person => person.id === coachPerson.id) ? [...contacts, coachPerson] : contacts;
  const pickerLabel = (person: SocialPerson) => {
    const matches = allContacts.filter(other => normalizeSearch(other.displayName) === normalizeSearch(person.displayName));
    return matches.length > 1 ? `${person.displayName} · ${matches.map(other => other.id).sort().indexOf(person.id) + 1}` : person.displayName;
  };
  const allThreads=[...coachingRows,...rows].filter(row=>preferred(row.id));
  const visibleSocial = socialMatches.filter(row=>{
    if(row.kind!=='DIRECT') return true;
    const id=row.members.find(person=>person.id!==actor)?.id;
    if(!id) return true;
    return preferred(row.id) && (unreadOnly || !officialIds.has(id));
  });
  const menuRow=allThreads.find(row=>markKey(row)===marks.menu);
  const followCount=allThreads.filter(row=>marks.has(markKey(row),'follow')).length;
  const [selectedThread,selectThread]=useState<string>();
  const selectedRow=allThreads.find(row=>row.id===selectedThread);
  const [coachInfo,setCoachInfo]=useState(false);
  const pinned = (row: ChatConversation | SocialThread) =>
    !('kind' in row) && !!currentCoach && row.studentId === actor && !!row.sendAllowed &&
    row.trainerId === currentCoach.userId && row.coachingPeriodId === coach.data?.currentPeriod?.id;
  const principal=coachingRows.find(pinned);
  const coachPair=currentCoach ? pairs.find(d=>d.peer===currentCoach.userId) : undefined;
  const coachInfoButton = <Pressable accessibilityRole="button" accessibilityLabel="Chi tiết trò chuyện với HLV" onPress={()=>setCoachInfo(true)} style={s.infoButton}><AppIcon name="info" size={22} color="#08746D"/></Pressable>;
  const filters=canCoach ? ['Tất cả','Chưa đọc','Học viên','Bạn bè'] : ['Tất cả','Chưa đọc','HLV','Bạn bè'];
  const findingFriends = category === 'Bạn bè' && search.trim().length >= 3;
  const suggestions = findingFriends && !candidates.isError
    ? candidates.data?.filter(p => !connections.some(row => row.person.id === p.id)) ?? [] : [];
  const searchComplete = !findingFriends || (candidates.isSuccess && !suggestions.length);
  const complete = (unreadOnly || (!directory.isPending && !directory.hasNextPage && !directory.isError && (!canCoach || term===search.trim().slice(0,120)) && !newContacts.length)) && threads.isSuccess && coachingThreads.isSuccess && !threads.hasNextPage && !coachingThreads.hasNextPage;
  return <SafeAreaView edges={['top']} style={s.screen}><ScrollView contentContainerStyle={s.inbox} keyboardShouldPersistTaps="handled">
    <View style={s.head}><View style={s.headRow}><Text accessibilityRole="header" style={s.title}>Tin nhắn</Text><View style={s.headActions}><Pressable testID="messenger-friends" accessibilityRole="button" style={s.icon}
      accessibilityLabel={badge ? `Lời mời (${badge})` : 'Lời mời'}
      onPress={() => { openInvites(!incoming.length && !!sentRows.length); void friends.refetch(); }}>
      <AppIcon name="invitations" size={23} color={c.primary} />
      {badge ? <Text style={[s.unread,{position:'absolute',top:0,right:0}]}>{badge}</Text> : null}
    </Pressable><Pressable testID="messenger-qr" accessibilityRole="button" accessibilityLabel="Quét QR" disabled={action.locked} onPress={() => { setExternal(undefined); setScannerId(id => id + 1); setPanel('qr'); }} style={[s.icon,s.qrIcon]}><AppIcon name="qr" size={24} color="#08746D" /></Pressable></View></View>
      <View style={s.searchBox}>
        <AppIcon name="search" size={21} color={c.textSecondary}/>
        <TextInput accessibilityLabel="Tìm người trò chuyện" placeholder={category==='Bạn bè' ? (canCoach?'Tìm học viên để kết bạn':'Tìm bạn tập hoặc HLV') : 'Tìm theo tên'} placeholderTextColor={c.textSecondary} value={search} onChangeText={setSearch} style={s.search} />
        {!!search && <Pressable accessibilityLabel="Xóa tìm kiếm" accessibilityRole="button" onPress={()=>setSearch('')} style={s.clear}>
          <AppIcon name="close" size={18} color={c.textSecondary}/>
        </Pressable>}
      </View>
    </View>
    <FilterRail index={filters.indexOf(category)} color={c.primary}>
      {filters.map(name => <Pressable key={name} accessibilityRole="button"
        accessibilityLabel={name} accessibilityState={{ selected: category === name }} onPress={() => select(name)}
        style={s.filter}>
        <Text style={{fontSize:13,fontWeight:category===name?'700':'500',color:category===name?'white':c.textSecondary}}>{name}</Text>
      </Pressable>)}
    </FilterRail>
    {(followCount>0 || followOnly) && <Pressable accessibilityRole="button" accessibilityLabel="Cần phản hồi" accessibilityState={{selected:followOnly}}
      style={{flexDirection:'row',alignItems:'center',gap:8,minHeight:44,paddingHorizontal:16,backgroundColor:followOnly?c.brandSoft:'white'}}
      onPress={()=>select(followOnly?'Tất cả':'Cần phản hồi')}>
      <AppIcon name="goal" size={18} color="#925010"/><Text style={{fontWeight:'600',color:'#925010'}}>Cần phản hồi · {followCount}</Text>
      {followOnly && <AppIcon name="close" color={c.primary}/>}
    </Pressable>}
    {!!marks.error && <Text accessibilityRole="alert" style={s.error}>{marks.error}</Text>}
    {menuRow ? marks.sheet('kind' in menuRow?menuRow.title:menuRow.counterpartyName||'Hội thoại',()=>selectThread(menuRow.id)) :
      coachPair && marks.menu==='social.'+coachPair.id && currentCoach ? marks.sheet(currentCoach.displayName,()=>setCoachInfo(true)) : null}
    {!unreadOnly && !panel && !decision && <View style={{paddingHorizontal:16,gap:6}}>
      {connected && (justConnected ?
        <ContactCard row={justConnected} actor={actor} connected online={online.includes(justConnected.counterparty.userId)}/> :
        <Reveal duration={240} scale={0.94} y={6} style={[s.row,{gap:6}]}>
          <AppIcon name="check" size={18} color="#08746D"/>
          <Text accessibilityLiveRegion="polite" style={[s.tag,s.grow]}>Đã kết nối với {connected.name}</Text>
        </Reveal>)}
      {!!feedback && !sentId && <Text accessibilityLiveRegion="polite" style={s.name}>{feedback}</Text>}
      {!!feedback && !!sentId && (!sentRows.some(r=>r.id===sentId) || !!incoming.length) && <Pressable accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}} onPress={()=>openInvites(true,sentId)}>
        <Text accessibilityLiveRegion="polite" style={s.name}>{feedback}</Text></Pressable>}
      {highlighted && <InvitationCard row={highlighted} disabled={action.locked} decide={confirm}
        open={()=>openInvites(!highlighted.incoming,highlighted.id,highlighted.friend?'friend':'coaching')}/>}
      {(invites.length>1 || received.hasNextPage || outgoing.hasNextPage) &&
        <AppButton variant="ghost" label={received.hasNextPage || outgoing.hasNextPage?'Xem tất cả lời mời':'Xem thêm '+(invites.length-1)+' lời mời'} onPress={()=>openInvites(!incoming.length)}/>}
      {(received.isError || outgoing.isError) && <Retry label="Chưa tải được lời mời huấn luyện" onPress={()=>{void received.refetch();void outgoing.refetch();}}/>}
    </View>}
    <View style={s.list}>
      {category==='Bạn bè' && search.trim().length<3 && <Text style={s.discovery}>
        {canCoach?'Nhập từ 3 ký tự để tìm học viên.':'Nhập từ 3 ký tự để tìm bạn tập hoặc HLV.'} Kết bạn chỉ để trò chuyện, không cấp quyền huấn luyện.
      </Text>}
      {findingFriends && candidates.isPending && <ActivityIndicator color={c.primary}/>}
      {findingFriends && candidates.isError &&
        <Retry label="Chưa tìm được người dùng" onPress={()=>void candidates.refetch()}/>}
      {suggestions.map(p =>
          <View style={s.row} key={p.id}><Avatar name={p.displayName} canCoach={p.canCoach}/>
            <View style={s.grow}><Text style={s.name}>{p.displayName}</Text>
              <Text style={s.preview}>{p.canCoach?'Huấn luyện viên':'Học viên'}</Text></View>
            <AppButton label="Kết bạn" variant="secondary" disabled={action.locked} onPress={() => request(p)} />
          </View>)}
      {!unreadOnly && directory.isError && <Retry label="Chưa tải được liên hệ huấn luyện" onPress={()=>void directory.refetch()}/>}
      {directory.hasNextPage && !unreadOnly && category!=='Bạn bè' && <AppButton label="Tải thêm liên hệ" variant="ghost" loading={directory.isFetchingNextPage} onPress={()=>void directory.fetchNextPage()}/>}
      {selectedRow && <ConversationDetails actor={actor} role={role}
        title={'kind' in selectedRow ? selectedRow.title : selectedRow.counterpartyName||'Huấn luyện'}
        target={{thread:selectedRow.id,channel:'kind' in selectedRow?'SOCIAL':'COACHING',live}}
        group={'kind' in selectedRow && selectedRow.kind==='GROUP'}
        members={'kind' in selectedRow ? selectedRow.members : []}
        relationship={'kind' in selectedRow ? selectedRow.kind==='GROUP'?'Nhóm trò chuyện':'Bạn bè' : 'Huấn luyện'}
        friend={'kind' in selectedRow ? selectedRow.members.find(m=>m.id!==actor) :
          {id:selectedRow.studentId===actor?selectedRow.trainerId:selectedRow.studentId,displayName:selectedRow.counterpartyName||''}}
        coachingId={'kind' in selectedRow ? undefined : eligible.find(r=>matchesConversation(r,selectedRow))?.id}
        onClose={()=>selectThread(undefined)} />}
      {coachInfo && currentCoach && coach.data?.relationship && <ConversationDetails
        actor={actor} role={role} title={currentCoach.displayName} canCoach relationship="HLV chính thức"
        members={[{id:currentCoach.userId,displayName:currentCoach.displayName}]}
        friend={{id:currentCoach.userId,displayName:currentCoach.displayName}}
        target={{thread:principal?.id||coachPair?.id||'',channel:principal?'COACHING':'SOCIAL',live}}
        coachingId={coach.data.relationship.id} onClose={()=>setCoachInfo(false)}/>}
      {showCoachCard && coachPerson ? <ThreadRow style={[s.threadRow,s.pin]} buttonStyle={[s.row,s.grow]} extra={coachInfoButton}
        selected={!!coachPair && marks.menu==='social.'+coachPair.id} menu={coachPair?()=>marks.open('social.'+coachPair.id):undefined}
        label={`Nhắn tin với huấn luyện viên ${pickerLabel(coachPerson)}`} onPress={() => router.push(`/chat/new?studentId=${actor}&periodId=${coach.data!.currentPeriod!.id}` as never)}><Avatar size={56} name={coachPerson.displayName} canCoach={currentCoach?.canCoach === true} online={online.includes(coachPerson.id)} /><View style={s.grow}><Text style={s.tag}>HLV chính thức</Text>{coachPair && marks.badge('social.'+coachPair.id)}<Text style={s.name}>{pickerLabel(coachPerson)}</Text><Text numberOfLines={1} style={s.preview}>{coachPair?.lastMessage||'Bắt đầu trò chuyện'}</Text></View>{!!coachPair?.unread && <Text style={s.unread}>{coachPair.unread}</Text>}</ThreadRow> : null}
      {dialogues.isError && <Retry label="Chưa đồng bộ được lịch sử chung" onPress={()=>void dialogues.refetch()}/>}
      {threads.isPending ? <ActivityIndicator color={c.primary} /> : threads.isError ? <Retry label="Chưa tải được tin nhắn" onPress={() => void threads.refetch()} /> : null}
      {[...coachingMatches, ...visibleSocial].sort((a,b) =>
        Number(pinned(b)) - Number(pinned(a)) ||
        Number(marks.has(markKey(b),'pin')) - Number(marks.has(markKey(a),'pin')) || Date.parse(b.lastMessageAt || b.updatedAt) - Date.parse(a.lastMessageAt || a.updatedAt) || a.id.localeCompare(b.id)
      ).map(row => {
        const emphasis = row.unread ? {fontWeight: '700' as const} : undefined;
        const suffix = row.unread ? ` · ${row.unread} tin chưa đọc` : '';
        if (!('kind' in row)) {
        const name = row.counterpartyName || 'Hội thoại huấn luyện';
        const marker = markers.get(row.id);
        const isCoach = row.studentId === actor;
        const pin = pinned(row);
        const label = row.sendAllowed ? `Mở trò chuyện huấn luyện hiện tại với ${name}`
          : `Xem lịch sử huấn luyện với ${name} · ${marker} · Chỉ đọc`;
        return <ThreadRow key={markKey(row)} style={[s.threadRow,!!row.unread && s.fresh,pin && s.pin]}
          selected={marks.menu===markKey(row)} menu={()=>marks.open(markKey(row))}
          label={label+suffix} buttonStyle={[s.row,s.grow]} extra={pin && coachInfoButton}
          onPress={() => {
            const pair=bySource.get(row.id);
            router.push((pair?.id && pair.id===pair.socialId?`/social-chat/${pair.id}`:`/chat/${pair?.id??row.id}`) as never);
          }}>
          <Avatar size={pin?56:46} name={name} canCoach={row.counterpartyCanCoach === true} online={online.includes(actor === row.studentId ? row.trainerId : row.studentId)} />
          <View style={s.grow}>
            {pin && <Text style={s.tag}>HLV chính thức</Text>}
            {marks.badge(markKey(row))}
            <Text numberOfLines={1} style={[s.name,emphasis]}>{name}</Text>
            {!!row.lastMessage && <Text style={[s.preview,emphasis,!!row.unread && {color:c.textPrimary}]} numberOfLines={1}>{row.lastMessage}</Text>}
            {!row.sendAllowed ? <Text style={s.preview}>Lịch sử · Chỉ đọc</Text> :
             !row.lastMessage ? <Text style={s.preview}>Bắt đầu trò chuyện</Text> :
             isCoach && !pin ? <Text style={s.tag}>Huấn luyện viên</Text> : null}
            {marker ? <Text style={s.preview}>{marker}</Text> : null}
          </View>
          <View style={s.end}>
            {!!row.lastMessageAt && <Text style={s.time}>{inboxTime(row.lastMessageAt)}</Text>}
            {row.unread ? <Text style={s.unread}>{row.unread}</Text> : null}
          </View>
        </ThreadRow>;
        }
        const direct = row.kind === 'DIRECT';
        const friend = acceptedDirect(row, actor, friendIds);
        const channel = friend ? 'Bạn bè' : 'Trò chuyện trực tiếp';
        const readOnly = direct && !row.sendAllowed;
        const label = direct
          ? `Mở trò chuyện ${friend ? 'bạn bè' : 'trực tiếp'} với ${row.title}${readOnly ? ' · Chỉ đọc' : ''}`
          : `Mở ${row.title}`;
        const fallback = !direct ? `${row.members.length} thành viên`
          : readOnly ? `${channel} · Chỉ đọc` : friend ? 'Bạn bè · Bắt đầu trò chuyện' : channel;
        return <ThreadRow key={markKey(row)} style={[s.threadRow,!!row.unread && s.fresh]}
          selected={marks.menu===markKey(row)} menu={()=>marks.open(markKey(row))}
          label={label+suffix} buttonStyle={[s.row,s.grow]}
          onPress={() => router.push(`/social-chat/${row.id}` as never)}>
          <Avatar name={row.title} canCoach={direct && row.members.some(person => person.id !== actor && person.canCoach === true)}
            online={direct && threadOnline(row.members)} />
          <View style={s.grow}>
            {marks.badge(markKey(row))}
            <Text numberOfLines={1} style={[s.name,emphasis]}>{row.title}</Text>
            {readOnly && row.lastMessage ? <Text style={s.preview}>{`${channel} · Chỉ đọc`}</Text> : null}
            <Text style={[s.preview,emphasis]} numberOfLines={row.lastMessage ? 1 : undefined}>{row.lastMessage || fallback}</Text>
          </View>
          <View style={s.end}>
            {!!row.lastMessageAt && <Text style={s.time}>{inboxTime(row.lastMessageAt)}</Text>}
            {row.unread ? <Text style={s.unread}>{row.unread}</Text> : null}
            {direct && !readOnly && !!row.lastMessage && category==='Tất cả' && <Text style={s.time}>{friend?'Bạn bè':'Trực tiếp'}</Text>}
          </View>
        </ThreadRow>;
      })}
      {contactMatches.map(person => <Pressable testID={`messenger-contact-${person.id}`} accessibilityRole="button" accessibilityLabel={`Mở trò chuyện bạn bè với ${pickerLabel(person)}`} key={person.id} onPress={() => open(person)} disabled={action.locked} style={[s.row, s.inboxCard]}><Avatar name={person.displayName} canCoach={person.canCoach === true} online={online.includes(person.id)} /><View style={s.grow}><Text style={s.name}>{pickerLabel(person)}</Text><Text style={s.preview}>Bạn bè · Bắt đầu trò chuyện</Text></View></Pressable>)}
      {newContacts.filter(row=>(!showCoachCard || row.periodId!==coach.data?.currentPeriod?.id) && (panel || decision || row.id!==justConnected?.id)).map(row=><ContactCard key={row.periodId} row={row} actor={actor} online={online.includes(row.counterparty.userId)}/>)}
      {restricted.map(row => <Pressable key={row.id} accessibilityRole="button"
        accessibilityLabel={`Mở trò chuyện với ${row.person.displayName} · Bạn đã chặn`}
        onPress={() => router.push(`/social-chat/blocked/${row.id}` as never)} style={[s.row, s.inboxCard]}>
        <Avatar name={row.person.displayName} />
        <View style={s.grow}>
          <Text style={s.name}>{row.person.displayName}</Text>
          <Text style={s.preview}>Bạn đã chặn người này</Text>
        </View>
      </Pressable>)}
      {category === 'Tất cả' && !filter && !highlighted && complete && !restricted.length && !rows.length && !coachingRows.length && !contacts.length && !showCoachCard ? <View style={s.empty}><Text style={s.name}>Chưa có cuộc trò chuyện</Text><Text style={s.preview}>Quét QR trên thanh tiêu đề để kết nối.</Text></View> : null}
      {coachingThreads.isPending ? <ActivityIndicator color={c.primary} /> : coachingThreads.isError ? <Retry label="Chưa tải được hội thoại huấn luyện" onPress={() => void coachingThreads.refetch()} /> : null}
      {(!!filter || category !== 'Tất cả') && searchComplete && complete && !restricted.length && !visibleSocial.length && !coachingMatches.length && !contactMatches.length && !showCoachCard ? <Text accessibilityLiveRegion="polite" style={s.preview}>{filter ? 'Không tìm thấy người phù hợp.' : followOnly ? 'Không còn hội thoại cần phản hồi.' : unreadOnly ? 'Không có tin nhắn chưa đọc.' : category === 'Học viên' ? 'Chưa có hội thoại với học viên.' : category==='HLV'?'Chưa kết nối với HLV.':'Chưa có cuộc trò chuyện với bạn bè.'}</Text> : null}
      {threads.hasNextPage || coachingThreads.hasNextPage ? <AppButton label={filter ? "Tìm trong trang tiếp theo" : "Tải thêm"} variant="ghost" loading={threads.isFetchingNextPage || coachingThreads.isFetchingNextPage} onPress={() => {
        if (threads.hasNextPage && !threads.isFetching) void threads.fetchNextPage();
        if (coachingThreads.hasNextPage && !coachingThreads.isFetching) void coachingThreads.fetchNextPage();
      }} /> : null}
      {friends.isError ? <Retry label="Chưa tải được bạn bè" onPress={() => void friends.refetch()} /> : null}
    </View>
    {!panel && action.error ? <ActionNotice action={action} /> : null}
  </ScrollView>
    {decision ? <GymStarSheet chatMotion swipeDown bottom title={decision.action==='accept'?'Chấp nhận lời mời':decision.action==='reject'?'Từ chối lời mời':'Hủy lời mời'} onClose={()=>{if(!action.locked)confirm(undefined);}}>
      <View style={s.person}>
        <Avatar name={decision.row.name} canCoach={decision.row.coach}/>
        <View style={s.grow}><Text style={s.name}>{decision.row.name}</Text>
          <Text style={s.preview}>{decision.row.relation?'Kết nối huấn luyện':'Kết bạn'}</Text></View>
      </View>
      {decision.action==='accept' && decision.row.relation && <Text style={s.preview}>{sharingNotice}</Text>}
      <View style={s.inputRow}>
        <AppButton style={s.grow} label="Quay lại" variant="ghost" disabled={action.locked} onPress={()=>confirm(undefined)}/>
        <AppButton style={s.grow} label="Xác nhận" disabled={action.locked} loading={action.busy} onPress={()=>commitDecision(decision)}/>
      </View>
      <ActionNotice action={action}/>
    </GymStarSheet> : panel ? <GymStarSheet chatMotion swipeDown bottom
      title={panel === 'qr' ? 'Quét mã QR' : resolvedInvite ? 'Kết nối huấn luyện' : 'Lời mời'} onClose={() => { if (!action.locked) {prepareCancel(undefined);setPanel(null);} }}>
      {panel === 'qr' ? <SocialQr connections={connections} key={scannerId} external={external} trainer={canCoach}
        show={(id) => { setPanel(null); router.push(`/coaching/${id}` as never); }} actor={actor} live={live}
        close={()=>setPanel(null)} onPending={openInvites} onFriendPending={row=>openInvites(!row.incoming,row.id,'friend')} onChat={open} onCancel={id=>{prepareCancel(id);openInvites(true,id);}}
        onSent={(id,name)=>{setSentId(id);recordSent(Date.now());focusInvite(id);setPanel(null);notify('Đã gửi · Chờ xác nhận · '+name);reconcileConnections(cache,actor);}}
        onPerson={person => request(person)} disabled={action.locked} /> : null}
      {panel === 'friends' ? <>
        {resolvedInvite ? <TargetContact row={resolvedInvite} actor={actor}
          period={target.data?.currentPeriod} close={()=>setPanel(null)}/> : <>
        <View style={s.tabs}>{['Đã nhận','Đã gửi'].map((label,i)=>
          <InboxTab key={label} label={label} active={sent===!!i} onPress={()=>showSent(!!i)}/>
        )}</View>
        {!shownInvites.length && !friends.isError && !invitePage.isError && !targetRow &&
          (friends.isFetching || invitePage.isFetching || target.isFetching ?
            <ActivityIndicator accessibilityLabel="Đang tải lời mời" color={c.primary}/> :
            <View style={s.empty}>
              <View style={s.roundIcon}><AppIcon name={sent?'plane':'invitations'} size={26} color={c.primary}/></View>
              <Text style={s.name}>{sent?'Chưa có lời mời đã gửi':'Chưa có lời mời mới'}</Text>
              <Text style={s.hint}>{sent?'Các lời mời đang chờ xác nhận sẽ hiện ở đây.':'Bạn có thể quét mã QR để kết nối.'}</Text>
              {!sent && <AppButton variant="ghost" icon="qr" label="Quét mã QR" onPress={()=>{
                setExternal(undefined);setScannerId(id=>id+1);setPanel('qr');
              }}/>}
            </View>)}
        {coachingTarget && target.isError && <Retry label="Chưa thể xem lời mời này" onPress={()=>void target.refetch()}/>}
        {friends.isError && <Retry label="Chưa tải được lời mời bạn bè" onPress={()=>void friends.refetch()}/>}
        {invitePage.isError && <Retry label="Chưa tải được lời mời" onPress={()=>void invitePage.refetch()}/>}
        {shownInvites.map(row=><InvitationCard key={row.id} row={row} disabled={action.locked} decide={confirm}/>)}
        {invitePage.hasNextPage && <AppButton label="Tải thêm lời mời" variant="ghost" loading={invitePage.isFetchingNextPage} onPress={()=>void invitePage.fetchNextPage()}/> }
        </>}
      </> : null}
      <ActionNotice action={action} />
    </GymStarSheet> : null}
  </SafeAreaView>;
}

function InboxTab({label,active,onPress,disabled}:{
  label:string;active:boolean;onPress:()=>void;disabled?:boolean;
}){
  return <Pressable accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{selected:active}}
    disabled={disabled} onPress={onPress} style={[s.tab,active && s.activeTab]}>
    <Text style={[s.tabLabel,active && {color:c.primary}]}>{label}</Text>
  </Pressable>;
}

function TargetContact({row,period,actor,close}:{row:CoachingRelationship;period?:CoachingPeriod|null;actor:string;close:()=>void}) {
  const binding=getAuthSessionBinding();
  const current=period?.mode==='HUMAN_COACH' && !period.endedAt && period.relationshipId===row.id && period.trainerId===row.trainerId;
  const summary=useQuery({queryKey:['connection-target',actor,binding.authEpoch,binding.capabilityEpoch,row.id,'sharing',period?.id],
    queryFn:({signal})=>coachingApi.getSharingSummary(row.id,queryReadScope(binding,signal)),gcTime:0,retry:false,
    enabled:current && row.trainerId===actor && row.status==='ACTIVE'});
  const grant=!summary.isError && summary.data?.relationshipId===row.id && summary.data.relationshipStatus==='ACTIVE'
    ? summary.data.items.find(g=>g.dataScope==='WORKOUT_PLAN' && g.state==='ALLOWED') : undefined;
  const contact={...row,periodId:current?period.id:null,workoutAccess:grant?.accessLevel};
  return usableContact(contact,actor)?<><ContactCard row={contact} actor={actor} connected close={close}/><CoachingActions relationshipId={row.id}/></>:row.status==='PAUSED'?<CoachingActions relationshipId={row.id}/>:
    <Text style={s.preview}>Lời mời không còn chờ xác nhận.</Text>;
}

function qrFailure(e: unknown) {
  const reason = e instanceof ApiError ? e.errorResponse?.errorCode : '';
  return reason === 'SOCIAL_ROLE_UNSUPPORTED' ? 'Không hỗ trợ kết nối giữa hai HLV hoặc tài khoản chưa đủ điều kiện.'
        : reason === 'SOCIAL_INVALID_TARGET' ? 'Bạn không thể quét mã của chính mình.'
        : reason === 'TRAINER_NOT_ELIGIBLE' ? 'HLV hiện chưa nhận học viên.'
        : reason === 'COACHING_CONNECTION_UNAVAILABLE' ? 'Không thể kết nối hai tài khoản này.'
        : reason === 'SOCIAL_QR_INVALID' || reason === 'SOCIAL_QR_NOT_FOUND' || reason === 'COACHING_QR_NOT_FOUND' ? 'Mã QR không còn khả dụng. Hãy yêu cầu mã mới.'
        : reason === 'COACHING_REQUEST_ALREADY_PENDING' ? 'Đã có lời mời. Vui lòng kiểm tra lại.'
        : reason === 'COACHING_VERSION_CONFLICT' ? 'Lời mời đã thay đổi.'
        : reason === 'ACCESS_DENIED' ? 'Chưa thể kết nối.'
        : reason === 'COACHING_STUDENT_ALREADY_ASSIGNED' ? 'Học viên đã có HLV.'
        : 'Chưa thể kết nối. Kiểm tra mã QR và mạng rồi quét lại.';
}

function SocialQr({ close, onPending, onFriendPending, onChat, onCancel, onSent, connections, external, trainer, show, actor, live: parentLive, onPerson, disabled }: {
  onFriendPending:(row:SocialConnection)=>void; onChat:(person:SocialPerson)=>void;
  close:()=>void; onCancel:(id:string)=>void; onPending:(outgoing:boolean,id?:string)=>void; onSent:(id:string,name:string)=>void;
  connections: SocialConnection[]; external?: string; trainer: boolean; show: (id: string) => void; actor: string; live: () => boolean; onPerson: (person: SocialPerson) => void; disabled: boolean }) {
  const {user}=useAuth();
  const [person, setPerson] = useState<SocialPerson | null>(null);
  const [error, setError] = useState(external === 'invalid' ? 'Mã QR GymStar không hợp lệ.' : '');
  const [mode, setMode] = useState<'camera' | 'mine'>('camera');
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const [permission, requestPermission] = useCameraPermissions();
  const busy = useRef(false);
  // A frame belongs to one camera attempt, even if Expo delivers it after unmount.
  const attempt = useRef(0);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [link, setLink] = useState(external);
  const foreground = useRef(true);
  const permissionRequested = useRef(false);
  const [resolving, setResolving] = useState(false);
  const childLive = useDiaryScope('social-qr:' + actor);
  const live = useCallback(() => parentLive() && childLive(), [parentLive, childLive]);
  const binding = getAuthSessionBinding();
  useEffect(() => { const listener = AppState.addEventListener('change', state => { foreground.current = state === 'active'; setActive(foreground.current); }); return () => listener.remove(); }, []);
  useEffect(() => {
    if (external && link || mode !== 'camera' || !active || !permission || permission.granted || !permission.canAskAgain || permissionRequested.current) return;
    permissionRequested.current = true;
    void requestPermission().catch(() => { if (live()) setError('Chưa mở được camera. Bạn có thể chọn ảnh QR.'); });
  }, [external, link, mode, active, permission, requestPermission, live]);
  const qr = useQuery({ queryKey: ['social', actor, binding.authEpoch, binding.capabilityEpoch, trainer, 'my-qr'], queryFn: async () => {
    if (!trainer) return api.qr(live);
    const scope = {...binding, shouldContinue: live};
    try { return await coachingApi.getMyQr('TRAINER', scope); }
    catch (e) {
      if (!live() || !(e instanceof ApiError) || e.errorResponse?.errorCode !== 'COACHING_QR_NOT_FOUND') throw e;
      return coachingApi.issueMyQr('TRAINER', scope);
    }
  }, enabled: mode === 'mine', gcTime: 0 });
  const { saveImage } = useCoachingQrImageExport();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');
  const locked = disabled || resolving || saving;
  const saveMine = async () => {
    if (mode !== 'mine' || !qr.data?.qrUri || qr.isError || busy.current || locked || !live()) return;
    busy.current = true;
    setSaving(true);
    setError('');
    setSaved('');
    try {
      const bytes = encodeQrMatrixToPngBytes(qr.data.qrUri);
      const result = await saveImage(bytes, `gymstar-qr-${Date.now()}.png`, live);
      if (!live() || result === 'cancelled') return;
      if (result === 'permission-denied') {
        setError('Hãy cấp quyền lưu ảnh trong Cài đặt rồi thử lại.');
      } else {
        setSaved(Platform.OS === 'web' ? 'Đã yêu cầu trình duyệt tải ảnh QR.' : 'Đã lưu mã QR vào thư viện ảnh.');
      }
    } catch {
      if (live()) setError('Không thể lưu ảnh QR. Vui lòng thử lại.');
    } finally {
      busy.current = false;
      if (live()) setSaving(false);
    }
  };
  useFocusEffect(useCallback(() => {
    foreground.current = AppState.currentState !== 'background';
    setActive(foreground.current);
    return () => { foreground.current = false; setActive(false); };
  }, []));
  const resetScanner = (next: 'mine' | 'camera') => {
    if (busy.current || locked || !live()) return;
    setCameraAttempt(++attempt.current);
    sequence.current++;setState(null);markUncertain(false);setPreviewRelation(null);setSaved(''); setRelation(null); setAction(undefined); setLink(undefined); setPerson(null); setError(''); setMode(next);
  };
  const cache = useQueryClient();
  const [relation, setRelation] = useState<import('@/types/coaching').CoachingRelationship | null>(null);
  const retry = useRef(new Map<string, string>());
  const [previewAction, setAction] = useState<'INVITE'|'REQUEST'|'FRIEND'>();
  const pair = connections.find(row => row.person.id === person?.id);
  const friendState = pair?.status === 'ACCEPTED' ? 'Đã là bạn bè' : pair?.status === 'BLOCKED' ? 'Đã chặn'
    : pair?.status === 'PENDING' ? pair.incoming ? 'Bạn có lời mời đến' : 'Đã gửi lời mời' : null;

  const [state,setState]=useState<Identification['connection']>();
  const [checking,check]=useState(false);
  const [uncertain,markUncertain]=useState(false);

  const sequence=useRef(0);
  const scope={...binding,shouldContinue:live};
  const [previewRelation, setPreviewRelation] = useState<string | null>(null);
  const applyPreview = (value:string, next:Identification) => {
    setLink(value); setPerson(next.person);setAction(next.action); setState(next.connection);
    setPreviewRelation(next.relationshipId??null);setError('');markUncertain(false);
  };
  const preview=useQuery({
    queryKey:['qr-state',actor,binding.authEpoch,binding.capabilityEpoch,person?.id,previewRelation,cameraAttempt],
    enabled:!!state && !!person && !!link && active && !resolving && !uncertain, gcTime:0,retry:false,
    staleTime:10000,refetchInterval:45000,
    queryFn:async({signal})=>{
      const current=++sequence.current;
      const valid=()=>!signal.aborted && live() && foreground.current && current===sequence.current && !busy.current;
      const result=await api.identify(link!,valid);
      if(valid() && (result.person.id!==person?.id || result.action!==previewAction)){
        setPerson(null);setError('Thông tin kết nối đã thay đổi. Vui lòng quét lại.');
      } else if(valid()){
        if(result.connection?.status!==state?.status || result.relationshipId!==previewRelation ||
           result.connection?.version!==state?.version) applyPreview(link!,result);
      }
      return result;
    },
  });
  const info=useQuery({
    queryKey:['connection-target',actor,binding.authEpoch,binding.capabilityEpoch,previewRelation,state?.version],
    enabled:!!previewRelation && state?.status==='ACTIVE',gcTime:0,retry:false,
    queryFn:({signal})=>coachingApi.getRelationship(previewRelation!,queryReadScope(binding,signal)),
  });
  const resolve = async (value: string, expectedId?: string, friendship=false) => {
    if (!live()) return;
    const current=++sequence.current;
    const valid=()=>live() && current===sequence.current;
    try {
      const result=await api.identify(value,valid);
      const {person:target,action,relationshipId,connection}=result;
      if(!valid() || !foreground.current)return;
      if (!live()) return;
      if (!expectedId) {
        applyPreview(value,result);
        return;
      }
      if (friendship) {
        if(target.id!==expectedId || action!==previewAction){
          setPerson(null);setError('Thông tin kết nối đã thay đổi. Vui lòng quét lại.');return;
        }
        if(!friendState)onPerson(target);
        return;
      }
      if (target.id === expectedId && action===previewAction && connection && (relationshipId??null)!==previewRelation) {
        applyPreview(value,result);return;
      }
      if (target.id !== expectedId || (relationshipId ?? null) !== previewRelation || action !== previewAction) {
        setPerson(null);
        setError('Thông tin kết nối đã thay đổi. Vui lòng quét lại.');
        return;
      }
      if (action === 'FRIEND') { if (!friendState && foreground.current) onPerson(target); return; }
      if(connection) {
        if(!connection.canSend || connection.status!=='READY' || state?.status!=='READY') {
          applyPreview(value,result);return;
        }
        const token=action+':'+target.id;
        const key=retry.current.get(token)??createCommandKey();
        retry.current.set(token,key);
        const command=action==='REQUEST'?coachingApi.requestTrainer:coachingApi.inviteStudent;
        let failure:unknown;
        try { await command(target.id,key,scope); } catch(e){failure=e;}
        if(!valid())return;
        check(true);
        reconcileConnections(cache,actor);
        try {
          const latest=await api.identify(value,valid);
          if(!valid())return;
          if(latest.person.id!==target.id || latest.action!==action){
            setPerson(null);setError('Thông tin kết nối đã thay đổi. Vui lòng quét lại.');return;
          }
          const confirmed=latest.connection;
          if(!confirmed || confirmed.status==='READY') {
            if(failure instanceof ApiError && failure.status>=400 && failure.status<500 && ![408,429].includes(failure.status)){
              retry.current.delete(token);setError(qrFailure(failure));return;
            }
            if(failure){markUncertain(true);return;}
            retry.current.delete(token);applyPreview(value,latest);setError('Lời mời không còn chờ xác nhận.');return;
          }
          retry.current.delete(token);
          applyPreview(value,latest);
          if(confirmed.status==='PENDING' && confirmed.direction==='OUTGOING' && latest.relationshipId && foreground.current)
            onSent(latest.relationshipId,target.displayName);
        } catch(e) {
          if(!valid())return;
          if(e instanceof ApiError && [403,404].includes(e.status)){setPerson(null);setError(qrFailure(e));}
          else markUncertain(true);
        } finally {if(valid())check(false);}
        return;
      }
      // Compatibility for previously deployed identify responses only.
      const existing = async () => {
        for (let page = 0; live(); page++) {
          const {items} = await coachingApi.getRelationships(page, 20, scope);
          const match = items.find(row => row.counterparty.userId === target.id &&
            (!relationshipId || (row.id === relationshipId &&
              row.studentId === (action === 'REQUEST' ? actor : target.id) &&
              row.trainerId === (action === 'REQUEST' ? target.id : actor))) &&
            ['PENDING','ACTIVE','PAUSED'].includes(row.status));
          if (match || items.length < 20) return match;
        }
      };
      let row = await existing();
      if (!live()) return;
      if (!row && relationshipId) {
        // A previously identified pair can disappear between reads. Never turn that scan into a write.
        setPerson(null);
        setError('Quan hệ huấn luyện đã thay đổi. Vui lòng quét lại.');
        return;
      }
      if (!row) {
        if (!foreground.current) { setError('Hãy quét lại khi ứng dụng đang mở.'); return; }
        const key = retry.current.get(target.id) ?? createCommandKey();
        retry.current.set(target.id, key);
        try {
          const command = action === 'REQUEST' ? coachingApi.requestTrainer : coachingApi.inviteStudent;
          row = (await command(target.id, key, scope)).relationship ?? undefined;
        } catch (e) {
          if (!live()) return;
          row = await existing();
          if (!row) throw e;
        }
      }
      if (!live() || !row) return;
      retry.current.delete(target.id);
      setRelation(row);
      setPerson(target);
      void cache.invalidateQueries({queryKey: ['social', actor]});
      void cache.invalidateQueries({queryKey: ['coaching']});
      if (row.status !== 'PENDING' || row.requestedBy !== actor) show(row.id);
    } catch (e) {
      if (!live()) return;
      setError(qrFailure(e));
    }
  };
  useEffect(() => {
    if (!external || external === 'invalid') return;
    let cancelled = false;
    const valid = () => !cancelled && live() && foreground.current && attempt.current === 0;
    void api.identify(external, valid).then(result => {
      if (!valid()) return;
      applyPreview(external,result);
    }).catch(e => { if (valid()) setError(qrFailure(e)); });
    return () => { cancelled = true; };
  }, [external, live]);
  const scan = async (input: { data: string } | 'image') => {
    if (!live() || busy.current || locked) return;
    if (input !== 'image' && (!foreground.current || cameraAttempt !== attempt.current)) return;
    setCameraAttempt(++attempt.current);
    busy.current = true;
    setResolving(true); setMode('camera'); setSaved(''); setRelation(null); setAction(undefined); setLink(undefined); setPerson(null); setError('');
    try {
      if (input !== 'image') {
        const value = parseScannedQr(input.data);
        if (!value) { setError('Mã QR GymStar không hợp lệ.'); return; }
        await resolve(value);
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
      if (!live()) return;
      if (picked.canceled || !picked.assets[0]) {
        return;
      }
      const codes = await Camera.scanFromURLAsync(picked.assets[0].uri, ['qr']);
      if (!live()) return;
      const valid = codes.map(code => parseScannedQr(code.data)).filter((value): value is string => value !== null);
      if (codes.length !== 1 || valid.length !== 1) { setError('Chọn ảnh có đúng một mã QR GymStar.'); return; }
      await resolve(valid[0]);
    } catch { if (live()) setError('Chưa đọc được QR trong ảnh. Hãy chọn ảnh khác hoặc quét bằng camera.'); }
    finally {
      busy.current = false;
      if (live()) setResolving(false);
    }
  };
  if(person && state && link) {
    const friendAction = pair?.status==='ACCEPTED' ?
      <AppButton icon="chat" label="Nhắn tin bạn bè" variant="secondary" disabled={locked} onPress={()=>onChat(person)}/> :
      pair?.status==='PENDING' ?
      <AppButton label={pair.incoming?'Xem lời mời kết bạn':'Đã gửi lời mời kết bạn'} variant="secondary" disabled={locked} onPress={()=>onFriendPending(pair)}/> :
      !friendState && !uncertain ? <View style={{width:'100%',gap:6}}>
        <AppButton label="Gửi lời mời kết bạn" icon="invitations" variant="secondary" disabled={locked}
          onPress={()=>{
            if(!live() || !foreground.current || busy.current || cameraAttempt!==attempt.current)return;
            busy.current=true;setResolving(true);setError('');
            return resolve(link,person.id,true).finally(()=>{busy.current=false;if(live())setResolving(false);});
          }}/>
        <Text style={s.hint}>Chỉ kết bạn để trò chuyện, không thay đổi HLV chính thức.</Text>
      </View> : null;
    const outgoing=state.direction==='OUTGOING';
    const pending=state.status==='PENDING';
    const status=state.status==='ASSIGNED'?(trainer?'Học viên đã có HLV':'Bạn đang có HLV'):state.status==='UNAVAILABLE'?'Chưa thể kết nối huấn luyện':
      state.status==='NOT_ACCEPTING'?'HLV chưa nhận học viên':state.status==='PAUSED'?'Đang tạm dừng':
      pending?outgoing?'Đã gửi · Chờ xác nhận':'Đã nhận lời mời':'';
    if(preview.isError && preview.error instanceof ApiError && [403,404].includes(preview.error.status))return <>
      <Text style={s.error}>Mã QR không còn khả dụng.</Text><AppButton label="Quét lại" onPress={()=>resetScanner('camera')}/></>;
    if(state.status==='ACTIVE')return info.data?.relationship && !info.isError && info.data.relationship.id===previewRelation &&
        info.data.relationship.counterparty.userId===person.id ?
      <><TargetContact row={info.data.relationship} period={info.data.currentPeriod} actor={actor} close={close}/>{friendAction}{!!error && <Text style={s.error}>{error}</Text>}</> :
      info.isPending?<ActivityIndicator/>:<Retry label="Chưa tải được quan hệ" onPress={()=>{void info.refetch();void preview.refetch();}}/>;
    return <View style={[s.friendCard,{alignItems:'center',borderWidth:0,gap:12}]}>
      <Avatar name={person.displayName} size={72} canCoach={person.canCoach===true}/>
      <Text style={s.name}>{person.displayName}</Text>
      <Text style={s.preview}>{previewAction==='REQUEST'?'Huấn luyện viên':'Học viên'}</Text>
      {!!status && <Text style={[s.name,pending && outgoing && {color:'#895100'}]}>{status}</Text>}
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      {uncertain && <Text style={s.preview}>Chưa xác nhận được kết quả.</Text>}
      {friendAction}
      {state.canSend && state.status==='READY' && <>
        {previewAction==='REQUEST' && <Text style={s.preview}>Sau khi HLV đồng ý, quyền chia sẻ có hiệu lực. {sharingNotice}</Text>}
        <AppButton style={{width:'100%'}} label={checking?'Đang kiểm tra…':resolving?'Đang gửi…':uncertain?'Thử lại':previewAction==='INVITE'?'Mời làm học viên':'Gửi yêu cầu huấn luyện'}
          disabled={locked} onPress={()=>{
            if(!live() || !foreground.current || busy.current || cameraAttempt!==attempt.current)return;
            busy.current=true;setResolving(true);setError('');
            return resolve(link,person.id).finally(()=>{busy.current=false;if(live())setResolving(false);});
          }}/>
      </>}
      {pending && !!previewRelation && (outgoing ? <>
        <AppButton label="Xong" onPress={close}/>
        <AppButton label="Hủy lời mời" variant="secondary" onPress={()=>onCancel(previewRelation)}/>
      </> : <AppButton label="Xem lời mời" onPress={()=>onPending(false,previewRelation)}/>)}
      {state.status==='PAUSED' && !!previewRelation && <AppButton label="Xem quan hệ" onPress={()=>show(previewRelation)}/>}
      {!pending && !state.canSend && state.status!=='PAUSED' && <AppButton label="Xong" onPress={close}/>}
    </View>;
  }
  return <>
    {!person && <View style={s.tabs}>
      <InboxTab label="Quét QR" active={mode==='camera'} disabled={locked} onPress={()=>resetScanner('camera')}/>
      <InboxTab label="QR của tôi" active={mode==='mine'} disabled={locked} onPress={()=>{
        if(mode==='mine' && qr.isError)void qr.refetch();
        else resetScanner('mine');
      }}/>
    </View>}
    {mode === 'camera' ? <>
      {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
      {person ? <Reveal y={10} duration={180} style={s.friendCard}><View style={s.row}><Avatar name={person.displayName}/><Text style={[s.name,s.grow]}>{person.displayName}</Text></View>
        {relation ? <>
          <Text style={s.preview}>{trainer ? 'Đã mời làm học viên · Chờ học viên xác nhận' : 'Đã gửi yêu cầu huấn luyện · Chờ HLV xác nhận'}</Text>
          <AppButton label="Xem hoặc hủy yêu cầu" onPress={() => show(relation.id)} />
        </> : previewAction === 'FRIEND' && friendState ? <Text style={s.preview}>{friendState}</Text>
          : !!link && <AppButton label={previewAction === 'FRIEND' ? 'Gửi lời mời kết bạn' : previewRelation ? 'Xem quan hệ huấn luyện' : previewAction === 'INVITE' ? 'Mời làm học viên' : 'Gửi yêu cầu huấn luyện'} disabled={locked}
          onPress={() => { if (!live() || cameraAttempt !== attempt.current || busy.current) return; busy.current = true; setError(''); setResolving(true);
            return resolve(link, person.id).finally(() => { busy.current = false; if (live()) setResolving(false); }); }} />}
      </Reveal> : null}
      {link && !person && !error ? <ActivityIndicator accessibilityLabel="Đang kiểm tra mã QR" color={c.primary} /> : null}
      {error || person || link ? <AppButton label="Quét lại" disabled={locked} onPress={() => resetScanner('camera')} />
        : resolving || !permission ? <ActivityIndicator color={c.primary} />
        : !permission.granted ? <View style={s.qrEmpty}>
          <View style={s.roundIcon}><AppIcon name="camera" color={c.primary} size={27}/></View>
          <Text style={s.name}>Quét mã bằng camera</Text>
          <Text style={s.hint}>Cho phép GymStar dùng camera hoặc chọn ảnh có mã QR từ thư viện.</Text>
          {permission.canAskAgain && <AppButton label="Cho phép camera" onPress={()=>void requestPermission().catch(()=>setError('Không mở được camera.'))}/>}
        </View>
        : active ? <>
          <View style={s.scanner}>
            <CameraView testID="social-qr-camera" style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={disabled ? undefined : result => { void scan(result); }} />
            <View pointerEvents="none" style={s.focusBox}>
              {[0,90,180,270].map(angle=><View key={angle} style={[StyleSheet.absoluteFill,{transform:[{rotate:angle+'deg'}]}]}>
                <View style={s.corner}/>
              </View>)}
            </View>
          </View>
          <Text style={s.hint}>Đặt mã QR GymStar vào giữa khung.</Text>
        </> : null}
    </> : <View style={s.myQr}>
      <Text style={s.name}>{user?.displayName || 'Mã QR của tôi'}</Text>
      {qr.isPending ? <ActivityIndicator color={c.primary} /> : qr.isError ? <Text accessibilityRole="alert" style={s.error}>Chưa tải được mã QR. Chạm QR của tôi để thử lại.</Text> : qr.data ?
        <View style={s.code}><CoachingQrMatrixView qrUri={qr.data.qrUri} size={212} accessibilityLabel="Mã QR GymStar"/></View> : null}
      <Text style={s.hint}>{trainer?'Học viên có thể quét mã để kết bạn hoặc gửi yêu cầu huấn luyện.':'Để bạn tập hoặc HLV quét mã và gửi lời mời.'}</Text>
    </View>}
    {!person && <View style={s.qrActions}>
      <AppButton label="Chọn ảnh QR" icon="photo" style={s.qrButton} variant={mode==='mine'?'ghost':'secondary'} disabled={locked} onPress={() => scan('image')} />
      {mode === 'mine' && <AppButton label="Lưu QR" style={s.qrSave} loading={saving}
        disabled={locked || !qr.data?.qrUri || qr.isError} onPress={saveMine}/>}
    </View>}
    {saved ? <Text accessibilityLiveRegion="polite" style={s.preview}>{saved}</Text> : null}
    {mode === 'mine' && error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
  </>;
}

// An older block may predate friendship tracking. Do not request hidden history or create a thread.
export function RestrictedConversationScreen({ id }: { id: string }) {
  const { actor, key, live } = useSession('restricted:' + id);
  const router = useRouter();
  const [info, setInfo] = useState(false);
  const connections = useQuery({
    queryKey: [...key, 'connections'], queryFn: () => api.connections(live), gcTime: 0, refetchInterval: 15000,
  });
  const blocked = !connections.isError && connections.data?.find(row =>
    row.id === id && row.status === 'BLOCKED' && row.blockedByMe);
  const back = () => router.canGoBack() ? router.back() : router.replace('/messages' as never);
  return <SafeAreaView style={s.screen}><View style={threadUi.threadScreen}>
    <ConversationHeader title={blocked ? blocked.person.displayName : 'Tin nhắn'} subtitle="Trò chuyện trực tiếp"
      back={back} detailsDisabled={!blocked} details={() => setInfo(true)} />
    {connections.isError ? <Retry label="Chưa tải được cuộc trò chuyện" onPress={() => void connections.refetch()} />
      : connections.isPending ? <ActivityIndicator /> : <Text style={threadUi.emptyText}>{blocked
        ? 'Bạn đã chặn người này. Mở chi tiết cuộc trò chuyện để bỏ chặn.' : 'Cuộc trò chuyện không còn khả dụng.'}</Text>}
    {blocked && info && <GymStarSheet title="Chi tiết cuộc trò chuyện" onClose={() => setInfo(false)}>
      <Text style={s.name}>{blocked.person.displayName}</Text>
      <UnblockButton connection={blocked} actor={actor} live={live} onSuccess={back} />
    </GymStarSheet>}
  </View></SafeAreaView>;
}

export function SocialConversationScreen({ id }: { id: string }) {
  const { user, activeCapability } = useAuth(); const binding = getAuthSessionBinding();
  return <SocialConversationAccess key={`${user?.id}:${activeCapability}:${binding.authEpoch}:${binding.capabilityEpoch}:${id}`} id={id} />;
}
function SocialConversationAccess({ id }: { id: string }) {
  const router = useRouter();
  const cache = useQueryClient();
  const { actor, key } = useSession('thread:' + id);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    if (!denied) return;
    // Unmount first so stale replies cannot repopulate the thread or its viewer.
    cache.removeQueries({ queryKey: key });
    cache.removeQueries({ queryKey: ['social', actor], predicate: q =>
      q.queryKey.includes('details') || (q.queryKey.includes('shared') && q.queryKey.includes(id)) });
    void cache.resetQueries({ queryKey: [...key.slice(0, 4), 'inbox'], predicate: q =>
      q.queryKey.includes('threads') || q.queryKey.includes('connections') });
    router.replace('/messages' as never);
  }, [denied, cache, actor, id, key, router]);
  return denied ? null : <SocialConversationSession id={id} onDenied={setDenied} />;
}
function SocialConversationSession({ id, onDenied }: { id: string; onDenied: (denied: boolean) => void }) {
  const { actor, role, live, key } = useSession('thread:' + id); const router = useRouter(); const cache = useQueryClient();
  const { privateGate } = useAuth();
  const focused = useReadingFocus();
  const [contentCovered, setContentCovered] = useState(false);
  const [composerCovered,setComposerCovered] = useState(false);
  const online = useChatUpdates(actor, role) ?? []; const [text, setText] = useState(''); const [info, setInfo] = useState(false);
  const thread = useQuery({ queryKey: [...key, 'detail'], queryFn: () => api.thread(id, live), enabled: !privateGate, retry: false, gcTime: 0, refetchInterval: 15000 });
  const messages = useInfiniteQuery({ queryKey: [...key, 'messages', 'cursor'], initialPageParam: null as string | null, queryFn: async ({ pageParam }) => {
    if(thread.data?.kind!=='DIRECT')return api.messages(id,pageParam,live);
    const result=await chatApi.messages(id,0,pageParam,{...getAuthSessionBinding(),shouldContinue:live});
    return {...result,items:result.items.map((m):SocialMessage=>({...m,source:m,senderName:thread.data?.title||'',readCount:m.readAt?1:0,recipientCount:1}))};
  }, retry: false, getNextPageParam: page => page.nextCursor ?? undefined, enabled: !privateGate && chatReadIsUsable(thread) && !!thread.data, gcTime: 0, refetchInterval: 15000 });
  const messagesReadable = chatReadIsUsable(messages);
  const threadReadable = !!thread.data && chatReadIsUsable(thread);
  const directConnections = useQuery({
    queryKey: [...key, 'connections'], queryFn: () => api.connections(live),
    enabled: !privateGate && threadReadable && thread.data?.kind === 'DIRECT', gcTime: 0, refetchInterval: 15000,
  });
  const acceptedPeers = new Set((chatReadIsUsable(directConnections) ? directConnections.data ?? [] : [])
    .filter(connection => connection.status === 'ACCEPTED').map(connection => connection.person.id));
  const directLabel = thread.data && acceptedDirect(thread.data, actor, acceptedPeers) ? 'Bạn bè' : 'Trò chuyện trực tiếp';
  const friendPeer = !privateGate && threadReadable && messagesReadable && thread.data?.sendAllowed && acceptedDirect(thread.data,actor,acceptedPeers)
    ? thread.data.members.find(m=>m.id!==actor) : undefined;
  const asTrainer = useAuth().user?.capabilities?.canCoach === true || role === 'TRAINER';
  const coaching = friendPeer && (asTrainer ? !friendPeer.canCoach : role==='STUDENT' && friendPeer.canCoach)
    ? <FriendCoaching key={friendPeer.id} actor={actor} peer={friendPeer.id} trainer={asTrainer} live={live}
        close={info ? ()=>setInfo(false) : undefined}/> : null;
  const deniedRead = !threadReadable && thread.isError ? thread.error : !messagesReadable && messages.isError ? messages.error : null;
  useEffect(() => {
    if (deniedRead instanceof ApiError && [403, 404].includes(deniedRead.status)) onDenied(true);
  }, [deniedRead, onDenied]);
  const rows = useMemo(() => messagesReadable ? [...new Map((messages.data?.pages.flatMap(page => page.items) ?? []).map(row => [row.id, row])).values()].reverse() : [], [messages.data, messagesReadable]);
  const orderedIds = useMemo(() => rows.map(row => row.id), [rows]);
  const { rememberPosition, jumpToMessage, onLayout, onHistoryKeyDown, beginUserScroll, scrollRef, hasNewMessages, onScroll, onContentSizeChange, scrollToBottom, registerMessage, inspectMessage, retryOlder, historyScrollStyle, maintainVisibleContentPosition } = useChatScroll(orderedIds, {
    enabled: threadReadable && messagesReadable, hasMore: !!messages.hasNextPage, isFetching: messages.isFetching,
    isError: messages.isFetchNextPageError, pageKey: JSON.stringify(messages.data?.pageParams?.at(-1) ?? null),
    fetchOlder: async () => {
      const count = messages.data?.pages.length ?? 0;
      const result = await messages.fetchNextPage({ cancelRefetch: false });
      return result.isFetchNextPageError || (result.data?.pages.length ?? 0) > count;
    },
  });
  useChatDiagnosticTrace('SOCIAL', { rows: rows.length, pages: messages.data?.pages.length, fetching: thread.isFetching || messages.isFetching, pending: thread.isPending || messages.isPending, error: thread.isError || messages.isError, readable: threadReadable && messagesReadable });
  const arrivals=useArrivals(rows,messages.isSuccess && threadReadable);
  const writable = threadReadable && messagesReadable && !!thread.data?.sendAllowed;
  const canSend = useDiaryScope('send:' + actor + ':' + id, writable);
  const action = useFrozenAction(thread.data?.kind === 'GROUP' ? live : canSend);
  if (text && thread.data?.sendAllowed === false) setText('');
  const target = {channel:'SOCIAL' as const,thread:id,live};
  const refreshContent = useCallback(() => {
    void cache.invalidateQueries({queryKey:['social',actor]});
    if (live()) scrollToBottom(true);
  }, [cache, actor, live, scrollToBottom]);
  const lastIncoming = rows.filter(message => (!message.source || message.source.social) && message.senderId !== actor).at(-1)?.id;
  const viewport = useRef({ y: 0, height: 0 });
  const incomingLayout = useRef<{id:string; y:number; height:number} | null>(null);
  const tools=useThreadTools(rows,actor,thread.data?.title || 'Đối phương',jumpToMessage,undefined,{more:!!messages.hasNextPage,busy:messages.isFetching,failed:messages.isFetchNextPageError,load:retryOlder,rememberPosition});
  const historical = useMemo(()=>rows.flatMap(r=>r.source && !r.source.social?[r.source]:[]),[rows]);
  const refreshDialogue=useCallback(()=>{
    void cache.invalidateQueries({queryKey:['chat',actor,role]});
    void cache.invalidateQueries({queryKey:['social',actor]});
  },[actor,role,cache]);
  const receipts=useCoachingReceipts(actor,historical,{...getAuthSessionBinding(),shouldContinue:live},
    !!historical.length && !privateGate && messages.isSuccess,info||tools.open||composerCovered||contentCovered,refreshDialogue);
  const [visibleIncoming,setVisibleIncoming] = useState<string>();
  const updateVisibility = () => {
    const row = incomingLayout.current;
    const { y, height } = viewport.current;
    const visible = row && height > 0 && row.height > 0 &&
      row.y + row.height > y && row.y + row.height <= y + height + 1;
    setVisibleIncoming(visible ? row.id : undefined);
  };
  const lastMarked = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focused || contentCovered || composerCovered || info || tools.open || visibleIncoming !== lastIncoming || privateGate || !messages.isSuccess || !thread.isSuccess || !threadReadable || !lastIncoming || !live() || lastMarked.current === lastIncoming) return;
    lastMarked.current = lastIncoming;
    void api.markRead(id, live, lastIncoming).then(() => { if (live()) refreshDialogue(); }).catch(() => {
      if (lastMarked.current === lastIncoming) lastMarked.current = undefined;
    });
  }, [focused, contentCovered, composerCovered, info, tools.open, visibleIncoming, privateGate, messages.isSuccess, messages.dataUpdatedAt, lastIncoming, id, live, refreshDialogue, thread.isSuccess, threadReadable, actor, cache]);
  const send = (content = text.trim()) => { const body = { body: content, ...(tools.replyId ? {replyToMessageId: tools.replyId} : {}), commandKey: createCommandKey() }; if (!body.body || !thread.data?.sendAllowed) return; action.run(() => api.send(id, body, canSend), async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); if (live()) { tools.reply(undefined); setText(''); scrollToBottom(true); } }); };

  const leave = () => { const commandKey = createCommandKey(); action.run(() => api.leave(id, commandKey, live), async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); if (live()) router.replace('/messages' as never); }); };
  return <SafeAreaView style={s.screen}><KeyboardAvoidingView style={threadUi.threadScreen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ConversationHeader search={threadReadable && messagesReadable && !privateGate ? tools.showSearch:undefined} title={threadReadable ? thread.data?.title || 'Trò chuyện' : 'Trò chuyện'}
      subtitle={!threadReadable ? '' : thread.data?.kind === 'GROUP' ? `${thread.data.members.length} thành viên` : thread.data ? directLabel : ''}
      canCoach={threadReadable && thread.data?.kind === 'DIRECT' && thread.data.members.some(person => person.id !== actor && person.canCoach === true)}
      online={threadReadable && thread.data?.kind === 'DIRECT' && thread.data.members.some(person => person.id !== actor && online.includes(person.id))}
      back={() => router.canGoBack() ? router.back() : router.replace('/messages' as never)} details={() => setInfo(true)} detailsDisabled={!thread.data || !threadReadable} />
    {thread.isPending ? <ConversationStatus busy title="Đang tải hội thoại" /> : thread.isError && !threadReadable ? <Retry label="Không mở được cuộc trò chuyện" onPress={() => void thread.refetch()} /> : null}
    {!info && coaching}
    {!privateGate && threadReadable && messagesReadable && tools.search(!!messages.hasNextPage,messages.isFetching,messages.isFetchNextPageError,retryOlder)}
    {threadReadable ? <View style={threadUi.messagesWrap}><ScrollView keyboardDismissMode={Platform.OS==='ios'?'interactive':Platform.OS==='android'?'on-drag':'none'} ref={scrollRef} onLayout={event => {
        if(historical.length)receipts.layout(event);
        viewport.current.height = event.nativeEvent.layout.height;
        updateVisibility();
        onLayout();
      }} onScrollBeginDrag={beginUserScroll} {...(Platform.OS === 'web' ? { tabIndex: 0, onKeyDown: onHistoryKeyDown, onWheel: beginUserScroll, onTouchStart: beginUserScroll, onPointerDown: beginUserScroll } : {})} style={historyScrollStyle} maintainVisibleContentPosition={maintainVisibleContentPosition} onScroll={event => {
        if(historical.length)receipts.scroll(event.nativeEvent);
        const {contentOffset,layoutMeasurement} = event.nativeEvent;
        viewport.current = {y:contentOffset.y,height:layoutMeasurement.height};
        updateVisibility();
        onScroll(event);
      }} scrollEventThrottle={16} onContentSizeChange={onContentSizeChange} contentContainerStyle={threadUi.messages} keyboardShouldPersistTaps="handled">
      <OlderMessagesStatus loading={messages.isFetchingNextPage} error={messages.isFetchNextPageError || thread.isError && threadReadable || messages.isError && messagesReadable}
        errorLabel={messages.isFetchNextPageError ? 'Chưa tải được tin nhắn trước' : 'Chưa cập nhật được hội thoại'}
        retryLabel={messages.isFetchNextPageError ? 'Thử tải lại tin nhắn trước' : 'Thử cập nhật hội thoại'}
        retry={messages.isFetchNextPageError ? retryOlder : () => { void thread.refetch({ cancelRefetch: false }); void messages.refetch({ cancelRefetch: false }); }} disabled={thread.isFetching || messages.isFetching} />
      {messages.isPending && !thread.isPending ? <ConversationStatus busy title="Đang tải tin nhắn" /> : null}
      {messages.isError && !messagesReadable && !messages.isFetchNextPageError ? <Retry label="Chưa tải được tin nhắn" onPress={() => void messages.refetch()} /> : null}
      {rows.map((message, index) => <MessageBubble grouped={rows[index-1]?.senderId===message.senderId} onReply={writable && (!message.source || message.source.social) && !action.locked ? tools.startReply(message):undefined} arrive={arrivals.has(message.id)} key={message.id} id={message.id} messageRef={registerMessage}
        onRowLayout={message.source?.receiptAllowed && !message.source.social ? event=>receipts.row(message.id,event) : message.id === lastIncoming ? event => {
          const {y,height} = event.nativeEvent.layout;
          incomingLayout.current = {id:message.id,y,height};
          updateVisibility();
        } : undefined} mine={message.senderId === actor} sentAt={message.sentAt} previousSentAt={rows[index - 1]?.sentAt} highlighted={tools.selected===message.id} onInspect={inspectMessage} interactive={Boolean(message.replyToMessageId || message.contentKind)} style={[threadUi.bubble, message.senderId === actor ? threadUi.mine : threadUi.bubble, message.contentKind && threadUi.contentBubble]}
        details={<>{message.senderId === actor ? <Text style={threadUi.messageTime}>{message.readCount ? `Đã đọc ${message.readCount}/${message.recipientCount}` : 'Đã gửi'}</Text> : null}</>}>
        {thread.data?.kind === 'GROUP' && message.senderId !== actor ? <Text style={threadUi.sender}>{message.senderName}</Text> : null}
        {tools.quote(message)}
        {!message.contentKind ? <Text selectable style={[threadUi.messageBody, message.senderId === actor && { color: 'white' }]}>{message.body}</Text> : null}
        {message.contentKind ? <ChatContentCard quoted={tools.quoted.has(message.id)} preview={tools.preview} onCoverChange={setContentCovered} target={message.source && !message.source.social ? {channel:'COACHING',thread:message.source.conversationId,live}:target} id={message.id} kind={message.contentKind} revoked={message.revoked} mine={message.senderId===actor} senderName={message.senderName} onChange={refreshContent}/> : null}
        {message.contentKind === 'PHOTO' && !message.revoked && message.body && message.body.trim() !== '' && message.body.trim() !== 'Ảnh' ? (
          <View style={[threadUi.captionBubble, message.senderId === actor ? threadUi.mine : threadUi.bubble]}>
            <Text selectable style={[threadUi.messageBody, message.senderId === actor && { color: 'white' }]}>{message.body}</Text>
          </View>
        ) : null}
      </MessageBubble>)}
      {rows.length>0 && rows[rows.length-1].senderId===actor && <Reveal duration={150} key={rows[rows.length-1].readCount}><Text style={[threadUi.messageTime,{alignSelf:'flex-end'}]}>{rows[rows.length-1].readCount ? (thread.data?.kind==='GROUP' ? 'Đã đọc '+rows[rows.length-1].readCount+'/'+rows[rows.length-1].recipientCount : 'Đã đọc') : 'Đã gửi'}</Text></Reveal>}
      {writable && messages.isSuccess && !rows.length && !action.locked && !text && <Starters social choose={send}/>}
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
    </View> : <View style={s.grow} />}
    {(writable || thread.data?.kind === 'GROUP') && <ActionNotice action={action} />}
    {writable && tools.banner(action.locked)}
    {writable && thread.data ? <ChatContentComposer onCoverChange={setComposerCovered} disabled={action.locked} target={{...target, live: canSend}} group={thread.data.kind === 'GROUP'} recipient={thread.data.title} refresh={refreshContent}
      onInsertEmoji={(value) => setText(old => old + value)}
      entry={<ChatTextEntry focusRef={tools.focusRef} value={text} onChange={setText} locked={action.locked} busy={action.busy} retry={action.uncertain}
        onEmoji={() => undefined} onSend={action.uncertain ? action.retry : () => send(text.trim() || '👍')} />} />
      : thread.data ? <Text style={threadUi.emptyText}>Hiện chưa thể gửi tin. Kiểm tra kết nối bạn bè.</Text> : null}
    {messagesReadable && info && thread.data && threadReadable ? <ConversationDetails
      search={()=>{setInfo(false);tools.showSearch();}}
      coaching={coaching}
      onRemoved={() => onDenied(true)}
      onBlocked={() => cache.setQueryData([...key, 'detail'], (old?: SocialThread) => old && {...old, sendAllowed: false})}
      friend={thread.data.kind === 'DIRECT' ? thread.data.members.find(member => member.id !== actor) : undefined} canCoach={thread.data.kind === 'DIRECT' && thread.data.members.some(person => person.id !== actor && person.canCoach === true)} target={target} actor={actor} role={role} title={thread.data.title} relationship={thread.data.kind === 'GROUP' ? 'Nhóm trò chuyện' : directLabel} members={thread.data.members} group={thread.data.kind === 'GROUP'} footer={<>{thread.data.kind === 'GROUP' ? <AppButton label="Rời nhóm" tone="danger" variant="secondary" disabled={action.locked} onPress={leave} /> : null}<ActionNotice action={action} /></>} onClose={() => setInfo(false)} /> : null}
  </KeyboardAvoidingView></SafeAreaView>;
}
function Retry({ label, onPress }: { label: string; onPress: () => void }) { return <ConversationStatus title={label} onRetry={onPress} />; }
function ActionNotice({ action }: { action: ReturnType<typeof useFrozenAction> }) { return action.error ? <View style={s.notice}><Text accessibilityRole="alert" style={s.error}>{action.error}</Text>{action.uncertain ? <AppButton label="Thử lại thao tác đang chờ" disabled={action.busy} onPress={action.retry} /> : null}</View> : null; }

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'white' }, inbox: { alignSelf: 'center', width: '100%', maxWidth: 440, paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE, backgroundColor: 'white' },
  headActions: {flexDirection:'row',alignItems:'center',gap:8},
  head: {paddingHorizontal:16,paddingTop:spacing.md,backgroundColor:'#F2F1FC',paddingBottom:14},
  headRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:12},
  title:{...typography.h1,fontSize:27,color:'#272340'},
  icon:{width:44,height:44,borderRadius:16,backgroundColor:'#E4DEFB',alignItems:'center',justifyContent:'center'},
  qrIcon:{backgroundColor:'#D9F3ED'},
  searchBox:{flexDirection:'row',alignItems:'center',backgroundColor:'white',borderRadius:16,paddingLeft:14,gap:9,borderWidth:1,borderColor:'#E5E2F4'},
  search:{...typography.bodySmall,flex:1,minWidth:0,minHeight:44,color:c.textPrimary},
  clear:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  filter:{flex:1,minHeight:44,justifyContent:'center',alignItems:'center',borderRadius:16},
  fresh:{backgroundColor:'#F3F6FF',borderRadius:18,marginHorizontal:-8,paddingHorizontal:8,borderBottomWidth:0,marginVertical:3},
  discovery:{fontSize:13,lineHeight:19,padding:12,color:c.textSecondary,backgroundColor:'#F6F6FC',borderRadius:14,marginVertical:6},
  person:{flexDirection:'row',alignItems:'center',gap:12,padding:12,borderRadius:18,backgroundColor:'#F6F6FC'},
  tabs:{flexDirection:'row',backgroundColor:'#F1F1F8',borderRadius:16,padding:4},
  tab:{flex:1,minHeight:44,alignItems:'center',justifyContent:'center',borderRadius:13},
  tabLabel:{...typography.label,color:c.textSecondary,fontWeight:'600'},
  activeTab:{backgroundColor:'white',elevation:1,shadowColor:'#282450',shadowOpacity:0.08,shadowRadius:4,shadowOffset:{width:0,height:1}},
  roundIcon:{width:56,height:56,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:'#ECE8FF'},
  hint:{...typography.bodySmall,color:c.textSecondary,textAlign:'center',lineHeight:20},
  qrEmpty:{alignItems:'center',gap:12,padding:20,backgroundColor:'#F8F8FD',borderRadius:22},
  code:{padding:10,borderRadius:20,backgroundColor:'white'},
  focusBox:{width:'72%',aspectRatio:1,maxWidth:235},
  corner:{width:33,height:33,borderColor:'#8EF4DA',borderTopWidth:4,borderLeftWidth:4,borderTopLeftRadius:14},
  qrActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  qrButton: { flexGrow: 1, flexBasis: 100, paddingHorizontal: 3, gap: 4 },
  qrSave: { flexGrow: 1, flexBasis: 76, paddingHorizontal: 3, gap: 4 },
  scanner: { width: '100%', height: 288, overflow: 'hidden', borderRadius: 24, backgroundColor: '#212238', alignItems: 'center', justifyContent: 'center', padding: 16 }, myQr: { alignItems:'center',gap:12,padding:14,borderRadius:22,backgroundColor:'#EFF8F6' },
  threadRow:{minHeight:76,borderBottomWidth:1,borderColor:c.border,alignItems:'center',flexDirection:'row'},
  infoButton:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:22,backgroundColor:'#D8F2EA'},
  pin:{minHeight:98,backgroundColor:'#ECF8F5',borderRadius:16,paddingHorizontal:12,marginVertical:8},
  tag:{fontSize:12,fontWeight:'600',color:'#08746D'},
  time:{fontSize:12,color:c.textSecondary},
  end:{alignItems:'flex-end',gap:4},
  list: {paddingHorizontal:16,paddingBottom:16}, row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }, inboxCard: { minHeight:76, borderBottomWidth:1, borderColor:c.border, backgroundColor: 'white' }, avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#E9DFF9', alignItems: 'center', justifyContent: 'center' }, initials: { ...typography.h3, fontSize: 17, color: c.primary }, name: { ...typography.label, fontSize:16,fontWeight:'600',color:c.textPrimary }, preview: { ...typography.bodySmall, fontSize:14,lineHeight:20, color: c.textSecondary, marginTop: 3 }, grow: { flex: 1, minWidth: 0 }, unread: { ...typography.caption, color: 'white', backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3 },
  empty: { padding: 18, alignItems: 'center', gap: 12 }, input: { ...typography.bodySmall, minHeight: 44, padding: 12, borderRadius: 11, backgroundColor: 'white', color: c.textPrimary, borderWidth: 1, borderColor: c.border }, inputRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }, friendCard: { padding: 12, borderWidth: 1, borderColor: c.border, borderRadius: 14, gap: 8 }, error: { ...typography.bodySmall, color: c.dangerText }, notice: { padding: 12, gap: 8 }, qrText: { ...typography.caption, fontSize: 10, color: c.textSecondary, textAlign: 'center' },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, emojiCell: { width: '21%', minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: c.brandSoft, borderRadius: 12 }, emojiButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, emojiGlyph: { ...typography.body, fontSize: 25, color: '#9477B8' },
});
