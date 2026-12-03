import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { AppButton } from '@/design-system/components/AppButton';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { AuthSessionBinding, getAuthSessionBinding } from '@/services/apiClient';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';
import { queryReadScope, assertQueryReadScope } from '@/features/shared/queryReadScope';
import { formatProposalLocal, proposalStatusLabels } from '@/features/workout-schedule-proposals/proposalPresentation';

export async function readPlannerProposals(actor: string, binding: AuthSessionBinding, signal?: AbortSignal) {
  const scope = queryReadScope(binding, signal), rows: WorkoutScheduleProposal[] = [];
  for (let page = 0; ; page++) {
    assertQueryReadScope(scope);
    const result = await workoutScheduleProposalApi.listMine(page, 20, scope);
    assertQueryReadScope(scope);
    rows.push(...result.items.filter(item => item.studentId === actor));
    if (page + 1 >= result.totalPages || !result.items.length) return rows;
  }
}
/** Reads proposals only; all decisions remain on their existing domain detail screen. */
export function PlannerProposals({ actor, enabled }: { actor: string; enabled: boolean }) {
  const router = useRouter(), binding = getAuthSessionBinding();
  const [history, setHistory] = useState(false);
  const query = useQuery({ queryKey: ['planner-proposals', actor, binding.authEpoch, binding.capabilityEpoch], queryFn: ({ signal }) => readPlannerProposals(actor, binding, signal), enabled: enabled && !!actor, gcTime: 0 });
  const rows = query.isError ? [] : query.data ?? [];
  const pending = rows.filter(row => row.status === 'PENDING');
  const visible = rows.filter(row => history ? row.status !== 'PENDING' : row.status === 'PENDING');
  return <View style={styles.section} testID="planner-proposals"><View style={styles.heading}><Text style={styles.title}>Đề xuất từ HLV</Text><Text accessibilityLabel="Số đề xuất lịch tập chờ duyệt" style={styles.count}>{query.isPending || query.isError ? '—' : pending.length}</Text></View>
    <View style={styles.filters}>{['Chờ duyệt', 'Đã xử lý'].map((label, index) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: history === Boolean(index) }} onPress={() => setHistory(Boolean(index))} style={[styles.filter, history === Boolean(index) && { backgroundColor: palette.brandSoft, borderColor: palette.primary }]}><Text style={styles.note}>{label}</Text></Pressable>)}</View>
    {query.isPending ? <Text style={styles.note}>Đang tải đề xuất…</Text> : query.isError ? <><Text accessibilityRole="alert" style={styles.note}>Không tải được đề xuất.</Text><AppButton label="Thử lại đề xuất" variant="secondary" onPress={() => void query.refetch()} /></> : !visible.length ? <Text style={styles.empty}>{history ? 'Chưa có đề xuất đã xử lý.' : 'Chưa có đề xuất chờ duyệt.'}</Text> : visible.map(proposal => <Pressable key={proposal.proposalId} testID={`planner-proposal-${proposal.proposalId}`} accessibilityRole="button" accessibilityLabel={`Xem đề xuất ${proposal.sourcePlanName?.trim() || 'lịch tập'} từ ${proposal.trainerDisplayName?.trim() || 'huấn luyện viên'}`} onPress={() => router.push(`/workout-schedule-proposals/${proposal.proposalId}` as never)} style={styles.card}><View style={{ flex: 1, minWidth: 0 }}><Text style={styles.note}>{proposal.trainerDisplayName?.trim() || 'Huấn luyện viên'}</Text><Text style={styles.name}>{proposal.sourcePlanName?.trim() || 'Đề xuất lịch tập'}</Text><Text style={styles.note}>{proposal.items.length} buổi tập · Phiên bản {proposal.sourcePlanVersionNumber}</Text>{proposal.items[0] ? <Text style={styles.note}>{formatProposalLocal(proposal.items[0].localStart, proposal.items[0].startUtcOffset, proposal.timezone)}</Text> : null}<Text style={styles.status}>{proposalStatusLabels[proposal.status]}</Text></View><Text style={styles.arrow}>›</Text></Pressable>)}
    <AppButton label="Đề xuất đổi hoặc hủy lịch" variant="ghost" onPress={() => router.push('/workout-change-proposals' as never)} />
  </View>;
}
const styles = StyleSheet.create({ section: { gap: 12, marginTop: 8 }, heading: { flexDirection: 'row', alignItems: 'center', gap: 8 }, title: { ...typography.h3, color: palette.textPrimary }, count: { ...typography.caption, minWidth: 24, padding: 5, borderRadius: 6, textAlign: 'center', color: palette.primary, backgroundColor: palette.brandSoft }, filters: { flexDirection: 'row', gap: 8 }, filter: { minHeight: 44, borderWidth: 1, borderColor: palette.border, borderRadius: 9, justifyContent: 'center', paddingHorizontal: 12 }, note: { ...typography.caption, color: palette.textSecondary }, name: { ...typography.label, color: palette.textPrimary }, card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }, status: { ...typography.caption, color: palette.primary, marginTop: 8 }, arrow: { fontSize: 24, color: palette.primary }, empty: { ...typography.bodySmall, color: palette.textSecondary, textAlign: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: palette.border, padding: 22, borderRadius: 14 } });
