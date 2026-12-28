import { ScrollView, Text, TextInput } from '@/design-system/surfaces';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import React, { useRef, useState } from 'react';
import { RefreshControl } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import { coachingQueryKeys, useTrainerDirectory } from './coachingQueries';
import { coachingErrorMessage } from './coachingMessages';
import { CoachingButton, CoachingCard, CoachingState, coachingUiStyles as styles } from './components/CoachingUi';
import { getSemanticColors } from '@/design-system/tokens/colors';

export function TrainerDirectoryScreen() {
  const { user, activeCapability } = useAuth(); const binding = getAuthSessionBinding();
  return <TrainerDirectoryScreenContent key={[user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch].join(':')} />;
}
function TrainerDirectoryScreenContent() {
  const { user, activeCapability } = useAuth(); const binding = getAuthSessionBinding();
  const live = useDiaryScope(user?.id + ':' + activeCapability + ':directory');
  const scope = { ...binding, shouldContinue: live }; const locked = useRef(false);
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search);
  const query = useTrainerDirectory(debounced);
  const queryClient = useQueryClient();
  const router = useRouter();
  const commandKeys = useRef<Record<string, string>>({});
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const requestMutation = useMutation({ mutationFn: ({ trainerId, commandKey, scope: captured }: { trainerId: string; commandKey: string; scope: typeof scope }) => coachingApi.requestTrainer(trainerId, commandKey, captured), onSuccess: async (result, variables) => {
    if (!variables.scope.shouldContinue()) return;
    delete commandKeys.current[variables.trainerId];
    await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.relationships() });
    if (variables.scope.shouldContinue() && result.relationship) router.replace(`/coaching/${result.relationship.id}` as never);
  }, onSettled: (_result, _error, intent) => { if (intent.scope.shouldContinue()) locked.current = false; }});
  return <ScrollView testID="trainer-directory-screen" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={styles.content}
    refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => { void query.refetch(); }} />}>
    <Text style={[styles.title, { color: theme.textPrimary }]}>Tìm huấn luyện viên</Text>
    <Text style={[styles.label, { color: theme.textPrimary }]}>Tên hiển thị</Text>
    <Text style={[styles.body, { color: theme.textSecondary }]}>Chỉ liệt kê huấn luyện viên đã được Admin xác minh và đang mở nhận học viên.</Text>
    <TextInput testID="trainer-search-input" accessibilityLabel="Tìm theo tên huấn luyện viên" value={search} onChangeText={setSearch}
      placeholder="Nhập tên huấn luyện viên" placeholderTextColor={theme.textSecondary} style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]} />
    {query.isPending ? <CoachingState busy title="Đang tìm huấn luyện viên" message="Danh sách được lọc bởi hệ thống." /> : null}
    {query.isError ? <CoachingState title="Chưa thể tải danh sách" message={coachingErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {!query.isPending && !query.isError && items.length === 0 ? <CoachingState testID="trainer-no-results" title={debounced ? 'Không có kết quả' : 'Chưa có huấn luyện viên khả dụng'} message={debounced ? 'Không tìm thấy HLV đã xác minh và đang nhận học viên khớp với tên này.' : 'Hiện chưa có huấn luyện viên nào đã xác minh và đang bật nhận học viên.'} /> : null}
    {requestMutation.isError ? <CoachingState testID="request-trainer-error" title="Chưa thể gửi yêu cầu" message={coachingErrorMessage(requestMutation.error)} /> : null}
    {items.map((trainer) => <CoachingCard key={trainer.trainerId} testID={`trainer-${trainer.trainerId}`}>
      <Text style={[styles.h2, { color: theme.textPrimary }]}>{trainer.displayName}</Text>
      <CoachingButton label={`Gửi yêu cầu đến ${trainer.displayName}`} busy={requestMutation.isPending} disabled={requestMutation.isPending} onPress={() => {
        if (!live() || locked.current) return; locked.current = true;
        const commandKey = commandKeys.current[trainer.trainerId] ?? createCommandKey();
        commandKeys.current[trainer.trainerId] = commandKey;
        requestMutation.mutate({ trainerId: trainer.trainerId, commandKey, scope });
      }} />
    </CoachingCard>)}
    {query.hasNextPage ? <CoachingButton label={query.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm'} busy={query.isFetchingNextPage} disabled={query.isFetchingNextPage} onPress={() => query.fetchNextPage()} secondary /> : null}
  </ScrollView>;
}

