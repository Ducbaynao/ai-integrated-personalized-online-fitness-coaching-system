import { useAppearance } from '@/design-system/appearance';
import { SafeAreaView, ActivityIndicator, Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import React, { useCallback, useMemo, useState } from 'react';
import { RefreshControl } from 'react-native';

import { useFocusEffect, useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from './useDiaryScope';
import { getAuthSessionBinding } from '@/services/apiClient';
import { coachingApi } from '@/services/coachingApi';
import { CoachingOutcome } from '@/types/coaching';
import { coachingQueryKeys } from '@/features/coaching/coachingQueries';
import { coachingErrorMessage } from '@/features/coaching/coachingMessages';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';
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
import { useTabCommands } from './StudentTabShellContext';

export function StudentCoachTabScreen() {
  const { dark: appearanceDark } = useAppearance();
  const { user, activeCapability } = useAuth(); const router = useRouter(); const client = useQueryClient();
  const tabShell = useTabCommands();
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
  const [profileOpen, setProfileOpen] = useState(false); const [chatOpen, setChatOpen] = useState(false);
  const [selected, setSelected] = useState<{ kind: CoachProposalKind; id: string } | null>(null);
  const [success, setSuccess] = useState<{ title: string; message: string } | null>(null);
  const [notice, setNotice] = useState('');
  const chatDraft = useMemo(() => createChatDraftStore([actor, rel?.id, period?.id].join(':')), [actor, rel?.id, period?.id]);
  const refresh = useCallback(async () => { await client.invalidateQueries({ queryKey: coachingQueryKeys.all }); await client.invalidateQueries({ queryKey: ['coach-wave5', actor] }); }, [actor, client]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const applied = (_kind: CoachProposalKind, _saved: WorkoutScheduleProposal, accepted: boolean) => {
    if (!isLive()) return;
    setSelected(null);
    if (accepted && _saved.libraryProgram) setSuccess({title:'Đã lưu vào Kho giáo án', message:'Mở kho để chọn ngày bắt đầu.'});
    else if (accepted) setSuccess({ title: 'Đã chấp nhận lịch', message: 'Lịch trang chủ đã được cập nhật. Chưa ghi nhận buổi đã tập.' });
    else setNotice('Đã từ chối đề xuất. Lịch sử quyết định vẫn được giữ.');
    // Invalidate the actor's dependent reads, including the approved Home diary.
    void client.invalidateQueries({ predicate: query => query.queryKey.includes(actor) });
  };
  const ended = (outcome: CoachingOutcome) => {
    if (!isLive()) return;
    setProfileOpen(false); setChatOpen(false); setSelected(null);
    setNotice('Đã kết thúc quan hệ huấn luyện. Lịch và dữ liệu trước đây vẫn được giữ.');
    client.setQueryData(contextKey, outcome);
    client.removeQueries({ queryKey: ['chat', actor] });
    void refresh();
  };
  if (!allowed) return null;
  if (current.isPending || current.isError || state === 'UNAVAILABLE') return <SafeAreaView style={styles.root}><View style={styles.content}><Text style={styles.title}>Huấn luyện viên</Text>{current.isPending ? <ActivityIndicator color={palette.primary} /> : <><Text accessibilityRole="alert" style={styles.error}>{current.isError ? coachingErrorMessage(current.error) : 'Không có quyền xem trạng thái này.'}</Text><AppButton isDark={appearanceDark} label="Thử lại trạng thái" onPress={() => { void current.refetch(); }} /></>}</View>{!tabShell?.hostedInTabs ? <StudentBottomNav activeTab="messages" variant="light" /> : null}</SafeAreaView>;
  if (!connected) return <View style={{ flex: 1, backgroundColor: palette.canvas }}>
    <View style={{ gap: 12, padding: 20 }}><Text style={styles.body}>Mở Tin nhắn và chọn QR để kết nối.</Text>
      {notice ? <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
      {pending.isPending ? <ActivityIndicator color={palette.primary} /> : pending.isError ? <><Text style={styles.error}>Chưa tải được lời mời; trạng thái này không có nghĩa là không có lời mời.</Text><AppButton isDark={appearanceDark} label="Tải lại lời mời" onPress={() => { void pending.refetch(); }} /></> : pending.data?.items.length ? <View testID="coach-pending-state" style={{ gap: 10 }}><Text style={styles.body}>Đang kết nối · {pending.data.items.length} lời mời đã tải{pending.data.more ? ', còn thêm' : ''}</Text>{pending.data.items.map(item => <AppButton isDark={appearanceDark} key={item.id} label={item.counterparty.displayName + (item.requestedBy === actor ? ' · Đang chờ phản hồi' : ' · Đang chờ bạn quyết định')} variant="secondary" onPress={() => router.push(`/coaching/${item.id}` as never)} />)}</View> : <Text style={styles.body}>Chưa kết nối huấn luyện viên. Quét mã không tự gửi lời mời.</Text>}
      <AppButton isDark={appearanceDark} testID="coach-tab-open-coaching-hub" label="Lời mời, quan hệ và lịch sử" variant="secondary" onPress={() => router.push('/coaching' as never)} />
    </View>
    {!tabShell?.hostedInTabs ? <StudentBottomNav activeTab="messages" variant="light" /> : null}
  </View>;
  const rows = [...new Map((proposals.data?.pages.flatMap(page => page.items) ?? []).map(item => [item.proposalId, item])).values()].filter(item => item.trainerId === rel!.trainerId && item.coachingPeriodId === period?.id && ['PENDING','ACCEPTED'].includes(item.status));
  return <SafeAreaView edges={['top']} style={styles.root}>
    <ScrollView testID="student-coach-tab-screen" contentContainerStyle={[styles.content, { paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE + 76 }]} refreshControl={<RefreshControl refreshing={current.isRefetching} onRefresh={() => { void refresh(); }} tintColor={palette.primary} />}>
      <Text style={styles.eyebrow}>ĐỒNG HÀNH CÙNG BẠN</Text><Text accessibilityRole="header" style={styles.title}>Huấn luyện viên</Text>
      <Pressable testID="coach-tab-connected-card" accessibilityRole="button" accessibilityLabel={'Xem hồ sơ huấn luyện viên ' + rel!.counterparty.displayName} onPress={() => setProfileOpen(true)} style={[styles.card, styles.row, { backgroundColor: palette.brandSoft }]}><View style={styles.avatar}><Text style={styles.initials}>{personalInitials(rel!.counterparty.displayName)}</Text></View><View style={{ flex: 1, gap: 6 }}><Text style={[styles.eyebrow, { color: palette.primary }]}>HUẤN LUYỆN VIÊN CỦA BẠN</Text><Text style={styles.h2}>{rel!.counterparty.displayName}</Text><Text style={styles.body}>{state === 'PAUSED' ? 'Quan hệ đang tạm dừng' : state === 'PERIOD_REQUIRED' ? 'Chưa có kỳ huấn luyện hiệu lực phù hợp' : 'Đồng hành về tập luyện và dinh dưỡng'}</Text></View><AppIcon name="chevron" color={palette.textSecondary} size={18} /></Pressable>
      {notice ? <Text accessibilityLiveRegion="polite" style={styles.body}>{notice}</Text> : null}
      {state !== 'ACTIVE' ? <View style={styles.card}><Text style={styles.body}>{state === 'PAUSED' ? 'Tiếp tục huấn luyện cần sự đồng ý của cả hai bên. Lịch sử của bạn vẫn được giữ.' : 'Quan hệ chưa có kỳ huấn luyện phù hợp. Mở chi tiết quan hệ để kiểm tra bước tiếp theo.'}</Text><AppButton isDark={appearanceDark} label="Kiểm tra quan hệ và kỳ huấn luyện" onPress={() => router.push(`/coaching/${rel!.id}` as never)} /><AppButton isDark={appearanceDark} label="Xem lịch sử tin nhắn" variant="secondary" onPress={() => router.push('/chat' as never)} /></View> : <>
      <Text accessibilityRole="header" style={styles.h2}>Đề xuất từ huấn luyện viên</Text>
      {proposals.isPending ? <ActivityIndicator color={palette.primary} /> : proposals.isError ? <><Text style={styles.error}>Chưa tải được đề xuất lịch tập.</Text><AppButton isDark={appearanceDark} label="Thử lại đề xuất lịch" onPress={() => { void proposals.refetch(); }} /></> : rows.length === 0 ? <Text style={styles.body}>Không còn đề xuất lịch tập trong kỳ này. Bạn vẫn có thể xem lịch sử.</Text> : rows.map(item => { const dates = coachProposalDates(item); return <Pressable key={item.proposalId} testID={'coach-proposal-row-' + item.proposalId} accessibilityRole="button" accessibilityLabel={'Xem đề xuất ' + (item.sourcePlanName || 'lịch tập')} onPress={() => setSelected({ kind: 'WORKOUT', id: item.proposalId })} style={[styles.card, styles.row]}><View style={styles.iconButton}><AppIcon name="calendar" color={palette.primary} /></View><View style={{ flex: 1, gap: 5 }}><Text style={styles.label}>{item.sourcePlanName || 'Lịch tập được đề xuất'}</Text><Text style={styles.body}>{dates.length ? dates[0] + ' – ' + dates[dates.length - 1] : item.weekAnchorDate}</Text><Text style={styles.badge}>{item.status === 'ACCEPTED' ? item.libraryProgram ? (item.applied ? 'Đã áp dụng · ' : 'Đã nhận · ') : 'Đã chấp nhận · ' : ''}{dates.length} ngày · {item.items.length} buổi</Text></View><AppIcon name="chevron" color={palette.textSecondary} size={18} /></Pressable>; })}
      {proposals.isFetchNextPageError ? <AppButton isDark={appearanceDark} label="Thử tải lại trang đề xuất tiếp theo" onPress={() => { void proposals.fetchNextPage(); }} /> : proposals.hasNextPage ? <AppButton isDark={appearanceDark} label="Tải thêm đề xuất lịch" variant="secondary" loading={proposals.isFetchingNextPage} onPress={() => { void proposals.fetchNextPage(); }} /> : null}
      </>}
      <View style={styles.card}>
        <AppButton isDark={appearanceDark} testID="coach-tab-relationship-detail" label="Quan hệ và lời mời" variant="secondary" onPress={() => router.push(`/coaching/${rel!.id}` as never)} />
        <AppButton isDark={appearanceDark} testID="coach-tab-schedule-proposals" label="Lịch sử đề xuất lịch tập" variant="secondary" onPress={() => router.push('/workout-schedule-proposals' as never)} />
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
