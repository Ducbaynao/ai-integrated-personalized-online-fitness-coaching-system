import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useQueries } from '@tanstack/react-query';
import moment from 'moment-timezone';
import { workoutPlanApi } from '@/services/workoutPlanApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { colors } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import type { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import { formatRecordedScheduleTime } from '@/features/workout-schedule/scheduleDisplay';
import { AppIcon } from '@/design-system/components/AppIcon';
import { buildTemplateTimeline, formatTemplateExerciseMeta, type PlannerDayDraft, type TemplateTimelineEntry } from '../plannerDraft';

export function timelineClockPosition(minute: number, anchors: { minute: number; y: number }[], end: number): number {
  if (!anchors.length) return 0;
  if (minute <= anchors[0].minute) return anchors[0].y;
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1], b = anchors[i];
    if (minute <= b.minute) return a.y + (b.y - a.y) * (minute - a.minute) / Math.max(1, b.minute - a.minute);
  }
  const last = anchors[anchors.length - 1];
  return Math.min(end, last.y + (end - last.y) * (minute - last.minute) / Math.max(1, 1440 - last.minute));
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
    ...(plannedDay ? buildTemplateTimeline(plannedDay).map((item, index) => {
      const time = item.time || (item.kind === 'exercise' ? plannedDay.workoutTime : '');
      return { key: `planner-${item.kind}-${item.itemId}-${index}`, time, minute: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : null, item };
    }) : []),
    ...meetings.map(meeting => {
      const at = moment(meeting.startAt).tz(timezone);
      return { key: meeting.appointmentId, meeting, time: at.format('HH:mm'), minute: at.hours() * 60 + at.minutes() };
    }),
    ...rows.map((o, versionIndex) => {
      const time = moment(o.plannedStartAt).tz(o.timezone || 'UTC');
      return { key: o.occurrenceId, time: time.isValid() ? time.format('HH:mm') : '', minute: time.isValid() && o.timezone === timezone ? time.hours() * 60 + time.minutes() : null, occurrence: o, versionIndex };
    }),
  ].sort((a, b) => (a.minute ?? 1441) - (b.minute ?? 1441));
  const [positions, setPositions] = useState<Record<string, number>>({});
  const [height, setHeight] = useState(0);
  const current = moment(now).tz(timezone);
  const anchors = agenda.flatMap(row => {
    if (row.minute === null || positions[row.key] == null) return [];
    return [{ minute: row.minute, y: positions[row.key] + 20 }];
  });
  const trackReady = anchors.length === agenda.length && agenda.length > 0;
  const start = anchors[0]?.y ?? 0;
  const today = current.format('YYYY-MM-DD');
  const pos = date < today ? height : date > today ? start : timelineClockPosition(current.hours() * 60 + current.minutes() + current.seconds() / 60, anchors, height);
  return <View testID="home-schedule-timeline" style={styles.agenda}>
    <View style={styles.heading}><Text accessibilityRole="header" style={styles.headingText}>Lịch ăn & tập</Text></View>
    <View style={styles.content}>
      {!enabled && !meetings.length ? <Text style={styles.empty}>Chưa có hồ sơ học viên để xem lịch cá nhân. Quyền huấn luyện vẫn được giữ theo tài khoản.</Text>
        : loading ? <View style={styles.empty}><ActivityIndicator accessibilityLabel="Đang tải lịch dự kiến" color={colors.brand[600]} /></View>
          : error ? <View style={styles.empty}><Text accessibilityRole="alert" style={styles.note}>Không thể tải lịch dự kiến.</Text><Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}><Text style={styles.link}>Thử lại</Text></Pressable></View>
            : <>
              {agenda.length === 0 ? <View style={styles.empty}><Text style={styles.emptyTitle}>Chưa có lịch ăn & tập</Text></View> :
                <View onLayout={e => setHeight(e.nativeEvent.layout.height)}>
                  {trackReady ? <View testID="home-time-track" pointerEvents="none" style={[styles.track, { top: start, height: Math.max(0, height - start) }]}><View style={[styles.fill, { height: Math.max(0, pos - start) }]} /></View> : null}
                  {agenda.map(row => {
                    if (row.meeting) return <Pressable key={row.key} accessibilityRole="button" onPress={() => onMeeting?.(row.key)}
                      onLayout={e => { const y = e.nativeEvent.layout.y; setPositions(prev => prev[row.key] === y ? prev : { ...prev, [row.key]: y }); }} style={styles.row}>
                      <View style={styles.timeColumn}><Text style={styles.time}>{row.time}</Text></View>
                      <View style={styles.plan}><View style={styles.cardHeading}>
                        <Text style={[styles.planTitle, { flex: 1 }]}>Hẹn tập · {row.meeting.name}</Text>
                        <AppIcon name="calendar" size={16} color={colors.brand[600]} />
                      </View>{row.meeting.plannedWorkoutId ? <Text style={styles.meta}>Gắn với buổi tập</Text> : null}</View>
                    </Pressable>;
                    if (row.item) return <View key={row.key} testID={`home-planned-${row.key}`} onLayout={e => { const y = e.nativeEvent.layout.y; setPositions(prev => prev[row.key] === y ? prev : { ...prev, [row.key]: y }); }} style={styles.row}>
                      <View style={styles.timeColumn}><Text style={styles.time}>{row.time || 'Chưa đặt giờ'}</Text></View>
                      <View style={[styles.plan, row.item.kind === 'meal' && styles.mealPlan]}>
                        <View style={styles.cardHeading}><Text style={[styles.planTitle, row.item.kind === 'meal' && styles.mealTitle]}>{row.item.kind === 'exercise' ? 'Tập luyện' : row.item.meal.name}</Text><AppIcon name={row.item.kind === 'exercise' ? 'workout' : 'nutrition'} size={16} color={row.item.kind === 'meal' ? colors.dashboard.energyText : colors.brand[600]} /></View>
                        {row.item.kind === 'exercise' ? <><Text style={styles.exerciseName}>{row.item.exercise.name}</Text><Text style={styles.meta}>{formatTemplateExerciseMeta(row.item.exercise)}</Text></>
                          : <><Text style={styles.food}>{row.item.meal.food || 'Chưa có món ăn'}</Text>{row.item.meal.kcal ? <Text style={styles.meta}>{row.item.meal.kcal} kcal dự kiến</Text> : null}</>}
                      </View>
                    </View>;
                    const o = row.occurrence!;
                    const version = versions[row.versionIndex!];
                    const session = version?.isError ? undefined : version?.data?.sessions.find(s => s.id === o.sessionSummary?.planSessionId);
                    const time = moment(o.plannedStartAt).tz(o.timezone || 'UTC');
                    return <View key={o.occurrenceId} testID={`home-planned-${o.occurrenceId}`} onLayout={e => { const y = e.nativeEvent.layout.y; setPositions(prev => prev[o.occurrenceId] === y ? prev : { ...prev, [o.occurrenceId]: y }); }} style={styles.row}>
                      <View style={styles.timeColumn}><Text style={styles.time}>{time.isValid() ? time.format('HH:mm') : '—'}</Text></View>
                      <View style={styles.plan}>
                        <Text style={styles.planTitle}>{o.sessionSummary?.name || o.planSummary?.planName || 'Tập luyện'}</Text>
                        <Text style={styles.meta}>{formatRecordedScheduleTime(o.plannedStartAt, o.timezone) ?? 'Chưa rõ giờ dự kiến'}</Text>
                        {version?.isPending && o.planSummary ? <ActivityIndicator accessibilityLabel="Đang tải bài tập" color={colors.brand[600]} /> : version?.isError ? <View><Text style={styles.note}>Chưa tải được bài tập của phiên bản này.</Text><Pressable accessibilityRole="button" onPress={() => void version.refetch()} style={styles.retry}><Text style={styles.link}>Thử lại bài tập</Text></Pressable></View> : session?.prescriptions.length ? session.prescriptions.slice().sort((a, b) => a.sequenceNumber - b.sequenceNumber).map((p, index) => <View key={p.id} style={styles.exercise}>
                          <Text style={styles.badge}>{index + 1}</Text><View style={{ flex: 1, minWidth: 0 }}><Text style={styles.exerciseName}>{p.exercise.exerciseName || p.exercise.variationName || 'Bài tập chưa có tên'}</Text>
                            <Text style={styles.meta}>{p.targetSets ?? '—'} hiệp · {p.durationSeconds != null ? `${p.durationSeconds} giây` : `${p.targetRepsMin ?? '—'}${p.targetRepsMax != null && p.targetRepsMax !== p.targetRepsMin ? '–' + p.targetRepsMax : ''} lần`}{p.targetLoad != null ? ` · ${p.targetLoad} kg` : ''}</Text></View>
                        </View>) : <Text style={styles.note}>Chưa có chi tiết bài tập của buổi này.</Text>}
                      </View>
                    </View>;
                  })}
                  {trackReady && date === today ? <Text pointerEvents="none" accessibilityLabel={`Giờ hiện tại ${current.format('HH:mm')}; không phải trạng thái hoàn thành`} style={[styles.now, { top: Math.max(0, pos - 10) }]}>{current.format('HH:mm')}</Text> : null}
                </View>}
            </>}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  agenda: { borderRadius: 19, borderWidth: 1, borderColor: colors.dashboard.timelineBorder, backgroundColor: colors.neutral[0], overflow: 'hidden' },
  heading: { padding: 18, borderBottomWidth: 1, borderColor: colors.neutral[200], backgroundColor: colors.brand[50], backgroundImage: `linear-gradient(100deg, ${colors.brand[50]}, ${colors.neutral[0]})` },
  headingText: { fontFamily: fontFamily.semiBold, fontWeight: '600', fontSize: 15, color: colors.neutral[900] }, content: { paddingHorizontal: 15, paddingTop: 24, paddingBottom: 19 },
  row: { flexDirection: 'row', gap: 8, paddingBottom: 19 }, timeColumn: { width: 45, paddingTop: 15, alignItems: 'center' }, time: { ...typography.caption, fontSize: 10, color: colors.neutral[500], backgroundColor: colors.neutral[0] },
  plan: { flex: 1, minWidth: 0, backgroundColor: colors.dashboard.timeline, borderWidth: 1, borderColor: colors.dashboard.timelineBorder, borderRadius: 15, padding: 12 },
  planTitle: { ...typography.label, color: colors.neutral[700] }, meta: { ...typography.caption, color: colors.neutral[500], marginTop: 4 },
  mealPlan: { backgroundColor: colors.dashboard.energySoft, borderColor: colors.dashboard.energyBorder },
  mealTitle: { color: colors.dashboard.energyText },
  cardHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
  food: { ...typography.bodySmall, color: colors.neutral[700], lineHeight: 21 },
  exercise: { flexDirection: 'row', gap: 8, borderTopWidth: 1, borderColor: colors.dashboard.timelineBorder, marginTop: 11, paddingTop: 11 },
  exerciseName: { ...typography.label, color: colors.neutral[700] }, badge: { width: 23, height: 23, textAlign: 'center', paddingTop: 3, borderRadius: 7, backgroundColor: colors.brand[100], ...typography.caption, color: colors.brand[700] },
  empty: { paddingVertical: 20, gap: 8, alignItems: 'center', textAlign: 'center', ...typography.bodySmall, color: colors.neutral[500] }, emptyTitle: { ...typography.label, color: colors.neutral[900] },
  note: { ...typography.bodySmall, color: colors.neutral[500] }, mealNote: { ...typography.bodySmall, color: colors.neutral[500], textAlign: 'center', paddingVertical: 12 },
  retry: { minHeight: 44, minWidth: 44, justifyContent: 'center' }, link: { ...typography.label, color: colors.brand[600] },
  track: { position: 'absolute', left: 22, width: 2, backgroundColor: colors.dashboard.timelineBorder }, fill: { width: 2, backgroundColor: colors.brand[300] },
  now: { position: 'absolute', left: 0, padding: 4, borderRadius: 6, backgroundColor: colors.brand[600], color: colors.neutral[0], fontFamily: fontFamily.semiBold, fontWeight: '600', fontSize: 10 },
});
