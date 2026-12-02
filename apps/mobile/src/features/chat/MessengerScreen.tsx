import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { formatInstantVietnam } from '@/localization/instantDisplay';
import { queryReadScope } from '@/features/shared/queryReadScope';
import { participantSearch } from './chatParticipants';
import { ChatContentCard } from './ChatContentCard';
import { ChatContentComposer } from './ChatContentComposer';
import { useChatUpdates } from './useChatUpdates';

function normalizeSearch(value: string) {
  return participantSearch(value).trim().replace(/\s+/g, ' ');
}
function shortContact(person: SocialPerson, contacts: SocialPerson[]) {
  const words = person.displayName.trim().split(/\s+/);
  const peers = contacts.filter(item => item.id !== person.id);
  for (let count = 1; count <= words.length; count++) {
    const suffix = words.slice(-count).join(' ');
    if (peers.every(item => normalizeSearch(item.displayName).split(' ').slice(-count).join(' ') !== normalizeSearch(suffix))) return suffix;
  }
  const same = contacts.filter(item => normalizeSearch(item.displayName) === normalizeSearch(person.displayName)).map(item => item.id).sort();
  return `${words.at(-1)} · ${same.indexOf(person.id) + 1}`;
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
  useChatUpdates(actor, role);
  const [search, setSearch] = useState('');
  const [panel, setPanel] = useState<'menu' | 'choose' | 'group' | 'qr' | 'friends' | null>(null);
  const [groupTitle, setGroupTitle] = useState(''); const [selected, setSelected] = useState<string[]>([]);
  const [lookup, setLookup] = useState(''); const [lookupQuery, setLookupQuery] = useState('');
  const action = useFrozenAction(live);
  const threads = useInfiniteQuery({ queryKey: [...session.key, 'threads'], initialPageParam: 0, queryFn: ({ pageParam }) => api.threads(pageParam, live), getNextPageParam: page => page.hasMore ? page.page + 1 : undefined, enabled: !!actor, gcTime: 0, refetchInterval: 15000 });
  const friends = useQuery({ queryKey: [...session.key, 'connections'], queryFn: () => api.connections(live), enabled: !!actor, gcTime: 0, refetchInterval: 15000 });
  const people = useQuery({ queryKey: [...session.key, 'people', lookupQuery], queryFn: () => api.people(lookupQuery, live), enabled: lookupQuery.length >= 3 && panel === 'friends', gcTime: 0 });
  const coach = useQuery({ queryKey: [...session.key, 'coach-current'], queryFn: ({ signal }) => coachingApi.getCurrentContext(queryReadScope(session.binding, signal)), enabled: !!actor && role === 'STUDENT', gcTime: 0 });
  const coachingThreads = useInfiniteQuery({
    queryKey: ['chat', actor, role, ...session.key.slice(2), 'coaching-threads'], initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => chatApi.conversations(pageParam, queryReadScope(session.binding, signal)),
    getNextPageParam: page => page.hasMore ? page.page + 1 : undefined,
    enabled: !!actor, gcTime: 0, refetchInterval: 15000,
  });
  const accepted = friends.data?.filter(row => row.status === 'ACCEPTED') ?? [];
  const rows = [...new Map((threads.data?.pages.flatMap(page => page.items) ?? []).map(row => [row.id, row])).values()];
  const refresh = async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); };
  const open = (person: SocialPerson) => { const body = { userId: person.id, commandKey: createCommandKey() }; action.run(() => api.open(body, live), async result => { await refresh(); if (live()) { setPanel(null); router.push(`/social-chat/${result.id}` as never); } }); };
  const decide = (row: SocialConnection, decision: string) => { const body = { action: decision, expectedVersion: row.version, commandKey: createCommandKey() }; action.run(() => api.decide(row.id, body, live), refresh); };
  const request = (person: SocialPerson) => { const body = { userId: person.id, commandKey: createCommandKey() }; action.run(() => api.request(body, live), refresh); };
  const createGroup = () => { const body = { title: groupTitle.trim(), memberIds: [...selected], commandKey: createCommandKey() }; action.run(() => api.group(body, live), async result => { await refresh(); if (live()) { setPanel(null); setSelected([]); setGroupTitle(''); router.push(`/social-chat/${result.id}` as never); } }); };
  const filter = normalizeSearch(search);
  const socialMatches = rows.filter(row => normalizeSearch(row.title).includes(filter));
  const coachingRows = [...new Map((coachingThreads.data?.pages.flatMap(page => page.items) ?? []).map(row => [row.id, row])).values()];
  const coachingMatches = coachingRows.filter(row => normalizeSearch(row.counterpartyName || 'Hội thoại huấn luyện').includes(filter));
  const currentCoach = !coach.isError && coach.data?.relationship?.status === 'ACTIVE' && coach.data.currentPeriod?.mode === 'HUMAN_COACH'
    && coach.data.currentPeriod.trainerId === coach.data.relationship.trainerId ? coach.data.relationship.counterparty : null;
  const contacts = accepted.map(row => row.person);
  const coachPerson = currentCoach && { id: currentCoach.userId, displayName: currentCoach.displayName };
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
    <View style={s.head}><View style={s.headRow}><Text accessibilityRole="header" style={s.title}>Tin nhắn</Text><View style={s.headActions}><Pressable testID="messenger-qr" accessibilityRole="button" accessibilityLabel="Quét QR kết bạn" disabled={action.locked} onPress={() => setPanel('qr')} style={s.icon}><AppIcon name="qr" size={23} color="white" /></Pressable><Pressable testID="messenger-create-group" accessibilityRole="button" accessibilityLabel="Tạo nhóm chat" disabled={action.locked} onPress={() => setPanel('group')} style={s.icon}><AppIcon name="plus" size={25} color="white" /></Pressable><Pressable testID="messenger-choose-contact" accessibilityRole="button" accessibilityLabel="Chọn người trò chuyện" disabled={action.locked} onPress={() => setPanel('choose')} style={s.icon}><AppIcon name="compose" size={23} color="white" /></Pressable></View></View><TextInput accessibilityLabel="Tìm người trò chuyện" placeholder="Tìm kiếm" placeholderTextColor="#B9A7D6" value={search} onChangeText={setSearch} style={s.search} /></View>
    {currentCoach || contacts.length ? <ScrollView horizontal contentContainerStyle={s.people} showsHorizontalScrollIndicator={false}>
      {coachPerson ? <Pressable accessibilityRole="button" accessibilityLabel={`Huấn luyện viên ${pickerLabel(coachPerson)}`} style={s.person} onPress={() => router.push(`/chat/new?studentId=${actor}&periodId=${coach.data!.currentPeriod!.id}` as never)}><Avatar name={coachPerson.displayName} /><Text numberOfLines={2} style={s.personName}>{shortContact(coachPerson, allContacts)}</Text><Text style={s.personName}>HLV</Text></Pressable> : null}
      {contacts.map(person => <Pressable accessibilityRole="button" accessibilityLabel={`Nhắn tin với ${person.displayName}, ${shortContact(person, allContacts)}`} key={person.id} onPress={() => open(person)} disabled={action.locked} style={s.person}><Avatar name={person.displayName} /><Text numberOfLines={2} style={s.personName}>{shortContact(person, allContacts)}</Text></Pressable>)}
    </ScrollView> : null}
    <View style={s.list}>
      {threads.isPending ? <ActivityIndicator color={c.primary} /> : threads.isError ? <Retry label="Chưa tải được tin nhắn" onPress={() => void threads.refetch()} /> : null}
      {socialMatches.map(row => <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`Mở ${row.title}`} onPress={() => router.push(`/social-chat/${row.id}` as never)} style={s.row}><Avatar name={row.title} /><View style={s.grow}><Text style={s.name}>{row.title}</Text><Text style={s.preview} numberOfLines={1}>{row.lastMessage || (row.kind === 'GROUP' ? `${row.members.length} thành viên` : 'Bắt đầu trò chuyện')}</Text></View>{row.unread ? <Text style={s.unread}>{row.unread}</Text> : null}</Pressable>)}
      {coachingMatches.map(row => { const name = row.counterpartyName || 'Hội thoại huấn luyện'; return <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`Nhắn tin với ${name}`} onPress={() => router.push(`/chat/${row.id}` as never)} style={s.row}><Avatar name={name} /><View style={s.grow}><Text style={s.name}>{name}</Text><Text style={s.preview}>{currentCoach && coach.data?.currentPeriod?.id === row.coachingPeriodId ? 'Huấn luyện viên' : row.sendAllowed ? 'Trò chuyện huấn luyện' : 'Lịch sử · Chỉ đọc'}</Text></View></Pressable>; })}
      {!filter && complete && !rows.length && !coachingRows.length ? <View style={s.empty}><Text style={s.name}>Chưa có cuộc trò chuyện</Text><Text style={s.preview}>Chọn người trò chuyện hoặc quét QR để kết nối.</Text><AppButton label="Chọn người trò chuyện" variant="secondary" onPress={() => setPanel('choose')} /></View> : null}
      {coachingThreads.isPending ? <ActivityIndicator color={c.primary} /> : coachingThreads.isError ? <Retry label="Chưa tải được hội thoại huấn luyện" onPress={() => void coachingThreads.refetch()} /> : null}
      {filter && complete && !socialMatches.length && !coachingMatches.length ? <Text accessibilityLiveRegion="polite" style={s.preview}>Không tìm thấy người phù hợp.</Text> : null}
      {threads.hasNextPage || coachingThreads.hasNextPage ? <AppButton label={filter ? "Tìm trong trang tiếp theo" : "Tải thêm"} variant="ghost" loading={threads.isFetchingNextPage || coachingThreads.isFetchingNextPage} onPress={() => {
        if (threads.hasNextPage && !threads.isFetching) void threads.fetchNextPage();
        if (coachingThreads.hasNextPage && !coachingThreads.isFetching) void coachingThreads.fetchNextPage();
      }} /> : null}
      {friends.isError ? <Retry label="Chưa tải được bạn bè" onPress={() => void friends.refetch()} /> : null}
    </View>
    {!panel && action.error ? <ActionNotice action={action} /> : null}
  </ScrollView>
    {panel ? <GymStarSheet title={panel === 'menu' ? 'Kết nối' : panel === 'group' ? 'Tạo nhóm chat' : panel === 'qr' ? 'Quét mã QR' : panel === 'friends' ? 'Bạn bè' : 'Chọn người trò chuyện'} onClose={() => { if (!action.locked) setPanel(null); }}>
      {panel === 'menu' ? <><AppButton label="Quét QR" icon="qr" onPress={() => setPanel('qr')} /><AppButton label="Tạo nhóm chat" icon="coaching" variant="secondary" onPress={() => setPanel('group')} /><AppButton label="Chọn người trò chuyện" icon="chat" variant="secondary" onPress={() => setPanel('choose')} /><AppButton label="Bạn bè và lời mời" variant="ghost" onPress={() => setPanel('friends')} /></> : null}
      {panel === 'qr' ? <SocialQr actor={actor} live={live} onPerson={person => request(person)} disabled={action.locked} /> : null}
      {panel === 'group' ? <><TextInput accessibilityLabel="Tên nhóm chat" placeholder="Tên nhóm" value={groupTitle} onChangeText={setGroupTitle} maxLength={100} editable={!action.locked} style={s.input} /><Text style={s.preview}>Chọn ít nhất 2 người bạn.</Text>{accepted.map(({person}) => {
        const display = pickerLabel(person);
        const checked = selected.includes(person.id);
        const disabled = action.locked || (!checked && selected.length >= 19);
        return Platform.OS === 'web' ? <label key={person.id} style={{display:'flex',gap:12,alignItems:'center',minHeight:44}}>
          <input type="checkbox" aria-label={display} checked={checked} disabled={disabled} onChange={() => toggleMember(person.id)}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (!event.repeat && !disabled) toggleMember(person.id); } }} />
          <Text style={s.name}>{display}</Text>
        </label> : <Pressable key={person.id} accessibilityRole="checkbox" accessibilityLabel={display} aria-checked={checked} accessibilityState={{checked,disabled}} disabled={disabled} onPress={() => toggleMember(person.id)} style={s.row}><Avatar name={person.displayName} /><Text style={[s.name,s.grow]}>{display}</Text><Text>{checked ? '✓' : '○'}</Text></Pressable>;
      })}<Text aria-live="polite" accessibilityLiveRegion="polite" style={s.preview}>Đã chọn {selected.length} người</Text><AppButton label="Tạo nhóm" disabled={action.locked || !groupTitle.trim() || selected.length < 2} loading={action.busy} onPress={createGroup} /></> : null}
      {panel === 'choose' ? <>
        {currentCoach && coach.data?.relationship && coach.data.currentPeriod ? <Pressable accessibilityRole="button" accessibilityLabel={`Nhắn tin với huấn luyện viên ${coachPerson ? pickerLabel(coachPerson) : currentCoach.displayName}`} style={s.row} onPress={() => { const value = coach.data!; if (live()) { setPanel(null); router.push(`/chat/new?studentId=${actor}&periodId=${value.currentPeriod!.id}` as never); } }}><Avatar name={coach.data.relationship.counterparty.displayName} /><View style={s.grow}><Text style={s.name}>{coach.data.relationship.counterparty.displayName}</Text><Text style={s.preview}>Huấn luyện viên</Text></View></Pressable> : null}
        {accepted.map(row => <Pressable accessibilityRole="button" key={row.id} disabled={action.locked} onPress={() => open(row.person)} style={s.row}><Avatar name={row.person.displayName} /><Text style={s.name}>{pickerLabel(row.person)}</Text></Pressable>)}
        {!accepted.length ? <Text style={s.preview}>Chưa có bạn bè. Kết nối qua QR hoặc tìm tài khoản.</Text> : null}<AppButton label="Thêm bạn bè" variant="secondary" onPress={() => setPanel('friends')} />
      </> : null}
      {panel === 'friends' ? <><View style={s.inputRow}><TextInput accessibilityLabel="Tìm bạn theo tên hoặc email" placeholder="Tên hoặc email" style={[s.input, s.grow]} value={lookup} onChangeText={setLookup} editable={!action.locked} /><AppButton label="Tìm" disabled={action.locked || lookup.trim().length < 3} onPress={() => setLookupQuery(lookup.trim())} /></View>
        {people.isFetching ? <ActivityIndicator color={c.primary} /> : people.isError ? <Retry label="Chưa tìm được tài khoản" onPress={() => void people.refetch()} /> : null}
        {people.data?.map(person => { const row = friends.data?.find(item => item.person.id === person.id); return <View key={person.id} style={s.row}><Avatar name={person.displayName} /><Text style={[s.name, s.grow]}>{person.displayName}</Text><AppButton label={row?.status === 'ACCEPTED' ? 'Bạn bè' : row?.status === 'PENDING' ? row.incoming ? 'Có lời mời' : 'Đã gửi' : 'Kết bạn'} disabled={action.locked || row?.status === 'ACCEPTED' || row?.status === 'PENDING'} variant="secondary" onPress={() => request(person)} /></View>; })}
        {(friends.data ?? []).map(row => <View key={row.id} style={s.friendCard}><View style={s.row}><Avatar name={row.person.displayName} /><View style={s.grow}><Text style={s.name}>{row.person.displayName}</Text><Text style={s.preview}>{row.status === 'ACCEPTED' ? 'Bạn bè' : row.status === 'BLOCKED' ? 'Đã chặn' : row.incoming ? 'Lời mời kết bạn' : 'Đã gửi lời mời'}</Text></View></View><View style={s.inputRow}>{row.status === 'PENDING' ? row.incoming ? <><AppButton label="Đồng ý" disabled={action.locked} onPress={() => decide(row, 'ACCEPT')} /><AppButton label="Từ chối" disabled={action.locked} variant="secondary" onPress={() => decide(row, 'REJECT')} /></> : <AppButton label="Hủy lời mời" variant="secondary" disabled={action.locked} onPress={() => decide(row, 'CANCEL')} /> : row.status === 'ACCEPTED' ? <><AppButton label="Nhắn tin" disabled={action.locked} onPress={() => open(row.person)} /><AppButton label="Hủy kết bạn" variant="ghost" disabled={action.locked} onPress={() => decide(row, 'REMOVE')} /><AppButton label="Chặn" tone="danger" variant="ghost" disabled={action.locked} onPress={() => decide(row, 'BLOCK')} /></> : !row.blockedByMe ? null : <AppButton label="Bỏ chặn" variant="secondary" disabled={action.locked} onPress={() => decide(row, 'UNBLOCK')} />}</View></View>)}
      </> : null}
      {panel !== 'menu' && !action.locked ? <AppButton label="Quay lại kết nối" variant="ghost" onPress={() => setPanel('menu')} /> : null}
      <ActionNotice action={action} />
    </GymStarSheet> : null}
  </SafeAreaView>;
}

function SocialQr({ actor, live: parentLive, onPerson, disabled }: { actor: string; live: () => boolean; onPerson: (person: SocialPerson) => void; disabled: boolean }) {
  const [raw, setRaw] = useState(''); const [person, setPerson] = useState<SocialPerson | null>(null); const [error, setError] = useState(''); const [camera, setCamera] = useState(false); const [permission, requestPermission] = useCameraPermissions(); const busy = useRef(false); const [resolving, setResolving] = useState(false);
  const childLive = useDiaryScope('social-qr:' + actor);
  const live = useCallback(() => parentLive() && childLive(), [parentLive, childLive]);
  const binding = getAuthSessionBinding();
  useEffect(() => { const listener = AppState.addEventListener('change', state => { if (state !== 'active') setCamera(false); }); return () => listener.remove(); }, []);
  const qr = useQuery({ queryKey: ['social', actor, binding.authEpoch, binding.capabilityEpoch, 'my-qr'], queryFn: () => api.qr(live), gcTime: 0 });
  useFocusEffect(useCallback(() => () => setCamera(false), []));
  const resolve = async (value: string) => { if (busy.current || !live()) return; busy.current = true; setResolving(true); setError(''); setPerson(null); setCamera(false); try { const result = await api.resolve(value, live); if (live()) setPerson(result); } catch { if (live()) setError('Không đọc được mã kết bạn. Kiểm tra mã và thử lại.'); } finally { busy.current = false; if (live()) setResolving(false); } };
  const startCamera = async () => { const allowed = permission?.granted || (await requestPermission()).granted; if (!live()) return; if (allowed) setCamera(true); else setError('Chưa có quyền camera. Bạn có thể chọn ảnh hoặc dán mã QR.'); };
  const image = async () => { if (!live() || busy.current) return; const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] }); if (!live() || picked.canceled || !picked.assets[0]) return; try { const codes = await Camera.scanFromURLAsync(picked.assets[0].uri, ['qr']); if (!live()) return; const valid = codes.filter(code => /^gymstar:\/\/social\?v=1&code=[0-9a-f]{48}$/.test(code.data)); if (valid.length !== 1) { setError('Chọn ảnh có đúng một mã kết bạn GymStar.'); return; } await resolve(valid[0].data); } catch { if (live()) setError('Chưa đọc được QR trong ảnh. Hãy dán mã để thử lại.'); } };
  return <><Text style={s.name}>Mã QR của tôi</Text>{qr.isPending ? <ActivityIndicator color={c.primary} /> : qr.isError ? <Retry label="Chưa tải được mã QR" onPress={() => void qr.refetch()} /> : qr.data ? <CoachingQrMatrixView qrUri={qr.data.qrUri} size={220} accessibilityLabel="Mã QR kết bạn GymStar" /> : null}
    {qr.data ? <Text selectable style={s.qrText}>{qr.data.qrUri}</Text> : null}
    {camera ? <CameraView style={{ width: '100%', height: 260 }} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={result => void resolve(result.data)} /> : null}
    {Platform.OS !== 'web' ? <View style={s.inputRow}><AppButton label={camera ? 'Dừng camera' : 'Quét QR'} icon="qr" disabled={disabled || resolving} onPress={() => camera ? setCamera(false) : void startCamera()} /><AppButton label="Chọn ảnh QR" variant="secondary" disabled={disabled || resolving} onPress={() => void image()} /></View> : <Text style={s.preview}>Dán mã bên dưới, hoặc quét bằng Expo Go trên điện thoại.</Text>}
    <TextInput accessibilityLabel="Nội dung mã QR kết bạn" value={raw} onChangeText={value => { setRaw(value); setPerson(null); }} editable={!disabled && !resolving} placeholder="Dán mã QR kết bạn" style={s.input} /><AppButton label="Xem người dùng" variant="secondary" loading={resolving} disabled={disabled || !raw.trim()} onPress={() => void resolve(raw.trim())} />
    {person ? <View style={s.friendCard}><Text style={s.name}>{person.displayName}</Text><Text style={s.preview}>Kết bạn chỉ cho phép trò chuyện, không chia sẻ dữ liệu huấn luyện.</Text><AppButton label="Gửi lời mời kết bạn" disabled={disabled} onPress={() => onPerson(person)} /></View> : null}{error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
  </>;
}

export function SocialConversationScreen({ id }: { id: string }) {
  const { user, activeCapability } = useAuth(); const binding = getAuthSessionBinding();
  return <SocialConversationSession key={`${user?.id}:${activeCapability}:${binding.authEpoch}:${binding.capabilityEpoch}:${id}`} id={id} />;
}
function SocialConversationSession({ id }: { id: string }) {
  const { actor, role, live, key } = useSession('thread:' + id); const router = useRouter(); const cache = useQueryClient(); const scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  useChatUpdates(actor, role); const action = useFrozenAction(live); const [text, setText] = useState(''); const [info, setInfo] = useState(false); const [emoji, setEmoji] = useState(false);
  const thread = useQuery({ queryKey: [...key, 'detail'], queryFn: () => api.thread(id, live), gcTime: 0, refetchInterval: 15000 });
  const messages = useInfiniteQuery({ queryKey: [...key, 'messages', 'cursor'], initialPageParam: null as string | null, queryFn: ({ pageParam }) => api.messages(id, pageParam, live), getNextPageParam: page => page.nextCursor ?? undefined, enabled: thread.isSuccess, gcTime: 0, refetchInterval: 15000 });
  const rows = [...new Map((messages.data?.pages.flatMap(page => page.items) ?? []).map(row => [row.id, row])).values()].reverse();
  const target = {channel:'SOCIAL' as const,thread:id,live};
  const refreshContent = () => { void cache.invalidateQueries({queryKey:['social',actor]}); };
  const lastIncoming = rows.filter(message => message.senderId !== actor).at(-1)?.id;
  useEffect(() => { if (thread.isSuccess && !thread.isError && lastIncoming && live()) void api.markRead(id, live).catch(() => {}); }, [lastIncoming, id, live, thread.isSuccess, thread.isError]);
  const send = (content = text.trim()) => { const body = { body: content, commandKey: createCommandKey() }; if (!body.body || !thread.data?.sendAllowed) return; action.run(() => api.send(id, body, live), async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); if (live()) { setText(''); scroll.current?.scrollToEnd({ animated: true }); } }); };
  const leave = () => { const commandKey = createCommandKey(); action.run(() => api.leave(id, commandKey, live), async () => { await cache.invalidateQueries({ queryKey: ['social', actor] }); if (live()) router.replace('/messages' as never); }); };
  return <SafeAreaView style={s.screen}><KeyboardAvoidingView style={s.threadScreen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={s.threadHead}><Pressable accessibilityRole="button" accessibilityLabel="Quay lại tin nhắn" style={s.icon} onPress={() => router.canGoBack() ? router.back() : router.replace('/messages' as never)}><AppIcon name="back" color="white" /></Pressable><Avatar name={thread.data?.title || '?'} size={38} /><Pressable accessibilityRole="button" accessibilityLabel="Thông tin cuộc trò chuyện" style={s.threadName} onPress={() => setInfo(true)}><Text numberOfLines={1} style={s.threadTitle}>{thread.data?.title || 'Trò chuyện'}</Text><Text style={s.threadSubtitle}>{thread.data?.kind === 'GROUP' ? `${thread.data.members.length} thành viên` : 'Bạn bè'}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Gọi thoại: chưa hỗ trợ" disabled style={[s.icon,{opacity:0.45}]}><AppIcon name="phone" color="white" /></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Gọi video: chưa hỗ trợ" disabled style={[s.icon,{opacity:0.45}]}><AppIcon name="video" color="white" /></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Thông tin cuộc trò chuyện và thành viên" style={s.icon} onPress={() => setInfo(true)}><AppIcon name="info" color="white" /></Pressable></View>
    {thread.isPending ? <ActivityIndicator color={c.primary} /> : thread.isError ? <Retry label="Không mở được cuộc trò chuyện" onPress={() => void thread.refetch()} /> : null}
    {!thread.isError ? <ScrollView ref={scroll} contentContainerStyle={s.messages} keyboardShouldPersistTaps="handled">
      {messages.hasNextPage ? <AppButton label="Tải tin cũ" variant="ghost" loading={messages.isFetchingNextPage} onPress={() => void messages.fetchNextPage()} /> : null}
      {messages.isError ? <Retry label="Chưa tải được tin nhắn" onPress={() => void messages.refetch()} /> : null}
      {rows.map(message => <View key={message.id} style={[s.bubble, message.senderId === actor ? s.mine : s.theirs]}>{thread.data?.kind === 'GROUP' && message.senderId !== actor ? <Text style={s.sender}>{message.senderName}</Text> : null}<Text selectable style={[s.messageBody, message.senderId === actor && { color: 'white' }]}>{message.body}</Text>{message.contentKind ? <ChatContentCard target={target} id={message.id} kind={message.contentKind} revoked={message.revoked} mine={message.senderId===actor} onChange={refreshContent}/> : null}<Text style={[s.messageTime, message.senderId === actor && { color: '#E7DDF8' }]}>{formatInstantVietnam(message.sentAt) || '—'}{message.senderId === actor ? message.readCount ? ` · Đã đọc ${message.readCount}/${message.recipientCount}` : ' · Đã gửi' : ''}</Text></View>)}
      {!messages.isPending && !rows.length ? <Text style={s.emptyText}>Bắt đầu cuộc trò chuyện.</Text> : null}
    </ScrollView> : <View style={s.grow} />}
    <ActionNotice action={action} />
    {thread.data?.sendAllowed && !thread.isError ? <ChatContentComposer target={target} recipient={thread.data.title} refresh={refreshContent}/> : null}
    {thread.data?.sendAllowed && !thread.isError ? <View style={s.composer}><Pressable accessibilityRole="button" accessibilityLabel="Biểu tượng cảm xúc" disabled={action.locked} onPress={() => setEmoji(true)} style={s.emojiButton}><Text style={s.emojiGlyph}>☺</Text></Pressable><TextInput accessibilityLabel="Nội dung tin nhắn" placeholder="Nhắn tin" value={text} onChangeText={setText} editable={!action.locked} multiline maxLength={4000} style={s.messageInput} /><Pressable accessibilityRole="button" accessibilityLabel={action.uncertain ? 'Thử gửi lại' : text.trim() ? 'Gửi tin nhắn' : 'Gửi lượt thích'} disabled={action.busy} onPress={action.uncertain ? action.retry : () => send(text.trim() || '👍')} style={s.send}><AppIcon name={text.trim() ? 'send' : 'like'} color="white" /></Pressable></View> : thread.data ? <Text style={s.emptyText}>Hiện chưa thể gửi tin. Kiểm tra kết nối bạn bè.</Text> : null}
    {emoji ? <GymStarSheet title="Biểu tượng cảm xúc" onClose={() => setEmoji(false)}><View style={s.emojiGrid}>{['😊','💪','👍','❤️','🔥','🎉','👏','✅','🙂','💜','🏋️','🥗'].map(value => <Pressable key={value} accessibilityRole="button" accessibilityLabel={`Chèn ${value}`} disabled={action.locked} onPress={() => { setText(old => old + value); setEmoji(false); }} style={s.emojiCell}><Text style={s.emojiGlyph}>{value}</Text></Pressable>)}</View></GymStarSheet> : null}
    {info && thread.data ? <GymStarSheet title={thread.data.title} onClose={() => { if (!action.locked) setInfo(false); }}>{thread.data.members.map(member => <View key={member.id} style={s.row}><Avatar name={member.displayName} /><Text style={s.name}>{member.displayName}</Text></View>)}{thread.data.kind === 'GROUP' ? <AppButton label="Rời nhóm" tone="danger" variant="secondary" disabled={action.locked} onPress={leave} /> : null}<ActionNotice action={action} /></GymStarSheet> : null}
  </KeyboardAvoidingView></SafeAreaView>;
}
function Avatar({ name, size = 46 }: { name: string; size?: number }) { return <View style={[s.avatar,{width:size,height:size,borderRadius:size/2}]}><Text style={s.initials}>{name.trim().split(/\s+/).slice(-2).map(word => word[0] ?? '').join('').toUpperCase() || '?'}</Text></View>; }
function Retry({ label, onPress }: { label: string; onPress: () => void }) { return <View style={s.empty}><Text accessibilityRole="alert" style={s.error}>{label}</Text><AppButton label="Thử lại" variant="secondary" onPress={onPress} /></View>; }
function ActionNotice({ action }: { action: ReturnType<typeof useFrozenAction> }) { return action.error ? <View style={s.notice}><Text accessibilityRole="alert" style={s.error}>{action.error}</Text>{action.uncertain ? <AppButton label="Thử lại thao tác đang chờ" disabled={action.busy} onPress={action.retry} /> : null}</View> : null; }

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.canvas }, inbox: { alignSelf: 'center', width: '100%', maxWidth: 440, paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE, backgroundImage: 'linear-gradient(180deg,#7055db 0px,#A88EE1 100px,#ECE3F8 210px,#FAF9FD 290px)' },
  headActions: { flexDirection: 'row', alignItems: 'center' }, head: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 16 }, headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 17 }, title: { ...typography.h1, fontSize: 27, color: 'white' }, icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, search: { ...typography.bodySmall, backgroundColor: '#FFFFFF', borderRadius: 14, paddingHorizontal: 16, minHeight: 46, color: c.textPrimary },
  people: { paddingHorizontal: 20, paddingVertical: 12, gap: 14 }, person: { width: 64, alignItems: 'center', gap: 7 }, personName: { ...typography.caption, fontSize: 11, color: c.textPrimary }, list: { padding: 16, gap: 10 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }, avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#E9DFF9', alignItems: 'center', justifyContent: 'center' }, initials: { ...typography.h3, fontSize: 17, color: c.primary }, name: { ...typography.label, color: c.textPrimary }, preview: { ...typography.bodySmall, fontSize: 12, lineHeight: 18, color: c.textSecondary, marginTop: 3 }, grow: { flex: 1, minWidth: 0 }, unread: { ...typography.caption, color: 'white', backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3 },
  empty: { padding: 18, alignItems: 'center', gap: 12 }, input: { ...typography.bodySmall, minHeight: 44, padding: 12, borderRadius: 11, backgroundColor: 'white', color: c.textPrimary, borderWidth: 1, borderColor: c.border }, inputRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }, friendCard: { padding: 12, borderWidth: 1, borderColor: c.border, borderRadius: 14, gap: 8 }, error: { ...typography.bodySmall, color: c.dangerText }, notice: { padding: 12, gap: 8 }, qrText: { ...typography.caption, fontSize: 10, color: c.textSecondary, textAlign: 'center' },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, emojiCell: { width: '21%', minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: c.brandSoft, borderRadius: 12 }, emojiButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, emojiGlyph: { ...typography.body, fontSize: 25, color: '#9477B8' },
  threadScreen: { backgroundImage: 'linear-gradient(180deg,#7055DB 0px,#7055DB 64px,#E4D8F4 145px,#FAF9FD 270px)', flex: 1, width: '100%', maxWidth: 440, alignSelf: 'center' }, threadHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'transparent', paddingHorizontal: 6, gap: 5, minHeight: 76 }, threadName: { flex: 1, paddingVertical: 10 }, threadTitle: { ...typography.label, color: 'white', fontSize: 16 }, threadSubtitle: { ...typography.caption, color: '#E7DDF8' }, messages: { flexGrow: 1, padding: 16, gap: 10, paddingBottom: 20 }, bubble: { maxWidth: '85%', padding: 12, borderRadius: 19, gap: 5 }, mine: { alignSelf: 'flex-end', backgroundColor: c.primary, backgroundImage: 'linear-gradient(135deg,#8160C6,#7055DB)' }, theirs: { alignSelf: 'flex-start', backgroundColor: '#F4EFFC', borderWidth: 1, borderColor: '#E7DCF2' }, messageBody: { ...typography.bodySmall, fontSize: 15, lineHeight: 21, color: '#78638A' }, messageTime: { ...typography.caption, fontSize: 10, color: c.textSecondary }, sender: { ...typography.label, fontSize: 11, color: c.primary }, emptyText: { ...typography.bodySmall, padding: 16, color: c.textSecondary, textAlign: 'center' }, composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, padding: 8, borderTopWidth: 1, borderColor: c.border, backgroundColor: 'white' }, messageInput: { ...typography.bodySmall, flex: 1, minHeight: 44, maxHeight: 130, padding: 12, borderRadius: 24, borderWidth: 1, borderColor: '#E8DDF3', backgroundColor: '#F4EFFB', color: c.textPrimary }, send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.primary },
});
