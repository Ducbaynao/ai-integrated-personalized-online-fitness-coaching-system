import { socialChatApi, type SocialConnection } from '@/services/socialChatApi';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFrozenAction } from '@/features/shared/useFrozenAction';
import { createCommandKey } from '@/services/coachingApi';
import { AppIcon } from '@/design-system/components/AppIcon';
import { ChatAvatar } from './ConversationUi';
import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '@/design-system/components/AppButton';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { contentApi, type Kind, type Target } from '@/services/chatContentApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { ChatContentCard } from './ChatContentCard';

const categories: { kind: Exclude<Kind, 'VOICE'>; label: string }[] = [
  { kind: 'PHOTO', label: 'Ảnh' },
  { kind: 'PLAN', label: 'Lịch ăn & tập' }, { kind: 'METRICS', label: 'Chỉ số cơ thể' },
];
const categoryIcons = { PHOTO: 'photo', PLAN: 'calendar', METRICS: 'progress' } as const;
function DetailRow({ label, icon, onPress }: { label: string; icon: React.ComponentProps<typeof AppIcon>['name']; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [s.row, { flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.65 : 1 }]}>
    <AppIcon name={icon} color={colors.neutral[900]} size={21} />
    <Text style={[s.name, { flex: 1 }]}>{label}</Text>
    <AppIcon name="chevron" color={colors.neutral[500]} size={18} />
  </Pressable>;
}
export function UnblockButton({ connection, actor, live, onSuccess }: {
  connection: SocialConnection; actor: string; live: () => boolean; onSuccess: () => void;
}) {
  const action = useFrozenAction(live);
  const cache = useQueryClient();
  if (connection.status !== 'BLOCKED' || !connection.blockedByMe) return null;
  const unblock = () => {
    const body = { action: 'UNBLOCK', expectedVersion: connection.version, commandKey: createCommandKey() };
    action.run(async () => {
      try { return await socialChatApi.decide(connection.id, body, live); }
      finally { if (live()) void cache.invalidateQueries({ queryKey: ['social', actor] }); }
    }, onSuccess);
  };
  return <View style={{ gap: 8, marginVertical: 12 }}>
    <Text style={s.meta}>Bạn đã chặn người này.</Text>
    {action.error ? <Text accessibilityRole="alert">{action.error}</Text> : null}
    <AppButton label={action.uncertain ? 'Thử lại' : 'Bỏ chặn'} loading={action.busy}
      disabled={action.busy} onPress={action.uncertain ? action.retry : unblock} />
  </View>;
}

export function ConversationDetails({ friend, canCoach, target, actor, role, title, relationship, members, group, profile, onClose, onRemoved, onBlocked, footer }: {
  onRemoved?: () => void; onBlocked?: () => void;
  canCoach?: boolean; target: Target; actor: string; role: string; title: string; relationship: string; members: { id: string; displayName: string }[];
  friend?: { id: string; displayName: string }; group?: boolean; profile?: () => void; onClose: () => void; footer?: React.ReactNode;
}) {
  const [category, setCategory] = useState<Kind | null>(null);
  const [showFriend, setShowFriend] = useState(false);
  const cache = useQueryClient();
  const [confirm, setConfirm] = useState<'REMOVE' | 'BLOCK'>();
  const action = useFrozenAction(target.live);
  const b = getAuthSessionBinding();
  const key = ['social', actor, b.authEpoch, b.capabilityEpoch, 'details', friend?.id];
  const connections = useQuery({
    queryKey: key, enabled: !!friend && !group, gcTime: 0, retry: false, refetchInterval: 5000,
    queryFn: () => socialChatApi.connections(target.live),
  });
  const connection = target.channel === 'SOCIAL' && !group && friend && !connections.isError
    ? connections.data?.find(row => row.person.id === friend.id) : undefined;
  const pair = connection?.status === 'ACCEPTED' ? connection : undefined;
  const profileQuery = useQuery({
    queryKey: [...key, pair?.id, pair?.version], gcTime: 0, retry: false, refetchInterval: 4000,
    enabled: !!pair && showFriend, queryFn: () => socialChatApi.profile(friend!.id, target.live),
  });
  const data = pair && profileQuery.isSuccess && profileQuery.data.id === friend?.id ? profileQuery.data : undefined;
  const refresh = () => cache.invalidateQueries({queryKey: ['social',actor]});
  const decide = () => {
    if (!pair || !confirm) return;
    const body = {expectedVersion: pair.version, action: confirm, commandKey: createCommandKey()};
    action.run(async () => {
      try { return await socialChatApi.decide(pair.id, body, target.live); }
      finally { if (target.live()) void refresh(); }
    }, () => {
      onClose();
      if (confirm === 'REMOVE') onRemoved?.();
      else onBlocked?.();
    });
  };
  if (friend && !group && showFriend) return <GymStarSheet title="Thông tin bạn bè" onClose={() => setShowFriend(false)}>
    {data ? <View style={s.identity}>
      <ChatAvatar name={data.displayName} size={64} />
      <Text style={s.name}>{data.displayName}</Text>
      <Text style={s.meta}>Ngày sinh · {data.dateOfBirth?.split('-').reverse().join('/') || 'Chưa cập nhật'}</Text>
      <Text style={s.meta}>Kinh nghiệm tập luyện · {data.trainingExperienceMonths == null ? 'Chưa cập nhật' : data.trainingExperienceMonths + ' tháng'}</Text>
    </View> : pair && profileQuery.isPending ? <ActivityIndicator /> : <Text style={s.meta}>Không thể xem hồ sơ. Hãy kiểm tra kết nối và quyền xem.</Text>}
  </GymStarSheet>;
  if (confirm && pair) return <GymStarSheet title={confirm === 'BLOCK' ? 'Chặn' : 'Xóa bạn'} onClose={() => { if (!action.locked) setConfirm(undefined); }}>
    <Text style={s.name}>{confirm === 'BLOCK' ? 'Chặn' : 'Xóa'} {pair.person.displayName}{confirm === 'BLOCK' ? '?' : ' khỏi danh sách bạn bè?'}</Text>
    <Text style={s.meta}>{confirm === 'BLOCK'
      ? 'Cả hai sẽ không thể nhắn tin riêng cho nhau cho đến khi bạn bỏ chặn.'
      : 'Cuộc trò chuyện sẽ ẩn với cả hai và hiện lại khi hai bạn kết bạn lại.'}</Text>
    {action.error ? <Text accessibilityRole="alert">{action.error}</Text> : null}
    <AppButton label={action.uncertain ? 'Thử lại' : confirm === 'BLOCK' ? 'Chặn' : 'Xóa bạn'} tone="danger" loading={action.busy} onPress={action.uncertain ? action.retry : decide} />
    <AppButton label="Hủy" variant="secondary" disabled={action.busy} onPress={() => action.uncertain ? onClose() : setConfirm(undefined)} />
  </GymStarSheet>;
  if (category) return <SharedContentList key={category} target={target} actor={actor} role={role} kind={category} members={members} close={() => setCategory(null)} />;
  return <GymStarSheet title="Chi tiết cuộc trò chuyện" onClose={onClose}>
    <View style={s.identity}><ChatAvatar name={title} size={64} canCoach={canCoach} />
      <Text style={s.name}>{title}</Text><Text style={s.meta}>{relationship}</Text></View>
    {connection?.blockedByMe && <UnblockButton key={connection.id} connection={connection} actor={actor}
      live={target.live} onSuccess={onClose} />}
    {pair ? <DetailRow label="Thông tin bạn bè" icon="profile" onPress={() => setShowFriend(true)} /> : null}
    {profile ? <DetailRow label="Xem hồ sơ" icon="profile" onPress={profile} /> : null}
    {group ? <><Text style={s.name}>{members.length} thành viên</Text>{members.map(m => <Text key={m.id} style={s.meta}>{m.displayName}{m.id === actor ? ' · Bạn' : ''}</Text>)}</> : null}
    <Text style={s.name}>Nội dung đã chia sẻ</Text>
    {categories.map(c => <React.Fragment key={c.kind}>
      <DetailRow label={c.label} icon={categoryIcons[c.kind]} onPress={() => setCategory(c.kind)} />
      {c.kind === 'PHOTO' ? <SharedContentList preview target={target} actor={actor} role={role}
        kind="PHOTO" members={members} close={() => setCategory('PHOTO')} /> : null}
    </React.Fragment>)}
    {footer}
    {pair ? <View style={{gap:12,marginTop:16,paddingBottom:22}}>
      <AppButton label="Xóa bạn" variant="secondary" onPress={() => setConfirm('REMOVE')} />
      <AppButton label="Chặn" tone="danger" onPress={() => setConfirm('BLOCK')} />
    </View> : null}

  </GymStarSheet>;
}
function SharedContentList({ preview, target, actor, role, kind, members, close }: { preview?: boolean; target: Target; actor: string; role: string; kind: Kind; members: { id: string; displayName: string }[]; close: () => void }) {
  const binding = getAuthSessionBinding();
  const [selected, setSelected] = useState<string | null>(null);
  const query = useInfiniteQuery({
    queryKey: [target.channel === 'SOCIAL' ? 'social' : 'chat', actor, role, 'shared', binding.authEpoch, binding.capabilityEpoch, target.channel, target.thread, kind], gcTime: 0,
    staleTime: 5000,
    initialPageParam: null as string | null, queryFn: ({ pageParam, signal }) => contentApi.items({ ...target, signal }, kind, pageParam),
    getNextPageParam: page => page.nextCursor ?? undefined, refetchInterval: 10000,
  });
  const items = query.isError ? [] : [...new Map((query.data?.pages.flatMap(p => p.items) ?? []).map(i => [i.id, i])).values()];
  const item = items.find(i => i.id === selected);
  const content = <>
    {query.isPending ? <ActivityIndicator color={colors.brand[500]} /> : null}
    {query.isError ? <><Text accessibilityRole="alert" style={s.meta}>Chưa tải được nội dung. Kiểm tra kết nối và quyền truy cập.</Text><AppButton label="Thử tải lại danh sách" onPress={() => { setSelected(null); void query.refetch(); }} /></> : null}
    {query.isSuccess && !items.length ? <Text style={s.meta}>Chưa có nội dung khả dụng.</Text> : null}
    {kind === 'PHOTO' ? <ScrollView horizontal contentContainerStyle={{gap:10}} showsHorizontalScrollIndicator>
      {(preview ? items.slice(0,3) : items).map(i => <View key={i.id} testID={`shared-content-${i.id}`} style={{width:132}}>
        <ChatContentCard target={target} id={i.id} kind="PHOTO" compact mine={i.sender === actor} onChange={() => void query.refetch()} />
      </View>)}
    </ScrollView> : items.map(i => <Pressable key={i.id} accessibilityRole="button" testID={`shared-content-${i.id}`} onPress={() => setSelected(i.id)} style={s.row}>
      <Text style={s.name}>{kind === 'PLAN' && i.templateName ? i.templateName : categories.find(c => c.kind === kind)!.label}</Text>
      <Text style={s.meta}>{i.sender === actor ? 'Bạn' : members.find(m => m.id === i.sender)?.displayName || 'Người gửi'} · {new Date(i.sharedAt).toLocaleString('vi-VN', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}</Text>
      {i.durationMs != null ? <Text style={s.meta}>{Math.ceil(i.durationMs / 1000)} giây</Text> : null}
    </Pressable>)}
    {preview && !query.isError && (items.length > 3 || query.hasNextPage) ? <AppButton label="Xem thêm ảnh" variant="ghost" onPress={close} /> : null}
    {!preview && !query.isError && query.hasNextPage ? <AppButton label="Tải thêm nội dung" variant="secondary" loading={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} /> : null}
    {item ? <View key={item.id} style={s.selection}><AppButton label="Đóng nội dung đã chọn" variant="ghost" onPress={() => setSelected(null)} />
      <ChatContentCard target={target} id={item.id} kind={item.kind} mine={item.sender === actor} senderName={members.find(m => m.id === item.sender)?.displayName} initialOpen onChange={() => { setSelected(null); void query.refetch(); }} />
    </View> : null}
  </>;
  return preview ? content : <GymStarSheet title={categories.find(c => c.kind === kind)!.label} onClose={close}>{content}</GymStarSheet>;
}
const s = StyleSheet.create({
  identity: { alignItems: 'center', gap: 8, paddingVertical: 8 },
  name: { ...typography.label, color: colors.neutral[900] }, meta: { ...typography.bodySmall, color: colors.neutral[500] },
  row: { paddingVertical: 12, gap: 6, borderBottomWidth: 1, borderColor: colors.neutral[200], minHeight: 52 }, selection: { gap: 10 },
});
