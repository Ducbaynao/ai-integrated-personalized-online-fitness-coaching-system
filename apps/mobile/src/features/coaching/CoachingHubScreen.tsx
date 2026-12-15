import React from 'react';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import { AppIcon } from '@/design-system/components/AppIcon';
import { ActivityIndicator, RefreshControl, Pressable, TextInput, ScrollView, Text, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationships } from './coachingQueries';
import { coachingErrorMessage, coachingStatusLabels } from './coachingMessages';
import { coachingUiStyles as styles } from './components/CoachingUi';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { layout } from '@/design-system/tokens/spacing';

export function CoachingHubScreen() {
  const router = useRouter();
  const { activeCapability, user } = useAuth();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const managing = activeCapability === 'TRAINER' && !!user?.capabilities?.canCoach;
  const [search, setSearch] = React.useState('');
  const [filter, setFilter] = React.useState('ACTIVE');
  const term = managing ? search.trim() : '';
  const [debounced, setDebounced] = React.useState('');
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(term), 300);
    return () => clearTimeout(timer);
  }, [term]);
  const query = useRelationships(term ? debounced : '', managing ? user?.id : undefined);
  const { refetch } = query;
  useFocusEffect(React.useCallback(() => {
    const refresh = () => { void refetch({ cancelRefetch: false }); };
    refresh();
    const timer = setInterval(refresh, 15000);
    return () => clearInterval(timer);
  }, [refetch]));
  const waiting = Boolean(term && term !== debounced);
  const rows = waiting || query.isError ? [] : query.data?.pages.flatMap(page => page.items) ?? [];
  const own = rows.filter(row => activeCapability === 'TRAINER' ? row.trainerId === user?.id : row.studentId === user?.id);
  const invitations = own.filter(row => row.status === 'PENDING').length;
  const relationships = managing ? own.filter(row => {
    if (term) return true;
    return filter === 'HISTORY' ? !['ACTIVE', 'PENDING'].includes(row.status) : row.status === filter;
  }) : own;
  const invite = () => router.push('/coaching/invite' as never);

  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="coaching-hub-screen" style={styles.screen} keyboardShouldPersistTaps="handled"
    contentContainerStyle={[styles.content, { width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }]} refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => { void query.refetch(); }} />}>
    {managing ? <>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Trang chủ" style={{ padding: 11 }} onPress={() => router.replace('/(app)/(tabs)')}>
          <AppIcon name="back" size={22} color={theme.primary} />
        </Pressable>
        <Text accessibilityRole="header" aria-level={1} style={[styles.h2, { flex: 1, color: theme.textPrimary }]}>Học viên của tôi</Text>
        <Pressable accessibilityRole="button" testID="open-my-qr-button" accessibilityLabel="Mã QR của tôi" style={{ padding: 11 }} onPress={() => router.push('/coaching/my-qr' as never)}>
          <AppIcon name="qr" size={22} color={theme.primary} />
        </Pressable>
        <Pressable accessibilityRole="button" testID="open-qr-scanner-button" accessibilityLabel="Mời học viên qua QR" style={{ padding: 11 }} onPress={invite}>
          <AppIcon name="plus" size={22} color={theme.primary} />
        </Pressable>
      </View>
      <View style={{flexDirection: 'row', alignItems: 'center', backgroundColor: theme.surface, borderRadius: 18}}>
      <TextInput accessibilityLabel="Tìm học viên"  placeholder="Tìm kiếm học viên" maxLength={120} value={search} onChangeText={setSearch}
        placeholderTextColor={theme.textSecondary} style={{ color: theme.textPrimary, flex: 1, padding: 14 }} />
      {search ? <Pressable accessibilityRole="button" accessibilityLabel="Xóa tìm kiếm" onPress={() => setSearch('')} style={{padding: 12}}><AppIcon name="close" color={theme.primary} /></Pressable> : null}
      </View>
      {term ? <Text style={[styles.label, {color: theme.textSecondary}]}>Tất cả học viên</Text> : null}
      {!term ? <View style={{ flexDirection: 'row' }}>
        {Object.entries({ ACTIVE: 'Đang tập', PENDING: invitations ? 'Lời mời · ' + invitations : 'Lời mời', HISTORY: 'Lịch sử' }).map(([key, name]) =>
          <Pressable key={key} testID={'hub-' + key} accessibilityRole="tab" accessibilityState={{ selected: filter === key }} onPress={() => setFilter(key)}
            style={{ flex: 1, minHeight: 44, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: filter === key ? theme.primary : 'transparent' }}>
            <Text style={[styles.label, { textAlign: 'center', color: filter === key ? theme.primary : theme.textSecondary }]}>{name}</Text>
          </Pressable>)}
      </View> : null}
    </> : <>
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" style={{ padding: 11 }}
        onPress={() => router.canGoBack?.() ? router.back() : router.replace('/profile' as never)}>
        <AppIcon name="back" size={22} color={theme.primary} />
      </Pressable>
      <Text accessibilityRole="header" aria-level={1} style={[styles.title, { flex: 1, color: theme.textPrimary }]}>
        {activeCapability === 'STUDENT' ? 'Huấn luyện viên của tôi' : 'Huấn luyện cá nhân'}
      </Text>
    </View>
    <AppCard title="Kết nối huấn luyện" icon="coaching">
      {activeCapability === 'STUDENT' || user?.capabilities?.canCoach ? (
        <AppButton testID="open-qr-scanner-button" icon="coaching" label={activeCapability === 'TRAINER' ? 'Tìm học viên qua QR' : 'Tìm huấn luyện viên qua QR'}
          onPress={() => router.push({ pathname: '/coaching/qr', params: { targetRole: activeCapability === 'TRAINER' ? 'STUDENT' : 'TRAINER' } } as never)} />
      ) : null}
      <AppButton testID="open-my-qr-button" icon="profile" label="Mã QR của tôi" variant="secondary"
        onPress={() => router.push('/coaching/my-qr' as never)} />
    </AppCard>
    <View style={styles.row}>
      <NavigationAction title="Tin nhắn" icon="chat" tile accessibilityLabel="Tin nhắn" onPress={() => router.push('/chat' as never)} />
      <NavigationAction title="Thông báo" icon="bell" tile accessibilityLabel="Thông báo" onPress={() => router.push('/notifications' as never)} />
    </View>
    {activeCapability === 'TRAINER' && !user?.capabilities?.canCoach
      ? <AppCard state="info" testID="trainer-ineligible" title="Chưa thể mời học viên" message="Quyền huấn luyện hiện chưa có hiệu lực. Bạn vẫn có thể xử lý các quan hệ hiện có." />
      : null}
    </>}
    {waiting || query.isPending ? <ActivityIndicator accessibilityRole="progressbar" testID="relationships-loading" color={theme.primary} /> : null}
    {!waiting && query.isError ? <AppCard state="error" testID="relationships-error" title="Chưa thể tải quan hệ" message={coachingErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {!waiting && !query.isPending && !query.isError && relationships.length === 0 ? <AppCard state="empty" testID="relationships-empty" title={managing ? (term ? 'Không tìm thấy học viên' : filter === 'ACTIVE' ? 'Chưa có học viên' : filter === 'PENDING' ? 'Chưa có lời mời' : 'Chưa có lịch sử huấn luyện') : 'Chưa có quan hệ huấn luyện'} message={managing ? (query.hasNextPage ? 'Tải thêm để xem các kết quả khác.' : undefined) : activeCapability === 'TRAINER' ? 'Các lời mời và quan hệ được phép xem sẽ xuất hiện tại đây.' : 'Bạn có thể tìm huấn luyện viên hoặc chờ lời mời.'} /> : null}
    {!managing ? <Text accessibilityRole="header" aria-level={2} style={[styles.h2, { color: theme.textPrimary }]}>Lời mời và quan hệ</Text> : null}
    {relationships.map((relationship) => managing ? (
      <Pressable key={relationship.id} accessibilityRole="button" testID={`relationship-${relationship.id}`}
        accessibilityLabel={`${relationship.counterparty.displayName}, ${coachingStatusLabels[relationship.status]}`}
        onPress={() => router.push(`/coaching/${relationship.id}` as never)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
        <ChatAvatar name={relationship.counterparty.displayName} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2} style={[styles.label, { color: theme.textPrimary }]}>{relationship.counterparty.displayName}</Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>{relationship.status !== 'PENDING' ? coachingStatusLabels[relationship.status] : relationship.direction === 'INCOMING' ? 'Lời mời đến' : 'Đã gửi lời mời'}</Text>
        </View>
        <AppIcon name="chevron" size={20} color={theme.textSecondary} />
      </Pressable>
    ) : <NavigationAction key={relationship.id} testID={`relationship-${relationship.id}`}
      icon={relationship.status === 'PENDING' ? 'coaching' : relationship.status === 'PAUSED' ? 'pause' : 'profile'}
      title={relationship.counterparty.displayName}
      description={`${coachingStatusLabels[relationship.status]} · ${relationship.status !== 'PENDING' ? 'Xem chi tiết' : relationship.direction === 'INCOMING' ? 'Lời mời đến' : 'Đã gửi'}`}
      accessibilityLabel={`Mở quan hệ với ${relationship.counterparty.displayName}, ${coachingStatusLabels[relationship.status]}`}
      onPress={() => router.push(`/coaching/${relationship.id}` as never)} />)}
    {!waiting && query.hasNextPage ? <AppButton icon="plus" label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm'} loading={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} variant="secondary" /> : null}
  </ScrollView></SafeAreaView>;
}

