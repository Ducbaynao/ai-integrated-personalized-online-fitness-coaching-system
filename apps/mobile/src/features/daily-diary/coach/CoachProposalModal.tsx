import { useAppearance } from '@/design-system/appearance';
import { ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import { sessionTime } from '../../shared/sessionTime';
import React, { useRef, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '../useDiaryScope';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { ApiError } from '@/types/auth';
import { createCommandKey } from '@/services/coachingApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';
import { workoutPlanApi } from '@/services/workoutPlanApi';
import { shouldRetryQuery } from '@/services/queryClient';
import { formatTimezoneDisplay } from '@/features/shared/timezoneUtils';
import { proposalErrorMessage } from '@/features/workout-schedule-proposals/proposalPresentation';
import { coachProposalDates } from '../coachWave5Data';
import { CoachCalendar, CoachModal, coachPalette as palette, coachStyles as styles } from './CoachUi';

export type CoachProposalKind = 'WORKOUT';
type Proposal = WorkoutScheduleProposal;
type Decision = 'ACCEPT' | 'REJECT';
type Intent = { decision: Decision; expectedProposalVersion: number; commandKey: string };

export function CoachProposalModal({ id, kind, relationshipId, periodId, trainerId, onClose, onApplied }: { id: string; kind: CoachProposalKind; relationshipId: string; periodId: string; trainerId: string; onClose: () => void; onApplied: (kind: CoachProposalKind, proposal: Proposal, accepted: boolean) => void }) {
  const { dark: appearanceDark } = useAppearance();
  const { user } = useAuth(); const client = useQueryClient();
  const isLive = useDiaryScope(`${user?.id}:${relationshipId}:${periodId}:${kind}:${id}`);
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const [error, setError] = useState(''); const [needsReview, setNeedsReview] = useState(false);
  const [intent, setRetryIntent] = useState<Readonly<Intent> | null>(null);
  const queryKey = ['coach-wave5', user?.id, relationshipId, periodId, kind, id];
  const query = useQuery<Proposal>({ queryKey, queryFn: async () => {
    if (!isLive()) throw new Error('Scope changed');
    return workoutScheduleProposalApi.detail(id);
  }, retry: shouldRetryQuery, staleTime: 0 });
  const proposal = query.data;
  const workout = proposal;
  const correctContext = proposal?.studentId === user?.id && proposal?.trainerId === trainerId
    && (!workout || workout.coachingPeriodId === periodId);
  const source = useQuery({ queryKey: ['coach-wave5', user?.id, 'version', workout?.sourcePlanVersionId], enabled: !!workout && correctContext && !query.isError, queryFn: () => workoutPlanApi.version(workout!.planId, workout!.sourcePlanVersionId), retry: shouldRetryQuery });
  const dates = workout ? coachProposalDates(workout) : [];
  const [monthOverride, setMonth] = useState<string | null>(null);
  const month = monthOverride ?? dates[0]?.slice(0, 7) ?? workout?.weekAnchorDate.slice(0, 7) ?? new Date().toISOString().slice(0, 7);
  const [selected, setSelected] = useState('');
  const selectedItems = workout?.items.filter(item => item.localStart.slice(0, 10) === selected) ?? [];
  const title = workout?.sourcePlanName || 'Đề xuất lịch tập';
  const version = workout?.proposalVersion;
  const reviewable = !!workout && !!source.data && workout.items.every(item => source.data.sessions.some(session => session.id === item.planSessionId));
  const decision = async (choice: Decision) => {
    if (lock.current || !isLive() || !correctContext || query.isError || query.isFetching || needsReview || proposal?.status !== 'PENDING' || version === undefined) return;
    if (choice === 'ACCEPT' && !reviewable) return;
    if (intent && intent.decision !== choice) return;
    lock.current = true; setBusy(true); setError('');
    const command = intent ?? Object.freeze({ decision: choice, expectedProposalVersion: version, commandKey: createCommandKey() }); setRetryIntent(command);
    try {
      const result = await workoutScheduleProposalApi.decide(id, command, isLive);
      if (!isLive()) return;
      const saved = result.proposal;
      if (choice === 'ACCEPT' && (!(saved.libraryProgram ? result.savedTemplateId : result.confirmedBatch) || saved.status !== 'ACCEPTED')) throw new Error('Unconfirmed schedule result');
      if (saved.status !== (choice === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED')) throw new Error('Chưa xác nhận quyết định.');
      client.setQueryData(queryKey, saved); setRetryIntent(null);
      onApplied(kind, saved, choice === 'ACCEPT');
    } catch (failure) {
      if (!isLive()) return;
      setError(proposalErrorMessage(failure));
      const status = failure instanceof ApiError ? failure.status : undefined;
      if ([403,404,409].includes(status ?? -1)) { setRetryIntent(null); setNeedsReview(true); }
      else if (status && status >= 400 && status < 500 && ![408,429].includes(status)) setRetryIntent(null);
    } finally { lock.current = false; if (isLive()) setBusy(false); }
  };
  const review = async () => {
    if (lock.current || !isLive()) return;
    setError('');
    try { await query.refetch({ throwOnError: true }); if (isLive()) { setRetryIntent(null); setNeedsReview(false); } }
    catch (failure) { if (isLive()) setError(proposalErrorMessage(failure)); }
  };
  const footer = <>
    {!reviewable && proposal?.status === 'PENDING' ? <Text style={styles.body}>Cần tải đủ nội dung nguồn trước khi chấp nhận.</Text> : null}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    {needsReview ? <AppButton isDark={appearanceDark} label="Tải lại và xem đề xuất mới" onPress={review} /> : correctContext && proposal?.status === 'PENDING' && !query.isError ? <View style={styles.row}>
      <Text style={[styles.body, { flex: 1 }]}>{intent ? 'Thử lại đúng quyết định đang chờ.' : proposal.libraryProgram ? 'Nhận giáo án vào kho?' : `Áp dụng toàn bộ ${proposal.items.length} buổi? Các buổi đã tập vẫn được giữ nguyên.`}</Text>
      {(['REJECT','ACCEPT'] as const).map(choice => <Pressable key={choice} testID={'coach-proposal-' + choice.toLowerCase()} accessibilityRole="button" accessibilityLabel={choice === 'ACCEPT' ? proposal.libraryProgram ? 'Nhận vào kho' : 'Chấp nhận toàn bộ đề xuất' : 'Từ chối toàn bộ đề xuất'} disabled={busy || query.isFetching || choice === 'ACCEPT' && !reviewable || (!!intent && intent.decision !== choice)} onPress={() => { void decision(choice); }} style={[styles.iconButton, { backgroundColor: choice === 'ACCEPT' ? palette.primary : palette.dangerSurface, opacity: busy ? 0.5 : 1 }]}>{busy && intent?.decision === choice ? <ActivityIndicator color={choice === 'ACCEPT' ? palette.textOnPrimary : palette.dangerText} /> : <AppIcon name={choice === 'ACCEPT' ? 'check' : 'close'} color={choice === 'ACCEPT' ? palette.textOnPrimary : palette.dangerText} />}</Pressable>)}
    </View> : <Text style={styles.body}>{proposal?.status === 'ACCEPTED' ? proposal.libraryProgram ? (proposal.applied ? 'Đã áp dụng' : 'Đã lưu vào Kho giáo án') : 'Đã chấp nhận. Xem lịch sử tại các màn quản lý hiện có.' : 'Đề xuất này hiện không thể quyết định.'}</Text>}
  </>;
  return <CoachModal title={title} subtitle={workout?.trainerDisplayName ? 'ĐỀ XUẤT TỪ ' + workout.trainerDisplayName.toUpperCase() : 'ĐỀ XUẤT TỪ HUẤN LUYỆN VIÊN'} onClose={onClose} busy={busy} footer={footer} testID="coach-proposal-modal">
    {query.isPending ? <ActivityIndicator color={palette.primary} /> : query.isError ? <><Text accessibilityRole="alert" style={styles.error}>{proposalErrorMessage(query.error)}</Text><AppButton isDark={appearanceDark} label="Thử tải lại đề xuất" onPress={() => { void query.refetch(); }} /></> : !correctContext ? <Text accessibilityRole="alert" style={styles.error}>Đề xuất không thuộc quan hệ huấn luyện hiện tại. Hãy mở lịch sử đề xuất để kiểm tra quyền xem.</Text> : <>
      {workout ? <>
        <Text style={styles.body}>Khung giờ của đề xuất: {formatTimezoneDisplay(workout.timezone)}. Quyết định áp dụng toàn bộ lịch, không chỉ ngày đang xem.</Text>
        <CoachCalendar month={month} dates={dates} selected={selected} onSelect={setSelected} onMonth={delta => { const [year, number] = month.split('-').map(Number); const next = new Date(year, number - 1 + delta, 1); setMonth(next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0')); }} />
        <Text style={styles.body}>Ngày đỏ có buổi tập được huấn luyện viên đề xuất.</Text>
        {!selected ? <Text style={styles.body}>Chọn một ngày màu đỏ để xem bài tập.</Text> : selectedItems.length === 0 ? <Text style={styles.body}>Huấn luyện viên chưa đề xuất buổi tập cho ngày này.</Text> : selectedItems.map(item => {
          const session = source.data?.sessions.find(session => session.id === item.planSessionId);
          return <View key={item.clientItemId} style={styles.card}>
            <Text style={styles.h2}>{item.sourceSessionName || 'Buổi tập được đề xuất'}</Text>
            <Text style={styles.body}>{sessionTime(item.localStart.slice(0,16) + item.startUtcOffset, item.localEnd.slice(0,16) + item.endUtcOffset)}{item.coachRequired || item.appointmentId ? " · HLV giám sát" : ""}</Text>
            {item.sourceSessionFocus ? <Text style={styles.body}>{item.sourceSessionFocus}</Text> : null}
            {source.isPending ? <ActivityIndicator color={palette.primary} /> : source.isError ? <><Text style={styles.error}>Chưa tải được bài tập từ phiên bản kế hoạch nguồn.</Text><AppButton isDark={appearanceDark} label="Thử tải lại bài tập" variant="secondary" onPress={() => { void source.refetch(); }} /></> : !session ? <Text style={styles.body}>Buổi nguồn hiện không khả dụng. Không dùng bài mẫu để thay thế.</Text> : session.prescriptions.map(prescription => <View key={prescription.id} style={{ gap: 4 }}>
              <Text style={styles.label}>{prescription.exercise.exerciseName || prescription.exercise.variationName || 'Bài tập chưa có tên'}</Text>
              <Text style={styles.body}>{prescription.targetSets === null ? 'Chưa kê số set' : prescription.targetSets + ' set'}{prescription.durationSeconds !== null ? ' · ' + prescription.durationSeconds + ' giây' : prescription.targetRepsMin !== null ? ' × ' + prescription.targetRepsMin + (prescription.targetRepsMax !== null && prescription.targetRepsMax !== prescription.targetRepsMin ? '–' + prescription.targetRepsMax : '') + ' lần' : ' · Chưa kê số lần'}{prescription.targetLoad !== null ? ' · Tải kê: ' + prescription.targetLoad + ' (nguồn chưa ghi đơn vị)' : ''}</Text>
              {prescription.exercise.state !== 'ACTIVE' ? <Text style={styles.body}>Bài nguồn hiện không còn trong catalog hoạt động; giữ nguyên tham chiếu lịch sử.</Text> : null}
            </View>)}
          </View>;
        })}
      </> : null}
    </>}
  </CoachModal>;
}
