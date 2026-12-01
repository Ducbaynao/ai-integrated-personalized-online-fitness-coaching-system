import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from './useDiaryScope';
import { getAuthSessionBinding } from '@/services/apiClient';
import { coachingApi } from '@/services/coachingApi';
import { CoachingOutcome } from '@/types/coaching';
import { coachingQueryKeys } from '@/features/coaching/coachingQueries';
import { coachingErrorMessage } from '@/features/coaching/coachingMessages';
import { CoachingQrScannerScreen } from '@/features/coaching/CoachingQrScannerScreen';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';
import { nutritionApi, NutritionStrategyProposal } from '@/features/nutrition/nutritionApi';
import { personalInitials } from '@/features/student/personalProfileData';
import { shouldRetryQuery } from '@/services/queryClient';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { STUDENT_BOTTOM_NAV_CLEARANCE, StudentBottomNav } from '@/design-system/components/StudentBottomNav';
import { coachConnectionState, coachProposalDates } from './coachWave5Data';
import { CoachProposalKind, CoachProposalModal } from './coach/CoachProposalModal';
import { CoachProfileModal } from './coach/CoachProfileModal';
import { createChatDraftStore } from '@/features/chat/ChatScreens';
import { CoachChatModal } from './coach/CoachChatModal';
import { CoachSuccess, coachPalette as palette, coachStyles as styles } from './coach/CoachUi';
import { useStudentTabShell } from './StudentTabShellContext';

export function StudentCoachTabScreen() {
  const { user, activeCapability } = useAuth(); const router = useRouter(); const client = useQueryClient();
  const tabShell = useStudentTabShell();
  const actor = user?.id ?? ''; const binding = getAuthSessionBinding();
  const allowed = activeCapability === 'STUDENT' && !!user?.capabilities?.hasStudentProfile;
  const isLive = useDiaryScope(actor + ':coach-tab', allowed);
  const contextKey = [...coachingQueryKeys.all, 'current', actor, binding.authEpoch, binding.capabilityEpoch];
  const current = useQuery({ queryKey: contextKey, queryFn: () => coachingApi.getCurrentContext({ ...binding, shouldContinue: isLive }), enabled: allowed && !!actor, retry: shouldRetryQuery });
  const state = coachConnectionState(current.data, actor); const rel = current.data?.relationship;
  const period = current.data?.currentPeriod;
  const connected = !!rel && ['ACTIVE','PAUSED','PERIOD_REQUIRED'].includes(state);
  const pending = useQuery({ queryKey: ['coach-wave5', actor, binding.authEpoch, binding.capabilityEpoch, 'pending'], enabled: allowed && !connected && !current.isError, queryFn: async () => {
    const scope = { ...binding, shouldContinue: isLive };
    const [incoming, outgoing] = await Promise.all([coachingApi.getPending('INCOMING', 0, 20, scope), coachingApi.getPending('OUTGOING', 0, 20, scope)]);
    return { items: [...incoming.items, ...outgoing.items], more: incoming.items.length === incoming.size || outgoing.items.length === outgoing.size };
  }, retry: shouldRetryQuery });
  const proposals = useInfiniteQuery({ queryKey: ['coach-wave5', actor, rel?.id, period?.id, 'workout-proposals'], enabled: allowed && state === 'ACTIVE', initialPageParam: 0, queryFn: ({ pageParam }) => workoutScheduleProposalApi.listMine(pageParam), getNextPageParam: page => page.page + 1 < page.totalPages ? page.page + 1 : undefined, retry: shouldRetryQuery });
  const nutrition = useQuery({ queryKey: ['coach-wave5', actor, rel?.id, period?.id, 'nutrition-proposals'], enabled: allowed && state === 'ACTIVE', queryFn: () => nutritionApi.strategyProposals(), retry: shouldRetryQuery });
  const [profileOpen, setProfileOpen] = useState(false); const [chatOpen, setChatOpen] = useState(false);
  const [selected, setSelected] = useState<{ kind: CoachProposalKind; id: string } | null>(null);
  const [success, setSuccess] = useState<{ title: string; message: string } | null>(null);
  const [notice, setNotice] = useState('');
  const chatDraft = useMemo(() => createChatDraftStore([actor, rel?.id, period?.id].join(':')), [actor, rel?.id, period?.id]);
  const refresh = useCallback(async () => { await client.invalidateQueries({ queryKey: coachingQueryKeys.all }); await client.invalidateQueries({ queryKey: ['coach-wave5', actor] }); }, [actor, client]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const applied = (kind: CoachProposalKind, _saved: WorkoutScheduleProposal | NutritionStrategyProposal, accepted: boolean) => {
    if (!isLive()) return;
    setSelected(null);
    if (accepted) setSuccess(kind === 'WORKOUT' ? { title: 'Đã chấp nhận lịch', message: 'Lịch trang chủ đã được cập nhật. Chưa ghi nhận buổi đã tập.' } : { title: 'Đã chấp nhận mục tiêu dinh dưỡng', message: 'Mục tiêu đã cập nhật. Chưa ghi nhận bữa ăn.' });
    else setNotice('Đã từ chối đề xuất. Lịch sử quyết định vẫn được giữ.');
    // Invalidate the actor's dependent reads, including the approved Home diary.
    void client.invalidateQueries({ predicate: query => query.queryKey.includes(actor) });
  };
  const ended = (outcome: CoachingOutcome) => {
    if (!isLive()) return;
    setProfileOpen(false); setChatOpen(false); setSelected(null);
    setNotice('Đã kết thúc quan hệ huấn luyện. Lịch và nhật ký vẫn được giữ.');
    client.setQueryData(contextKey, outcome);
    client.removeQueries({ queryKey: ['chat', actor] });
    void refresh();
  };
  if (!allowed) return null;
  if (current.isPending || current.isError || state === 'UNAVAILABLE') return <SafeAreaView style={styles.root}><View style={styles.content}><Text style={styles.title}>Huấn luyện viên</Text>{current.isPending ? <ActivityIndicator color={palette.primary} /> : <><Text accessibilityRole="alert" style={styles.error}>{current.isError ? coachingErrorMessage(current.error) : 'Không có quyền xem trạng thái này.'}</Text><AppButton isDark={false} label="Thử lại trạng thái" onPress={() => { void current.refetch(); }} /></>}</View>{!tabShell?.hostedInTabs ? <StudentBottomNav activeTab="messages" variant="light" /> : null}</SafeAreaView>;
  if (!connected) return <View style={{ flex: 1, backgroundColor: palette.canvas }}>
    <CoachingQrScannerScreen embedded extraContent={<View style={{ gap: 12 }}>
      {notice ? <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
      {pending.isPending ? <ActivityIndicator color={palette.primary} /> : pending.isError ? <><Text style={styles.error}>Chưa tải được lời mời; trạng thái này không có nghĩa là không có lời mời.</Text><AppButton isDark={false} label="Tải lại lời mời" onPress={() => { void pending.refetch(); }} /></> : pending.data?.items.length ? <View testID="coach-pending-state" style={{ gap: 10 }}><Text style={styles.body}>Đang kết nối · {pending.data.items.length} lời mời đã tải{pending.data.more ? ', còn thêm' : ''}</Text>{pending.data.items.map(item => <AppButton isDark={false} key={item.id} label={item.counterparty.displayName + (item.requestedBy === actor ? ' · Đang chờ phản hồi' : ' · Đang chờ bạn quyết định')} variant="secondary" onPress={() => router.push(`/coaching/${item.id}` as never)} />)}</View> : <Text style={styles.body}>Chưa kết nối huấn luyện viên. Quét mã không tự gửi lời mời.</Text>}
      <AppButton isDark={false} testID="coach-tab-open-coaching-hub" label="Lời mời, quan hệ và lịch sử" variant="secondary" onPress={() => router.push('/coaching' as never)} />
    </View>} />
    {!tabShell?.hostedInTabs ? <StudentBottomNav activeTab="messages" variant="light" /> : null}
  </View>;
  const rows = [...new Map((proposals.data?.pages.flatMap(page => page.items) ?? []).map(item => [item.proposalId, item])).values()].filter(item => item.trainerId === rel!.trainerId && item.coachingPeriodId === period?.id && ['PENDING','ACCEPTED'].includes(item.status));
  const nutritionRows = (nutrition.data ?? []).filter(item => item.trainerId === rel!.trainerId && ['PENDING','ACCEPTED'].includes(item.status));
  return <SafeAreaView edges={['top']} style={styles.root}>
    <ScrollView testID="student-coach-tab-screen" contentContainerStyle={[styles.content, { paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE + 76 }]} refreshControl={<RefreshControl refreshing={current.isRefetching} onRefresh={() => { void refresh(); }} tintColor={palette.primary} />}>
      <Text style={styles.eyebrow}>ĐỒNG HÀNH CÙNG BẠN</Text><Text accessibilityRole="header" style={styles.title}>Huấn luyện viên</Text>
      <Pressable testID="coach-tab-connected-card" accessibilityRole="button" accessibilityLabel={'Xem hồ sơ huấn luyện viên ' + rel!.counterparty.displayName} onPress={() => setProfileOpen(true)} style={[styles.card, styles.row, { backgroundColor: palette.brandSoft }]}><View style={styles.avatar}><Text style={styles.initials}>{personalInitials(rel!.counterparty.displayName)}</Text></View><View style={{ flex: 1, gap: 6 }}><Text style={[styles.eyebrow, { color: palette.primary }]}>HUẤN LUYỆN VIÊN CỦA BẠN</Text><Text style={styles.h2}>{rel!.counterparty.displayName}</Text><Text style={styles.body}>{state === 'PAUSED' ? 'Quan hệ đang tạm dừng' : state === 'PERIOD_REQUIRED' ? 'Chưa có kỳ huấn luyện hiệu lực phù hợp' : 'Đồng hành về tập luyện và dinh dưỡng'}</Text></View><AppIcon name="chevron" color={palette.textSecondary} size={18} /></Pressable>
      {notice ? <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
      {state !== 'ACTIVE' ? <View style={styles.card}><Text style={styles.body}>{state === 'PAUSED' ? 'Tiếp tục huấn luyện cần sự đồng ý của cả hai bên. Lịch sử của bạn vẫn được giữ.' : 'Quan hệ chưa có kỳ huấn luyện phù hợp. Mở chi tiết quan hệ để kiểm tra bước tiếp theo.'}</Text><AppButton isDark={false} label="Kiểm tra quan hệ và kỳ huấn luyện" onPress={() => router.push(`/coaching/${rel!.id}` as never)} /><AppButton isDark={false} label="Xem lịch sử tin nhắn" variant="secondary" onPress={() => router.push('/chat' as never)} /></View> : <>
      <Text accessibilityRole="header" style={styles.h2}>Đề xuất từ huấn luyện viên</Text><Text style={styles.body}>Xem lịch tập theo ngày và mục tiêu dinh dưỡng có nguồn riêng.</Text>
      {proposals.isPending ? <ActivityIndicator color={palette.primary} /> : proposals.isError ? <><Text style={styles.error}>Chưa tải được đề xuất lịch tập.</Text><AppButton isDark={false} label="Thử lại đề xuất lịch" onPress={() => { void proposals.refetch(); }} /></> : rows.length === 0 ? <Text style={styles.body}>Không còn đề xuất lịch tập trong kỳ này. Bạn vẫn có thể xem lịch sử.</Text> : rows.map(item => { const dates = coachProposalDates(item); return <Pressable key={item.proposalId} testID={'coach-proposal-row-' + item.proposalId} accessibilityRole="button" accessibilityLabel={'Xem đề xuất ' + (item.sourcePlanName || 'lịch tập')} onPress={() => setSelected({ kind: 'WORKOUT', id: item.proposalId })} style={[styles.card, styles.row]}><View style={styles.iconButton}><AppIcon name="calendar" color={palette.primary} /></View><View style={{ flex: 1, gap: 5 }}><Text style={styles.label}>{item.sourcePlanName || 'Lịch tập được đề xuất'}</Text><Text style={styles.body}>{dates.length ? dates[0] + ' – ' + dates[dates.length - 1] : item.weekAnchorDate}</Text><Text style={styles.badge}>{item.status === 'ACCEPTED' ? 'Đã chấp nhận · ' : ''}{dates.length} ngày · {item.items.length} buổi</Text></View><AppIcon name="chevron" color={palette.textSecondary} size={18} /></Pressable>; })}
      {proposals.isFetchNextPageError ? <AppButton isDark={false} label="Thử tải lại trang đề xuất tiếp theo" onPress={() => { void proposals.fetchNextPage(); }} /> : proposals.hasNextPage ? <AppButton isDark={false} label="Tải thêm đề xuất lịch" variant="secondary" loading={proposals.isFetchingNextPage} onPress={() => { void proposals.fetchNextPage(); }} /> : null}
      <Text accessibilityRole="header" style={styles.h2}>Mục tiêu dinh dưỡng được đề xuất</Text>
      {nutrition.isPending ? <ActivityIndicator color={palette.primary} /> : nutrition.isError ? <><Text style={styles.error}>Chưa tải được đề xuất dinh dưỡng.</Text><AppButton isDark={false} label="Thử lại đề xuất dinh dưỡng" onPress={() => { void nutrition.refetch(); }} /></> : nutritionRows.length === 0 ? <Text style={styles.body}>Chưa có đề xuất mục tiêu dinh dưỡng từ HLV hiện tại. Chưa có thực đơn món ăn theo ngày.</Text> : nutritionRows.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={'Xem đề xuất dinh dưỡng ' + item.title} onPress={() => setSelected({ kind: 'NUTRITION', id: item.id })} style={[styles.card, styles.row]}><AppIcon name="nutrition" color={palette.primary} /><View style={{ flex: 1, gap: 6 }}><Text style={styles.label}>{item.title}</Text><Text style={styles.body}>Hiệu lực từ {item.effectiveFrom}</Text><Text style={styles.badge}>{item.status === 'ACCEPTED' ? 'Đã chấp nhận' : 'Chờ bạn quyết định'}</Text></View><AppIcon name="chevron" color={palette.textSecondary} size={18} /></Pressable>)}
      </>}
      <View style={styles.card}>
        <AppButton isDark={false} testID="coach-tab-relationship-detail" label="Quan hệ, lời mời và quyền chia sẻ" variant="secondary" onPress={() => router.push(`/coaching/${rel!.id}` as never)} />
        <AppButton isDark={false} testID="coach-tab-schedule-proposals" label="Lịch sử đề xuất lịch tập" variant="secondary" onPress={() => router.push('/workout-schedule-proposals' as never)} />
        <AppButton isDark={false} testID="coach-tab-change-proposals" label="Đề xuất đổi hoặc hủy buổi tập" variant="secondary" onPress={() => router.push('/workout-change-proposals' as never)} />
        <AppButton isDark={false} testID="coach-tab-appointments" label="Lịch hẹn với huấn luyện viên" variant="secondary" onPress={() => router.push('/appointments' as never)} />
        <AppButton isDark={false} label="Mục tiêu dinh dưỡng và lịch sử" variant="secondary" onPress={() => router.push('/nutrition/strategy' as never)} />
        <AppButton isDark={false} label="Mã QR của tôi" variant="secondary" onPress={() => router.push('/coaching/my-qr' as never)} />
      </View>
    </ScrollView>
    {state === 'ACTIVE' ? <Pressable testID="coach-tab-direct-chat" accessibilityRole="button" accessibilityLabel={'Chat với HLV ' + rel!.counterparty.displayName} onPress={() => setChatOpen(true)} style={{ position: 'absolute', right: 20, bottom: STUDENT_BOTTOM_NAV_CLEARANCE + 10, width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primary }}><AppIcon name="chat" color={palette.textOnPrimary} size={28} /></Pressable> : null}
    {!tabShell?.hostedInTabs ? <StudentBottomNav activeTab="messages" variant="light" /> : null}
    {profileOpen ? <CoachProfileModal relationship={rel!} onClose={() => setProfileOpen(false)} onEnded={ended} /> : null}
    {selected && state === 'ACTIVE' && period ? <CoachProposalModal key={selected.kind + selected.id} {...selected} relationshipId={rel!.id} periodId={period.id} trainerId={rel!.trainerId} onClose={() => setSelected(null)} onApplied={applied} /> : null}
    {chatOpen && state === 'ACTIVE' && period ? <CoachChatModal relationship={rel!} periodId={period.id} draftStore={chatDraft} onClose={() => setChatOpen(false)} /> : null}
    {success ? <CoachSuccess {...success} onClose={() => setSuccess(null)} /> : null}
  </SafeAreaView>;
}
