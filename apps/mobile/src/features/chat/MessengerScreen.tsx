import { spacing } from '@/design-system/tokens/spacing';
import { ConversationHeader, ConversationStatus, ChatAvatar as Avatar, conversationUi as threadUi } from './ConversationUi';
import { OlderMessagesStatus } from './OlderMessagesStatus';
import { chatReadIsUsable } from './chatReadState';
import { ConversationDetails, UnblockButton } from "./ConversationDetails";
import { ChatTextEntry } from './ChatTextEntry';
import { useChatScroll } from './useChatScroll';
import { ApiError } from '@/types/auth';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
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
import { socialChatApi as api, type SocialPerson, type SocialConnection, type SocialThread } from '@/services/socialChatApi';
import { formatInstantVietnam } from '@/localization/instantDisplay';
import type { CoachingPeriod } from '@/types/coaching';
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
  const online = useChatUpdates(actor, role) ?? [];
  const [search, setSearch] = useState('');
  const { user, sessionCapability } = useAuth();
  const canCoach = (sessionCapability ?? role) === 'TRAINER' && user?.capabilities?.canCoach === true;
  const [selection, select] = useState('Tất cả');
  const category = selection === 'Học viên' && !canCoach ? 'Tất cả' : selection;
  const { qr, code } = useLocalSearchParams<{ qr?: string; code?: string }>();
  const [panel, setPanel] = useState<'group' | 'qr' | 'friends' | null>(null);
  const [external, setExternal] = useState<string>();
  const [scannerId, setScannerId] = useState(0);
  const consumed = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (qr !== '1') { consumed.current = null; return; }
    const incoming = code === undefined ? undefined
      : typeof code === 'string' && /^[A-Za-z0-9_-]{32}$/.test(code) ? code : 'invalid';
    if (consumed.current === (incoming ?? 'camera')) return;
    consumed.current = incoming ?? 'camera';
    setExternal(incoming);
    setScannerId(id => id + 1);
    setPanel('qr');
    // Consume once so opening the same link again starts a fresh preview.
    router.setParams({qr: undefined, code: undefined});
  }, [qr, code, router]);
  const [memberSearch, setMemberSearch] = useState('');
  const [groupTitle, setGroupTitle] = useState(''); const [selected, setSelected] = useState<string[]>([]);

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
  const coach = useQuery({ queryKey: [...session.key, 'coach-current'], queryFn: ({ signal }) => coachingApi.getCurrentContext(queryReadScope(session.binding, signal)), enabled: !!actor && role === 'STUDENT', gcTime: 0 });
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
    enabled: !canCoach && category === 'Bạn bè' && search.trim().length >= 3,
    queryFn: () => api.people(search.trim(), live),
  });
  const pending = connections.filter(row => row.status === 'PENDING' && !canCoach && !row.person.canCoach);
  const incoming = pending.filter(row => row.incoming);
  const orderedFriends = [...incoming, ...pending.filter(row => !row.incoming)];
  const rows = chatReadIsUsable(threads) ? [...new Map((threads.data?.pages.flatMap(page => page.items) ?? []).map(row => [row.id, row])).values()] : [];
  const refresh = async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); };
  const open = (person: SocialPerson) => { const body = { userId: person.id, commandKey: createCommandKey() }; action.run(() => api.open(body, live), async result => { await refresh(); if (live()) { setPanel(null); router.push(`/social-chat/${result.id}` as never); } }); };
  const decide = (row: SocialConnection, decision: string) => {
    const body = { action: decision, expectedVersion: row.version, commandKey: createCommandKey() };
    action.run(async () => {
      try { return await api.decide(row.id, body, live); }
      finally { if (live()) void refresh(); }
    }, () => undefined);
  };
  const request = (person: SocialPerson) => {
    const body = { userId: person.id, commandKey: createCommandKey() };
    action.run(() => api.request(body, live), async () => {
      await refresh();
      if (live()) setPanel('friends');
    });
  };
  const createGroup = () => { const body = { title: groupTitle.trim(), memberIds: [...selected], commandKey: createCommandKey() }; action.run(() => api.group(body, live), async result => { await refresh(); if (live()) { setPanel(null); setSelected([]); setGroupTitle(''); router.push(`/social-chat/${result.id}` as never); } }); };
  const filter = normalizeSearch(search);
  const friendIds = new Set(accepted.map(connection => connection.person.id));
  const socialMatches = category === 'Học viên' ? [] : rows
    .filter(row => category === 'Tất cả' || acceptedDirect(row, actor, friendIds))
    .filter(row => normalizeSearch(row.title).includes(filter)
    || row.members.some(person => person.id !== actor && normalizeSearch(person.displayName).includes(filter)));
  const coachingPages = chatReadIsUsable(coachingThreads) ? coachingThreads.data?.pages : undefined;
  const coachingRows = useMemo(() => [...new Map((coachingPages?.flatMap(page => page.items) ?? [])
    .map(row => [row.id, row])).values()], [coachingPages]);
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
  const markers = useMemo(() => historyMarkers(coachingRows, periods ?? [], actor), [coachingRows, periods, actor]);
  const coachingMatches = coachingRows.filter(row => category === 'Tất cả' || (category === 'Học viên' && row.trainerId === actor)).filter(row => normalizeSearch(row.counterpartyName || 'Hội thoại huấn luyện').includes(filter));
  const currentCoach = !coach.isError && coach.data?.relationship?.status === 'ACTIVE' && coach.data.currentPeriod?.mode === 'HUMAN_COACH'
    && coach.data.currentPeriod.trainerId === coach.data.relationship.trainerId ? coach.data.relationship.counterparty : null;
  const contacts = friends.isError ? [] : accepted.map(row => row.person);
  const directContacts = new Set(rows.filter(row => row.kind === 'DIRECT').flatMap(row => row.members.filter(person => person.id !== actor).map(person => person.id)));
  // Connections are independent of inbox pagination. A real thread takes
  // precedence as soon as its page arrives, without revealing hidden history.
  const restricted = category === 'Tất cả'
    ? connections.filter(row => row.status === 'BLOCKED' && row.blockedByMe
      && !directContacts.has(row.person.id) && normalizeSearch(row.person.displayName).includes(filter))
    : [];
  const contactMatches = category === 'Học viên' ? [] : contacts.filter(person => !directContacts.has(person.id) && normalizeSearch(person.displayName).includes(filter));
  const showCoachCard = category === 'Tất cả' && !!currentCoach && !coachingRows.some(row => row.coachingPeriodId === coach.data?.currentPeriod?.id)
    && normalizeSearch(currentCoach.displayName).includes(filter);
  const threadOnline = (members: SocialPerson[]) => members.some(person => person.id !== actor && online.includes(person.id));
  const coachPerson = category === 'Tất cả' && currentCoach && { id: currentCoach.userId, displayName: currentCoach.displayName };
  const allContacts = coachPerson && !contacts.some(person => person.id === coachPerson.id) ? [...contacts, coachPerson] : contacts;
  const pickerLabel = (person: SocialPerson) => {
    const matches = allContacts.filter(other => normalizeSearch(other.displayName) === normalizeSearch(person.displayName));
    return matches.length > 1 ? `${person.displayName} · ${matches.map(other => other.id).sort().indexOf(person.id) + 1}` : person.displayName;
  };
  const toggleMember = (id: string) => {
    if (action.locked || !live()) return;
    setSelected(old => old.includes(id) ? old.filter(item => item !== id) : old.length < 19 ? [...old, id] : old);
  };
  const complete = threads.isSuccess && coachingThreads.isSuccess && !threads.hasNextPage && !coachingThreads.hasNextPage;
  return <SafeAreaView edges={['top']} style={s.screen}><ScrollView contentContainerStyle={s.inbox} keyboardShouldPersistTaps="handled">
    <View style={s.head}><View style={s.headRow}><Text accessibilityRole="header" style={s.title}>Tin nhắn</Text><View style={s.headActions}><Pressable testID="messenger-friends" accessibilityRole="button" style={s.icon}
      accessibilityLabel={incoming.length ? `Lời mời kết bạn (${incoming.length})` : 'Lời mời kết bạn'}
      onPress={() => { setPanel('friends'); void friends.refetch(); }}>
      <AppIcon name="invitations" size={24} color={c.primary} />
      {incoming.length ? <Text style={[s.unread,{position:'absolute',top:0,right:0}]}>{incoming.length}</Text> : null}
    </Pressable><Pressable testID="messenger-qr" accessibilityRole="button" accessibilityLabel="Quét QR" disabled={action.locked} onPress={() => { setExternal(undefined); setScannerId(id => id + 1); setPanel('qr'); }} style={s.icon}><AppIcon name="qr" size={23} color={c.primary} /></Pressable><Pressable testID="messenger-create-group" accessibilityRole="button" accessibilityLabel="Tạo nhóm chat" disabled={action.locked} onPress={() => { setMemberSearch(''); setPanel('group'); }} style={s.icon}><AppIcon name="plus" size={25} color={c.primary} /></Pressable></View></View><TextInput accessibilityLabel="Tìm người trò chuyện" placeholder="Tìm kiếm" placeholderTextColor="#B9A7D6" value={search} onChangeText={setSearch} style={s.search} /></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 16 }}>
      {(canCoach ? ['Tất cả', 'Học viên', 'Bạn bè'] : ['Tất cả', 'Bạn bè']).map(name => <Pressable key={name} accessibilityRole="button"
        accessibilityLabel={name} accessibilityState={{ selected: category === name }} onPress={() => select(name)}
        style={{ paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 22, backgroundColor: category === name ? c.primary : c.canvas }}>
        <Text style={{ color: category === name ? 'white' : c.textPrimary }}>{name}</Text>
      </Pressable>)}
    </ScrollView>
    {category !== 'Học viên' && allContacts.length ? <ScrollView testID="messenger-avatar-strip" horizontal contentContainerStyle={s.people} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {coachPerson && normalizeSearch(coachPerson.displayName).includes(filter) ? <Pressable testID="messenger-coach-avatar" accessibilityRole="button" accessibilityLabel={`Huấn luyện viên ${pickerLabel(coachPerson)}`} disabled={action.locked} style={s.person} onPress={() => router.push(`/chat/new?studentId=${actor}&periodId=${coach.data!.currentPeriod!.id}` as never)}><Avatar size={70} name={coachPerson.displayName} canCoach={currentCoach?.canCoach === true} online={online.includes(coachPerson.id)} /><Text numberOfLines={1} ellipsizeMode="tail" style={s.personName}>{coachPerson.displayName.trim().split(/\s+/).at(-1)}</Text><Text numberOfLines={1} ellipsizeMode="tail" style={s.personName}>HLV</Text></Pressable> : null}
      {contacts.filter(p => !coachPerson || p.id !== coachPerson.id).map(person => normalizeSearch(person.displayName).includes(filter) ? <Pressable testID={`messenger-avatar-${person.id}`} accessibilityRole="button" accessibilityLabel={`Mở trò chuyện với ${pickerLabel(person)}`} key={person.id} onPress={() => open(person)} disabled={action.locked} style={s.person}><Avatar size={70} name={person.displayName} canCoach={person.canCoach === true} online={online.includes(person.id)} /><Text numberOfLines={1} ellipsizeMode="tail" style={s.personName}>{person.displayName.trim().split(/\s+/).at(-1)}</Text></Pressable> : null)}
    </ScrollView> : null}
    <View style={s.list}>
      {category === 'Bạn bè' && !canCoach && search.trim().length >= 3 && !candidates.isError
        ? candidates.data?.filter(p => !p.canCoach && !connections.some(row => row.person.id === p.id)).map(p =>
          <View style={s.row} key={p.id}><Avatar name={p.displayName} /><Text style={[s.name,s.grow]}>{p.displayName}</Text>
            <AppButton label="Kết bạn" variant="secondary" disabled={action.locked} onPress={() => request(p)} />
          </View>) : null}
      {showCoachCard && coachPerson ? <Pressable accessibilityRole="button" accessibilityLabel={`Nhắn tin với huấn luyện viên ${pickerLabel(coachPerson)}`} style={[s.row, s.inboxCard]} onPress={() => router.push(`/chat/new?studentId=${actor}&periodId=${coach.data!.currentPeriod!.id}` as never)}><Avatar name={coachPerson.displayName} canCoach={currentCoach?.canCoach === true} online={online.includes(coachPerson.id)} /><View style={s.grow}><Text style={s.name}>{pickerLabel(coachPerson)}</Text><Text style={s.preview}>Huấn luyện viên · Bắt đầu trò chuyện</Text></View></Pressable> : null}
      {contactMatches.map(person => <Pressable testID={`messenger-contact-${person.id}`} accessibilityRole="button" accessibilityLabel={`Mở trò chuyện bạn bè với ${pickerLabel(person)}`} key={person.id} onPress={() => open(person)} disabled={action.locked} style={[s.row, s.inboxCard]}><Avatar name={person.displayName} canCoach={person.canCoach === true} online={online.includes(person.id)} /><View style={s.grow}><Text style={s.name}>{pickerLabel(person)}</Text><Text style={s.preview}>Bạn bè · Bắt đầu trò chuyện</Text></View></Pressable>)}
      {threads.isPending ? <ActivityIndicator color={c.primary} /> : threads.isError ? <Retry label="Chưa tải được tin nhắn" onPress={() => void threads.refetch()} /> : null}
      {coachingMatches.map(row => {
        const name = row.counterpartyName || 'Hội thoại huấn luyện';
        const marker = markers.get(row.id);
        const isCoach = currentCoach && coach.data?.currentPeriod?.id === row.coachingPeriodId;
        const label = row.sendAllowed ? `Mở trò chuyện huấn luyện hiện tại với ${name}`
          : `Xem lịch sử huấn luyện với ${name} · ${marker} · Chỉ đọc`;
        return <Pressable key={`coaching-${row.id}`} accessibilityRole="button" accessibilityLabel={label}
          onPress={() => router.push(`/chat/${row.id}` as never)} style={[s.row, s.inboxCard]}>
          <Avatar name={name} canCoach={row.counterpartyCanCoach === true} online={online.includes(actor === row.studentId ? row.trainerId : row.studentId)} />
          <View style={s.grow}>
            <Text style={s.name}>{name}</Text>
            <Text style={s.preview}>{!row.sendAllowed ? 'Lịch sử · Chỉ đọc' : isCoach ? 'Huấn luyện viên' : 'Trò chuyện huấn luyện'}</Text>
            {marker ? <Text style={s.preview}>{marker}</Text> : null}
          </View>
        </Pressable>;
      })}
      {socialMatches.map(row => {
        const direct = row.kind === 'DIRECT';
        const friend = acceptedDirect(row, actor, friendIds);
        const channel = friend ? 'Bạn bè' : 'Trò chuyện trực tiếp';
        const readOnly = direct && !row.sendAllowed;
        const label = direct
          ? `Mở trò chuyện ${friend ? 'bạn bè' : 'trực tiếp'} với ${row.title}${readOnly ? ' · Chỉ đọc' : ''}`
          : `Mở ${row.title}`;
        const fallback = !direct ? `${row.members.length} thành viên`
          : readOnly ? `${channel} · Chỉ đọc` : friend ? 'Bạn bè · Bắt đầu trò chuyện' : channel;
        return <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={label}
          onPress={() => router.push(`/social-chat/${row.id}` as never)} style={[s.row, s.inboxCard]}>
          <Avatar name={row.title} canCoach={direct && row.members.some(person => person.id !== actor && person.canCoach === true)}
            online={direct && threadOnline(row.members)} />
          <View style={s.grow}>
            <Text style={s.name}>{row.title}</Text>
            {readOnly && row.lastMessage ? <Text style={s.preview}>{`${channel} · Chỉ đọc`}</Text> : null}
            <Text style={s.preview} numberOfLines={row.lastMessage ? 1 : undefined}>{row.lastMessage || fallback}</Text>
          </View>
          {row.unread ? <Text style={s.unread}>{row.unread}</Text> : null}
        </Pressable>;
      })}
      {restricted.map(row => <Pressable key={row.id} accessibilityRole="button"
        accessibilityLabel={`Mở trò chuyện với ${row.person.displayName} · Bạn đã chặn`}
        onPress={() => router.push(`/social-chat/blocked/${row.id}` as never)} style={[s.row, s.inboxCard]}>
        <Avatar name={row.person.displayName} />
        <View style={s.grow}>
          <Text style={s.name}>{row.person.displayName}</Text>
          <Text style={s.preview}>Bạn đã chặn người này</Text>
        </View>
      </Pressable>)}
      {category === 'Tất cả' && !filter && complete && !restricted.length && !rows.length && !coachingRows.length && !contacts.length && !showCoachCard ? <View style={s.empty}><Text style={s.name}>Chưa có cuộc trò chuyện</Text><Text style={s.preview}>Quét QR trên thanh tiêu đề để kết nối.</Text></View> : null}
      {coachingThreads.isPending ? <ActivityIndicator color={c.primary} /> : coachingThreads.isError ? <Retry label="Chưa tải được hội thoại huấn luyện" onPress={() => void coachingThreads.refetch()} /> : null}
      {(!!filter || category !== 'Tất cả') && complete && !restricted.length && !socialMatches.length && !coachingMatches.length && !contactMatches.length && !showCoachCard ? <Text accessibilityLiveRegion="polite" style={s.preview}>{filter ? 'Không tìm thấy người phù hợp.' : category === 'Học viên' ? 'Chưa có hội thoại với học viên.' : 'Chưa có cuộc trò chuyện với bạn bè.'}</Text> : null}
      {threads.hasNextPage || coachingThreads.hasNextPage ? <AppButton label={filter ? "Tìm trong trang tiếp theo" : "Tải thêm"} variant="ghost" loading={threads.isFetchingNextPage || coachingThreads.isFetchingNextPage} onPress={() => {
        if (threads.hasNextPage && !threads.isFetching) void threads.fetchNextPage();
        if (coachingThreads.hasNextPage && !coachingThreads.isFetching) void coachingThreads.fetchNextPage();
      }} /> : null}
      {friends.isError ? <Retry label="Chưa tải được bạn bè" onPress={() => void friends.refetch()} /> : null}
    </View>
    {!panel && action.error ? <ActionNotice action={action} /> : null}
  </ScrollView>
    {panel ? <GymStarSheet
      footer={panel === 'group' ? <View style={{padding:12, gap:6}}><Text aria-live="polite" accessibilityLiveRegion="polite" style={s.preview}>Đã chọn {selected.length} người</Text><AppButton label="Tạo nhóm" disabled={action.locked || !groupTitle.trim() || selected.length < 2 || selected.some(id => !accepted.some(row => row.person.id === id))} loading={action.busy} onPress={createGroup} /></View> : null} title={panel === 'group' ? 'Tạo nhóm chat' : panel === 'qr' ? 'Quét mã QR' : 'Lời mời kết bạn'} onClose={() => { if (!action.locked) setPanel(null); }}>

      {panel === 'qr' ? <SocialQr key={scannerId} external={external} trainer={canCoach} show={(id) => { setPanel(null); router.push(`/coaching/${id}` as never); }} actor={actor} live={live} onPerson={person => request(person)} disabled={action.locked} /> : null}
      {panel === 'group' ? <><TextInput accessibilityLabel="Tên nhóm chat" placeholder="Tên nhóm" value={groupTitle} onChangeText={setGroupTitle} maxLength={100} editable={!action.locked} style={s.input} />
        <View style={{flexDirection:'row',alignItems:'center'}}>
          <TextInput accessibilityLabel="Tìm thành viên" placeholder="Chọn 2–19 bạn" value={memberSearch} onChangeText={setMemberSearch} style={[s.input,{flex:1}]} />
          {memberSearch ? <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm thành viên" style={{padding:14,minWidth:44,minHeight:44}} onPress={() => setMemberSearch('')}><Text style={s.name}>×</Text></Pressable> : null}
        </View>
        {selected.length ? <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:8}}>
          {selected.map(id => {
            const person = accepted.find(row => row.person.id === id)?.person;
            const name = person ? pickerLabel(person) : 'Thành viên không còn khả dụng';
            return <Pressable key={id} accessibilityRole="button" accessibilityLabel={'Bỏ chọn ' + name}
              disabled={action.locked} onPress={() => toggleMember(id)}
              style={{minHeight:44,paddingHorizontal:12,borderRadius:16,justifyContent:'center',backgroundColor:c.surface}}>
              <Text style={{color:c.primary}}>{name} ×</Text>
            </Pressable>;
          })}
        </ScrollView> : null}
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{maxHeight: 300}}>
        {!accepted.some(({ person }) => normalizeSearch(pickerLabel(person)).includes(normalizeSearch(memberSearch))) && <Text style={s.preview}>Không tìm thấy bạn bè phù hợp.</Text>}
        {accepted.filter(({ person }) => normalizeSearch(pickerLabel(person)).includes(normalizeSearch(memberSearch))).map(({person}) => {
        const display = pickerLabel(person);
        const checked = selected.includes(person.id);
        const disabled = action.locked || (!checked && selected.length >= 19);
        return Platform.OS === 'web' ? <label key={person.id} style={{display:'flex',gap:12,alignItems:'center',minHeight:52, cursor:disabled ? 'default' : 'pointer', padding:6, borderRadius:12, backgroundColor:checked ? '#F2EFFF' : undefined}}>
          <Avatar name={person.displayName} canCoach={person.canCoach === true} />
          <Text style={[s.name,s.grow]}>{display}</Text>
          <input type="checkbox" style={{width:22,height:22,accentColor:'#7054DD'}} aria-label={display} checked={checked} disabled={disabled} onChange={() => toggleMember(person.id)}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (!event.repeat && !disabled) toggleMember(person.id); } }} />
        </label> : <Pressable key={person.id} accessibilityRole="checkbox" accessibilityLabel={display} aria-checked={checked} accessibilityState={{checked,disabled}} disabled={disabled} onPress={() => toggleMember(person.id)} style={s.row}><Avatar name={person.displayName} canCoach={person.canCoach === true} /><Text style={[s.name,s.grow]}>{display}</Text><Text>{checked ? '✓' : '○'}</Text></Pressable>;
      })}</ScrollView></> : null}

      {panel === 'friends' ? <>
        {!friends.isError && !orderedFriends.length ? <Text style={s.preview}>{friends.isFetching ? 'Đang tải…' : 'Chưa có lời mời kết bạn.'}</Text> : null}
        {friends.isError ? <Retry label="Chưa tải được lời mời" onPress={() => void friends.refetch()} /> : null}
        {orderedFriends.map(row => <View key={row.id} style={s.friendCard}>
          <Text style={s.name}>{row.person.displayName}</Text>
          <Text style={s.preview}>{row.incoming ? 'Lời mời đến' : 'Đã gửi lời mời'}</Text>
          {row.incoming ? <><AppButton label="Đồng ý" disabled={action.locked} onPress={() => decide(row,'ACCEPT')} />
              <AppButton label="Từ chối" variant="secondary" disabled={action.locked} onPress={() => decide(row,'REJECT')} /></>
            : <AppButton label="Hủy lời mời" variant="secondary" disabled={action.locked} onPress={() => decide(row,'CANCEL')} />}
        </View>)}
      </> : null}

      <ActionNotice action={action} />
    </GymStarSheet> : null}
  </SafeAreaView>;
}

function qrFailure(e: unknown) {
  const reason = e instanceof ApiError ? e.errorResponse?.errorCode : '';
  return reason === 'SOCIAL_ROLE_UNSUPPORTED' ? 'Không hỗ trợ kết nối giữa hai HLV hoặc tài khoản chưa đủ điều kiện.'
        : reason === 'SOCIAL_INVALID_TARGET' ? 'Bạn không thể quét mã của chính mình.'
        : reason === 'TRAINER_NOT_ELIGIBLE' ? 'HLV hiện chưa nhận học viên.'
        : reason === 'COACHING_CONNECTION_UNAVAILABLE' ? 'Không thể kết nối hai tài khoản này.'
        : reason === 'SOCIAL_QR_INVALID' || reason === 'SOCIAL_QR_NOT_FOUND' || reason === 'COACHING_QR_NOT_FOUND' ? 'Mã QR không còn khả dụng. Hãy yêu cầu mã mới.'
        : reason === 'COACHING_STUDENT_ALREADY_ASSIGNED' ? 'Học viên đã có HLV.'
        : 'Chưa thể kết nối. Kiểm tra mã QR và mạng rồi quét lại.';
}

function SocialQr({ external, trainer, show, actor, live: parentLive, onPerson, disabled }: { external?: string; trainer: boolean; show: (id: string) => void; actor: string; live: () => boolean; onPerson: (person: SocialPerson) => void; disabled: boolean }) {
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
    setSaved(''); setRelation(null); setConfirm(false); setLink(undefined); setPerson(null); setError(''); setMode(next);
  };
  const cache = useQueryClient();
  const [relation, setRelation] = useState<import('@/types/coaching').CoachingRelationship | null>(null);
  const retry = useRef(new Map<string, string>());
  const [confirm, setConfirm] = useState(false);

  const [previewRelation, setPreviewRelation] = useState<string | null>(null);
  const resolve = async (value: string, expectedId?: string) => {
    if (!live()) return;
    const scope = {...binding, shouldContinue: live};
    try {
      const {person: target, action, relationshipId} = await api.identify(value, live);
      if (!live()) return;
      if (expectedId && (target.id !== expectedId || (relationshipId ?? null) !== previewRelation || action !== (trainer ? 'INVITE' : 'REQUEST'))) {
        setPerson(null);
        setError('Thông tin kết nối đã thay đổi. Vui lòng quét lại.');
        return;
      }
      if (action === 'FRIEND') { setPerson(target); return; }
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
    const valid = () => !cancelled && live() && attempt.current === 0;
    void api.identify(external, valid).then(result => {
      if (!valid()) return;
      setPerson(result.person);
      setPreviewRelation(result.relationshipId ?? null);
      setConfirm(result.action !== 'FRIEND');
    }).catch(e => { if (valid()) setError(qrFailure(e)); });
    return () => { cancelled = true; };
  }, [external, live]);
  const scan = async (input: { data: string } | 'image') => {
    if (!live() || busy.current || locked) return;
    if (input !== 'image' && cameraAttempt !== attempt.current) return;
    setCameraAttempt(++attempt.current);
    busy.current = true;
    setResolving(true); setMode('camera'); setSaved(''); setRelation(null); setConfirm(false); setLink(undefined); setPerson(null); setError('');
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
      if (valid.length !== 1) { setError('Chọn ảnh có đúng một mã QR GymStar.'); return; }
      await resolve(valid[0]);
    } catch { if (live()) setError('Chưa đọc được QR trong ảnh. Hãy chọn ảnh khác hoặc quét bằng camera.'); }
    finally {
      busy.current = false;
      if (live()) setResolving(false);
    }
  };
  return <>
    {mode === 'camera' ? <>
      {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
      {person ? <View style={s.friendCard}><Text style={s.name}>{person.displayName}</Text>
        {relation ? <>
          <Text style={s.preview}>{trainer ? 'Đã mời làm học viên · Chờ học viên xác nhận' : 'Đã gửi yêu cầu huấn luyện · Chờ HLV xác nhận'}</Text>
          <AppButton label="Xem hoặc hủy yêu cầu" onPress={() => show(relation.id)} />
        </> : confirm && link ? <AppButton label={previewRelation ? 'Xem quan hệ huấn luyện' : trainer ? 'Mời làm học viên' : 'Gửi yêu cầu huấn luyện'} disabled={locked}
          onPress={() => { if (!live() || attempt.current !== 0 || busy.current) return; busy.current = true; setError(''); setResolving(true);
            void resolve(link, person.id).finally(() => { busy.current = false; if (live()) setResolving(false); }); }} />
          : <AppButton label="Gửi lời mời kết bạn" disabled={locked} onPress={() => { if (live() && !busy.current && cameraAttempt === attempt.current) onPerson(person); }} />}
      </View> : null}
      {link && !person && !error ? <ActivityIndicator accessibilityLabel="Đang kiểm tra mã QR" color={c.primary} /> : null}
      {error || person || link ? <AppButton label="Quét lại" disabled={locked} onPress={() => resetScanner('camera')} />
        : resolving || !permission ? <ActivityIndicator color={c.primary} />
        : !permission.granted ? <Text style={s.preview}>Cho phép camera để quét QR. Nếu đã từ chối, hãy cấp quyền trong cài đặt hoặc chọn ảnh QR.</Text>
        : active ? <View style={s.scanner}>
          <CameraView testID="social-qr-camera" style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={disabled ? undefined : result => { void scan(result); }} />
        </View> : null}
    </> : <View style={s.myQr}>
      <Text style={s.name}>Mã QR của tôi</Text>
      {qr.isPending ? <ActivityIndicator color={c.primary} /> : qr.isError ? <Text accessibilityRole="alert" style={s.error}>Chưa tải được mã QR. Chạm QR của tôi để thử lại.</Text> : qr.data ? <CoachingQrMatrixView qrUri={qr.data.qrUri} size={220} accessibilityLabel="Mã QR GymStar" /> : null}
    </View>}
    <View style={s.qrActions}>
      <AppButton label={mode === 'mine' && !qr.isError ? 'Quét QR' : 'QR của tôi'} icon={mode === 'mine' ? undefined : 'qr'} style={s.qrButton} variant="secondary" disabled={locked} onPress={() => {
        if (mode === 'mine' && qr.isError) void qr.refetch();
        else resetScanner(mode === 'mine' ? 'camera' : 'mine');
      }} />
      <AppButton label="Chọn ảnh QR" style={s.qrButton} variant="secondary" disabled={locked} onPress={() => scan('image')} />
      {mode === 'mine' ? <AppButton label="Lưu QR" style={s.qrSave} loading={saving}
        disabled={locked || !qr.data?.qrUri || qr.isError} onPress={saveMine} /> : null}
    </View>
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
  const online = useChatUpdates(actor, role) ?? []; const [text, setText] = useState(''); const [info, setInfo] = useState(false);
  const thread = useQuery({ queryKey: [...key, 'detail'], queryFn: () => api.thread(id, live), retry: false, gcTime: 0, refetchInterval: 15000 });
  const messages = useInfiniteQuery({ queryKey: [...key, 'messages', 'cursor'], initialPageParam: null as string | null, queryFn: ({ pageParam }) => api.messages(id, pageParam, live), retry: false, getNextPageParam: page => page.nextCursor ?? undefined, enabled: chatReadIsUsable(thread) && !!thread.data, gcTime: 0, refetchInterval: 15000 });
  const messagesReadable = chatReadIsUsable(messages);
  const threadReadable = !!thread.data && chatReadIsUsable(thread);
  const directConnections = useQuery({
    queryKey: [...key, 'connections'], queryFn: () => api.connections(live),
    enabled: threadReadable && thread.data?.kind === 'DIRECT', gcTime: 0, refetchInterval: 15000,
  });
  const acceptedPeers = new Set((chatReadIsUsable(directConnections) ? directConnections.data ?? [] : [])
    .filter(connection => connection.status === 'ACCEPTED').map(connection => connection.person.id));
  const directLabel = thread.data && acceptedDirect(thread.data, actor, acceptedPeers) ? 'Bạn bè' : 'Trò chuyện trực tiếp';
  const deniedRead = !threadReadable && thread.isError ? thread.error : !messagesReadable && messages.isError ? messages.error : null;
  useEffect(() => {
    if (deniedRead instanceof ApiError && [403, 404].includes(deniedRead.status)) onDenied(true);
  }, [deniedRead, onDenied]);
  const rows = useMemo(() => messagesReadable ? [...new Map((messages.data?.pages.flatMap(page => page.items) ?? []).map(row => [row.id, row])).values()].reverse() : [], [messages.data, messagesReadable]);
  const orderedIds = useMemo(() => rows.map(row => row.id), [rows]);
  const { onLayout, onHistoryKeyDown, beginUserScroll, scrollRef, hasNewMessages, onScroll, onContentSizeChange, scrollToBottom, registerMessage, inspectMessage, retryOlder, historyScrollStyle, maintainVisibleContentPosition } = useChatScroll(orderedIds, {
    enabled: threadReadable && messagesReadable, hasMore: !!messages.hasNextPage, isFetching: messages.isFetching,
    isError: messages.isFetchNextPageError, pageKey: JSON.stringify(messages.data?.pageParams?.at(-1) ?? null),
    fetchOlder: async () => {
      const count = messages.data?.pages.length ?? 0;
      const result = await messages.fetchNextPage({ cancelRefetch: false });
      return result.isFetchNextPageError || (result.data?.pages.length ?? 0) > count;
    },
  });
  useChatDiagnosticTrace('SOCIAL', { rows: rows.length, pages: messages.data?.pages.length, fetching: thread.isFetching || messages.isFetching, pending: thread.isPending || messages.isPending, error: thread.isError || messages.isError, readable: threadReadable && messagesReadable });
  const writable = threadReadable && messagesReadable && !!thread.data?.sendAllowed;
  const canSend = useDiaryScope('send:' + actor + ':' + id, writable);
  const action = useFrozenAction(thread.data?.kind === 'GROUP' ? live : canSend);
  if (text && thread.data?.sendAllowed === false) setText('');
  const target = {channel:'SOCIAL' as const,thread:id,live};
  const refreshContent = useCallback(() => {
    void cache.invalidateQueries({queryKey:['social',actor]});
    if (live()) scrollToBottom(true);
  }, [cache, actor, live, scrollToBottom]);
  const lastIncoming = rows.filter(message => message.senderId !== actor).at(-1)?.id;
  const lastMarked = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (privateGate || !thread.isSuccess || !threadReadable || !lastIncoming || !live() || lastMarked.current === lastIncoming) return;
    lastMarked.current = lastIncoming;
    void api.markRead(id, live).catch(() => {
      if (lastMarked.current === lastIncoming) lastMarked.current = undefined;
    });
  }, [privateGate, lastIncoming, id, live, thread.isSuccess, threadReadable]);
  const send = (content = text.trim()) => { const body = { body: content, commandKey: createCommandKey() }; if (!body.body || !thread.data?.sendAllowed) return; action.run(() => api.send(id, body, canSend), async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); if (live()) { setText(''); scrollToBottom(true); } }); };

  const leave = () => { const commandKey = createCommandKey(); action.run(() => api.leave(id, commandKey, live), async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); if (live()) router.replace('/messages' as never); }); };
  return <SafeAreaView style={s.screen}><KeyboardAvoidingView style={threadUi.threadScreen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ConversationHeader title={threadReadable ? thread.data?.title || 'Trò chuyện' : 'Trò chuyện'}
      subtitle={!threadReadable ? '' : thread.data?.kind === 'GROUP' ? `${thread.data.members.length} thành viên` : thread.data ? directLabel : ''}
      canCoach={threadReadable && thread.data?.kind === 'DIRECT' && thread.data.members.some(person => person.id !== actor && person.canCoach === true)}
      online={threadReadable && thread.data?.kind === 'DIRECT' && thread.data.members.some(person => person.id !== actor && online.includes(person.id))}
      back={() => router.canGoBack() ? router.back() : router.replace('/messages' as never)} details={() => setInfo(true)} detailsDisabled={!thread.data || !threadReadable} />
    {thread.isPending ? <ConversationStatus busy title="Đang tải hội thoại" /> : thread.isError && !threadReadable ? <Retry label="Không mở được cuộc trò chuyện" onPress={() => void thread.refetch()} /> : null}
    {threadReadable ? <View style={threadUi.messagesWrap}><ScrollView ref={scrollRef} onLayout={onLayout} onScrollBeginDrag={beginUserScroll} {...(Platform.OS === 'web' ? { tabIndex: 0, onKeyDown: onHistoryKeyDown, onWheel: beginUserScroll, onTouchStart: beginUserScroll, onPointerDown: beginUserScroll } : {})} style={historyScrollStyle} maintainVisibleContentPosition={maintainVisibleContentPosition} onScroll={onScroll} scrollEventThrottle={16} onContentSizeChange={onContentSizeChange} contentContainerStyle={threadUi.messages} keyboardShouldPersistTaps="handled">
      <OlderMessagesStatus loading={messages.isFetchingNextPage} error={messages.isFetchNextPageError || thread.isError && threadReadable || messages.isError && messagesReadable}
        errorLabel={messages.isFetchNextPageError ? 'Chưa tải được tin nhắn trước' : 'Chưa cập nhật được hội thoại'}
        retryLabel={messages.isFetchNextPageError ? 'Thử tải lại tin nhắn trước' : 'Thử cập nhật hội thoại'}
        retry={messages.isFetchNextPageError ? retryOlder : () => { void thread.refetch({ cancelRefetch: false }); void messages.refetch({ cancelRefetch: false }); }} disabled={thread.isFetching || messages.isFetching} />
      {messages.isPending && !thread.isPending ? <ConversationStatus busy title="Đang tải tin nhắn" /> : null}
      {messages.isError && !messagesReadable && !messages.isFetchNextPageError ? <Retry label="Chưa tải được tin nhắn" onPress={() => void messages.refetch()} /> : null}
      {rows.map((message, index) => <MessageBubble key={message.id} id={message.id} messageRef={registerMessage} mine={message.senderId === actor} sentAt={message.sentAt} previousSentAt={rows[index - 1]?.sentAt} onInspect={inspectMessage} interactive={Boolean(message.contentKind)} style={[threadUi.bubble, message.senderId === actor ? threadUi.mine : threadUi.bubble, message.contentKind && threadUi.contentBubble]}
        details={message.senderId === actor ? <Text style={threadUi.messageTime}>{message.readCount ? `Đã đọc ${message.readCount}/${message.recipientCount}` : 'Đã gửi'}</Text> : null}>
        {thread.data?.kind === 'GROUP' && message.senderId !== actor ? <Text style={threadUi.sender}>{message.senderName}</Text> : null}
        {!message.contentKind ? <Text selectable style={[threadUi.messageBody, message.senderId === actor && { color: 'white' }]}>{message.body}</Text> : null}
        {message.contentKind ? <ChatContentCard target={target} id={message.id} kind={message.contentKind} revoked={message.revoked} mine={message.senderId===actor} senderName={message.senderName} onChange={refreshContent}/> : null}
        {message.contentKind === 'PHOTO' && !message.revoked && message.body && message.body.trim() !== '' && message.body.trim() !== 'Ảnh' ? (
          <View style={[threadUi.captionBubble, message.senderId === actor ? threadUi.mine : threadUi.bubble]}>
            <Text selectable style={[threadUi.messageBody, message.senderId === actor && { color: 'white' }]}>{message.body}</Text>
          </View>
        ) : null}
      </MessageBubble>)}
      {!messages.isPending && !rows.length ? <Text style={threadUi.emptyText}>Bắt đầu cuộc trò chuyện.</Text> : null}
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
    </View> : <View style={s.grow} />}
    {(writable || thread.data?.kind === 'GROUP') && <ActionNotice action={action} />}
    {writable && thread.data ? <ChatContentComposer disabled={action.locked} target={{...target, live: canSend}} group={thread.data.kind === 'GROUP'} recipient={thread.data.title} refresh={refreshContent}
      onInsertEmoji={(value) => setText(old => old + value)}
      entry={<ChatTextEntry value={text} onChange={setText} locked={action.locked} busy={action.busy} retry={action.uncertain}
        onEmoji={() => undefined} onSend={action.uncertain ? action.retry : () => send(text.trim() || '👍')} />} />
      : thread.data ? <Text style={threadUi.emptyText}>Hiện chưa thể gửi tin. Kiểm tra kết nối bạn bè.</Text> : null}
    {messagesReadable && info && thread.data && threadReadable ? <ConversationDetails
      onRemoved={() => onDenied(true)}
      onBlocked={() => cache.setQueryData([...key, 'detail'], (old?: SocialThread) => old && {...old, sendAllowed: false})}
      friend={thread.data.kind === 'DIRECT' ? thread.data.members.find(member => member.id !== actor) : undefined} canCoach={thread.data.kind === 'DIRECT' && thread.data.members.some(person => person.id !== actor && person.canCoach === true)} target={target} actor={actor} role={role} title={thread.data.title} relationship={thread.data.kind === 'GROUP' ? 'Nhóm trò chuyện' : directLabel} members={thread.data.members} group={thread.data.kind === 'GROUP'} footer={<>{thread.data.kind === 'GROUP' ? <AppButton label="Rời nhóm" tone="danger" variant="secondary" disabled={action.locked} onPress={leave} /> : null}<ActionNotice action={action} /></>} onClose={() => setInfo(false)} /> : null}
  </KeyboardAvoidingView></SafeAreaView>;
}
function Retry({ label, onPress }: { label: string; onPress: () => void }) { return <ConversationStatus title={label} onRetry={onPress} />; }
function ActionNotice({ action }: { action: ReturnType<typeof useFrozenAction> }) { return action.error ? <View style={s.notice}><Text accessibilityRole="alert" style={s.error}>{action.error}</Text>{action.uncertain ? <AppButton label="Thử lại thao tác đang chờ" disabled={action.busy} onPress={action.retry} /> : null}</View> : null; }

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.canvas }, inbox: { alignSelf: 'center', width: '100%', maxWidth: 440, paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE, backgroundColor: c.canvas },
  headActions: { flexDirection: 'row', alignItems: 'center' }, head: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: spacing.md }, headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 17 }, title: { ...typography.h1, fontSize: 27, color: c.textPrimary }, icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, search: { ...typography.bodySmall, backgroundColor: '#FFFFFF', borderRadius: 14, paddingHorizontal: 16, minHeight: 46, color: c.textPrimary },

  qrActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  qrButton: { flexGrow: 1, flexBasis: 100, paddingHorizontal: 3, gap: 4 },
  qrSave: { flexGrow: 1, flexBasis: 76, paddingHorizontal: 3, gap: 4 },
  scanner: { width: '100%', height: 320, overflow: 'hidden', borderRadius: 18, backgroundColor: c.canvas, alignItems: 'center', justifyContent: 'center', padding: 16 }, myQr: { alignItems: 'center', gap: 12, padding: 16 },
  people: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 6, gap: 14 }, person: { width: 78, alignItems: 'center', gap: 5 }, personName: { ...typography.caption, fontSize: 12, color: c.textPrimary, textAlign: 'center', width: '100%' }, list: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, gap: 10 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }, inboxCard: { padding: 12, borderWidth: 1, borderColor: c.border, borderRadius: 18, backgroundColor: 'white' }, avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#E9DFF9', alignItems: 'center', justifyContent: 'center' }, initials: { ...typography.h3, fontSize: 17, color: c.primary }, name: { ...typography.label, color: c.textPrimary }, preview: { ...typography.bodySmall, fontSize: 12, lineHeight: 18, color: c.textSecondary, marginTop: 3 }, grow: { flex: 1, minWidth: 0 }, unread: { ...typography.caption, color: 'white', backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3 },
  empty: { padding: 18, alignItems: 'center', gap: 12 }, input: { ...typography.bodySmall, minHeight: 44, padding: 12, borderRadius: 11, backgroundColor: 'white', color: c.textPrimary, borderWidth: 1, borderColor: c.border }, inputRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }, friendCard: { padding: 12, borderWidth: 1, borderColor: c.border, borderRadius: 14, gap: 8 }, error: { ...typography.bodySmall, color: c.dangerText }, notice: { padding: 12, gap: 8 }, qrText: { ...typography.caption, fontSize: 10, color: c.textSecondary, textAlign: 'center' },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, emojiCell: { width: '21%', minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: c.brandSoft, borderRadius: 12 }, emojiButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, emojiGlyph: { ...typography.body, fontSize: 25, color: '#9477B8' },
});
