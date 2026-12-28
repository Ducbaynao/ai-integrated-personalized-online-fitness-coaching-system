import { ScrollView, Text, View } from '@/design-system/surfaces';
import { useProposalAcceptance } from '@/features/workout-schedule-proposals/useProposalAcceptance';
import { useParticipants } from '../appointments/accountAgenda';
import { useWorkoutPlan, useWorkoutPlanVersion } from '../workout-plan/workoutPlanQueries';
import { SchedulePerson } from './SchedulePerson';
import { weeklySlot, localRange } from '@/features/workout-schedule/scheduleSummary';
import { invalidatePlanner } from '@/features/shared/useCoachingRefresh';
import { CoachHeading } from '@/features/coaching/CoachHeading';
import React, { useEffect, useRef, useState } from 'react';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useRelationshipDetail, useSharingSummary } from '@/features/coaching/coachingQueries';
import { WorkoutButton, WorkoutCard, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { formatTimezoneDisplay } from '@/features/shared/timezoneUtils';
import { createCommandKey } from '@/services/coachingApi';
import { workoutRecurrenceApi } from '@/services/workoutRecurrenceApi';
import { ApiError } from '@/types/auth';
import type { RecurrenceDecision, RecurrencePeriod, RecurrenceSeries, RecurrenceVersionCommand } from '@/types/workoutRecurrence';
import { recurrenceStatus } from './RecurrenceListScreen';
import { recurrenceKeys, useSeriesDetail, useSeriesPeriods } from './workoutRecurrenceQueries';

const outcomeLabels: Record<RecurrencePeriod['outcome'], string> = {
  CREATED: 'Đã tạo lịch', DST_GAP: 'Giờ địa phương không tồn tại (DST)',
  DST_AMBIGUOUS: 'Giờ bị trùng khi đổi giờ mùa hè. Hãy chọn lại giờ.',
  INVALID_INTERVAL: 'Khoảng thời gian không hợp lệ', SKIPPED_OVERLAP: 'Bỏ qua vì trùng lịch',
  SKIPPED_UNKNOWN_END: 'Bỏ qua vì lịch cũ chưa biết giờ kết thúc',
  SKIPPED_DUPLICATE: 'Bỏ qua vì buổi nguồn và thời điểm đã được tạo',
};
type Action = 'ACCEPT' | 'REJECT' | 'STOP' | 'WITHDRAW';
type Command = { action: Action; seriesId: string; body: RecurrenceDecision | RecurrenceVersionCommand };

export function StudentRecurrenceDetailScreen({ seriesId }: { seriesId: string }) {
  const { user, activeCapability } = useAuth();
  return <RecurrenceDetail seriesId={seriesId} actorId={user?.id ?? ''}
    allowed={activeCapability === 'STUDENT' && !!user?.capabilities?.hasStudentProfile} />;
}

export function TrainerRecurrenceDetailScreen({ relationshipId, seriesId }: { relationshipId: string; seriesId: string }) {
  const { user, activeCapability } = useAuth();
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const sharingQuery = useSharingSummary(relationshipId);
  const relationship = relationshipQuery.data?.relationship;
  const grant = sharingQuery.data?.items.find(item => item.dataScope === 'WORKOUT_PLAN');
  const allowed = activeCapability === 'TRAINER' && relationship?.trainerId === user?.id && relationship?.status === 'ACTIVE'
    && grant?.state === 'ALLOWED' && ['VIEW', 'CONTRIBUTE', 'MANAGE'].includes(grant.accessLevel ?? '');
  const canWithdraw = allowed && ['CONTRIBUTE', 'MANAGE'].includes(grant?.accessLevel ?? '');
  return <RecurrenceDetail seriesId={seriesId} actorId={user?.id ?? ''} allowed={allowed} canWithdraw={canWithdraw}
    trainerStudentId={relationship?.studentId} relationshipId={relationshipId} />;
}

function RecurrenceDetail({ seriesId, actorId, allowed, canWithdraw, trainerStudentId, relationshipId }: {
  seriesId: string; actorId: string; allowed: boolean; canWithdraw?: boolean; trainerStudentId?: string; relationshipId?: string;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const [concealed, setConcealed] = useState(false);
  const [reviewedVersion, setReviewedVersion] = useState<number>();
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [pending, setPending] = useState<Command | null>(null);
  const [message, setMessage] = useState('');
  const submitting = useRef(false);
  const query = useSeriesDetail(actorId, seriesId, allowed && !concealed);
  const periods = useSeriesPeriods(actorId, seriesId, allowed && !concealed && !!query.data);
  const value = query.data;
  const blocked = useProposalAcceptance(allowed && !relationshipId && !concealed ? actorId : '', value);
  const denied = [query.error, periods.error].some(error => error instanceof ApiError && [403, 404].includes(error.status));
  useEffect(() => {
    if (!denied || !actorId) return;
    client.removeQueries({ queryKey: relationshipId && trainerStudentId
      ? recurrenceKeys.trainer(actorId, trainerStudentId) : recurrenceKeys.student(actorId) });
    client.removeQueries({ queryKey: recurrenceKeys.detail(actorId, seriesId) });
    queueMicrotask(() => setConcealed(true));
  }, [actorId, client, denied, relationshipId, seriesId, trainerStudentId]);
  const refresh = async () => {
    void invalidatePlanner(client);
    void client.invalidateQueries({ queryKey: ['planned-workouts'] });
    await client.invalidateQueries({ queryKey: recurrenceKeys.detail(actorId, seriesId) });
    await client.invalidateQueries({ queryKey: relationshipId && trainerStudentId
      ? recurrenceKeys.trainer(actorId, trainerStudentId) : recurrenceKeys.student(actorId) });
  };
  const mutation = useMutation({
    mutationFn: ({ action, seriesId: id, body }: Command) => action === 'STOP'
      ? workoutRecurrenceApi.stop(id, body as RecurrenceVersionCommand)
      : action === 'WITHDRAW' ? workoutRecurrenceApi.withdraw(id, body as RecurrenceVersionCommand)
        : workoutRecurrenceApi.decide(id, body as RecurrenceDecision),
    onSuccess: async result => {
      setPending(null); setConfirm(null); setMessage('');
      client.setQueryData(recurrenceKeys.detail(actorId, seriesId), result);
      await refresh();
    },
    onError: async reason => {
      const status = reason instanceof ApiError ? reason.status : undefined;
      if (status === 409) {
        setPending(null); setConfirm(null);
        setMessage('Series đã thay đổi. Tải lại và quyết định lại trên phiên bản mới.');
        await refresh();
      } else if (status === 403 || status === 404) {
        setPending(null); setConfirm(null); setConcealed(true);
        client.removeQueries({ queryKey: recurrenceKeys.detail(actorId, seriesId) });
        if (trainerStudentId) client.removeQueries({ queryKey: recurrenceKeys.trainer(actorId, trainerStudentId) });
        setMessage('Không còn quyền xem lịch lặp này.');
      } else {
        setMessage('Không thể gửi. Nếu kết quả mạng chưa rõ, thử lại cùng yêu cầu.');
        if (status !== 0 && status !== undefined && status < 500) setPending(null);
      }
    },
    onSettled: () => { submitting.current = false; },
  });
  const send = () => {
    if (!value || reviewedVersion !== value.seriesVersion || !confirm || (confirm === 'ACCEPT' && !!blocked) || submitting.current || mutation.isPending || concealed) return;
    const command = pending?.action === confirm ? pending : {
      seriesId, action: confirm,
      body: confirm === 'ACCEPT' || confirm === 'REJECT'
        ? { expectedSeriesVersion: value.seriesVersion, decision: confirm, commandKey: createCommandKey() }
        : { expectedSeriesVersion: value.seriesVersion, commandKey: createCommandKey() },
    };
    setPending(command); setMessage(''); submitting.current = true; mutation.mutate(command);
  };
  const open = (action: Action) => { if (action === 'ACCEPT' && blocked) return; setReviewedVersion(value?.seriesVersion); setPending(null); setConfirm(action); setMessage(''); };
  const series = value as RecurrenceSeries | undefined;
  return <ScrollView testID="recurrence-detail-screen" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={styles.content}>
    <CoachHeading title="Chi tiết lịch tập lặp" back="/personalize" />
    {!allowed || concealed ? <WorkoutState title="Không thể xem lịch lặp" message="Quyền xem hiện hành không còn hiệu lực." /> : <>
      {query.isPending ? <WorkoutState busy title="Đang tải lịch lặp" message="Vui lòng chờ." /> : null}
      {query.isError ? <WorkoutState title="Không thể tải lịch lặp" message="Kiểm tra kết nối hoặc quyền truy cập." onRetry={() => query.refetch()} /> : null}
      {series && !query.isError ? <>
        <WorkoutCard>
          <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>{series.status === 'PENDING' ? (relationshipId ? 'Chờ học viên xác nhận' : 'Chờ bạn xác nhận') : recurrenceStatus[series.status]}</Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>Bắt đầu từ {series.mondayAnchorDate.split('-').reverse().join('/')} · {formatTimezoneDisplay(series.timezone)}</Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>{series.planWeeks === 1 ? 'Hằng tuần' : 'Lặp mỗi ' + series.planWeeks + ' tuần'}</Text>
          <SeriesSummary series={series} actor={actorId} trainer={!!relationshipId} />
        </WorkoutCard>
        {!relationshipId && series.status === 'PENDING' && blocked ? <Text accessibilityRole="alert" style={{color:theme.textSecondary}}>{blocked}</Text> : null}
        {!relationshipId && series.status === 'PENDING' ? <View style={styles.row}>
          <WorkoutButton testID="series-accept" disabled={!!blocked} label="Chấp nhận lịch lặp" onPress={() => open('ACCEPT')} />
          <WorkoutButton testID="series-reject" label="Từ chối" secondary onPress={() => open('REJECT')} />
        </View> : null}
        {!relationshipId && ['ACTIVE', 'PAUSED_SOURCE'].includes(series.status)
          ? <WorkoutButton testID="series-stop" label="Dừng tạo kỳ mới" danger onPress={() => open('STOP')} /> : null}
        {!relationshipId && series.status === 'PAUSED_SOURCE' ? <WorkoutButton testID="series-reconfirm-source"
          label="Xem kế hoạch hiện hành để xác nhận lịch lặp mới" secondary
          onPress={() => router.push(`/workout-plans/${series.planId}/series` as never)} /> : null}
        {relationshipId && canWithdraw && series.status === 'PENDING'
          ? <WorkoutButton testID="series-withdraw" label="Rút đề xuất" secondary onPress={() => open('WITHDRAW')} /> : null}
        {confirm && reviewedVersion === series.seriesVersion ? <WorkoutCard testID="series-command-confirmation">
          <Text accessibilityRole="alert" style={[styles.h2, { color: theme.textPrimary }]}>Xác nhận {confirm === 'ACCEPT' ? 'chấp nhận lịch lặp' : confirm === 'REJECT' ? 'từ chối' : confirm === 'STOP' ? 'dừng lịch lặp' : 'rút đề xuất'}?</Text>
          {confirm === 'ACCEPT' && blocked ? <Text accessibilityRole="alert" style={{color:theme.textSecondary}}>{blocked}</Text> : null}
          <View style={styles.row}><WorkoutButton label="Xem lại" secondary onPress={() => { setConfirm(null); setPending(null); }} />
            <WorkoutButton testID="series-confirm-command" label="Xác nhận" busy={mutation.isPending} disabled={(confirm === 'ACCEPT' && !!blocked) || mutation.isPending} onPress={send} /></View>
        </WorkoutCard> : null}
        {periods.data?.pages.some(page => page.items.length) ? <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>Các buổi theo lịch</Text> : null}
        {periods.isPending ? <WorkoutState busy title="Đang tải từng kỳ" message="Vui lòng chờ." /> : null}
        {periods.isError ? <WorkoutState title="Không thể tải từng kỳ" message="Kiểm tra kết nối hoặc quyền truy cập." onRetry={() => periods.refetch()} /> : null}
        {periods.data?.pages.flatMap(page => page.items).map(period => <WorkoutCard key={period.periodId} testID={`series-period-${period.periodId}`}>
          <Text style={[styles.label, { color: theme.textPrimary }]}>{outcomeLabels[period.outcome]}</Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>{localRange(period.localStart, period.localEnd)}</Text>
          {period.occurrenceId && !relationshipId ? <WorkoutButton label="Xem buổi đã tạo" secondary onPress={() => router.push(`/workouts/schedule/${period.occurrenceId}` as never)} /> : null}
          {!relationshipId && ['DST_GAP', 'DST_AMBIGUOUS'].includes(period.outcome) ? <WorkoutButton
            testID={`series-manual-time-${period.periodId}`} label="Chọn lại giờ cho buổi này" secondary
            onPress={() => router.push(`/workout-plans/${series.planId}/schedule` as never)} /> : null}
        </WorkoutCard>)}
        {periods.hasNextPage ? <WorkoutButton label={periods.isFetchingNextPage ? 'Đang tải thêm' : 'Tải thêm kỳ'} secondary
          busy={periods.isFetchingNextPage} disabled={periods.isFetchingNextPage} onPress={() => periods.fetchNextPage()} /> : null}
      </> : null}
    </>}
    {message ? <WorkoutState testID="series-command-error" title="Cần kiểm tra lại" message={message} onRetry={pending ? send : undefined} /> : null}
  </ScrollView>;
}

function SeriesSummary({series, actor, trainer}: {series: RecurrenceSeries; actor: string; trainer: boolean}) {
  const participants = useParticipants(actor, trainer || !!series.proposingTrainerId);
  const person = participants.data?.find(row => row.studentId === series.studentId &&
    row.trainerId === (trainer ? actor : series.proposingTrainerId))?.counterparty;
  const plan = useWorkoutPlan(series.studentId, series.planId, true);
  const source = useWorkoutPlanVersion(series.studentId, series.planId, series.sourcePlanVersionId, true);
  const sessions = source.isError ? [] : source.data?.sessions ?? [];
  return <>
    {trainer || series.proposingTrainerId ? <SchedulePerson coach={!trainer} name={person?.displayName} /> : null}
    {!plan.isError && plan.data?.plan.name ? <Text>{plan.data.plan.name}</Text> : null}
    {[...series.items].sort((a,b) => String(a.firstLocalStart).localeCompare(String(b.firstLocalStart))).map(item =>
      <View key={item.planSessionId}>
        <Text>{sessions.find(session => session.id === item.planSessionId)?.name || 'Buổi tập'}</Text>
        <Text>{weeklySlot(item.firstLocalStart, item.firstLocalEnd)}</Text>
      </View>)}
  </>;
}
