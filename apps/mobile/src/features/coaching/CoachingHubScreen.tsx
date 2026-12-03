import React from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationships } from './coachingQueries';
import { coachingErrorMessage, coachingStatusLabels } from './coachingMessages';
import { CoachingButton, CoachingCard, CoachingState, coachingUiStyles as styles } from './components/CoachingUi';
import { getSemanticColors } from '@/design-system/tokens/colors';

export function CoachingHubScreen() {
  const router = useRouter();
  const { activeCapability, user } = useAuth();
  const query = useRelationships();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const relationships = (query.data?.pages.flatMap((page) => page.items) ?? []).filter((relationship) =>
    activeCapability === 'TRAINER' ? relationship.trainerId === user?.id : relationship.studentId === user?.id
  );

  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="coaching-hub-screen" style={styles.screen}
    contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={async () => { await query.refetch(); }} />}>
    <View>
      <Text style={[styles.title, { color: theme.textPrimary }]}>Huấn luyện cá nhân</Text>
      <Text style={[styles.body, { color: theme.textSecondary }]}>{activeCapability === 'TRAINER' ? 'Yêu cầu, học viên và quyền dữ liệu hiện tại.' : 'Huấn luyện viên, trạng thái quan hệ và quyền chia sẻ của bạn.'}</Text>
    </View>
    <View style={styles.row}>
      <CoachingButton label="Tin nhắn" secondary onPress={() => router.push('/chat' as never)} />
      <CoachingButton label="Thông báo" secondary onPress={() => router.push('/notifications' as never)} />
      {activeCapability === 'STUDENT' ? <CoachingButton testID="open-attention-button" label="Đánh giá và tín hiệu chú ý" secondary
        onPress={() => router.push('/attention' as never)} /> : null}
    </View>
    <View style={styles.row}>
      {activeCapability === 'STUDENT' || user?.capabilities?.canCoach ? (
        <CoachingButton testID="open-qr-scanner-button" label={activeCapability === 'TRAINER' ? 'Tìm học viên qua QR' : 'Tìm huấn luyện viên qua QR'}
          onPress={() => router.push({ pathname: '/coaching/qr', params: { targetRole: activeCapability === 'TRAINER' ? 'STUDENT' : 'TRAINER' } } as never)} />
      ) : null}
      <CoachingButton testID="open-my-qr-button" label="Mã QR của tôi" secondary
        onPress={() => router.push('/coaching/my-qr' as never)} />
    </View>
    {activeCapability === 'TRAINER' && !user?.capabilities?.canCoach
      ? <CoachingState testID="trainer-ineligible" title="Chưa thể mời học viên" message="Quyền huấn luyện hiện chưa có hiệu lực. Bạn vẫn có thể xử lý các quan hệ hiện có." />
      : null}
    {query.isPending ? <CoachingState testID="relationships-loading" busy title="Đang tải quan hệ" message="Vui lòng chờ trong giây lát." /> : null}
    {query.isError ? <CoachingState testID="relationships-error" title="Chưa thể tải quan hệ" message={coachingErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {!query.isPending && !query.isError && relationships.length === 0 ? <CoachingState testID="relationships-empty" title="Chưa có quan hệ huấn luyện" message={activeCapability === 'TRAINER' ? 'Các lời mời và quan hệ được phép xem sẽ xuất hiện tại đây.' : 'Bạn có thể tìm huấn luyện viên hoặc chờ lời mời.'} /> : null}
    {relationships.map((relationship) => <Pressable key={relationship.id} testID={`relationship-${relationship.id}`} accessibilityRole="button"
      accessibilityLabel={`Mở quan hệ với ${relationship.counterparty.displayName}, ${coachingStatusLabels[relationship.status]}`}
      onPress={() => router.push(`/coaching/${relationship.id}` as never)}>
      <CoachingCard>
        <Text style={[styles.h2, { color: theme.textPrimary }]}>{relationship.counterparty.displayName}</Text>
        <Text style={[styles.label, { color: theme.textPrimary }]}>{coachingStatusLabels[relationship.status]}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>{relationship.direction === 'INCOMING' ? 'Lời mời/yêu cầu đến' : 'Yêu cầu đã gửi'}</Text>
      </CoachingCard>
    </Pressable>)}
    {query.hasNextPage ? <CoachingButton label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm'} busy={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} secondary /> : null}
  </ScrollView></SafeAreaView>;
}

