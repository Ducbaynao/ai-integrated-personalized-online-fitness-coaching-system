import { FriendCoachingSheet } from './FriendCoachingSheet';
import { AppIcon } from '@/design-system/components/AppIcon';
import { ChatAvatar } from './ConversationUi';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useInfiniteQuery } from '@tanstack/react-query';
import { AppButton } from '@/design-system/components/AppButton';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { contentApi, type Kind, type Target } from '@/services/chatContentApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { ChatContentCard } from './ChatContentCard';

const categories: { kind: Kind; label: string }[] = [
  { kind: 'PHOTO', label: 'Ảnh' }, { kind: 'VOICE', label: 'Tin nhắn thoại' },
  { kind: 'PLAN', label: 'Lịch ăn & tập' }, { kind: 'METRICS', label: 'Chỉ số cơ thể' },
];
const categoryIcons = { PHOTO: 'photo', VOICE: 'voice', PLAN: 'calendar', METRICS: 'progress' } as const;
function DetailRow({ label, icon, onPress }: { label: string; icon: React.ComponentProps<typeof AppIcon>['name']; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [s.row, { flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.65 : 1 }]}>
    <AppIcon name={icon} color={colors.neutral[900]} size={21} />
    <Text style={[s.name, { flex: 1 }]}>{label}</Text>
    <AppIcon name="chevron" color={colors.neutral[500]} size={18} />
  </Pressable>;
}
export function ConversationDetails({ friend, canCoach, target, actor, role, title, relationship, members, group, profile, onClose, footer }: {
  canCoach?: boolean; target: Target; actor: string; role: string; title: string; relationship: string; members: { id: string; displayName: string }[];
  friend?: { id: string; displayName: string }; group?: boolean; profile?: () => void; onClose: () => void; footer?: React.ReactNode;
}) {
  const [category, setCategory] = useState<Kind | null>(null);
  const [showFriend, setShowFriend] = useState(false);
  if (friend && !group && showFriend) return <FriendCoachingSheet person={friend} back={() => setShowFriend(false)} dismiss={onClose} />;
  if (category) return <SharedContentList key={category} target={target} actor={actor} role={role} kind={category} members={members} close={() => setCategory(null)} />;
  return <GymStarSheet title="Chi tiết cuộc trò chuyện" onClose={onClose}>
    <View style={s.identity}><ChatAvatar name={title} size={64} canCoach={canCoach} />
      <Text style={s.name}>{title}</Text><Text style={s.meta}>{relationship}</Text></View>
    {friend && !group ? <DetailRow label="Thông tin bạn bè" icon="profile" onPress={() => setShowFriend(true)} /> : null}
    {profile ? <DetailRow label="Xem hồ sơ" icon="profile" onPress={profile} /> : null}
    {group ? <><Text style={s.name}>{members.length} thành viên</Text>{members.map(m => <Text key={m.id} style={s.meta}>{m.displayName}{m.id === actor ? ' · Bạn' : ''}</Text>)}</> : null}
    <Text style={s.name}>Nội dung đã chia sẻ</Text>
    {categories.map(c => <DetailRow key={c.kind} label={c.label} icon={categoryIcons[c.kind]} onPress={() => setCategory(c.kind)} />)}
    {footer}

  </GymStarSheet>;
}
function SharedContentList({ target, actor, role, kind, members, close }: { target: Target; actor: string; role: string; kind: Kind; members: { id: string; displayName: string }[]; close: () => void }) {
  const binding = getAuthSessionBinding();
  const [selected, setSelected] = useState<string | null>(null);
  const query = useInfiniteQuery({
    queryKey: [target.channel === 'SOCIAL' ? 'social' : 'chat', actor, role, 'shared', binding.authEpoch, binding.capabilityEpoch, target.channel, target.thread, kind], gcTime: 0,
    initialPageParam: null as string | null, queryFn: ({ pageParam, signal }) => contentApi.items({ ...target, signal }, kind, pageParam),
    getNextPageParam: page => page.nextCursor ?? undefined, refetchInterval: 10000,
  });
  const items = query.isError ? [] : [...new Map((query.data?.pages.flatMap(p => p.items) ?? []).map(i => [i.id, i])).values()];
  const item = items.find(i => i.id === selected);
  return <GymStarSheet title={categories.find(c => c.kind === kind)!.label} onClose={close}>
    {query.isPending ? <ActivityIndicator color={colors.brand[500]} /> : null}
    {query.isError ? <><Text accessibilityRole="alert" style={s.meta}>Chưa tải được nội dung. Kiểm tra kết nối và quyền truy cập.</Text><AppButton label="Thử tải lại danh sách" onPress={() => { setSelected(null); void query.refetch(); }} /></> : null}
    {query.isSuccess && !items.length ? <Text style={s.meta}>Chưa có nội dung khả dụng.</Text> : null}
    {items.map(i => <Pressable key={i.id} accessibilityRole="button" testID={`shared-content-${i.id}`} onPress={() => setSelected(i.id)} style={s.row}>
      <Text style={s.name}>{kind === 'PLAN' && i.templateName ? i.templateName : categories.find(c => c.kind === kind)!.label}</Text>
      <Text style={s.meta}>{i.sender === actor ? 'Bạn' : members.find(m => m.id === i.sender)?.displayName || 'Người gửi'} · {new Date(i.sharedAt).toLocaleString('vi-VN', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}</Text>
      {i.durationMs != null ? <Text style={s.meta}>{Math.ceil(i.durationMs / 1000)} giây</Text> : null}
    </Pressable>)}
    {!query.isError && query.hasNextPage ? <AppButton label="Tải thêm nội dung" variant="secondary" loading={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} /> : null}
    {item ? <View key={item.id} style={s.selection}><AppButton label="Đóng nội dung đã chọn" variant="ghost" onPress={() => setSelected(null)} />
      <ChatContentCard target={target} id={item.id} kind={item.kind} mine={item.sender === actor} senderName={members.find(m => m.id === item.sender)?.displayName} initialOpen onChange={() => { setSelected(null); void query.refetch(); }} />
    </View> : null}
  </GymStarSheet>;
}
const s = StyleSheet.create({
  identity: { alignItems: 'center', gap: 8, paddingVertical: 8 },
  name: { ...typography.label, color: colors.neutral[900] }, meta: { ...typography.bodySmall, color: colors.neutral[500] },
  row: { paddingVertical: 12, gap: 6, borderBottomWidth: 1, borderColor: colors.neutral[200], minHeight: 52 }, selection: { gap: 10 },
});
