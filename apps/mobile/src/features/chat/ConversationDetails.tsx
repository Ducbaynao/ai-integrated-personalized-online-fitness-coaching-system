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
export function ConversationDetails({ target, actor, role, title, relationship, members, group, profile, onClose, footer }: {
  target: Target; actor: string; role: string; title: string; relationship: string; members: { id: string; displayName: string }[];
  group?: boolean; profile?: () => void; onClose: () => void; footer?: React.ReactNode;
}) {
  const [category, setCategory] = useState<Kind | null>(null);
  return <GymStarSheet title="Chi tiết cuộc trò chuyện" onClose={onClose}>
    <View style={s.identity}><View style={s.avatar}><Text style={s.initials}>{title.trim().split(/\s+/).slice(-2).map(w => w[0]).join('').toUpperCase()}</Text></View>
      <Text style={s.name}>{title}</Text><Text style={s.meta}>{relationship}</Text></View>
    {profile ? <AppButton label="Xem hồ sơ" variant="secondary" onPress={profile} /> : null}
    {group ? <><Text style={s.name}>{members.length} thành viên</Text>{members.map(m => <Text key={m.id} style={s.meta}>{m.displayName}{m.id === actor ? ' · Bạn' : ''}</Text>)}</> : null}
    <Text style={s.name}>Nội dung đã chia sẻ</Text>
    {categories.map(c => <AppButton key={c.kind} label={c.label} variant="secondary" onPress={() => setCategory(c.kind)} />)}
    {footer}
    {category ? <SharedContentList key={category} target={target} actor={actor} role={role} kind={category} members={members} close={() => setCategory(null)} /> : null}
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
    {items.map(i => <Pressable key={i.id} accessibilityRole="button" accessibilityLabel={`Mở nội dung ${i.id}`} onPress={() => setSelected(i.id)} style={s.row}>
      <Text style={s.name}>{categories.find(c => c.kind === kind)!.label}</Text>
      <Text style={s.meta}>{i.sender === actor ? 'Bạn' : members.find(m => m.id === i.sender)?.displayName || 'Người gửi'} · {new Date(i.sharedAt).toLocaleString('vi-VN')}</Text>
      {i.durationMs != null ? <Text style={s.meta}>{Math.ceil(i.durationMs / 1000)} giây</Text> : null}
    </Pressable>)}
    {!query.isError && query.hasNextPage ? <AppButton label="Tải thêm nội dung" variant="secondary" loading={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} /> : null}
    {item ? <View key={item.id} style={s.selection}><AppButton label="Đóng nội dung đã chọn" variant="ghost" onPress={() => setSelected(null)} />
      <ChatContentCard target={target} id={item.id} kind={item.kind} mine={item.sender === actor} senderName={members.find(m => m.id === item.sender)?.displayName} initialOpen onChange={() => { setSelected(null); void query.refetch(); }} />
    </View> : null}
  </GymStarSheet>;
}
const s = StyleSheet.create({
  identity: { alignItems: 'center', gap: 8, paddingVertical: 8 }, avatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.brand[50], justifyContent: 'center', alignItems: 'center' },
  initials: { ...typography.h3, color: colors.brand[600] }, name: { ...typography.label, color: colors.neutral[900] }, meta: { ...typography.bodySmall, color: colors.neutral[500] },
  row: { paddingVertical: 12, gap: 6, borderBottomWidth: 1, borderColor: colors.neutral[200], minHeight: 52 }, selection: { gap: 10 },
});
