import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppButton } from '@/design-system/components/AppButton';
import { lightSemanticColors as colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { useAuth } from '@/features/auth/AuthContext';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { useFrozenAction } from '@/features/shared/useFrozenAction';
import { getAuthSessionBinding } from '@/services/apiClient';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import type { SocialPerson } from '@/services/socialChatApi';
import { ChatAvatar } from './ConversationUi';

type Props = { person: SocialPerson; back: () => void; dismiss: () => void; message?: () => void };

export function FriendCoachingSheet(props: Props) {
  const { user, activeCapability: scopedRole, sessionCapability } = useAuth();
  const activeCapability = sessionCapability ?? scopedRole;
  const { authEpoch, capabilityEpoch } = getAuthSessionBinding();
  const identity = [user?.id, activeCapability, authEpoch, capabilityEpoch, props.person.id].join(':');
  if (!user || user.id === props.person.id || (activeCapability !== 'TRAINER' && activeCapability !== 'STUDENT')) return null;
  return <FriendProfile key={identity} {...props} identity={identity} role={activeCapability} />;
}

function FriendProfile({ person, back, dismiss, message, identity, role }: Props & {
  identity: string; role: 'TRAINER' | 'STUDENT';
}) {
  const router = useRouter();
  const client = useQueryClient();
  const live = useDiaryScope(identity);
  const action = useFrozenAction(live);
  const [confirm, setConfirm] = useState(false);
  const [sent, setSent] = useState<{ id: string; at: number }>();
  const trainer = role === 'TRAINER';
  const scope = { ...getAuthSessionBinding(), shouldContinue: live };
  const query = useQuery({
    queryKey: ['friend-coaching', identity],
    queryFn: () => coachingApi.friendOptions(person.id, role, scope),
    gcTime: 0, retry: false, refetchInterval: 10000, refetchOnMount: 'always',
  });
  const data = !query.isError && query.data?.userId === person.id ? query.data : undefined;
  const recent = sent && !(query.dataUpdatedAt > sent.at) ? sent : undefined;
  const state = recent ? 'PENDING' : data?.state;
  const id = recent?.id ?? data?.relationshipId;
  const incoming = !recent && data?.direction === 'INCOMING';
  const ready = state === 'READY' && (trainer ? data?.student : data?.trainer);
  const send = () => {
    if (!live() || !ready || !confirm || action.locked) return;
    const key = createCommandKey();
    const command = trainer ? coachingApi.inviteStudent : coachingApi.requestTrainer;
    action.run(async () => {
      try {
        return await command(person.id, key, { ...scope, fromFriend: true });
      } catch (error) {
        if (live()) void query.refetch();
        throw error;
      }
    }, result => {
      setConfirm(false);
      if (result.relationship?.status === 'PENDING') setSent({ id: result.relationship.id, at: Date.now() });
      void client.invalidateQueries({ queryKey: ['coaching', 'relationships'] });
      void query.refetch();
    });
  };
  return <GymStarSheet title="Thông tin bạn bè" onClose={back}>
    <View style={s.identity}>
      <ChatAvatar name={person.displayName} size={64} canCoach={data?.trainer} />
      <Text style={s.name}>{person.displayName}</Text>
      {data ? <Text style={s.caption}>{data.trainer ? data.student ? 'Huấn luyện viên · Học viên' : 'Huấn luyện viên'
        : data.student ? 'Học viên' : 'Bạn bè'}</Text> : null}
    </View>
    {query.isPending ? <Text style={s.caption}>Đang kiểm tra kết nối…</Text> : !data ? <>
      <Text style={s.caption}>Chưa thể xác minh kết nối và quyền huấn luyện.</Text>
      <AppButton label="Thử lại" variant="secondary" onPress={() => void query.refetch()} />
    </> : id && (state === 'PENDING' || state === 'ACTIVE' || state === 'PAUSED') ? <>
      <Text style={s.caption}>{state === 'PENDING'
        ? (incoming ? person.displayName + ' đã gửi yêu cầu huấn luyện.' : 'Bạn đã gửi yêu cầu huấn luyện.') + ' Đang chờ xác nhận'
        : state === 'PAUSED' ? 'Quan hệ huấn luyện đang tạm dừng.' : 'Đang huấn luyện'}</Text>
      <AppButton label={state === 'PENDING' ? 'Xem yêu cầu' : 'Xem quan hệ huấn luyện'}
        onPress={() => { if (live()) { dismiss(); router.push(('/coaching/' + id) as never); } }} />
    </> : ready ? <>
      {confirm ? <>
        <Text style={s.caption}>{trainer ? 'Mời ' + person.displayName + ' làm học viên của bạn?' :
          'Gửi yêu cầu để ' + person.displayName + ' huấn luyện bạn?'}</Text>
        {action.error ? <Text accessibilityRole="alert" style={s.error}>{action.error}</Text> : null}
        <AppButton label={action.uncertain ? 'Thử gửi lại' : 'Xác nhận gửi'} loading={action.busy}
          disabled={action.busy} onPress={action.uncertain ? action.retry : send} />
        {!action.locked ? <AppButton variant="ghost" label="Quay lại" onPress={() => setConfirm(false)} /> : null}
      </> : <AppButton icon="coaching" label={trainer ? 'Mời làm học viên' : 'Yêu cầu huấn luyện'} onPress={() => setConfirm(true)} />}
    </> : <Text style={s.caption}>{state === 'ASSIGNED'
      ? trainer ? 'Học viên đã có huấn luyện viên.' : 'Bạn đã có huấn luyện viên.'
      : 'Hiện chưa thể kết nối huấn luyện với người bạn này.'}</Text>}
    {message && !confirm ? <AppButton variant="secondary" label="Nhắn tin" onPress={message} /> : null}
    <AppButton variant="ghost" label={message ? "Quay lại danh sách" : "Quay lại chi tiết"} onPress={back} />
  </GymStarSheet>;
}

const s = StyleSheet.create({
  identity: { alignItems: 'center', gap: 8 },
  name: { ...typography.h3, textAlign: 'center', color: colors.textPrimary },
  caption: { ...typography.bodySmall, textAlign: 'center', color: colors.textSecondary },
  error: { ...typography.bodySmall, color: colors.dangerText },
});
