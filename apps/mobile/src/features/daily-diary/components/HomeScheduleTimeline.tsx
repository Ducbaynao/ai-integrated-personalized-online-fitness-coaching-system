import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';
import { DashboardPhase, TimelineRow } from '@/features/chatbot/MealPlanDayTimeline';
import {plannerColors as c} from './plannerColors';
import {AppIcon} from '@/design-system/components/AppIcon';
import type {WeekRow} from '../homeWeeklyProgress';
import {GymStarSheet} from './GymStarSheet';
import { StyleSheet } from 'react-native';
import { useQueries } from '@tanstack/react-query';
import moment from 'moment-timezone';
import { workoutPlanApi } from '@/services/workoutPlanApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { colors } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import type { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import { formatRecordedScheduleTime } from '@/features/workout-schedule/scheduleDisplay';
import { PlannerEvent } from './PlannerDaySummary';
import { readOnlyTimeline, type PlannerDayDraft, type TemplateTimelineEntry } from '../plannerDraft';

export function markerIndex(minutes: (number | null)[], now: number) {
  const i = minutes.findIndex(value => value === null || value >= now);
  return i < 0 ? minutes.length : i;
}

type AgendaRow = { key: string; minute: number | null; time: string } & (
  | { kind: 'now' }
  | { kind: 'planner'; item: TemplateTimelineEntry }
  | { kind: 'workout'; occurrence: PlannedWorkoutOccurrence }
);

function versionKey(item: PlannedWorkoutOccurrence) {
  return JSON.stringify([item.planSummary?.planId, item.planSummary?.planVersionId]);
}

export function HomeScheduleTimeline({
  occurrences, plannedDay, restDay, actor, timezone, date, now, loading, error, enabled, onRetry,
  collapsePast, editor, onOpenOccurrence, rows: weeklyRows, action, begin, busy, detail, close, retryCurrent, failure,
}: {
  collapsePast?:boolean;
  rows?: WeekRow[]; action?: (row: WeekRow) => string | undefined; begin?: (row: WeekRow) => void; busy?: boolean;
  failure?: string; detail?: string; close?: () => void; retryCurrent?: () => void;
  plannedDay?: PlannerDayDraft;
  restDay?: boolean;
  editor?: {
    entries: TemplateTimelineEntry[];
    edit: (item: TemplateTimelineEntry) => void;
    errors: Record<string, string | undefined>;
  };
  onOpenOccurrence?: (id: string) => void;
  occurrences: PlannedWorkoutOccurrence[]; actor: string; timezone: string; date: string; now: Date;
  loading: boolean; error: boolean; enabled: boolean; onRetry: () => void;
}) {
  const [expandedDay,expandDay]=React.useState('');
  const binding = getAuthSessionBinding();
  const rows = occurrences.filter(o => o.status !== 'CANCELLED' && o.status !== 'RESCHEDULED');
  const plans = [...new Map(rows.filter(o => o.planSummary).map(o => [versionKey(o), o])).values()];
  const versions = useQueries({ queries: plans.map(o => ({
    queryKey: ['home-planned-version', actor, binding.authEpoch, binding.capabilityEpoch, o.planSummary?.planId, o.planSummary?.planVersionId],
    queryFn: () => workoutPlanApi.version(o.planSummary!.planId, o.planSummary!.planVersionId),
    enabled: enabled && Boolean(o.planSummary), staleTime: 30_000,
  })) });
  if (!enabled) return null;
  const byVersion = new Map(plans.map((plan, index) => [versionKey(plan), versions[index]]));
  const agenda: AgendaRow[] = [];
  if (plannedDay) {
    for (const item of editor?.entries ?? readOnlyTimeline(plannedDay)) {
      const time = item.kind === 'exercise' ? item.session?.start || item.time : item.time;
      const minute = /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : null;
      agenda.push({ kind: 'planner', key: `planner-${item.kind}-${item.itemId}`, time, minute, item });
    }
  }
  for (const occurrence of rows) {
    const local = moment(occurrence.plannedStartAt).tz(timezone);
    agenda.push({
      kind: 'workout', key: occurrence.occurrenceId, occurrence,
      time: local.isValid() ? local.format('HH:mm') : '',
      minute: local.isValid() ? local.hours() * 60 + local.minutes() : null,
    });
  }
  agenda.sort((a, b) => (a.minute ?? 1440) - (b.minute ?? 1440));
  const current = moment(now).tz(timezone);
  const today = current.format('YYYY-MM-DD');
  const minute = current.hours() * 60 + current.minutes();
  if (date === today && agenda.length) {
    const index = markerIndex(agenda.map(row => row.minute), minute);
    agenda.splice(index, 0, { kind: 'now', key: 'now', time: current.format('HH:mm'), minute });
  }

  const past=collapsePast && date===today ? agenda.findIndex(r=>r.kind==='now') : -1;
  const hidden=past>1 && expandedDay!==date;
  if(hidden) agenda.splice(0,past);
  // Start and resume stay in the weekly detail sheet on Home.
  function workout(o: PlannedWorkoutOccurrence, selected?: WeekRow) {
    const version = byVersion.get(versionKey(o));
    const session = version?.isError ? undefined : version?.data?.sessions.find(s => s.id === o.sessionSummary?.planSessionId);
    const title = o.sessionSummary?.name || o.planSummary?.planName || 'Tập luyện';
    const minutes = o.plannedEndAt ? moment(o.plannedEndAt).diff(moment(o.plannedStartAt), 'minutes') : o.sessionSummary?.estimatedDurationMinutes;
    const button = selected && action?.(selected);
    const done = o.status === 'COMPLETED';
    return <>
      {selected ? <View testID="home-workout-detail" style={styles.row}>
        <View style={[styles.symbol, done && { backgroundColor: '#E4F8F1' }]}>
          <AppIcon name={done ? 'check' : 'workout'} color={done ? c.success : c.violet} size={21} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.planTitle}>{selected.name}</Text>
          <Text style={styles.meta}>{[selected.time, session && session.prescriptions.length + ' bài', minutes && minutes + ' phút'].filter(Boolean).join(' · ')}</Text>
        </View>
        <Text style={{ color: done ? c.success : c.dim, fontSize: 12, flexShrink: 1 }}>{selected.label}</Text>
      </View> : <Text style={styles.planTitle}>{title}</Text>}
      {onOpenOccurrence && !!minutes && <Text style={styles.meta}>{minutes} phút</Text>}
      {o.timezone !== timezone ? <Text style={styles.meta}>
        {o.timezone ? 'Giờ gốc: ' : ''}{formatRecordedScheduleTime(o.plannedStartAt, o.timezone, date) ?? 'Chưa rõ giờ dự kiến'}
      </Text> : null}
      {version?.isError ? <Pressable accessibilityRole="button" style={styles.retry} onPress={event => { event?.stopPropagation?.(); void version.refetch(); }}>
        <Text style={styles.note}>Chưa tải được bài tập của phiên bản này.</Text>
        <Text style={styles.link}>Thử lại bài tập</Text>
      </Pressable> : version?.isPending ? <ActivityIndicator accessibilityLabel="Đang tải bài tập" color={colors.brand[600]} /> :
        session?.prescriptions.length ? [...session.prescriptions].sort((a, b) => a.sequenceNumber - b.sequenceNumber).map((p, index) =>
          <View key={p.id} style={styles.exercise}>
            <Text style={styles.badge}>{index + 1}</Text>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.exerciseName}>{p.exercise.exerciseName || p.exercise.variationName || 'Bài tập chưa có tên'}</Text>
              <Text style={styles.meta}>{p.targetSets ?? '—'} hiệp · {p.durationSeconds != null ? `${p.durationSeconds} giây` :
                `${p.targetRepsMin ?? '—'}${p.targetRepsMax != null && p.targetRepsMax !== p.targetRepsMin ? '–' + p.targetRepsMax : ''} lần`}
                {p.targetLoad != null ? ` · ${p.targetLoad} kg` : ''}</Text>
            </View>
          </View>) : <Text style={styles.note}>Chưa có chi tiết bài tập của buổi này.</Text>}
      {selected && retryCurrent && <Pressable accessibilityRole="button" onPress={retryCurrent} style={styles.retry}>
        <Text style={styles.link}>Chưa tải được lượt tập · Thử lại</Text>
      </Pressable>}
      {selected && !!button && <Pressable accessibilityRole="button" testID={'home-start-' + o.occurrenceId} disabled={busy}
        style={styles.cta} onPress={() => begin?.(selected)}><Text style={{ fontWeight: '700', color: 'white' }}>▶  {button}</Text></Pressable>}
      {!!failure && !!button && <Text accessibilityRole="alert" style={{ color: c.danger }}>{failure}</Text>}
    </>;
  }

  const selected = detail ? weeklyRows?.find(row => row.item.occurrenceId === detail) : undefined;
  return <>
    <View testID="home-schedule-timeline" style={styles.agenda}>
      <View style={styles.heading}><Text accessibilityRole="header" style={styles.headingText}>Lịch ăn &amp; tập</Text></View>
      <View style={styles.content}>
        {loading && <View style={styles.empty}><ActivityIndicator accessibilityLabel="Đang tải lịch dự kiến" color={colors.brand[600]} /></View>}
        {error && <View style={styles.empty}>
          <Text accessibilityRole="alert" style={styles.note}>Chưa tải được lịch</Text>
          <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}><Text style={styles.link}>Thử lại</Text></Pressable>
        </View>}
        {plannedDay?.nutritionDay?.validationStatus === 'UNVERIFIED' && <Text style={styles.note}>Dinh dưỡng chưa xác minh</Text>}
        {!loading && !error && !agenda.length && <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{restDay?'Nghỉ theo giáo án':'Chưa có lịch ăn & tập'}</Text>
        </View>}
        {agenda.length > 0 && <View testID="home-time-track">
          {past>1 && <Pressable accessibilityRole="button" accessibilityState={{expanded:!hidden}}
            onPress={()=>expandDay(hidden?date:'')} style={{minHeight:44,justifyContent:'center'}}>
            <Text style={styles.link}>{hidden?'Xem '+past+' hoạt động đã qua ⌄':'Thu gọn hoạt động đã qua ⌃'}</Text>
          </Pressable>}
          {agenda.map((row, index) => {
            const last = index === agenda.length - 1;
            if (row.kind === 'now') return <DashboardPhase.Provider key={row.key} value="now">
              <TimelineRow time={row.time} last={last} testID="home-now">
                <View style={styles.rule} />
                <Text accessibilityLabel={`Giờ hiện tại ${row.time}; không phải trạng thái hoàn thành`} style={styles.now}>Hiện tại</Text>
              </TimelineRow>
            </DashboardPhase.Provider>;
            const phase = row.minute === null ? 'unknown' : date < today || (date === today && row.minute < minute) ? 'past' : 'future';
            const content = row.kind === 'planner' ? <PlannerEvent day={plannedDay!} item={row.item} last={last} /> :
              <TimelineRow workout time={row.time} last={last} testID={'home-planned-' + row.key}>
                {workout(row.occurrence)}
              </TimelineRow>;
            let card = content;
            if (row.kind === 'planner' && editor) {
              const { item } = row;
              const message = editor.errors[item.itemId];
              card = <View testID={'timeline-row-' + item.itemId}>
                <Pressable testID={'timeline-card-' + item.itemId} accessibilityRole="button"
                  accessibilityHint="Chạm để sửa" onPress={() => editor.edit(item)}>{content}</Pressable>
                {!!message && <Text testID={'item-error-' + item.itemId} accessibilityRole="alert" style={{color:c.danger}}>{message}</Text>}
              </View>;
            } else if (row.kind === 'workout' && onOpenOccurrence) {
              card = <Pressable accessibilityRole="button" testID={'planner-open-workout-' + row.key}
                accessibilityHint="Mở chi tiết buổi tập" onPress={() => onOpenOccurrence(row.occurrence.occurrenceId)}>
                {content}
              </Pressable>;
            }
            return <DashboardPhase.Provider key={row.key} value={phase}>{card}</DashboardPhase.Provider>;
          })}
        </View>}
      </View>
    </View>
    {detail && close && <GymStarSheet title="Chi tiết buổi tập" bottom onClose={close}>
      <Text style={styles.meta}>{moment.utc(date).format('DD/MM/YYYY')}</Text>
      {selected ? <View style={styles.card}>{workout(selected.item, selected)}</View> :
        <Text style={styles.note}>{loading ? 'Đang tải…' : 'Lịch đã thay đổi.'}</Text>}
    </GymStarSheet>}
  </>;
}
const styles = StyleSheet.create({
  row:{flexDirection:'row',alignItems:'center',gap:10,minHeight:46},
  card:{padding:13,borderWidth:1,borderColor:c.line,backgroundColor:'#fff',borderRadius:19,gap:9},
  symbol:{width:42,height:42,borderRadius:14,backgroundColor:c.soft,justifyContent:'center',alignItems:'center'},
  cta:{backgroundColor:c.accent,borderRadius:12,minHeight:46,justifyContent:'center',alignItems:'center'},
  agenda: { borderRadius: 19, borderWidth: 1, borderColor: colors.dashboard.timelineBorder, backgroundColor: colors.neutral[0], overflow: 'hidden' },
  heading: { padding: 12, borderBottomWidth: 1, borderColor: colors.neutral[200], backgroundColor: colors.brand[50], backgroundImage: `linear-gradient(100deg, ${colors.brand[50]}, ${colors.neutral[0]})` },
  headingText: { fontFamily: fontFamily.semiBold, fontWeight: '600', fontSize: 15, color: colors.neutral[900] }, content: { padding: 10 },
  planTitle: { ...typography.label, color: colors.neutral[700] }, meta: { ...typography.caption, color: colors.neutral[500], marginTop: 4 },
  exercise: { flexDirection: 'row', gap: 8, borderTopWidth: 1, borderColor: colors.dashboard.timelineBorder, marginTop: 11, paddingTop: 11 },
  exerciseName: { ...typography.label, color: colors.neutral[700] }, badge: { width: 23, height: 23, textAlign: 'center', paddingTop: 3, borderRadius: 7, backgroundColor: colors.brand[100], ...typography.caption, color: colors.brand[700] },
  empty: { paddingVertical: 20, gap: 8, alignItems: 'center' }, emptyTitle: { ...typography.label, color: colors.neutral[900] },
  note: { ...typography.bodySmall, color: colors.neutral[500] },
  retry: { minHeight: 44, minWidth: 44, justifyContent: 'center' }, link: { ...typography.label, color: colors.brand[600] },
  rule: { flex: 1, height: 1, backgroundColor: colors.brand[300] },
  now: { ...typography.label, color: colors.brand[700] },
});
