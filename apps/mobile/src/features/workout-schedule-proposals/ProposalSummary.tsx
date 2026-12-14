import React, { useState } from 'react';
import { Text, View, Pressable } from 'react-native';
import moment from 'moment-timezone';
import { WorkoutCard, WorkoutButton, workoutStyles as styles } from '../workout-plan/components/WorkoutUi';
import { useWorkoutPlanVersion } from '../workout-plan/workoutPlanQueries';
import { SchedulePerson } from '../workout-recurrence/SchedulePerson';
import { scheduleSummary } from '../workout-schedule/scheduleSummary';
import { formatTimezoneDisplay } from '../shared/timezoneUtils';
import { sessionTime } from '../shared/sessionTime';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getSemanticColors } from '@/design-system/tokens/colors';
import type { WorkoutScheduleChangeProposal } from '@/types/workoutScheduleChangeProposal';
import type { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';

export function ProposalSummary({proposal, name, coach, status}: {
  proposal: WorkoutScheduleChangeProposal | WorkoutScheduleProposal;
  name?: string | null;
  coach: boolean;
  status: string;
}) {
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const change = 'changeType' in proposal ? proposal : null;
  const dest = change?.destination;
  const stamp = proposal.decidedAt || proposal.withdrawnAt;
  const zone = 'timezone' in proposal ? proposal.timezone : proposal.oldTimezone;
  const body = {color: theme.textSecondary};
  return <WorkoutCard>
    <SchedulePerson name={name} coach={coach} />
    <Text style={[styles.h2, {color: theme.textPrimary}]}>{proposal.sourcePlanName?.trim() || 'Chưa có tên kế hoạch'}</Text>
    <Text style={{color:theme.primary, alignSelf:'flex-start', padding: 6, borderRadius: 8, backgroundColor:theme.brandSoft}}>{status}</Text>
    {change ? <>
      <Text style={[styles.label, {color:theme.textPrimary}]}>{change.sourceSessionName === change.sourcePlanName ? 'Buổi tập' : change.sourceSessionName || 'Buổi tập theo lịch'}</Text>
      <Text style={body}>Lịch hiện tại · {scheduleSummary(change.oldPlannedStartAt, change.oldPlannedEndAt, zone)}</Text>
      {change.changeType === 'RESCHEDULE' && (dest ? <>
        <Text style={{color:theme.textPrimary}}>Lịch mới · {sessionTime(dest.localStart.slice(0,16)+dest.startUtcOffset, dest.localEnd.slice(0,16)+dest.endUtcOffset)}</Text>
        {dest.timezone !== zone && <Text style={body}>{formatTimezoneDisplay(dest.timezone)}</Text>}
      </> : <Text style={body}>Thiếu thời gian đề xuất. Hãy tải lại trước khi quyết định.</Text>)}
      {!!change.reason && <Text style={body}>Lý do · {change.reason}</Text>}
      {!!change.appointmentId && <Text style={body}>{change.changeType === 'CANCEL' ? 'Hủy buổi tập không hủy lịch hẹn giám sát.' : 'Chỉ có thể đổi giờ trong khoảng HLV đã xác nhận.'}</Text>}
    </> : 'items' in proposal && <>
      <Text style={body}>{proposal.items.length} buổi</Text>
      {!!proposal.decisionNote && <Text style={body}>{proposal.decisionNote}</Text>}
    </>}
    {!!stamp && <Text style={body}>Đã xử lý · {moment.tz(stamp, zone || "UTC").format('DD/MM/YYYY · HH:mm')}</Text>}
  </WorkoutCard>;
}

function Exercises({proposal, sessionId}: {proposal: WorkoutScheduleProposal; sessionId: string}) {
  const source = useWorkoutPlanVersion(proposal.studentId, proposal.planId, proposal.sourcePlanVersionId);
  const session = source.data?.sessions.find(item => item.id === sessionId);
  if (source.isPending) return <Text>Đang tải bài tập…</Text>;
  if (!session || source.isError) return <WorkoutButton secondary label="Thử tải lại bài tập" onPress={() => void source.refetch()} />;
  return <View style={{gap: 8}}>{session.prescriptions.map(p => <Text key={p.id}>
    {p.exercise.exerciseName || p.exercise.variationName}
    {p.targetSets != null && ' · ' + p.targetSets + ' hiệp'}
    {p.durationSeconds != null ? ' · ' + p.durationSeconds + ' giây' : p.targetRepsMin != null &&
      ' × ' + p.targetRepsMin + (p.targetRepsMax && p.targetRepsMax !== p.targetRepsMin ? '–' + p.targetRepsMax : '') + ' lần'}
  </Text>)}</View>;
}

export function ProposalSessions({proposal}: {proposal: WorkoutScheduleProposal}) {
  const [open, setOpen] = useState<string>();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  return <>{proposal.items.slice().sort((a,b) => a.localStart.localeCompare(b.localStart)).map((item,index) => {
    const expanded = open === item.clientItemId;
    return <WorkoutCard key={item.clientItemId} testID={'proposal-item-' + item.clientItemId}>
      <Pressable accessibilityRole="button" accessibilityState={{expanded}} style={{gap: 6, minHeight: 44}}
        onPress={() => setOpen(expanded ? undefined : item.clientItemId)}>
        <Text style={[styles.label, {color: theme.textPrimary}]}>{item.sourceSessionName?.trim() !== proposal.sourcePlanName?.trim() && item.sourceSessionName?.trim() || 'Buổi ' + (index + 1)} {expanded ? '−' : '+'}</Text>
        <Text style={{color:theme.textSecondary}}>{sessionTime(item.localStart.slice(0,16)+item.startUtcOffset, item.localEnd.slice(0,16)+item.endUtcOffset)}</Text>
        {item.coachRequired || item.appointmentId ? <Text style={{color:theme.textSecondary}}>HLV giám sát</Text> : null}
      </Pressable>
      {expanded && <Exercises proposal={proposal} sessionId={item.planSessionId} />}
    </WorkoutCard>;
  })}</>;
}
