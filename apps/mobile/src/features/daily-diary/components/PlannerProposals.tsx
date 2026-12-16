import { coachingApi } from '@/services/coachingApi';
import { workoutRecurrenceApi } from '@/services/workoutRecurrenceApi';
import { workoutScheduleChangeProposalApi } from '@/services/workoutScheduleChangeProposalApi';
import { useWorkoutPlanVersion } from '@/features/workout-plan/workoutPlanQueries';
import { localRange, scheduleSummary, weeklySlot } from '@/features/workout-schedule/scheduleSummary';
import { AppIcon } from '@/design-system/components/AppIcon';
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
import { proposalStatusLabels } from '@/features/workout-schedule-proposals/proposalPresentation';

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
type Entry = {
  key: string; route: string; title: string; name: string; time: string;
  coach: string; status: string; pending: boolean;
  source?: { planId: string; version: string; session: string };
};

async function collect<T>(read: (page: number) => Promise<{items:T[]; totalPages:number}>, scope: ReturnType<typeof queryReadScope>) {
  const items: T[] = [];
  for (let page = 0; ; page++) {
    assertQueryReadScope(scope);
    const batch = await read(page);
    assertQueryReadScope(scope);
    items.push(...batch.items);
    if (!batch.items.length || page + 1 >= batch.totalPages) return items;
  }
}

async function readContext(actor: string, binding: AuthSessionBinding, signal?: AbortSignal) {
  const scope = queryReadScope(binding, signal);
  const {relationship: rel, currentPeriod: period} = await coachingApi.getCurrentContext(scope);
  assertQueryReadScope(scope);
  if (rel?.studentId !== actor || rel.status !== 'ACTIVE' || period?.mode !== 'HUMAN_COACH' ||
    period.endedAt || period.relationshipId !== rel.id || period.trainerId !== rel.trainerId) return null;
  const sharing = await coachingApi.getSharingSummary(rel.id, scope);
  assertQueryReadScope(scope);
  const grant = sharing.items.find(item => item.dataScope === 'WORKOUT_PLAN');
  if (sharing.relationshipId !== rel.id || sharing.relationshipStatus !== 'ACTIVE' ||
    grant?.state !== 'ALLOWED' || !['CONTRIBUTE','MANAGE'].includes(grant.accessLevel ?? '')) return null;
  return { rel, period, version: grant.version };
}

async function readSource(actor: string, binding: AuthSessionBinding, source: number,
  context: NonNullable<Awaited<ReturnType<typeof readContext>>>, signal?: AbortSignal) {
  const {rel, period} = context;
  const scope = queryReadScope(binding, signal);
  const plans = source === 0 ? await readPlannerProposals(actor,binding,signal) : [];
  const changes = source === 1 ? await collect(page => workoutScheduleChangeProposalApi.listMine(page),scope) : [];
  const series = source === 2 ? await collect(page => workoutRecurrenceApi.listMine(page),scope) : [];
  assertQueryReadScope(scope);
  const rows = new Map<string,Entry>();
  const coach = rel.counterparty?.displayName || 'Huấn luyện viên';
  const add = (row:Entry) => { if (!rows.has(row.route)) rows.set(row.route, row); };
  for (const p of plans) {
    if (p.coachingPeriodId !== period.id || p.trainerId !== rel.trainerId) continue;
    const first = p.items[0];
    add({key:p.proposalId, route:'/workout-schedule-proposals/'+p.proposalId, title:'Lịch tập mới',
      name:p.sourcePlanName || first?.sourceSessionName || 'Buổi tập', coach,
      time:first ? localRange(first.localStart,first.localEnd) + ' · '+p.items.length+' buổi' : '',
      pending:p.status === 'PENDING' && !p.supersededByProposalId, status:p.supersededByProposalId ? 'Đã cập nhật' : proposalStatusLabels[p.status]});
  }
  for (const p of changes) {
    if (p.studentId !== actor || p.coachingPeriodId !== period.id || p.trainerId !== rel.trainerId) continue;
    const next = p.destination;
    add({key:'change-'+p.proposalId,route:'/workout-change-proposals/'+p.proposalId,
      title:p.changeType === 'CANCEL' ? 'Hủy lịch tập' : 'Đổi lịch tập', name:p.sourceSessionName || p.sourcePlanName || 'Buổi tập',coach,
      time:scheduleSummary(p.oldPlannedStartAt,p.oldPlannedEndAt,p.oldTimezone) +
        (next ? '\n→ '+localRange(next.localStart,next.localEnd) : ''),
      pending:p.status === 'PENDING',status:p.status === 'ACCEPTED' ? 'Đã chấp nhận' : p.status === 'REJECTED' ? 'Đã từ chối' : 'Đã rút'});
  }
  for (const p of series) {
    if (p.studentId !== actor || p.coachingPeriodId !== period.id || p.proposingTrainerId !== rel.trainerId) continue;
    const first = p.items[0];
    add({key:'series-'+p.seriesId,route:'/planned-workout-series/'+p.seriesId,title:'Lịch tập định kỳ',name:'Buổi tập',coach,
      source:first && {planId:p.planId,version:p.sourcePlanVersionId,session:first.planSessionId},
      time:p.items.map(slot=>weeklySlot(slot.firstLocalStart,slot.firstLocalEnd)).join('\n'),
      pending:p.status === 'PENDING',status:({ACTIVE:'Đang áp dụng',REJECTED:'Đã từ chối',WITHDRAWN:'Đã rút',STOPPED:'Đã dừng',PAUSED_SOURCE:'Tạm dừng',PENDING:'Chờ duyệt'})[p.status]});
  }
  return [...rows.values()];
}

function SessionName({actor,source}: {actor:string;source:NonNullable<Entry['source']>}) {
  const version = useWorkoutPlanVersion(actor,source.planId,source.version,true);
  return <Text style={styles.name}>{!version.isError && version.data?.sessions.find(s => s.id === source.session)?.name || 'Buổi tập'}</Text>;
}

/** Reads proposals only; all decisions remain on their existing domain detail screen. */
export function PlannerProposals({ actor, enabled }: { actor: string; enabled: boolean }) {
  const router = useRouter(), binding = getAuthSessionBinding();
  const [history, setHistory] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const key = ['planner-proposals', actor, binding.authEpoch, binding.capabilityEpoch];
  const query = useQuery({queryKey:[...key,'context'],queryFn:({signal})=>readContext(actor,binding,signal),
    enabled:enabled && !!actor,gcTime:0,refetchOnReconnect:'always'});
  const context = query.isError ? null : query.data;
  const options = (source:number) => ({
    queryKey:[...key,context?.rel.id,context?.period.id,context?.version,source],
    queryFn:({signal}:{signal:AbortSignal})=>readSource(actor,binding,source,context!,signal),
    enabled:enabled && !!context,gcTime:0,retry:false,refetchOnReconnect:'always' as const,
  });
  const plans=useQuery(options(0)), changes=useQuery(options(1)), series=useQuery(options(2));
  const sources=[plans,changes,series];
  const incomplete=!!context && sources.some(result=>result.isPending || result.isError);
  const rows = context ? sources.flatMap(result=>result.isError ? [] : result.data ?? []) : [];
  const pending = rows.filter(row => row.pending);
  const visible = rows.filter(row => history ? !row.pending : row.pending);
  return <View style={styles.section} testID="planner-proposals"><View style={styles.heading}><Text style={styles.title}>Đề xuất từ HLV</Text><Text accessibilityLabel="Số đề xuất lịch tập chờ duyệt" style={styles.count}>{query.isPending || query.isError || incomplete && !pending.length ? '—' : pending.length}</Text></View>
    <View style={styles.filters}>{['Chờ duyệt', 'Đã xử lý'].map((label, index) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: history === Boolean(index) }} onPress={() => setHistory(Boolean(index))} style={[styles.filter, history === Boolean(index) && { backgroundColor: palette.brandSoft, borderColor: palette.primary }]}><Text style={styles.note}>{label}</Text></Pressable>)}</View>
    {!!context && sources.map((source,index)=>source.isError ?
      <AppButton key={index} label={'Thử lại '+['đề xuất mới','thay đổi','lịch lặp'][index]} variant="secondary" onPress={() => void source.refetch()} /> :
      source.isPending ? <Text key={index} style={styles.note}>Đang tải {['đề xuất mới','thay đổi','lịch lặp'][index]}…</Text> : null)}
    {query.isPending ? <Text style={styles.note}>Đang tải đề xuất…</Text> : query.isError ? <><Text accessibilityRole="alert" style={styles.note}>Không tải được đề xuất.</Text><AppButton label="Thử lại đề xuất" variant="secondary" onPress={() => void query.refetch()} /></> : incomplete && !visible.length ? null : !visible.length ? <Text style={styles.empty}>{history ? 'Chưa có đề xuất đã xử lý.' : 'Chưa có đề xuất chờ duyệt.'}</Text> : (history || expanded ? visible : visible.slice(0,1)).map(row =>
      <Pressable key={row.route} testID={'planner-proposal-'+row.key} accessibilityRole="button"
        onPress={() => router.push(row.route as never)} style={styles.card}>
        <AppIcon name={row.source ? 'history' : row.title === 'Hủy lịch tập' ? 'close' : row.title === 'Đổi lịch tập' ? 'edit' : 'calendar'} color={palette.primary} />
        <View style={{flex:1,minWidth:0,gap:3}}>
          <Text style={styles.status}>{row.title}</Text>
          {row.source ? <SessionName actor={actor} source={row.source} /> : <Text style={styles.name}>{row.name}</Text>}
          <Text style={styles.note}>{row.time}</Text>
          <Text style={styles.note}>{row.coach}{history ? ' · '+row.status : ''}</Text>
        </View><Text style={styles.arrow}>›</Text>
      </Pressable>)}
    {!history && pending.length > 1 && <AppButton label={expanded ? 'Thu gọn' : 'Xem tất cả đề xuất'} variant="ghost" onPress={()=>setExpanded(!expanded)} />}
  </View>;
}
const styles = StyleSheet.create({ section: { gap: 12, marginTop: 8 }, heading: { flexDirection: 'row', alignItems: 'center', gap: 8 }, title: { ...typography.h3, color: palette.textPrimary }, count: { ...typography.caption, minWidth: 24, padding: 5, borderRadius: 6, textAlign: 'center', color: palette.primary, backgroundColor: palette.brandSoft }, filters: { flexDirection: 'row', gap: 8 }, filter: { minHeight: 44, borderWidth: 1, borderColor: palette.border, borderRadius: 9, justifyContent: 'center', paddingHorizontal: 12 }, note: { ...typography.caption, color: palette.textSecondary }, name: { ...typography.label, color: palette.textPrimary }, card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }, status: { ...typography.caption, color: palette.primary, marginTop: 8 }, arrow: { fontSize: 24, color: palette.primary }, empty: { ...typography.bodySmall, color: palette.textSecondary, textAlign: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: palette.border, padding: 22, borderRadius: 14 } });
