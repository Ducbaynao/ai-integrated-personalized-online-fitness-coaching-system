import React from 'react';
import { DashboardPhase, TimelineRow } from '@/features/chatbot/MealPlanDayTimeline';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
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

export function HomeScheduleTimeline({ meetings = [], onMeeting, occurrences, plannedDay, actor, timezone, date, now, loading, error, enabled, onRetry }: {
  meetings?: (import('@/services/appointmentApi').Appointment & { name: string })[];
  onMeeting?: (id: string) => void;
  plannedDay?: PlannerDayDraft;
  occurrences: PlannedWorkoutOccurrence[]; actor: string; timezone: string; date: string; now: Date;
  loading: boolean; error: boolean; enabled: boolean; onRetry: () => void;
}) {
  const binding = getAuthSessionBinding();
  const rows = occurrences.filter(o => o.status !== 'CANCELLED' && o.status !== 'RESCHEDULED').slice().sort((a, b) => a.plannedStartAt.localeCompare(b.plannedStartAt));
  const versions = useQueries({ queries: rows.map(o => ({
    queryKey: ['home-planned-version', actor, binding.authEpoch, binding.capabilityEpoch, o.planSummary?.planId, o.planSummary?.planVersionId],
    queryFn: () => workoutPlanApi.version(o.planSummary!.planId, o.planSummary!.planVersionId),
    enabled: enabled && !error && Boolean(o.planSummary), staleTime: 30_000,
  })) });
  type AgendaRow = { meeting?: (typeof meetings)[number]; key: string; minute: number | null; time: string; item?: TemplateTimelineEntry; occurrence?: PlannedWorkoutOccurrence; versionIndex?: number };
  const agenda: AgendaRow[] = [
    ...(plannedDay ? readOnlyTimeline(plannedDay).map((item, index) => {
      const time = item.time || (item.kind === 'exercise' ? plannedDay.workoutTime : '');
      return { key: `planner-${item.kind}-${item.itemId}-${index}`, time, minute: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : null, item };
    }) : []),
    ...meetings.map(meeting => {
      const at = moment(meeting.startAt).tz(timezone);
      return { key: meeting.appointmentId, meeting, time: at.format('HH:mm'), minute: at.hours() * 60 + at.minutes() };
    }),
    ...rows.map((o, versionIndex) => {
      const time = moment(o.plannedStartAt).tz(timezone);
      return { key: o.occurrenceId, time: time.isValid() ? time.format('HH:mm') : '', minute: time.isValid() ? time.hours() * 60 + time.minutes() : null, occurrence: o, versionIndex };
    }),
  ].sort((a, b) => (a.minute ?? 1441) - (b.minute ?? 1441));
  const current = moment(now).tz(timezone);
  const today = current.format('YYYY-MM-DD');
  const minute = current.hours() * 60 + current.minutes();
  if (date === today && agenda.length) {
    agenda.splice(markerIndex(agenda.map(row => row.minute), minute), 0, { key: 'now', time: current.format('HH:mm'), minute });
  }
  return <View testID="home-schedule-timeline" style={styles.agenda}>
    <View style={styles.heading}><Text accessibilityRole="header" style={styles.headingText}>{enabled ? 'Lịch ăn & tập' : 'Lịch hẹn'}</Text></View>
    <View style={styles.content}>
      {loading ? <View style={styles.empty}><ActivityIndicator accessibilityLabel="Đang tải lịch dự kiến" color={colors.brand[600]} /></View>
          : error ? <View style={styles.empty}><Text accessibilityRole="alert" style={styles.note}>Không thể tải lịch dự kiến.</Text><Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}><Text style={styles.link}>Thử lại</Text></Pressable></View>
            : <>
              {plannedDay?.nutritionDay?.validationStatus === 'UNVERIFIED' ? <Text style={styles.note}>Dinh dưỡng chưa xác minh</Text> : null}
              {agenda.length === 0 ? <View style={styles.empty}><Text style={styles.emptyTitle}>{enabled ? 'Chưa có lịch ăn & tập' : 'Chưa có lịch hẹn'}</Text></View> :
                <View testID="home-time-track">
                  {agenda.map((row, index) => {
                    const last = index === agenda.length - 1;
                    if (row.key === 'now') return <DashboardPhase.Provider key="now" value="now">
                      <TimelineRow time={row.time} last={last} testID="home-now">
                        <View style={styles.rule} />
                        <Text accessibilityLabel={`Giờ hiện tại ${row.time}; không phải trạng thái hoàn thành`} style={styles.now}>Hiện tại</Text>
                      </TimelineRow>
                    </DashboardPhase.Provider>;
                    const phase = row.minute === null ? 'unknown' : date < today || (date === today && row.minute < minute) ? 'past' : 'future';
                    if (row.meeting) return <DashboardPhase.Provider key={row.key} value={phase}>
                      <TimelineRow workout time={row.time} last={last} testID={`home-meeting-${row.key}`}>
                        <Pressable accessibilityRole="button" onPress={() => onMeeting?.(row.key)} style={styles.meeting}>
                          <Text style={styles.planTitle}>Hẹn tập · {row.meeting.name}</Text>
                          {row.meeting.plannedWorkoutId ? <Text style={styles.meta}>Gắn với buổi tập</Text> : null}
                        </Pressable>
                      </TimelineRow>
                    </DashboardPhase.Provider>;
                    if (row.item && plannedDay) return <DashboardPhase.Provider key={row.key} value={phase}>
                      <View testID={`home-planned-${row.key}`}><PlannerEvent item={row.item} day={plannedDay} last={last} /></View>
                    </DashboardPhase.Provider>;
                    const o = row.occurrence!;
                    const version = versions[row.versionIndex!];
                    const session = version?.isError ? undefined : version?.data?.sessions.find(s => s.id === o.sessionSummary?.planSessionId);
                    return <DashboardPhase.Provider key={o.occurrenceId} value={phase}>
                      <TimelineRow workout time={row.time} last={last} testID={`home-planned-${o.occurrenceId}`}>
                        <Text style={styles.planTitle}>{o.sessionSummary?.name || o.planSummary?.planName || 'Tập luyện'}</Text>
                        {o.timezone !== timezone ? <Text style={styles.meta}>{formatRecordedScheduleTime(o.plannedStartAt, o.timezone) ?? 'Chưa rõ giờ dự kiến'}</Text> : null}
                        {version?.isPending && o.planSummary ? <ActivityIndicator accessibilityLabel="Đang tải bài tập" color={colors.brand[600]} /> : version?.isError ? <View><Text style={styles.note}>Chưa tải được bài tập của phiên bản này.</Text><Pressable accessibilityRole="button" onPress={() => void version.refetch()} style={styles.retry}><Text style={styles.link}>Thử lại bài tập</Text></Pressable></View> : session?.prescriptions.length ? session.prescriptions.slice().sort((a, b) => a.sequenceNumber - b.sequenceNumber).map((p, index) => <View key={p.id} style={styles.exercise}>
                          <Text style={styles.badge}>{index + 1}</Text><View style={{ flex: 1, minWidth: 0 }}><Text style={styles.exerciseName}>{p.exercise.exerciseName || p.exercise.variationName || 'Bài tập chưa có tên'}</Text>
                            <Text style={styles.meta}>{p.targetSets ?? '—'} hiệp · {p.durationSeconds != null ? `${p.durationSeconds} giây` : `${p.targetRepsMin ?? '—'}${p.targetRepsMax != null && p.targetRepsMax !== p.targetRepsMin ? '–' + p.targetRepsMax : ''} lần`}{p.targetLoad != null ? ` · ${p.targetLoad} kg` : ''}</Text></View>
                        </View>) : <Text style={styles.note}>Chưa có chi tiết bài tập của buổi này.</Text>}
                      </TimelineRow>
                    </DashboardPhase.Provider>;
                  })}
                </View>}
            </>}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  meeting: { minHeight: 44, justifyContent: 'center' },
  agenda: { borderRadius: 19, borderWidth: 1, borderColor: colors.dashboard.timelineBorder, backgroundColor: colors.neutral[0], overflow: 'hidden' },
  heading: { padding: 12, borderBottomWidth: 1, borderColor: colors.neutral[200], backgroundColor: colors.brand[50], backgroundImage: `linear-gradient(100deg, ${colors.brand[50]}, ${colors.neutral[0]})` },
  headingText: { fontFamily: fontFamily.semiBold, fontWeight: '600', fontSize: 15, color: colors.neutral[900] }, content: { padding: 10 },
  planTitle: { ...typography.label, color: colors.neutral[700] }, meta: { ...typography.caption, color: colors.neutral[500], marginTop: 4 },
  exercise: { flexDirection: 'row', gap: 8, borderTopWidth: 1, borderColor: colors.dashboard.timelineBorder, marginTop: 11, paddingTop: 11 },
  exerciseName: { ...typography.label, color: colors.neutral[700] }, badge: { width: 23, height: 23, textAlign: 'center', paddingTop: 3, borderRadius: 7, backgroundColor: colors.brand[100], ...typography.caption, color: colors.brand[700] },
  empty: { paddingVertical: 20, gap: 8, alignItems: 'center', textAlign: 'center', ...typography.bodySmall, color: colors.neutral[500] }, emptyTitle: { ...typography.label, color: colors.neutral[900] },
  note: { ...typography.bodySmall, color: colors.neutral[500] }, mealNote: { ...typography.bodySmall, color: colors.neutral[500], textAlign: 'center', paddingVertical: 12 },
  retry: { minHeight: 44, minWidth: 44, justifyContent: 'center' }, link: { ...typography.label, color: colors.brand[600] },
  rule: { flex: 1, height: 1, backgroundColor: colors.brand[300] },
  now: { ...typography.label, color: colors.brand[700] },
});
