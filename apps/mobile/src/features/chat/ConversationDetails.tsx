import { ActivityIndicator, ScrollView, Pressable, Text, View } from '@/design-system/surfaces';
import { chatApi } from '@/services/chatApi';
import { CoachingActions } from '../coaching/CoachingActions';
import { socialChatApi, type SocialConnection } from '@/services/socialChatApi';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFrozenAction } from '@/features/shared/useFrozenAction';
import { createCommandKey } from '@/services/coachingApi';
import { AppIcon } from '@/design-system/components/AppIcon';
import { ChatAvatar } from './ConversationUi';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { AppButton } from '@/design-system/components/AppButton';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { contentApi, type Kind, type Target } from '@/services/chatContentApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { ChatContentCard } from './ChatContentCard';

const categories: { kind: Exclude<Kind, 'VOICE'>; label: string }[] = [
  { kind: 'PHOTO', label: 'Ảnh' },
  { kind: 'PLAN', label: 'Giáo án' }, { kind: 'METRICS', label: 'Số đo cơ thể' },
];
const categoryIcons = { PHOTO: 'photo', PLAN: 'calendar', METRICS: 'progress' } as const;
function DetailRow({ label, icon, onPress }: { label: string; icon: React.ComponentProps<typeof AppIcon>['name']; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={({ pressed }) => [s.row, { flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.65 : 1 }]}>
    <View style={[s.icon,{backgroundColor:icon==='measurement'?'#DDF6EF':icon==='photo'?'#E6F0FF':'#F0ECFF'}]}>
      <AppIcon name={icon} color={icon==='measurement'?'#07756A':icon==='photo'?'#3669AD':'#6648C6'} size={20}/>
    </View>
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

export function ConversationDetails({ search, coachingId, coaching, friend, canCoach, target, actor, role, title, relationship, members, group, profile, onClose, onRemoved, onBlocked, footer }: {
  search?:()=>void; coachingId?: string; coaching?: React.ReactNode; onRemoved?: () => void; onBlocked?: () => void;
  canCoach?: boolean; target: Target; actor: string; role: string; title: string; relationship: string; members: { id: string; displayName: string }[];
  friend?: { id: string; displayName: string }; group?: boolean; profile?: () => void; onClose: () => void; footer?: React.ReactNode;
}) {
  const binding=getAuthSessionBinding();
  const sourceQuery=useQuery({
    queryKey:['chat',actor,role,binding.authEpoch,binding.capabilityEpoch,'inbox','dialogues'],
    queryFn:()=>chatApi.dialogues({...binding,shouldContinue:target.live}),
    enabled:!!target.thread && !group, gcTime:0, retry:false
  });
  const dialogue=sourceQuery.isSuccess && Array.isArray(sourceQuery.data)
    ? sourceQuery.data.find(pair=>pair.sources.includes(target.thread)) : undefined;
  const sources:Target[]=dialogue ? dialogue.sources.map(thread=>({
    thread,channel:thread===dialogue.socialId?'SOCIAL':'COACHING',live:target.live
  })):[target];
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
  const connection = !group && friend && !connections.isError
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
    <Text style={s.meta}>Thao tác này không kết thúc quan hệ huấn luyện.</Text>
    {action.error ? <Text accessibilityRole="alert">{action.error}</Text> : null}
    <AppButton label={action.uncertain ? 'Thử lại' : confirm === 'BLOCK' ? 'Chặn' : 'Xóa bạn'} tone="danger" loading={action.busy} onPress={action.uncertain ? action.retry : decide} />
    <AppButton label="Hủy" variant="secondary" disabled={action.busy} onPress={() => action.uncertain ? onClose() : setConfirm(undefined)} />
  </GymStarSheet>;
  if (category) return <SharedContentList sources={sources} key={category} target={target} actor={actor} role={role} kind={category} members={members} close={() => setCategory(null)} />;
  return <GymStarSheet chatMotion swipeDown bottom title="Chi tiết cuộc trò chuyện" onClose={onClose}>
    <View style={s.hero}>
      <ChatAvatar name={title} size={60} canCoach={canCoach} />
      <View style={{flex:1,gap:5}}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.status}>{relationship}</Text>
      </View>
    </View>
    {connection?.blockedByMe && <UnblockButton key={connection.id} connection={connection} actor={actor}
      live={target.live} onSuccess={onClose} />}
    {pair ? <DetailRow label="Thông tin bạn bè" icon="profile" onPress={() => setShowFriend(true)} /> : null}
    {search && <DetailRow label="Tìm kiếm tin nhắn" icon="search" onPress={search}/>}
    {profile ? <DetailRow label="Xem hồ sơ" icon="profile" onPress={profile} /> : null}
    {group ? <><Text style={s.name}>{members.length} thành viên</Text>{members.map(m => <Text key={m.id} style={s.meta}>{m.displayName}{m.id === actor ? ' · Bạn' : ''}</Text>)}</> : null}
    <Text style={s.section}>Nội dung đã chia sẻ</Text>
    <View style={s.box}>
    {!target.thread ? <Text style={[s.meta,{paddingVertical:12}]}>Chưa có nội dung đã chia sẻ.</Text> : <>
    {categories.map(c => <React.Fragment key={c.kind}>
      <DetailRow label={c.label} icon={categoryIcons[c.kind]} onPress={() => setCategory(c.kind)} />
      {c.kind === 'PHOTO' ? <SharedContentList sources={sources} preview target={target} actor={actor} role={role}
        kind="PHOTO" members={members} close={() => setCategory('PHOTO')} /> : null}
    </React.Fragment>)}
    </>}
    </View>
    {footer}
    {pair && !coachingId && coaching}
    {pair || coachingId ? <>
      <Text style={s.section}>{coachingId ? 'Quản lý kết nối' : 'Quyền riêng tư'}</Text>
      <View style={[s.box,{marginBottom:16}]}>
        {coachingId && <CoachingActions relationshipId={coachingId}/>}
        {pair && (['REMOVE','BLOCK'] as const).map(kind=>{
          const remove=kind==='REMOVE';
          const label=remove?'Xóa bạn':'Chặn';
          const color=remove?'#A34A12':'#B52E42';
          return <Pressable accessibilityLabel={label} accessibilityRole="button" key={kind}
            onPress={()=>setConfirm(kind)} style={({pressed})=>[s.control,pressed && {opacity:0.6}]}>
            <View style={[s.icon,{backgroundColor:remove?'#FFF0E1':'#FFE9ED'}]}>
              <AppIcon name={remove?'unfriend':'block'} size={20} color={color}/>
            </View>
            <Text style={[s.name,{flex:1,color}]}>{label}</Text>
            <AppIcon name="chevron" size={18} color="#85819A"/>
          </Pressable>;
        })}
      </View>
    </> : null}
  </GymStarSheet>;
}
function SharedContentList({ sources, preview, target, actor, role, kind, members, close }: { sources:Target[]; preview?: boolean; target: Target; actor: string; role: string; kind: Kind; members: { id: string; displayName: string }[]; close: () => void }) {
  const binding = getAuthSessionBinding();
  const [selected, setSelected] = useState<string | null>(null);
  const query = useInfiniteQuery({
    queryKey: [target.channel === 'SOCIAL' ? 'social' : 'chat', actor, role, 'shared', binding.authEpoch, binding.capabilityEpoch, target.channel, target.thread, kind,...sources.map(s=>s.thread)], gcTime: 0,
    staleTime: 5000,
    initialPageParam: sources.map(source=>({thread:source.thread,cursor:null as string|null})),
    queryFn: async ({ pageParam,signal }) => {
      const pages=await Promise.all(pageParam.map(async ({thread,cursor})=>{
        const source=sources.find(s=>s.thread===thread)!;
        const data=await contentApi.items({...source,signal},kind,cursor);
        return {thread,items:data.items.map(item=>({...item,source})),cursor:data.nextCursor};
      }));
      return {items:pages.flatMap(p=>p.items),next:pages.filter(p=>p.cursor).map(({thread,cursor})=>({thread,cursor}))};
    },
    getNextPageParam: page => page.next.length ? page.next : undefined, refetchInterval: 10000,
  });
  const items = query.isError ? [] : [...new Map((query.data?.pages.flatMap(p => p.items) ?? []).map(i => [i.id, i])).values()].sort((a,b)=>Date.parse(b.sharedAt)-Date.parse(a.sharedAt));
  const item = items.find(i => i.id === selected);
  const content = <>
    {query.isPending ? <ActivityIndicator color={colors.brand[500]} /> : null}
    {query.isError ? <><Text accessibilityRole="alert" style={s.meta}>Chưa tải được nội dung. Kiểm tra kết nối và quyền truy cập.</Text><AppButton label="Thử tải lại danh sách" onPress={() => { setSelected(null); void query.refetch(); }} /></> : null}
    {!preview && query.isSuccess && !items.length ? <Text style={s.meta}>Chưa có nội dung khả dụng.</Text> : null}
    {kind === 'PHOTO' ? <ScrollView horizontal contentContainerStyle={{gap:10}} showsHorizontalScrollIndicator>
      {(preview ? items.slice(0,3) : items).map(i => <View key={i.id} testID={`shared-content-${i.id}`} style={{width:132}}>
        <ChatContentCard target={{...i.source,live:target.live}} id={i.id} kind="PHOTO" compact mine={i.sender === actor} onChange={() => void query.refetch()} />
      </View>)}
    </ScrollView> : items.map(i => <Pressable key={i.id} accessibilityRole="button" testID={`shared-content-${i.id}`} onPress={() => setSelected(i.id)} style={s.row}>
      <Text style={s.name}>{kind === 'PLAN' && i.templateName ? i.templateName : categories.find(c => c.kind === kind)!.label}</Text>
      <Text style={s.meta}>{i.sender === actor ? 'Bạn' : members.find(m => m.id === i.sender)?.displayName || 'Người gửi'} · {new Date(i.sharedAt).toLocaleString('vi-VN', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}</Text>
      {i.durationMs != null ? <Text style={s.meta}>{Math.ceil(i.durationMs / 1000)} giây</Text> : null}
    </Pressable>)}
    {preview && !query.isError && (items.length > 3 || query.hasNextPage) ? <AppButton label="Xem thêm ảnh" variant="ghost" onPress={close} /> : null}
    {!preview && !query.isError && query.hasNextPage ? <AppButton label="Tải thêm nội dung" variant="secondary" loading={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} /> : null}
    {item ? <View key={item.id} style={s.selection}><AppButton label="Đóng nội dung đã chọn" variant="ghost" onPress={() => setSelected(null)} />
      <ChatContentCard target={{...item.source,live:target.live}} id={item.id} kind={item.kind} mine={item.sender === actor} senderName={members.find(m => m.id === item.sender)?.displayName} initialOpen onChange={() => { setSelected(null); void query.refetch(); }} />
    </View> : null}
  </>;
  return preview ? content : <GymStarSheet title={categories.find(c => c.kind === kind)!.label} onClose={close}>{content}</GymStarSheet>;
}
const s = StyleSheet.create({
  hero:{flexDirection:'row',gap:16,padding:16,alignItems:'center',backgroundColor:'#F4F1FF',borderRadius:22,marginVertical:8},
  title:{...typography.h3,fontSize:19,color:'#272242'},
  status:{...typography.bodySmall,color:'#08746D',fontWeight:'600'},
  box:{paddingHorizontal:12,borderWidth:1,borderColor:'#ECEBF5',borderRadius:18,backgroundColor:'#FCFCFF',marginVertical:5},
  icon:{width:34,height:34,borderRadius:11,alignItems:'center',justifyContent:'center'},
  section:{...typography.label,fontSize:15,fontWeight:'700',color:'#36304E',marginTop:16,marginBottom:4},
  control:{flexDirection:'row',alignItems:'center',minHeight:54,gap:12},
  identity: { alignItems: 'center', gap: 8, paddingVertical: 8 },
  name: { ...typography.label, color: colors.neutral[900] }, meta: { ...typography.bodySmall, color: colors.neutral[500] },
  row: { paddingVertical: 9, gap: 6, borderBottomWidth: 1, borderColor: colors.neutral[200], minHeight: 52 }, selection: { gap: 10 },
});
