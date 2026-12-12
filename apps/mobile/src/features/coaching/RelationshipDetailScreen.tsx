import { getAuthSessionBinding } from '@/services/apiClient';
import { useDiaryScope } from '@/features/daily-diary/useDiaryScope';
import { formatInstantVietnam } from '@/localization/instantDisplay';
import React, { useMemo, useRef, useState } from 'react';
import { ChatAvatar } from '@/features/chat/ConversationUi';
import { AppIcon } from '@/design-system/components/AppIcon';
import { Pressable, KeyboardAvoidingView, Modal, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import { CoachingResumeRequest, RelationshipAction, ResumeAction } from '@/types/coaching';
import { availableCoachingActions } from './coachingPolicy';
import { coachingErrorMessage, coachingStatusLabels, isStaleCoachingError } from './coachingMessages';
import { coachingQueryKeys, useRelationshipDetail, useRelationshipHistory } from './coachingQueries';
import { coachingUiStyles as styles } from './components/CoachingUi';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { type AppIconName } from '@/design-system/components/AppIcon';
import { NavigationAction } from '@/design-system/components/NavigationAction';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { removeStudentWorkoutPlanCache } from '@/features/workout-plan/workoutPlanCache';

type PendingAction = { kind: 'relationship'; action: RelationshipAction } | { kind: 'resume'; action: ResumeAction } | { kind: 'request-resume' };
const labels: Record<RelationshipAction | ResumeAction | 'request-resume', string> = {
  accept: 'Chấp nhận', reject: 'Từ chối', cancel: 'Hủy yêu cầu', pause: 'Tạm dừng', end: 'Kết thúc huấn luyện', 'request-resume': 'Yêu cầu tiếp tục',
};
const actionIcons: Record<RelationshipAction | ResumeAction | 'request-resume', AppIconName> = {
  accept: 'check', reject: 'back', cancel: 'back', pause: 'pause', end: 'logout', 'request-resume': 'play',
};
const actionImpacts: Record<RelationshipAction | 'request-resume', string> = {
  accept: 'Chấp nhận sẽ bắt đầu một kỳ huấn luyện mới với huấn luyện viên. Lịch sử tập luyện được giữ nguyên; quyền dữ liệu vẫn theo từng phạm vi chia sẻ.',
  reject: 'Từ chối sẽ đóng lời mời đang chờ. Lời mời này sẽ không bắt đầu huấn luyện hoặc cấp quyền dữ liệu.',
  cancel: 'Hủy sẽ đóng yêu cầu bạn đã gửi. Đối phương sẽ không thể chấp nhận yêu cầu này.',
  pause: 'Tạm dừng sẽ ngừng quyền huấn luyện của PT và chuyển học viên sang tự tập. Tiếp tục cần sự đồng ý của cả hai bên; lịch sử được giữ nguyên.',
  end: 'Kết thúc sẽ ngừng quyền huấn luyện và quyền truy cập dữ liệu của PT trong quan hệ này. Học viên tiếp tục tự tập; mục tiêu, kế hoạch và lịch sử được giữ nguyên.',
  'request-resume': 'Quan hệ vẫn tạm dừng cho đến khi đối phương chấp nhận. Yêu cầu này chưa khôi phục quyền huấn luyện hoặc chia sẻ dữ liệu.',
};

export function RelationshipDetailScreen({ relationshipId }: { relationshipId: string }) {
  const { user, activeCapability } = useAuth(); const binding = getAuthSessionBinding();
  return <RelationshipDetailContent key={[user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch, relationshipId].join(':')} relationshipId={relationshipId} />;
}
function RelationshipDetailContent({ relationshipId }: { relationshipId: string }) {
  const { user, activeCapability } = useAuth();
  const live = useDiaryScope(user?.id + ':' + activeCapability + ':' + relationshipId);
  const scope = { ...getAuthSessionBinding(), shouldContinue: live };
  const submitting = useRef(false);
  const [hasFrozen, setHasFrozen] = useState(false);
  const frozen = useRef<{ action: PendingAction; version: number; reason: string; resumeId?: string; resumeVersion?: number; key: string; live: () => boolean; scope: typeof scope } | null>(null);
  const query = useRelationshipDetail(relationshipId, true);
  const historyQuery = useRelationshipHistory(relationshipId);
  const queryClient = useQueryClient();
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [reason, setReason] = useState('');
  const commandKey = useRef<string | null>(null);
  const relationship = query.data?.relationship ?? null;
  const actionPolicy = useMemo(() => relationship && user ? availableCoachingActions(relationship, user.id, query.data?.resume ?? null) : null, [relationship, user, query.data?.resume]);
  const mutation = useMutation({
    mutationFn: async (command: NonNullable<typeof frozen.current>) => {
      const { action, version, reason: capturedReason, key: operationKey } = command;
      if (action.kind === 'relationship') return coachingApi.relationshipAction(relationshipId, action.action, version, capturedReason, operationKey, command.scope);
      if (action.kind === 'request-resume') return coachingApi.requestResume(relationshipId, version, capturedReason, operationKey, command.scope);
      return coachingApi.resumeAction(relationshipId, command.resumeId!, action.action, version, command.resumeVersion!, operationKey, command.scope);
    },
    onSuccess: async (result, command) => {
      if (!command.live()) return;
      const action = command.action; frozen.current = null; setHasFrozen(false);
      setPendingAction(null); setReason(''); commandKey.current = null;
      queryClient.setQueryData(coachingQueryKeys.detail(relationshipId), result);
      await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.relationships() });
      if (!command.live()) return;
      const updatedRelationship = result.relationship;
      if (updatedRelationship && updatedRelationship.trainerId === user?.id && updatedRelationship.status !== 'ACTIVE') {
        removeStudentWorkoutPlanCache(queryClient, updatedRelationship.studentId);
      }
      if (action.kind === 'relationship' && action.action === 'end' && result.relationship?.trainerId === user?.id) {
        queryClient.removeQueries({ queryKey: coachingQueryKeys.detail(relationshipId) });
        queryClient.removeQueries({ queryKey: coachingQueryKeys.history(relationshipId) });
        queryClient.removeQueries({ queryKey: coachingQueryKeys.sharing(relationshipId) });
        router.replace('/coaching' as never);
      } else {
        await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.history(relationshipId) });
        await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.sharing(relationshipId) });
      }
    },
    onError: async (error, command) => {
      if (!command.live()) return;
      if (isStaleCoachingError(error)) {
        setPendingAction(null); commandKey.current = null; frozen.current = null; setHasFrozen(false);
        await queryClient.invalidateQueries({ queryKey: coachingQueryKeys.detail(relationshipId) });
      }
    },
    onSettled: (_result, _error, command) => { if (command.live()) submitting.current = false; },
  });
  const openAction = (action: PendingAction) => { if (!live() || submitting.current) return; frozen.current = null; setHasFrozen(false); commandKey.current = createCommandKey(); setPendingAction(action); };
  const closeAction = () => { if (!mutation.isPending) { setPendingAction(null); setReason(''); commandKey.current = null; frozen.current = null; setHasFrozen(false); } };
  const navigation = <View style={{ flexDirection: 'row', alignItems: 'center' }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" style={{ padding: 11 }}
      onPress={() => router.canGoBack?.() ? router.back() : router.replace('/coaching' as never)}>
      <AppIcon name="back" size={22} color={theme.primary} />
    </Pressable>
    <Text accessibilityRole="header" style={[styles.h2, { flex: 1, color: theme.textPrimary }]}>
      {activeCapability === 'TRAINER' ? 'Thông tin học viên' : 'Huấn luyện cá nhân'}
    </Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Trang chủ" style={{ padding: 11 }} onPress={() => router.replace('/(app)/(tabs)')}>
      <AppIcon name="home" size={22} color={theme.primary} />
    </Pressable>
  </View>;
  if (query.isPending) return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><View style={styles.content}>{navigation}<AppCard state="loading" title="Đang tải quan hệ" message="Vui lòng chờ trong giây lát." /></View></SafeAreaView>;
  if (query.isError || !relationship) return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><View style={styles.content}>{navigation}<AppCard state="error" testID="relationship-detail-error" title="Không thể mở quan hệ" message={coachingErrorMessage(query.error)} onRetry={() => query.refetch()} /></View></SafeAreaView>;
  const inPeriod = query.data?.currentPeriod?.mode === 'HUMAN_COACH' && relationship.status === 'ACTIVE';
  const trainer = activeCapability === 'TRAINER' && relationship.trainerId === user?.id && relationship.status === 'ACTIVE';
  const canManage = user?.capabilities?.canCoach && relationship.trainerId === user.id && relationship.status === 'ACTIVE';
  const requiresReason = pendingAction?.kind === 'relationship' && pendingAction.action === 'end';
  const submitDisabled = mutation.isPending || (requiresReason && !reason.trim());
  const history = historyQuery.isError ? [] : historyQuery.data?.pages.flatMap((page) => page.items) ?? [];
  return <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.canvas }]}><ScrollView testID="relationship-detail-screen" style={styles.screen} contentContainerStyle={[styles.content, { width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }]}>
    {navigation}
    <View style={{ alignItems: 'center', gap: 6 }}>
      <ChatAvatar name={relationship.counterparty.displayName} size={76} canCoach={relationship.counterparty.canCoach} />
      <Text style={[styles.title, { color: theme.textPrimary, textAlign: 'center' }]}>{relationship.counterparty.displayName}</Text>
      <Text style={[styles.label, { color: theme.primary }]}>{coachingStatusLabels[relationship.status]}</Text>
      {query.data?.currentPeriod ? <Text testID="current-coaching-period" style={[styles.body, { color: theme.textSecondary }]}>
        Bắt đầu kỳ huấn luyện · {formatInstantVietnam(query.data.currentPeriod.startedAt) ?? 'Chưa rõ thời điểm'}
        {query.data.currentPeriod.endedAt ? ' – ' + (formatInstantVietnam(query.data.currentPeriod.endedAt) ?? 'Chưa rõ thời điểm') : ''}
      </Text> : <Text style={[styles.body, { color: theme.textSecondary }]}>Gửi lời mời · {formatInstantVietnam(relationship.requestedAt)}</Text>}
    </View>
    {query.data?.resume?.status === 'PENDING' ? <AppCard testID="pending-resume-card" title="Yêu cầu tiếp tục đang chờ" icon="pause"><Text style={[styles.body, { color: theme.textSecondary }]}>{query.data.resume.requestedBy === user?.id ? 'Bạn đã gửi yêu cầu.' : 'Đối phương đang chờ quyết định của bạn.'}</Text></AppCard> : null}
    {mutation.isError ? <AppCard state="error" testID="lifecycle-error" title="Chưa thể cập nhật quan hệ" message={coachingErrorMessage(mutation.error)} /> : null}
    {inPeriod ? <View style={{flexDirection: 'row', gap: 8}}>
      <View style={{flex: 1}}><NavigationAction tile testID="open-chat-button" title="Nhắn tin" accessibilityLabel="Nhắn tin trong kỳ huấn luyện" icon="chat"
          onPress={() => router.push(`/chat/new?studentId=${relationship.studentId}&origin=student&periodId=${query.data?.currentPeriod?.id}` as never)} /></View>
      {canManage ? <View style={{flex: 1}}><NavigationAction tile title="Đặt lịch hẹn" accessibilityLabel="Đặt lịch hẹn" icon="calendar"
          onPress={() => router.push(`/appointments/new?studentId=${relationship.studentId}` as never)} /></View> : null}
    </View> : null}
    {inPeriod || trainer || canManage ? <>
      <Text accessibilityRole="header" style={[styles.h2, {color: theme.textPrimary}]}>Hoạt động</Text>
      <View style={{borderRadius: 18, overflow: "hidden", backgroundColor: theme.surface}}>
        {inPeriod ? <NavigationAction grouped testID="open-appointments-button" title="Lịch hẹn" accessibilityLabel="Lịch hẹn huấn luyện" icon="calendar"
          onPress={() => router.push(`/appointments?studentId=${relationship.studentId}` as never)} /> : null}
        {inPeriod && activeCapability === 'STUDENT' && relationship.studentId === user?.id ?
          <NavigationAction grouped testID="open-own-nutrition-strategy" title="Mục tiêu dinh dưỡng"
            accessibilityLabel="Mục tiêu dinh dưỡng và đề xuất" icon="nutrition"
            onPress={() => router.push('/nutrition/strategy' as never)} /> : null}
        {canManage ? <NavigationAction grouped title="Lịch tập" accessibilityLabel="Lịch tập học viên" icon="calendar"
        onPress={() => router.push(`/coaching/${relationship.id}/workout-schedule` as never)} /> : null}
        {canManage ? <NavigationAction grouped testID="open-workout-history" title="Lịch sử tập luyện" accessibilityLabel="Lịch sử tập luyện" icon="history"
        onPress={() => router.push(`/coaching/${relationship.id}/workout-history` as never)} /> : null}
        {trainer ? <NavigationAction grouped testID="open-student-nutrition-button" title="Nhật ký dinh dưỡng" accessibilityLabel="Xem nhật ký dinh dưỡng học viên" icon="nutrition"
        onPress={() => router.push(`/coaching/${relationship.id}/nutrition` as never)} /> : null}
        {trainer ? <NavigationAction grouped
        testID="open-student-progress-button"
        title="Tiến độ và số đo" accessibilityLabel="Tiến độ và số đo học viên" icon="measurement"

        onPress={() => router.push(`/coaching/${relationship.id}/progress` as never)}
      /> : null}
      </View>
    </> : null}
    {trainer ? <>
      <Text accessibilityRole="header" style={[styles.h2, {color: theme.textPrimary}]}>Kế hoạch huấn luyện</Text>
      <View style={{borderRadius: 18, overflow: "hidden", backgroundColor: theme.surface}}>
        <NavigationAction grouped testID="open-program-button" title="Chương trình tập luyện" accessibilityLabel="Mở chương trình tập luyện" icon="workout" onPress={() => router.push(`/coaching/${relationship.id}/program` as never)} />
        <NavigationAction grouped testID="open-student-goal-button" title="Mục tiêu tập luyện" accessibilityLabel="Mục tiêu thể chất học viên" icon="goal"
        onPress={() => router.push(`/coaching/${relationship.id}/goal` as never)} />
        <NavigationAction grouped testID="open-student-nutrition-strategy-button" title="Mục tiêu dinh dưỡng" accessibilityLabel="Mục tiêu dinh dưỡng học viên" icon="nutrition"
        onPress={() => router.push(`/coaching/${relationship.id}/nutrition-strategy` as never)} />
        {canManage ? <NavigationAction grouped title="Đề xuất lịch tập" accessibilityLabel="Đề xuất lịch tập" icon="workout"
        onPress={() => router.push(`/coaching/${relationship.id}/schedule-proposals` as never)} /> : null}
        {canManage ? <NavigationAction grouped title="Thay đổi lịch tập" accessibilityLabel="Thay đổi lịch tập" icon="calendar"
        onPress={() => router.push(`/coaching/${relationship.id}/change-proposals` as never)} /> : null}
        <NavigationAction grouped testID="open-recurring-proposals" title="Đề xuất lịch tập lặp" accessibilityLabel="Đề xuất lịch tập lặp" icon="calendar" onPress={() => router.push(`/coaching/${relationship.id}/planned-workout-series` as never)} />
      </View>
    </> : null}
    {trainer ? <>
      <Text accessibilityRole="header" style={[styles.h2, {color: theme.textPrimary}]}>Phân tích và hỗ trợ</Text>
      <View style={{borderRadius: 18, overflow: "hidden", backgroundColor: theme.surface}}>
        {inPeriod ? <NavigationAction grouped testID="open-trainer-attention-button" title="Đánh giá và tín hiệu chú ý" accessibilityLabel="Đánh giá và tín hiệu chú ý" icon="attention"
          onPress={() => router.push(`/coaching/${relationship.id}/attention` as never)} /> : null}
        <NavigationAction grouped
        testID="open-student-progress-summary-button"
        title="Tóm tắt tiến độ AI" accessibilityLabel="Tóm tắt tiến độ học viên (AI)" icon="summary"

        onPress={() => router.push(`/coaching/${relationship.id}/progress-summary` as never)}
      />
        <NavigationAction grouped
        testID="open-student-ai-knowledge-button"
        title="Kiến thức cá nhân hóa AI" accessibilityLabel="Tra cứu kiến thức cá nhân hóa (AI)" icon="knowledge"

        onPress={() => router.push(`/coaching/${relationship.id}/ai-knowledge` as never)}
      />
      </View>
    </> : null}
    <Text accessibilityRole="header" style={[styles.h2, {color: theme.textPrimary}]}>Quản lý</Text>
    <View style={{borderRadius: 18, overflow: 'hidden'}}>
      <NavigationAction grouped testID="open-sharing-button" title="Quyền chia sẻ dữ liệu" accessibilityLabel="Xem quyền chia sẻ dữ liệu" icon="shield" onPress={() => router.push(`/coaching/${relationship.id}/sharing` as never)} />
      <NavigationAction grouped testID="toggle-history" icon="history" title="Lịch sử quan hệ" accessibilityLabel="Lịch sử quan hệ" onPress={() => setExpanded(v => !v)} />
    </View>
    <View style={{gap: 12}}>
      {actionPolicy?.canRequestResume ? <AppButton icon="play" label={labels['request-resume']} disabled={mutation.isPending} onPress={() => openAction({ kind: 'request-resume' })} /> : null}
      {actionPolicy?.resume.map((action) => <AppButton key={`resume-${action}`} icon={actionIcons[action]} label={`${labels[action]} tiếp tục`} variant={action === 'accept' ? 'primary' : 'secondary'} tone={action === 'reject' ? 'danger' : 'brand'} disabled={mutation.isPending} onPress={() => openAction({ kind: 'resume', action })} />)}
      {actionPolicy?.relationship.map((action) => <AppButton key={action} icon={actionIcons[action]} label={labels[action]} variant={action === 'accept' ? 'primary' : 'secondary'} tone={action === 'end' || action === 'reject' ? 'danger' : 'brand'} disabled={mutation.isPending} onPress={() => openAction({ kind: 'relationship', action })} />)}
    </View>
    {expanded ? <AppCard testID="relationship-history" title="Lịch sử quan hệ" icon="history">
      {historyQuery.isPending ? <AppCard state="loading" title="Đang tải lịch sử" message="Vui lòng chờ trong giây lát." /> : null}
      {historyQuery.isError ? <AppCard state="error" title="Chưa thể tải lịch sử" message={coachingErrorMessage(historyQuery.error)} onRetry={() => historyQuery.refetch()} /> : null}
      {!historyQuery.isPending && !historyQuery.isError && history.length === 0 ? <Text style={[styles.body, { color: theme.textSecondary }]}>Chưa có sự kiện lịch sử.</Text> : null}
      {history.map((event) => <View key={event.id}>
        <Text style={[styles.label, { color: theme.textPrimary }]}>{coachingStatusLabels[event.toStatus]}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>{event.changedBy === user?.id ? 'Bạn' : event.changedBy ? 'Đối phương' : 'Hệ thống'} · {(formatInstantVietnam(event.changedAt) ?? 'Chưa rõ thời điểm')}</Text>
        {event.reason ? <Text style={[styles.body, { color: theme.textSecondary }]}>Lý do: {event.reason}</Text> : null}
      </View>)}
      {historyQuery.hasNextPage ? <AppButton label={historyQuery.isFetchingNextPage ? 'Đang tải thêm lịch sử' : 'Tải thêm lịch sử'} loading={historyQuery.isFetchingNextPage} disabled={historyQuery.isFetchingNextPage} variant="secondary" onPress={() => historyQuery.fetchNextPage()} /> : null}
    </AppCard> : null}
    <Modal visible={Boolean(pendingAction)} transparent animationType="fade" accessibilityViewIsModal onRequestClose={closeAction}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#00000066' }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: spacing.lg }}>
        <AppCard testID="lifecycle-confirmation" title="Xác nhận thao tác" icon={pendingAction?.kind === 'request-resume' ? 'play' : pendingAction ? actionIcons[pendingAction.action] : 'info'} style={{ width: '100%', maxWidth: layout.mobileContentMaxWidth, alignSelf: 'center' }}>
          <Text style={[styles.label, { color: theme.textPrimary }]}>{relationship.counterparty.displayName}</Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>{pendingAction ? `${labels[pendingAction.kind === 'request-resume' ? 'request-resume' : pendingAction.action]} sẽ được hệ thống kiểm tra lại theo trạng thái mới nhất.` : ''}</Text>
          {pendingAction ? <Text style={[styles.body, { color: theme.textPrimary }]}>{pendingAction.kind === 'resume'
            ? pendingAction.action === 'accept' ? actionImpacts.accept : 'Quan hệ vẫn tạm dừng. Thao tác này chỉ đóng yêu cầu tiếp tục đang chờ và không khôi phục quyền huấn luyện.'
            : actionImpacts[pendingAction.kind === 'request-resume' ? 'request-resume' : pendingAction.action]}</Text> : null}
          {mutation.isError ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.dangerText }]}>{coachingErrorMessage(mutation.error)}</Text> : null}
          {requiresReason ? <><Text style={[styles.label, { color: theme.textPrimary }]}>Lý do kết thúc</Text><TextInput testID="end-reason-input" accessibilityLabel="Lý do kết thúc huấn luyện" value={reason} editable={!hasFrozen} onChangeText={setReason} maxLength={500} multiline textAlignVertical="top" style={[styles.input, { minHeight: layout.buttonHeight * 2, paddingVertical: spacing.md }, { color: theme.textPrimary, borderColor: theme.border }]} /></> : null}
          <View style={styles.row}><AppButton icon="back" label="Quay lại" variant="secondary" disabled={mutation.isPending} onPress={closeAction} /><AppButton icon={pendingAction?.kind === 'request-resume' ? 'play' : pendingAction ? actionIcons[pendingAction.action] : 'check'} testID="confirm-lifecycle-action" label={mutation.isPending ? 'Đang xử lý' : 'Xác nhận'} loading={mutation.isPending} disabled={submitDisabled} variant={pendingAction && pendingAction.kind !== 'request-resume' && (pendingAction.action === 'end' || pendingAction.action === 'reject') ? 'danger' : 'primary'} onPress={() => {
            if (!live() || submitting.current || !pendingAction || !relationship) return;
            const resume = query.data?.resume as CoachingResumeRequest | null;
            const command = frozen.current ?? { action: pendingAction, version: relationship.version, reason, resumeId: resume?.id, resumeVersion: resume?.version, key: commandKey.current ?? createCommandKey(), live, scope };
            frozen.current = command; setHasFrozen(true); submitting.current = true; mutation.mutate(command);
          }} /></View>
        </AppCard>
      </ScrollView>
      </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  </ScrollView></SafeAreaView>;
}
