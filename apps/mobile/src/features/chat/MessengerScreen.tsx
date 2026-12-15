import { FriendCoachingSheet } from './FriendCoachingSheet';
import { spacing } from '@/design-system/tokens/spacing';
import { ConversationHeader, ConversationStatus, ChatAvatar as Avatar, conversationUi as threadUi } from './ConversationUi';
import { OlderMessagesStatus } from './OlderMessagesStatus';
import { chatReadIsUsable } from './chatReadState';
import { ConversationDetails } from "./ConversationDetails";
import { ChatTextEntry } from './ChatTextEntry';
import { useChatScroll } from './useChatScroll';
import { ApiError } from '@/types/auth';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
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
import { socialChatApi as api, type SocialPerson, type SocialConnection } from '@/services/socialChatApi';
import { chatApi } from '@/services/chatApi';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { CoachingQrMatrixView } from '@/features/coaching/components/CoachingQrMatrixView';
import { encodeQrMatrixToPngBytes } from '@/features/coaching/coachingQrCodec';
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
  return { actor, role, identity, live, binding: b, key: ['social', actor, b.authEpoch, b.capabilityEpoch, subject] as const };
}
export function MessengerScreen() {
  const { user, activeCapability } = useAuth(); const b = getAuthSessionBinding();
  return <MessengerSession key={`${user?.id}:${activeCapability}:${b.authEpoch}:${b.capabilityEpoch}`} />;
}
function MessengerSession() {
  const session = useSession('inbox'); const { actor, role, live } = session;
  const router = useRouter(); const cache = useQueryClient();
  const online = useChatUpdates(actor, role) ?? [];
  const [search, setSearch] = useState('');
  const { user, sessionCapability } = useAuth();
  const canCoach = (sessionCapability ?? role) === 'TRAINER' && user?.capabilities?.canCoach === true;
  const [selection, select] = useState('Tất cả');
  const category = canCoach ? selection : 'Tất cả';
  const friendScroll = useRef(0);
  const [friendId, setFriendId] = useState<string>();
  const [panel, setPanel] = useState<'menu' | 'choose' | 'group' | 'qr' | 'friends' | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [groupTitle, setGroupTitle] = useState(''); const [selected, setSelected] = useState<string[]>([]);
  const [lookup, setLookup] = useState(''); const [lookupQuery, setLookupQuery] = useState('');
  const action = useFrozenAction(live);
  const threads = useInfiniteQuery({
    queryKey: [...session.key, 'threads'],
    initialPageParam: { page: 0, cursor: null as string | null },
    queryFn: ({ pageParam }) => api.threads(pageParam.cursor ? pageParam : pageParam.page, live),
    getNextPageParam: page => page.hasMore ? { page: page.page + 1, cursor: page.nextCursor ?? null } : undefined,
    enabled: !!actor, gcTime: 0, refetchInterval: 15000,
  });
  const friends = useQuery({ queryKey: [...session.key, 'connections'], queryFn: () => api.connections(live), enabled: !!actor, gcTime: 0, refetchInterval: 15000 });
  const people = useQuery({ queryKey: [...session.key, 'people', lookupQuery], queryFn: () => api.people(lookupQuery, live), enabled: lookupQuery.length >= 3 && panel === 'friends', gcTime: 0 });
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
  const pending = connections.filter(row => row.status === 'PENDING');
  const friend = accepted.find(item => item.person.id === friendId && item.person.id !== actor)?.person;
  if (!friend && friendId) setFriendId(undefined);
  const incoming = pending.filter(row => row.incoming);
  const orderedFriends = [...incoming, ...pending.filter(row => !row.incoming), ...connections.filter(row => row.status !== 'PENDING')];
  const rows = chatReadIsUsable(threads) ? [...new Map((threads.data?.pages.flatMap(page => page.items) ?? []).map(row => [row.id, row])).values()] : [];
  const refresh = async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); };
  const open = (person: SocialPerson) => { const body = { userId: person.id, commandKey: createCommandKey() }; action.run(() => api.open(body, live), async result => { await refresh(); if (live()) { setPanel(null); router.push(`/social-chat/${result.id}` as never); } }); };
  const decide = (row: SocialConnection, decision: string) => { const body = { action: decision, expectedVersion: row.version, commandKey: createCommandKey() }; action.run(() => api.decide(row.id, body, live), refresh); };
  const request = (person: SocialPerson) => {
    const body = { userId: person.id, commandKey: createCommandKey() };
    action.run(() => api.request(body, live), async () => {
      await refresh();
      if (live() && panel === 'qr') setPanel('friends');
    });
  };
  const createGroup = () => { const body = { title: groupTitle.trim(), memberIds: [...selected], commandKey: createCommandKey() }; action.run(() => api.group(body, live), async result => { await refresh(); if (live()) { setPanel(null); setSelected([]); setGroupTitle(''); router.push(`/social-chat/${result.id}` as never); } }); };
  const filter = normalizeSearch(search);
  const friendIds = new Set(accepted.map(connection => connection.person.id));
  const socialMatches = category === 'Học viên' ? [] : rows
    .filter(row => category === 'Tất cả' || (row.kind === 'DIRECT' && row.members.some(person => friendIds.has(person.id))))
    .filter(row => normalizeSearch(row.title).includes(filter)
    || row.members.some(person => person.id !== actor && normalizeSearch(person.displayName).includes(filter)));
  const coachingRows = chatReadIsUsable(coachingThreads) ? [...new Map((coachingThreads.data?.pages.flatMap(page => page.items) ?? []).map(row => [row.id, row])).values()] : [];
  const coachingMatches = coachingRows.filter(row => category === 'Tất cả' || (category === 'Học viên' && row.trainerId === actor)).filter(row => normalizeSearch(row.counterpartyName || 'Hội thoại huấn luyện').includes(filter));
  const currentCoach = !coach.isError && coach.data?.relationship?.status === 'ACTIVE' && coach.data.currentPeriod?.mode === 'HUMAN_COACH'
    && coach.data.currentPeriod.trainerId === coach.data.relationship.trainerId ? coach.data.relationship.counterparty : null;
  const contacts = friends.isError ? [] : accepted.map(row => row.person);
  const directContacts = new Set(rows.filter(row => row.kind === 'DIRECT').flatMap(row => row.members.filter(person => person.id !== actor).map(person => person.id)));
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
    <View style={s.head}><View style={s.headRow}><Text accessibilityRole="header" style={s.title}>Tin nhắn</Text><View style={s.headActions}><Pressable testID="messenger-qr" accessibilityRole="button" accessibilityLabel="Quét QR kết bạn" disabled={action.locked} onPress={() => setPanel('qr')} style={s.icon}><AppIcon name="qr" size={23} color={c.primary} /></Pressable><Pressable testID="messenger-create-group" accessibilityRole="button" accessibilityLabel="Tạo nhóm chat" disabled={action.locked} onPress={() => { setMemberSearch(''); setPanel('group'); }} style={s.icon}><AppIcon name="plus" size={25} color={c.primary} /></Pressable></View></View><TextInput accessibilityLabel="Tìm người trò chuyện" placeholder="Tìm kiếm" placeholderTextColor="#B9A7D6" value={search} onChangeText={setSearch} style={s.search} /></View>
    <AppButton testID="messenger-friends" icon="coaching" style={s.friendEntry}
      label={incoming.length ? `Lời mời kết bạn (${incoming.length})` : 'Bạn bè và lời mời'}
      variant={incoming.length ? 'secondary' : 'ghost'} disabled={action.locked}
      onPress={() => { friendScroll.current = 0; setLookup(''); setLookupQuery(''); setPanel('friends'); void friends.refetch(); }} />
    {canCoach ? <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 16 }}>
      {['Tất cả', 'Học viên', 'Bạn bè'].map(name => <Pressable key={name} accessibilityRole="button"
        accessibilityLabel={name} accessibilityState={{ selected: category === name }} onPress={() => select(name)}
        style={{ paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 22, backgroundColor: category === name ? c.primary : c.canvas }}>
        <Text style={{ color: category === name ? 'white' : c.textPrimary }}>{name}</Text>
      </Pressable>)}
    </View> : null}
    {category !== 'Học viên' && allContacts.length ? <ScrollView testID="messenger-avatar-strip" horizontal contentContainerStyle={s.people} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {coachPerson && normalizeSearch(coachPerson.displayName).includes(filter) ? <Pressable testID="messenger-coach-avatar" accessibilityRole="button" accessibilityLabel={`Huấn luyện viên ${pickerLabel(coachPerson)}`} disabled={action.locked} style={s.person} onPress={() => router.push(`/chat/new?studentId=${actor}&periodId=${coach.data!.currentPeriod!.id}` as never)}><Avatar size={70} name={coachPerson.displayName} canCoach={currentCoach?.canCoach === true} online={online.includes(coachPerson.id)} /><Text numberOfLines={1} ellipsizeMode="tail" style={s.personName}>{coachPerson.displayName.trim().split(/\s+/).at(-1)}</Text><Text numberOfLines={1} ellipsizeMode="tail" style={s.personName}>HLV</Text></Pressable> : null}
      {contacts.map(person => normalizeSearch(person.displayName).includes(filter) ? <Pressable testID={`messenger-avatar-${person.id}`} accessibilityRole="button" accessibilityLabel={`Mở trò chuyện với ${pickerLabel(person)}`} key={person.id} onPress={() => open(person)} disabled={action.locked} style={s.person}><Avatar size={70} name={person.displayName} canCoach={person.canCoach === true} online={online.includes(person.id)} /><Text numberOfLines={1} ellipsizeMode="tail" style={s.personName}>{person.displayName.trim().split(/\s+/).at(-1)}</Text></Pressable> : null)}
    </ScrollView> : null}
    <View style={s.list}>
      {showCoachCard && coachPerson ? <Pressable accessibilityRole="button" accessibilityLabel={`Nhắn tin với huấn luyện viên ${pickerLabel(coachPerson)}`} style={[s.row, s.inboxCard]} onPress={() => router.push(`/chat/new?studentId=${actor}&periodId=${coach.data!.currentPeriod!.id}` as never)}><Avatar name={coachPerson.displayName} canCoach={currentCoach?.canCoach === true} online={online.includes(coachPerson.id)} /><View style={s.grow}><Text style={s.name}>{pickerLabel(coachPerson)}</Text><Text style={s.preview}>Huấn luyện viên · Bắt đầu trò chuyện</Text></View></Pressable> : null}
      {contactMatches.map(person => <Pressable testID={`messenger-contact-${person.id}`} accessibilityRole="button" accessibilityLabel={`Nhắn tin với ${pickerLabel(person)}`} key={person.id} onPress={() => open(person)} disabled={action.locked} style={[s.row, s.inboxCard]}><Avatar name={person.displayName} canCoach={person.canCoach === true} online={online.includes(person.id)} /><View style={s.grow}><Text style={s.name}>{pickerLabel(person)}</Text><Text style={s.preview}>Bắt đầu trò chuyện</Text></View></Pressable>)}
      {threads.isPending ? <ActivityIndicator color={c.primary} /> : threads.isError ? <Retry label="Chưa tải được tin nhắn" onPress={() => void threads.refetch()} /> : null}
      {socialMatches.map(row => <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`Mở ${row.title}`} onPress={() => router.push(`/social-chat/${row.id}` as never)} style={[s.row, s.inboxCard]}><Avatar name={row.title} canCoach={row.kind === 'DIRECT' && row.members.some(person => person.id !== actor && person.canCoach === true)} online={row.kind === 'DIRECT' && threadOnline(row.members)} /><View style={s.grow}><Text style={s.name}>{row.title}</Text><Text style={s.preview} numberOfLines={1}>{row.lastMessage || (row.kind === 'GROUP' ? `${row.members.length} thành viên` : 'Bắt đầu trò chuyện')}</Text></View>{row.unread ? <Text style={s.unread}>{row.unread}</Text> : null}</Pressable>)}
      {coachingMatches.map(row => { const name = row.counterpartyName || 'Hội thoại huấn luyện'; return <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`Nhắn tin với ${name}`} onPress={() => router.push(`/chat/${row.id}` as never)} style={[s.row, s.inboxCard]}><Avatar name={name} canCoach={row.counterpartyCanCoach === true} online={online.includes(actor === row.studentId ? row.trainerId : row.studentId)} /><View style={s.grow}><Text style={s.name}>{name}</Text><Text style={s.preview}>{currentCoach && coach.data?.currentPeriod?.id === row.coachingPeriodId ? 'Huấn luyện viên' : row.sendAllowed ? 'Trò chuyện huấn luyện' : 'Lịch sử · Chỉ đọc'}</Text></View></Pressable>; })}
      {category === 'Tất cả' && !filter && complete && !rows.length && !coachingRows.length && !contacts.length && !showCoachCard ? <View style={s.empty}><Text style={s.name}>Chưa có cuộc trò chuyện</Text><Text style={s.preview}>Chọn người trò chuyện hoặc quét QR để kết nối.</Text><AppButton label="Chọn người trò chuyện" variant="secondary" onPress={() => setPanel('choose')} /></View> : null}
      {coachingThreads.isPending ? <ActivityIndicator color={c.primary} /> : coachingThreads.isError ? <Retry label="Chưa tải được hội thoại huấn luyện" onPress={() => void coachingThreads.refetch()} /> : null}
      {(!!filter || category !== 'Tất cả') && complete && !socialMatches.length && !coachingMatches.length && !contactMatches.length && !showCoachCard ? <Text accessibilityLiveRegion="polite" style={s.preview}>{filter ? 'Không tìm thấy người phù hợp.' : category === 'Học viên' ? 'Chưa có hội thoại với học viên.' : 'Chưa có cuộc trò chuyện với bạn bè.'}</Text> : null}
      {threads.hasNextPage || coachingThreads.hasNextPage ? <AppButton label={filter ? "Tìm trong trang tiếp theo" : "Tải thêm"} variant="ghost" loading={threads.isFetchingNextPage || coachingThreads.isFetchingNextPage} onPress={() => {
        if (threads.hasNextPage && !threads.isFetching) void threads.fetchNextPage();
        if (coachingThreads.hasNextPage && !coachingThreads.isFetching) void coachingThreads.fetchNextPage();
      }} /> : null}
      {friends.isError ? <Retry label="Chưa tải được bạn bè" onPress={() => void friends.refetch()} /> : null}
    </View>
    {!panel && action.error ? <ActionNotice action={action} /> : null}
  </ScrollView>
    {panel === 'friends' && friend ? <FriendCoachingSheet person={friend}
      back={() => setFriendId(undefined)}
      dismiss={() => { setFriendId(undefined); setPanel(null); }}
      message={() => { setFriendId(undefined); open(friend); }} /> : panel ? <GymStarSheet
      scrollMemoryRef={panel === 'friends' ? friendScroll : undefined}
      footer={panel === 'group' ? <View style={{padding:12, gap:6}}><Text aria-live="polite" accessibilityLiveRegion="polite" style={s.preview}>Đã chọn {selected.length} người</Text><AppButton label="Tạo nhóm" disabled={action.locked || !groupTitle.trim() || selected.length < 2 || selected.some(id => !accepted.some(row => row.person.id === id))} loading={action.busy} onPress={createGroup} /></View> : null} title={panel === 'menu' ? 'Kết nối' : panel === 'group' ? 'Tạo nhóm chat' : panel === 'qr' ? 'Quét mã QR' : panel === 'friends' ? 'Bạn bè' : 'Chọn người trò chuyện'} onClose={() => { if (!action.locked) setPanel(null); }}>
      {panel === 'menu' ? <><AppButton label="Quét QR" icon="qr" onPress={() => setPanel('qr')} /><AppButton label="Tạo nhóm chat" icon="coaching" variant="secondary" onPress={() => { setMemberSearch(''); setPanel('group'); }} /><AppButton label="Chọn người trò chuyện" icon="chat" variant="secondary" onPress={() => setPanel('choose')} /><AppButton label="Bạn bè và lời mời" variant="ghost" onPress={() => setPanel('friends')} /></> : null}
      {panel === 'qr' ? <SocialQr actor={actor} live={live} onPerson={person => request(person)} disabled={action.locked} /> : null}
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
      {panel === 'choose' ? <>
        {currentCoach && coach.data?.relationship && coach.data.currentPeriod ? <Pressable accessibilityRole="button" accessibilityLabel={`Nhắn tin với huấn luyện viên ${coachPerson ? pickerLabel(coachPerson) : currentCoach.displayName}`} style={s.row} onPress={() => { const value = coach.data!; if (live()) { setPanel(null); router.push(`/chat/new?studentId=${actor}&periodId=${value.currentPeriod!.id}` as never); } }}><Avatar name={coach.data.relationship.counterparty.displayName} canCoach={currentCoach?.canCoach === true} /><View style={s.grow}><Text style={s.name}>{coach.data.relationship.counterparty.displayName}</Text><Text style={s.preview}>Huấn luyện viên</Text></View></Pressable> : null}
        {accepted.map(row => <Pressable accessibilityRole="button" key={row.id} disabled={action.locked} onPress={() => open(row.person)} style={s.row}><Avatar name={row.person.displayName} canCoach={row.person.canCoach === true} /><Text style={s.name}>{pickerLabel(row.person)}</Text></Pressable>)}
        {!accepted.length ? <Text style={s.preview}>Chưa có bạn bè. Kết nối qua QR hoặc tìm tài khoản.</Text> : null}<AppButton label="Thêm bạn bè" variant="secondary" onPress={() => setPanel('friends')} />
      </> : null}
      {panel === 'friends' ? <><View style={s.inputRow}><TextInput accessibilityLabel="Tìm bạn theo tên hoặc email" placeholder="Tên hoặc email" style={[s.input, s.grow]} value={lookup} onChangeText={setLookup} editable={!action.locked} /><AppButton label="Tìm" disabled={action.locked || lookup.trim().length < 3} onPress={() => setLookupQuery(lookup.trim())} /></View>
        {people.isFetching ? <ActivityIndicator color={c.primary} /> : people.isError ? <Retry label="Chưa tìm được tài khoản" onPress={() => void people.refetch()} /> : null}
        {people.data?.map(person => { const row = friends.data?.find(item => item.person.id === person.id); return <View key={person.id} style={s.row}><Avatar name={person.displayName} canCoach={person.canCoach === true} /><Text style={[s.name, s.grow]}>{person.displayName}</Text><AppButton label={row?.status === 'ACCEPTED' ? 'Bạn bè' : row?.status === 'PENDING' ? row.incoming ? 'Có lời mời' : 'Đã gửi' : 'Kết bạn'} disabled={action.locked || row?.status === 'ACCEPTED' || row?.status === 'PENDING'} variant="secondary" onPress={() => request(person)} /></View>; })}
        {friends.isError ? <Retry label="Chưa tải được lời mời" onPress={() => void friends.refetch()} /> : null}
        {orderedFriends.map(row => <View key={row.id} style={s.friendCard}><Pressable testID={'friend-info-' + row.person.id} style={s.row}
          accessibilityRole={row.status === 'ACCEPTED' ? 'button' : undefined}
          accessibilityLabel={row.status === 'ACCEPTED' ? 'Thông tin bạn bè, ' + row.person.displayName : undefined}
          disabled={row.status !== 'ACCEPTED' || action.locked}
          onPress={() => setFriendId(row.person.id)}><Avatar name={row.person.displayName} canCoach={row.person.canCoach === true} /><View style={s.grow}><Text style={s.name}>{row.person.displayName}</Text><Text style={s.preview}>{row.status === 'ACCEPTED' ? 'Bạn bè' : row.status === 'BLOCKED' ? 'Đã chặn' : row.incoming ? 'Lời mời kết bạn' : 'Đã gửi lời mời'}</Text></View>
          {row.status === 'ACCEPTED' ? <AppIcon name="chevron" color={c.primary} /> : null}
        </Pressable><View style={s.inputRow}>{row.status === 'PENDING' ? row.incoming ? <><AppButton label="Đồng ý" disabled={action.locked} onPress={() => decide(row, 'ACCEPT')} /><AppButton label="Từ chối" disabled={action.locked} variant="secondary" onPress={() => decide(row, 'REJECT')} /></> : <AppButton label="Hủy lời mời" variant="secondary" disabled={action.locked} onPress={() => decide(row, 'CANCEL')} /> : row.status === 'ACCEPTED' ? <><AppButton label="Nhắn tin" disabled={action.locked} onPress={() => open(row.person)} /><AppButton label="Hủy kết bạn" variant="ghost" disabled={action.locked} onPress={() => decide(row, 'REMOVE')} /><AppButton label="Chặn" tone="danger" variant="ghost" disabled={action.locked} onPress={() => decide(row, 'BLOCK')} /></> : !row.blockedByMe ? null : <AppButton label="Bỏ chặn" variant="secondary" disabled={action.locked} onPress={() => decide(row, 'UNBLOCK')} />}</View></View>)}
      </> : null}
      {panel !== 'menu' && panel !== 'group' && panel !== 'qr' && !action.locked ? <AppButton label="Quay lại kết nối" variant="ghost" onPress={() => setPanel('menu')} /> : null}
      <ActionNotice action={action} />
    </GymStarSheet> : null}
  </SafeAreaView>;
}

function SocialQr({ actor, live: parentLive, onPerson, disabled }: { actor: string; live: () => boolean; onPerson: (person: SocialPerson) => void; disabled: boolean }) {
  const [person, setPerson] = useState<SocialPerson | null>(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'camera' | 'mine'>('camera');
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const [permission, requestPermission] = useCameraPermissions();
  const busy = useRef(false);
  // A frame belongs to one camera attempt, even if Expo delivers it after unmount.
  const attempt = useRef(0);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const permissionRequested = useRef(false);
  const [resolving, setResolving] = useState(false);
  const childLive = useDiaryScope('social-qr:' + actor);
  const live = useCallback(() => parentLive() && childLive(), [parentLive, childLive]);
  const binding = getAuthSessionBinding();
  useEffect(() => { const listener = AppState.addEventListener('change', state => setActive(state === 'active')); return () => listener.remove(); }, []);
  useEffect(() => {
    if (mode !== 'camera' || !active || !permission || permission.granted || !permission.canAskAgain || permissionRequested.current) return;
    permissionRequested.current = true;
    void requestPermission().catch(() => { if (live()) setError('Chưa mở được camera. Bạn có thể chọn ảnh QR.'); });
  }, [mode, active, permission, requestPermission, live]);
  const qr = useQuery({ queryKey: ['social', actor, binding.authEpoch, binding.capabilityEpoch, 'my-qr'], queryFn: () => api.qr(live), enabled: mode === 'mine', gcTime: 0 });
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
    setActive(AppState.currentState !== 'background');
    return () => setActive(false);
  }, []));
  const resetScanner = (next: 'mine' | 'camera') => {
    if (busy.current || locked || !live()) return;
    setCameraAttempt(++attempt.current);
    setSaved(''); setPerson(null); setError(''); setMode(next);
  };
  const resolve = async (value: string) => {
    try { const result = await api.resolve(value, live); if (live()) setPerson(result); }
    catch { if (live()) setError('Chưa tra cứu được mã kết bạn. Kiểm tra mã và kết nối mạng rồi quét lại.'); }
  };
  const scan = async (input: { data: string } | 'image') => {
    if (!live() || busy.current || locked) return;
    if (input !== 'image' && cameraAttempt !== attempt.current) return;
    attempt.current++;
    busy.current = true;
    setResolving(true); setMode('camera'); setSaved(''); setPerson(null); setError('');
    try {
      if (input !== 'image') {
        await resolve(input.data);
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
      if (!live()) return;
      if (picked.canceled || !picked.assets[0]) {
        setCameraAttempt(attempt.current);
        return;
      }
      const codes = await Camera.scanFromURLAsync(picked.assets[0].uri, ['qr']);
      if (!live()) return;
      const valid = codes.filter(code => /^gymstar:\/\/social\?v=1&code=[0-9a-f]{48}$/.test(code.data));
      if (valid.length !== 1) { setError('Chọn ảnh có đúng một mã kết bạn GymStar.'); return; }
      await resolve(valid[0].data);
    } catch { if (live()) setError('Chưa đọc được QR trong ảnh. Hãy chọn ảnh khác hoặc quét bằng camera.'); }
    finally {
      busy.current = false;
      if (live()) setResolving(false);
    }
  };
  return <>
    {mode === 'camera' ? <>
      {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
      {person ? <View style={s.friendCard}><Text style={s.name}>{person.displayName}</Text><Text style={s.preview}>Kết bạn chỉ cho phép trò chuyện, không chia sẻ dữ liệu huấn luyện.</Text><AppButton label="Gửi lời mời kết bạn" disabled={locked} onPress={() => onPerson(person)} /></View> : null}
      {error || person ? <AppButton label="Quét lại" disabled={locked} onPress={() => resetScanner('camera')} />
        : resolving || !permission ? <ActivityIndicator color={c.primary} />
        : !permission.granted ? <Text style={s.preview}>Cho phép camera để quét QR. Nếu đã từ chối, hãy cấp quyền trong cài đặt hoặc chọn ảnh QR.</Text>
        : active ? <View style={s.scanner}>
          <CameraView testID="social-qr-camera" style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={disabled ? undefined : result => { void scan(result); }} />
        </View> : null}
    </> : <View style={s.myQr}>
      <Text style={s.name}>Mã QR của tôi</Text>
      {qr.isPending ? <ActivityIndicator color={c.primary} /> : qr.isError ? <Text accessibilityRole="alert" style={s.error}>Chưa tải được mã QR. Chạm QR của tôi để thử lại.</Text> : qr.data ? <CoachingQrMatrixView qrUri={qr.data.qrUri} size={220} accessibilityLabel="Mã QR kết bạn GymStar" /> : null}
    </View>}
    <View style={s.qrActions}>
      <AppButton label="QR của tôi" icon={mode === 'mine' ? undefined : 'qr'} style={s.qrButton} variant="secondary" disabled={locked} onPress={() => {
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

export function SocialConversationScreen({ id }: { id: string }) {
  const { user, activeCapability } = useAuth(); const binding = getAuthSessionBinding();
  return <SocialConversationAccess key={`${user?.id}:${activeCapability}:${binding.authEpoch}:${binding.capabilityEpoch}:${id}`} id={id} />;
}
function SocialConversationAccess({ id }: { id: string }) {
  const router = useRouter();
  const [denied, setDenied] = useState(false);
  if (!denied) return <SocialConversationSession id={id} onDenied={setDenied} />;
  return <SafeAreaView style={s.screen}>
    <ConversationHeader title="Trò chuyện" subtitle="" canCoach={false} online={false}
      back={() => router.canGoBack() ? router.back() : router.replace('/messages' as never)}
      details={() => undefined} detailsDisabled />
    <Retry label="Không mở được cuộc trò chuyện" onPress={() => setDenied(false)} />
  </SafeAreaView>;
}
function SocialConversationSession({ id, onDenied }: { id: string; onDenied: (denied: boolean) => void }) {
  const { actor, role, live, key } = useSession('thread:' + id); const router = useRouter(); const cache = useQueryClient();
  const online = useChatUpdates(actor, role) ?? []; const action = useFrozenAction(live); const [text, setText] = useState(''); const [info, setInfo] = useState(false);
  const thread = useQuery({ queryKey: [...key, 'detail'], queryFn: () => api.thread(id, live), gcTime: 0, refetchInterval: 15000 });
  const messages = useInfiniteQuery({ queryKey: [...key, 'messages', 'cursor'], initialPageParam: null as string | null, queryFn: ({ pageParam }) => api.messages(id, pageParam, live), getNextPageParam: page => page.nextCursor ?? undefined, enabled: chatReadIsUsable(thread) && !!thread.data, gcTime: 0, refetchInterval: 15000 });
  const messagesReadable = chatReadIsUsable(messages);
  const threadReadable = !!thread.data && chatReadIsUsable(thread);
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
  const target = {channel:'SOCIAL' as const,thread:id,live};
  const refreshContent = useCallback(() => {
    void cache.invalidateQueries({queryKey:['social',actor]});
    if (live()) scrollToBottom(true);
  }, [cache, actor, live, scrollToBottom]);
  const lastIncoming = rows.filter(message => message.senderId !== actor).at(-1)?.id;
  const lastMarked = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!thread.isSuccess || !threadReadable || !lastIncoming || !live() || lastMarked.current === lastIncoming) return;
    lastMarked.current = lastIncoming;
    void api.markRead(id, live).catch(() => {});
  }, [lastIncoming, id, live, thread.isSuccess, threadReadable]);
  const send = (content = text.trim()) => { const body = { body: content, commandKey: createCommandKey() }; if (!body.body || !thread.data?.sendAllowed) return; action.run(() => api.send(id, body, live), async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); if (live()) { setText(''); scrollToBottom(true); } }); };

  const leave = () => { const commandKey = createCommandKey(); action.run(() => api.leave(id, commandKey, live), async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); if (live()) router.replace('/messages' as never); }); };
  return <SafeAreaView style={s.screen}><KeyboardAvoidingView style={threadUi.threadScreen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ConversationHeader title={threadReadable ? thread.data?.title || 'Trò chuyện' : 'Trò chuyện'}
      subtitle={!threadReadable ? '' : thread.data?.kind === 'GROUP' ? `${thread.data.members.length} thành viên` : thread.data ? thread.data.sendAllowed ? 'Bạn bè' : 'Trò chuyện trực tiếp' : ''}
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
    <ActionNotice action={action} />
    {messagesReadable && thread.data?.sendAllowed && threadReadable ? <ChatContentComposer disabled={action.locked} target={target} group={thread.data.kind === 'GROUP'} recipient={thread.data.title} refresh={refreshContent}
      onInsertEmoji={(value) => setText(old => old + value)}
      entry={<ChatTextEntry value={text} onChange={setText} locked={action.locked} busy={action.busy} retry={action.uncertain}
        onEmoji={() => undefined} onSend={action.uncertain ? action.retry : () => send(text.trim() || '👍')} />} />
      : thread.data ? <Text style={threadUi.emptyText}>Hiện chưa thể gửi tin. Kiểm tra kết nối bạn bè.</Text> : null}
    {messagesReadable && info && thread.data && threadReadable ? <ConversationDetails
      friend={thread.data.kind === 'DIRECT' && thread.data.sendAllowed ? thread.data.members.find(member => member.id !== actor) : undefined} canCoach={thread.data.kind === 'DIRECT' && thread.data.members.some(person => person.id !== actor && person.canCoach === true)} target={target} actor={actor} role={role} title={thread.data.title} relationship={thread.data.kind === 'GROUP' ? 'Nhóm trò chuyện' : thread.data.sendAllowed ? 'Bạn bè' : 'Trò chuyện trực tiếp'} members={thread.data.members} group={thread.data.kind === 'GROUP'} footer={<>{thread.data.kind === 'GROUP' ? <AppButton label="Rời nhóm" tone="danger" variant="secondary" disabled={action.locked} onPress={leave} /> : null}<ActionNotice action={action} /></>} onClose={() => setInfo(false)} /> : null}
  </KeyboardAvoidingView></SafeAreaView>;
}
function Retry({ label, onPress }: { label: string; onPress: () => void }) { return <ConversationStatus title={label} onRetry={onPress} />; }
function ActionNotice({ action }: { action: ReturnType<typeof useFrozenAction> }) { return action.error ? <View style={s.notice}><Text accessibilityRole="alert" style={s.error}>{action.error}</Text>{action.uncertain ? <AppButton label="Thử lại thao tác đang chờ" disabled={action.busy} onPress={action.retry} /> : null}</View> : null; }

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.canvas }, inbox: { alignSelf: 'center', width: '100%', maxWidth: 440, paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE, backgroundColor: c.canvas },
  headActions: { flexDirection: 'row', alignItems: 'center' }, head: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: spacing.md }, headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 17 }, title: { ...typography.h1, fontSize: 27, color: c.textPrimary }, icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, search: { ...typography.bodySmall, backgroundColor: '#FFFFFF', borderRadius: 14, paddingHorizontal: 16, minHeight: 46, color: c.textPrimary },
  friendEntry: { marginHorizontal: 20, marginBottom: spacing.md },
  qrActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  qrButton: { flexGrow: 1, flexBasis: 100, paddingHorizontal: 3, gap: 4 },
  qrSave: { flexGrow: 1, flexBasis: 76, paddingHorizontal: 3, gap: 4 },
  scanner: { width: '100%', height: 320, overflow: 'hidden', borderRadius: 18, backgroundColor: c.canvas, alignItems: 'center', justifyContent: 'center', padding: 16 }, myQr: { alignItems: 'center', gap: 12, padding: 16 },
  people: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 6, gap: 14 }, person: { width: 78, alignItems: 'center', gap: 5 }, personName: { ...typography.caption, fontSize: 12, color: c.textPrimary, textAlign: 'center', width: '100%' }, list: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, gap: 10 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }, inboxCard: { padding: 12, borderWidth: 1, borderColor: c.border, borderRadius: 18, backgroundColor: 'white' }, avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#E9DFF9', alignItems: 'center', justifyContent: 'center' }, initials: { ...typography.h3, fontSize: 17, color: c.primary }, name: { ...typography.label, color: c.textPrimary }, preview: { ...typography.bodySmall, fontSize: 12, lineHeight: 18, color: c.textSecondary, marginTop: 3 }, grow: { flex: 1, minWidth: 0 }, unread: { ...typography.caption, color: 'white', backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3 },
  empty: { padding: 18, alignItems: 'center', gap: 12 }, input: { ...typography.bodySmall, minHeight: 44, padding: 12, borderRadius: 11, backgroundColor: 'white', color: c.textPrimary, borderWidth: 1, borderColor: c.border }, inputRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }, friendCard: { padding: 12, borderWidth: 1, borderColor: c.border, borderRadius: 14, gap: 8 }, error: { ...typography.bodySmall, color: c.dangerText }, notice: { padding: 12, gap: 8 }, qrText: { ...typography.caption, fontSize: 10, color: c.textSecondary, textAlign: 'center' },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, emojiCell: { width: '21%', minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: c.brandSoft, borderRadius: 12 }, emojiButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, emojiGlyph: { ...typography.body, fontSize: 25, color: '#9477B8' },
});
