import { ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import { SchedulePerson } from '../workout-recurrence/SchedulePerson';
import { ScheduleTime, DurationChips } from '../workout-schedule-proposals/ScheduleTime';
import { DateInputField } from '@/components/ui/DateInputField';
import { scheduleSummary } from '../workout-schedule/scheduleSummary';
import { invalidatePlanner } from '@/features/shared/useCoachingRefresh';
import moment from 'moment-timezone';
import { CoachHeading, coachFrame } from '@/features/coaching/CoachHeading';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createCommandKey } from '@/services/coachingApi';
import { workoutScheduleChangeProposalApi } from '@/services/workoutScheduleChangeProposalApi';
import { WorkoutButton, WorkoutCard, WorkoutState, workoutStyles as styles } from '@/features/workout-plan/components/WorkoutUi';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { spacing } from '@/design-system/tokens/spacing';
import { formatTimezoneDisplay, resolveExistingRecordTimezone } from '@/features/shared/timezoneUtils';
import { ApiError } from '@/types/auth';
import type { WorkoutScheduleChangeDestination } from '@/types/workoutSchedule';
import type { CreateWorkoutScheduleChangeProposalRequest, WorkoutScheduleChangeType } from '@/types/workoutScheduleChangeProposal';
import { useTrainerWorkoutScheduleDetail, workoutScheduleQueryKeys } from '@/features/workout-schedule/workoutScheduleQueries';
import { plannedWorkoutStatusLabels } from '@/features/workout-schedule/scheduleDisplay';
import { validateScheduleDestination } from '@/features/workout-schedule/scheduleChange';
import { validProposalOffsets } from '@/features/workout-schedule-proposals/proposalTime';
import { changeProposalErrorMessage, changeTypeLabels } from './changeProposalPresentation';
import { workoutScheduleChangeProposalQueryKeys } from './workoutScheduleChangeProposalQueries';
import { useTrainerChangeProposalAuthority } from './useTrainerChangeProposalAuthority';

const EMPTY_DESTINATION: WorkoutScheduleChangeDestination = {
  timezone: '', localStart: '', localEnd: '', startUtcOffset: '', endUtcOffset: '',
};
type Command = { studentId: string; body: CreateWorkoutScheduleChangeProposalRequest };

export function TrainerCreateChangeProposalScreen({ relationshipId, occurrenceId }: { relationshipId: string; occurrenceId: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const authority = useTrainerChangeProposalAuthority(relationshipId);
  const query = useTrainerWorkoutScheduleDetail(authority.trainerId, authority.studentId, occurrenceId, authority.canContribute);
  const item = query.data?.studentId === authority.studentId ? query.data : null;
  const denied = query.error instanceof ApiError && [403, 404].includes(query.error.status);
  const [changeType, setChangeType] = useState<WorkoutScheduleChangeType | null>(null);
  const [destination, setDestination] = useState<WorkoutScheduleChangeDestination>(EMPTY_DESTINATION);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState(false);
  const [pending, setPending] = useState<Command | null>(null);
  const [needsReview, setNeedsReview] = useState(false);
  const [error, setError] = useState('');
  const [sourceVersion, setSourceVersion] = useState<number>();
  const scrollY = useRef(0);
  const form = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const inputs = useRef<Record<string, React.ComponentRef<typeof View> | null>>({});
  const stale = changeType && sourceVersion !== item?.occurrenceVersion;
  const submitting = useRef(false);

  useEffect(() => {
    if (denied) queueMicrotask(authority.deny);
  }, [authority.deny, denied]);

  const resetReview = () => { setPreview(false); setPending(null); setError(''); };
  const minutes = useRef(45);
  const editDestination = (patch: Partial<WorkoutScheduleChangeDestination>) => {
    setDestination(current => {
      const next = { ...current, ...patch };
      if (patch.localStart || patch.startUtcOffset) {
        const start = validProposalOffsets(next.timezone, next.localStart);
        const chosen = start.length === 1 ? start[0] : start.find(c => c.offset === next.startUtcOffset);
        if (chosen) Object.assign(next, endAfter(chosen.instant, next.timezone, minutes.current));
      }
      const starts = validProposalOffsets(next.timezone, next.localStart);
      const ends = validProposalOffsets(next.timezone, next.localEnd);
      return {
        ...next,
        startUtcOffset: starts.length === 1 ? starts[0].offset : next.startUtcOffset,
        endUtcOffset: ends.length === 1 ? ends[0].offset : next.endUtcOffset,
      };
    });
    resetReview();
  };
  const rescheduleSourceReady = Boolean(item?.planSummary?.planVersionId && item.sessionSummary?.planSessionId
    && item.localStart && item.localEnd && item.timezone && item.startUtcOffset && item.endUtcOffset
    && item.sessionSummary?.supervisionRequirement
    && (item.sessionSummary.supervisionRequirement !== 'COACH_REQUIRED' || item.linkedAppointmentId));
  const canSelect = Boolean(item?.status === 'SCHEDULED' && authority.canContribute);
  const validate = () => {
    if (stale) return "Lịch đã thay đổi. Chọn lại thao tác để xem giờ mới.";
    if (!canSelect || !item || !changeType) return 'Buổi tập hoặc quyền tạo đề xuất không còn phù hợp. Hãy tải lại lịch.';
    if (new Date(item.plannedStartAt).getTime() <= Date.now()) return 'Giờ bắt đầu hiện tại đã qua. Không thể tạo đề xuất thay đổi buổi này.';
    if (changeType === 'RESCHEDULE') {
      if (!rescheduleSourceReady) return 'Buổi này thiếu thông tin để đổi lịch.';
      const issue = validateScheduleDestination(destination);
      if (!issue && moment.parseZone(destination.localStart + destination.startUtcOffset).isSame(item.plannedStartAt)
        && moment.parseZone(destination.localEnd + destination.endUtcOffset).isSame(item.plannedEndAt)) return 'Hãy chọn giờ mới khác lịch hiện tại.';
      return issue;
    }
    return null;
  };
  const invalidPart = (issue: string) => issue.includes('kết thúc') ? 'End' : 'Start';
  const review = () => {
    const issue = validate();
    setError(issue ?? '');
    setPreview(!issue);
    if (!issue) form.current?.scrollTo?.({y:0, animated:false});
    setPending(null);
    if (issue) inputs.current[invalidPart(issue)]?.measureInWindow((_x, y) =>
      form.current?.scrollTo({ y: Math.max(0, scrollY.current + y - 60), animated: true }));
  };

  const mutation = useMutation({
    mutationFn: (command: Command) => workoutScheduleChangeProposalApi.create(command.studentId, command.body),
    onSuccess: async (result) => {
      setPending(null); setPreview(false); setError('');
      void invalidatePlanner(client);
      await client.invalidateQueries({ queryKey: workoutScheduleChangeProposalQueryKeys.trainer(authority.trainerId, authority.studentId) });
      AccessibilityInfo.announceForAccessibility('Đã gửi đề xuất. Học viên sẽ quyết định, lịch chưa thay đổi.');
      router.replace(`/coaching/${relationshipId}/change-proposals/${result.proposal.proposalId}` as never);
    },
    onError: async (cause) => {
      const status = cause instanceof ApiError ? cause.status : undefined;
      setError(changeProposalErrorMessage(cause));
      if (status === 403 || status === 404) { setPending(null); setPreview(false); authority.deny(); }
      else if (status === 409) {
        setPending(null); setPreview(false); setNeedsReview(true);
        void invalidatePlanner(client);
        await client.invalidateQueries({ queryKey: workoutScheduleQueryKeys.trainer(authority.trainerId, authority.studentId) });
        await query.refetch();
      } else if (status !== 0 && (status === undefined || status < 500)) setPending(null);
    },
    onSettled: () => { submitting.current = false; },
  });
  const send = () => {
    if (!item || !changeType || !preview || needsReview || submitting.current || mutation.isPending || query.isFetching || !authority.canContribute) return;
    const issue = validate();
    if (issue) { setError(issue); setPreview(false); setPending(null); return; }
    const command = pending ?? { studentId: authority.studentId, body: {
      occurrenceId: item.occurrenceId, expectedOccurrenceVersion: item.occurrenceVersion,
      changeType, ...(changeType === 'RESCHEDULE' ? { destination } : {}),
      reason: reason.trim() || null, commandKey: createCommandKey(),
    } };
    submitting.current = true; setPending(command); setError(''); mutation.mutate(command);
  };

  const heading = <CoachHeading title={preview ? 'Xem trước' : changeType === 'CANCEL' ? 'Hủy buổi tập' : 'Đổi lịch tập'} back={'/coaching/' + relationshipId + '/workout-schedule'} />;
  const state = (content: React.ReactNode) => <ScrollView contentContainerStyle={[styles.content, coachFrame]}>{heading}{content}</ScrollView>;
  if (authority.activeCapability !== 'TRAINER') return state(<WorkoutState title="Chỉ dành cho huấn luyện viên" message="Hãy chuyển sang hồ sơ huấn luyện viên." />);
  if (authority.relationshipQuery.isPending || authority.sharingQuery.isPending || authority.verifying)
    return state(<WorkoutState busy title="Đang kiểm tra quyền" message="Vui lòng chờ." />);
  if (!authority.canContribute || denied || authority.relationshipQuery.isError || authority.sharingQuery.isError)
    return state(<WorkoutState testID="create-change-denied" title="Không thể tạo đề xuất" message="Cần quan hệ hiện hành và quyền Đóng góp kế hoạch. Dữ liệu lịch đã lưu không được hiển thị." onRetry={authority.retry} />);

  return <ScrollView ref={form} onScroll={event => { scrollY.current = event.nativeEvent.contentOffset.y; }} testID="trainer-create-change-proposal" style={[styles.screen, { backgroundColor: theme.canvas }]} contentContainerStyle={[styles.content, coachFrame]}>
    {heading}
    {query.isPending ? <WorkoutState busy title="Đang tải buổi tập" message="Vui lòng chờ." /> : null}
    {query.isError && !denied ? <WorkoutState testID="create-change-error" title="Không thể tải buổi tập" message={changeProposalErrorMessage(query.error)} onRetry={() => query.refetch()} /> : null}
    {item && !query.isError ? <>
      <SchedulePerson coach={false} name={authority.relationship?.counterparty?.displayName} />
      {!preview && <>
      <WorkoutCard>
        <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>{item.sessionSummary?.name?.trim() || 'Buổi tập theo lịch'}</Text>
        <Text style={[styles.label, { color: theme.textPrimary }]}>{plannedWorkoutStatusLabels[item.status]}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>Lịch hiện tại · {scheduleSummary(item.plannedStartAt, item.plannedEndAt, item.timezone)}</Text>
        <Text style={[styles.body, { color: theme.textSecondary }]}>Lịch chỉ thay đổi khi học viên đồng ý.</Text>
      </WorkoutCard>
      {!canSelect ? <WorkoutState testID="create-change-ineligible" title="Không thể đề xuất từ buổi này" message="Chỉ có thể thay đổi buổi sắp tới khi còn quyền chỉnh sửa." /> : <>
        <View style={styles.row}>
          <WorkoutButton testID="select-change-reschedule" label="Đề xuất đổi lịch" secondary={changeType !== 'RESCHEDULE'} disabled={!rescheduleSourceReady}
            onPress={() => {
              if (changeType === 'RESCHEDULE' && !stale) return;
              setSourceVersion(item.occurrenceVersion);
              setChangeType('RESCHEDULE');
              const timezone = resolveExistingRecordTimezone(item.timezone);
              const start = moment(item.plannedStartAt).tz(timezone);
              minutes.current = item.plannedEndAt ? moment(item.plannedEndAt).diff(start, 'minutes') : 45;
              setDestination({ timezone, localStart: start.format('YYYY-MM-DDTHH:mm'), startUtcOffset: start.format('Z'),
                ...endAfter(start.valueOf(), timezone, minutes.current) });
              resetReview();
            }} />
          <WorkoutButton testID="select-change-cancel" label="Đề xuất hủy" secondary={changeType !== 'CANCEL'} onPress={() => { setSourceVersion(item.occurrenceVersion); setChangeType('CANCEL'); resetReview(); }} />
        </View>
        {!rescheduleSourceReady ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>
          {item.sessionSummary?.supervisionRequirement === 'COACH_REQUIRED'
            ? 'Buổi cần Huấn luyện viên giám sát nhưng không có liên kết lịch hẹn hiện hành; không thể đề xuất đổi lịch.'
            : 'Buổi tập thiếu thông tin để đổi lịch.'}
        </Text> : null}
        {changeType === 'RESCHEDULE' && rescheduleSourceReady ? <WorkoutCard testID="create-change-reschedule-form">
          <Text style={[styles.h2,{color:theme.textPrimary}]}>Lịch mới</Text>
          {item.linkedAppointmentId && <Text>Chọn giờ trong khoảng HLV đã xác nhận.</Text>}
          {stale && <Text accessibilityRole="alert">Lịch đã thay đổi. Chọn lại thao tác.</Text>}
          <DateInputField label="Ngày tập" testID="change-local-start-date" value={destination.localStart.slice(0,10)}
            onChange={date => editDestination({localStart:date + destination.localStart.slice(10),startUtcOffset:''})} />
          {destination.localEnd.slice(0,10) !== destination.localStart.slice(0,10) &&
            <DateInputField label="Ngày kết thúc" testID="change-local-end-date" value={destination.localEnd.slice(0,10)}
              onChange={date => editDestination({localEnd:date + destination.localEnd.slice(10),endUtcOffset:''})} />}
          <View style={{flexDirection:'row',gap:12}}>
            <ScheduleTime testID="change-local-start-time" label="Bắt đầu" value={destination.localStart.slice(11,16)}
              onChangeText={time => editDestination({localStart:destination.localStart.slice(0,11)+time,startUtcOffset:''})} />
            <ScheduleTime testID="change-local-end-time" label="Kết thúc" value={destination.localEnd.slice(11,16)}
              onChangeText={time => {
                const day = moment.utc(destination.localStart.slice(0,10)).add(time < destination.localStart.slice(11,16) ? 1 : 0,'day');
                editDestination({localEnd:day.format('YYYY-MM-DD')+'T'+time,endUtcOffset:''});
              }} />
          </View>
          <View style={{flexDirection:'row'}}>
            <DurationChips minutes={moment.parseZone(destination.localEnd + destination.endUtcOffset)
              .diff(moment.parseZone(destination.localStart + destination.startUtcOffset),'minutes')} onSelect={value => {
              const start = validProposalOffsets(destination.timezone,destination.localStart).find(c => c.offset === destination.startUtcOffset);
              if (!start) {setError('Chọn giờ bắt đầu hợp lệ.');return;}
              const end = moment.tz(start.instant,destination.timezone).add(value,'minutes');
              minutes.current = value;
              editDestination({localEnd:end.format('YYYY-MM-DDTHH:mm'),endUtcOffset:end.format('Z')});
            }} />
          </View>
          {destination.timezone !== 'Asia/Ho_Chi_Minh' ? <Text testID="change-timezone-display" style={{color:theme.textSecondary}}>{formatTimezoneDisplay(destination.timezone)}</Text> : null}
          {(['Start', 'End'] as const).map((part) => {
            const local = part === 'Start' ? destination.localStart : destination.localEnd;
            const offset = part === 'Start' ? destination.startUtcOffset : destination.endUtcOffset;
            const choices = validProposalOffsets(destination.timezone, local);
            return <View key={part} ref={el => { inputs.current[part] = el; }} style={{ gap: spacing.xs }}>
              {error && !needsReview && invalidPart(error) === part && !pending ? <Text accessibilityRole="alert">{error}</Text> : null}
              {!error && local && !choices.length ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.warningText }]}>Giờ không tồn tại trong múi giờ này hoặc sai định dạng.</Text> : null}
              {choices.length > 1 ? <Text style={[styles.body, { color: theme.textSecondary }]}>Giờ lặp khi đổi giờ mùa hè. Hãy chọn một trong hai mốc giờ.</Text> : null}
              <View style={styles.row}>{choices.length > 1 && choices.map((choice) => <WorkoutButton key={choice.offset} label={`UTC${choice.offset}`} secondary={offset !== choice.offset}
                onPress={() => editDestination(part === 'Start' ? { startUtcOffset: choice.offset } : { endUtcOffset: choice.offset })} />)}</View>
            </View>;
          })}
        </WorkoutCard> : null}
        {changeType ? <WorkoutCard>
          <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>Lý do đề xuất</Text>
          <TextInput testID="change-proposal-reason" accessibilityLabel="Lý do đề xuất thay đổi lịch" placeholder="Lý do (không bắt buộc)" multiline maxLength={1000} value={reason}
            onChangeText={(value) => { setReason(value); resetReview(); }} style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]} />
          <WorkoutButton testID="review-change-proposal" label="Xem trước đề xuất" disabled={mutation.isPending} onPress={review} />
        </WorkoutCard> : null}
      </>}
      </>}
        {preview && !canSelect && <WorkoutState title="Buổi tập đã thay đổi" message="Hãy mở lại lịch tập." />}
        {preview && changeType && canSelect ? <WorkoutCard testID="change-proposal-preview">
          <Text accessibilityRole="header" style={[styles.h2, { color: theme.textPrimary }]}>{item.sessionSummary?.name || item.planSummary?.planName || 'Buổi tập'}</Text>
          <Text style={{color:theme.textSecondary}}>{changeTypeLabels[changeType]} · {scheduleSummary(item.plannedStartAt,item.plannedEndAt,item.timezone)}</Text>
          {changeType === 'RESCHEDULE' ? <Text style={[styles.body, { color: theme.textPrimary }]}>Giờ đề xuất: {moment.utc(destination.localStart).format('DD/MM/YYYY · HH:mm')} – {moment.utc(destination.localEnd).format(destination.localEnd.slice(0,10) === destination.localStart.slice(0,10) ? 'HH:mm' : 'DD/MM/YYYY HH:mm')} · {moment.parseZone(destination.localEnd + destination.endUtcOffset).diff(moment.parseZone(destination.localStart + destination.startUtcOffset), 'minutes')} phút{destination.timezone !== 'Asia/Ho_Chi_Minh' ? ' · ' + formatTimezoneDisplay(destination.timezone) : ''}</Text> : null}
          {reason.trim() ? <Text style={[styles.body, { color: theme.textSecondary }]}>Lý do: {reason.trim()}</Text> : null}
          <WorkoutButton secondary label="Chỉnh sửa" disabled={mutation.isPending || !!pending} onPress={resetReview} />
          <WorkoutButton testID="confirm-create-change-proposal"  label="Gửi đề xuất cho Học viên" busy={mutation.isPending} disabled={mutation.isPending || needsReview || !!stale} onPress={send} />
        </WorkoutCard> : null}
      {needsReview ? <WorkoutState testID="create-change-review" title="Dữ liệu đã thay đổi" message="Buổi tập đã thay đổi. Kiểm tra lại trước khi gửi đề xuất." onRetry={() => { setNeedsReview(false); resetReview(); }} /> : null}
      {error && (changeType !== 'RESCHEDULE' || pending || preview || needsReview || !rescheduleSourceReady) ? <WorkoutState testID="create-change-action-error" title="Chưa thể tạo đề xuất" message={error} onRetry={pending && !needsReview ? send : undefined} /> : null}
    </> : null}
  </ScrollView>;
}

function endAfter(instant: number, zone: string, minutes: number) {
  const end = moment(instant).tz(zone).add(minutes, 'minutes');
  return {localEnd: end.format('YYYY-MM-DDTHH:mm'), endUtcOffset: end.format('Z')};
}
