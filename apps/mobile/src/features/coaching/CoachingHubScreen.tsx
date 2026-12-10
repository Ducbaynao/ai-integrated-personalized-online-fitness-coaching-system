import { useWorkspaceNavigation } from '@/design-system/WorkspacePresentation';
import React, { useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationships } from './coachingQueries';
import { coachingErrorMessage, coachingStatusLabels } from './coachingMessages';
import { coachingUiStyles as styles } from './components/CoachingUi';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { CoachIconButton } from './components/CoachRouteHeader';
import { coachPresentation } from './components/CoachPresentation';
import { MessengerAvatar, inboxUi } from '@/features/chat/MessengerUi';

export function CoachingHubScreen() {
  const router = useRouter();
  const hasWorkspaceHeader = useWorkspaceNavigation();
  const { activeCapability, user } = useAuth();
  const query = useRelationships();
  const [search, setSearch] = useState('');
  const relationships = (query.data?.pages.flatMap((page) => page.items) ?? []).filter((relationship) =>
    activeCapability === 'TRAINER' ? relationship.trainerId === user?.id : relationship.studentId === user?.id
  );

  const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[đĐ]/g, 'd').toLocaleLowerCase('vi').trim();
  const matching = relationships.filter(item => normalize(item.counterparty.displayName).includes(normalize(search)));
  return <SafeAreaView edges={hasWorkspaceHeader ? ['bottom'] : ['top']} style={coachPresentation.screen}><ScrollView testID="coaching-hub-screen" style={styles.screen}
    contentContainerStyle={coachPresentation.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => { void query.refetch(); }} />}>
    <View style={coachPresentation.sectionHead}>
      <Text accessibilityRole="header" aria-level={1} style={[coachPresentation.title, { flex: 1 }]}>{activeCapability === 'TRAINER' ? 'Học viên' : 'Huấn luyện viên'}</Text>
      <CoachIconButton testID="open-my-qr-button" label="Mã QR của tôi" icon="qr" onPress={() => router.push('/coaching/my-qr' as never)} />
      {activeCapability === 'STUDENT' || user?.capabilities?.canCoach ? (
        <CoachIconButton testID="open-qr-scanner-button" icon="plus" label={activeCapability === 'TRAINER' ? 'Tìm học viên qua QR' : 'Tìm huấn luyện viên qua QR'}
          onPress={() => router.push({ pathname: '/coaching/qr', params: { targetRole: activeCapability === 'TRAINER' ? 'STUDENT' : 'TRAINER' } } as never)} />
      ) : null}
    </View>
    <View style={inboxUi.search}><TextInput accessibilityLabel="Tìm trong kết nối đã tải" placeholder={activeCapability === 'TRAINER' ? 'Tìm học viên' : 'Tìm huấn luyện viên'} value={search} onChangeText={setSearch} style={inboxUi.searchInput} /></View>
    <View style={styles.row}>
      <NavigationAction title="Tin nhắn" icon="chat" tile accessibilityLabel="Tin nhắn" onPress={() => router.push('/chat' as never)} />
      <NavigationAction title="Thông báo" icon="bell" tile accessibilityLabel="Thông báo" onPress={() => router.push('/notifications' as never)} />
    </View>
      {activeCapability === 'STUDENT' ? <NavigationAction testID="open-attention-button" title="Đánh giá và tín hiệu chú ý" accessibilityLabel="Đánh giá và tín hiệu chú ý" icon="attention"
        onPress={() => router.push('/attention' as never)} /> : null}
    {activeCapability === 'TRAINER' && !user?.capabilities?.canCoach
      ? <AppCard state="info" testID="trainer-ineligible" title="Chưa thể mời học viên" message="Quyền huấn luyện hiện chưa có hiệu lực. Bạn vẫn có thể xử lý các quan hệ hiện có." />
      : null}
    {query.isPending ? <AppCard testID="relationships-loading" state="loading" title="Đang tải quan hệ" message="Vui lòng chờ trong giây lát." /> : null}
    {query.isError ? <AppCard state="error" testID="relationships-error" title="Chưa thể tải quan hệ" message={coachingErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {!query.isPending && !query.isError && relationships.length === 0 ? <AppCard state="empty" testID="relationships-empty" title="Chưa có quan hệ huấn luyện" message={activeCapability === 'TRAINER' ? 'Các lời mời và quan hệ được phép xem sẽ xuất hiện tại đây.' : 'Bạn có thể tìm huấn luyện viên hoặc chờ lời mời.'} /> : null}
    {!query.isPending && !query.isError && relationships.length > 0 && matching.length === 0 ? <AppCard title="Không tìm thấy" message="Thử tên khác trong danh sách đã tải." state="empty" /> : null}
    {matching.map((relationship) => <NavigationAction key={relationship.id} testID={`relationship-${relationship.id}`}
      leading={<MessengerAvatar name={relationship.counterparty.displayName} coach={activeCapability === 'STUDENT'} small />}
      icon={relationship.status === 'PENDING' ? 'coaching' : relationship.status === 'PAUSED' ? 'pause' : 'profile'}
      title={relationship.counterparty.displayName}
      description={coachingStatusLabels[relationship.status]}
      accessibilityLabel={`Mở quan hệ với ${relationship.counterparty.displayName}, ${coachingStatusLabels[relationship.status]}`}
      onPress={() => router.push(`/coaching/${relationship.id}` as never)} />)}
    {query.hasNextPage ? <AppButton icon="plus" label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm'} loading={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} variant="secondary" /> : null}
  </ScrollView></SafeAreaView>;
}

