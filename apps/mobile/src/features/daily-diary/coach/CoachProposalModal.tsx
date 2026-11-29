import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { useDiaryScope } from '../useDiaryScope';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { ApiError } from '@/types/auth';
import { createCommandKey } from '@/services/coachingApi';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { WorkoutScheduleProposal, WorkoutScheduleProposalDecisionResult } from '@/types/workoutScheduleProposal';
import { nutritionApi, NutritionStrategyProposal } from '@/features/nutrition/nutritionApi';
import { workoutPlanApi } from '@/services/workoutPlanApi';
import { shouldRetryQuery } from '@/services/queryClient';
import { formatTimezoneDisplay } from '@/features/shared/timezoneUtils';
import { formatProposalLocal, proposalErrorMessage } from '@/features/workout-schedule-proposals/proposalPresentation';
import { coachProposalDates } from '../coachWave5Data';
import { CoachCalendar, CoachModal, coachPalette as palette, coachStyles as styles } from './CoachUi';

export type CoachProposalKind = 'WORKOUT' | 'NUTRITION';
type Proposal = WorkoutScheduleProposal | NutritionStrategyProposal;
type Decision = 'ACCEPT' | 'REJECT';
type Intent = { decision: Decision; expectedProposalVersion: number; commandKey: string };

export function CoachProposalModal({ id, kind, relationshipId, periodId, trainerId, onClose, onApplied }: { id: string; kind: CoachProposalKind; relationshipId: string; periodId: string; trainerId: string; onClose: () => void; onApplied: (kind: CoachProposalKind, proposal: Proposal, accepted: boolean) => void }) {
  const { user } = useAuth(); const router = useRouter(); const client = useQueryClient();
  const isLive = useDiaryScope(`${user?.id}:${relationshipId}:${periodId}:${kind}:${id}`);
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const [error, setError] = useState(''); const [needsReview, setNeedsReview] = useState(false);
  const [intent, setRetryIntent] = useState<Readonly<Intent> | null>(null);
  const queryKey = ['coach-wave5', user?.id, relationshipId, periodId, kind, id];
  const query = useQuery<Proposal>({ queryKey, queryFn: async () => {
    if (!isLive()) throw new Error('Scope changed');
    return kind === 'WORKOUT' ? workoutScheduleProposalApi.detail(id) : nutritionApi.strategyProposal(id);
  }, retry: shouldRetryQuery, staleTime: 0 });
  const proposal = query.data;
  const workout = kind === 'WORKOUT' ? proposal as WorkoutScheduleProposal | undefined : undefined;
  const nutrition = kind === 'NUTRITION' ? proposal as NutritionStrategyProposal | undefined : undefined;
  const correctContext = proposal?.studentId === user?.id && proposal?.trainerId === trainerId
    && (!workout || workout.coachingPeriodId === periodId);
  const source = useQuery({ queryKey: ['coach-wave5', user?.id, 'version', workout?.sourcePlanVersionId], enabled: !!workout && correctContext && !query.isError, queryFn: () => workoutPlanApi.version(workout!.planId, workout!.sourcePlanVersionId), retry: shouldRetryQuery });
  const nutrients = useQuery({ queryKey: ['nutrition-target-nutrients'], enabled: !!nutrition && correctContext && !query.isError, queryFn: () => nutritionApi.targetNutrients(), retry: shouldRetryQuery });
  const dates = workout ? coachProposalDates(workout) : [];
  const [monthOverride, setMonth] = useState<string | null>(null);
  const month = monthOverride ?? dates[0]?.slice(0, 7) ?? workout?.weekAnchorDate.slice(0, 7) ?? new Date().toISOString().slice(0, 7);
  const [selected, setSelected] = useState('');
  const selectedItems = workout?.items.filter(item => item.localStart.slice(0, 10) === selected) ?? [];
  const title = workout?.sourcePlanName || nutrition?.title || (kind === 'WORKOUT' ? 'Đề xuất lịch tập' : 'Đề xuất dinh dưỡng');
  const version = workout?.proposalVersion ?? nutrition?.proposalVersion;
  const reviewable = workout ? !!source.data && workout.items.every(item => source.data.sessions.some(session => session.id === item.planSessionId)) : !!nutrition && !!nutrients.data && nutrition.targets.every(target => nutrients.data.some(item => item.id === target.nutrientId && item.defaultUnitId === target.unitId));
  const decision = async (choice: Decision) => {
    if (lock.current || !isLive() || !correctContext || query.isError || query.isFetching || needsReview || proposal?.status !== 'PENDING' || version === undefined) return;
    if (choice === 'ACCEPT' && !reviewable) return;
    if (intent && intent.decision !== choice) return;
    lock.current = true; setBusy(true); setError('');
    const command = intent ?? Object.freeze({ decision: choice, expectedProposalVersion: version, commandKey: createCommandKey() }); setRetryIntent(command);
    try {
      const result = kind === 'WORKOUT'
        ? await workoutScheduleProposalApi.decide(id, command, isLive)
        : await nutritionApi.decideStrategy(id, command, { shouldContinue: isLive });
      if (!isLive()) return;
      const saved = kind === 'WORKOUT' ? (result as WorkoutScheduleProposalDecisionResult).proposal : result as NutritionStrategyProposal;
      if (choice === 'ACCEPT' && kind === 'WORKOUT' && (!(result as WorkoutScheduleProposalDecisionResult).confirmedBatch || saved.status !== 'ACCEPTED')) throw new Error('Unconfirmed schedule result');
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
    {needsReview ? <AppButton isDark={false} label="Tải lại và xem đề xuất mới" onPress={review} /> : correctContext && proposal?.status === 'PENDING' && !query.isError ? <View style={styles.row}>
      <Text style={[styles.body, { flex: 1 }]}>{intent ? 'Thử lại đúng quyết định đang chờ.' : workout ? `Áp dụng toàn bộ ${workout.items.length} buổi? Không ghi nhật ký thực tế.` : 'Áp dụng mục tiêu dinh dưỡng? Không ghi bữa ăn.'}</Text>
      {(['REJECT','ACCEPT'] as const).map(choice => <Pressable key={choice} testID={'coach-proposal-' + choice.toLowerCase()} accessibilityRole="button" accessibilityLabel={choice === 'ACCEPT' ? 'Chấp nhận toàn bộ đề xuất' : 'Từ chối toàn bộ đề xuất'} disabled={busy || query.isFetching || choice === 'ACCEPT' && !reviewable || (!!intent && intent.decision !== choice)} onPress={() => { void decision(choice); }} style={[styles.iconButton, { backgroundColor: choice === 'ACCEPT' ? palette.primary : palette.dangerSurface, opacity: busy ? 0.5 : 1 }]}>{busy && intent?.decision === choice ? <ActivityIndicator color={choice === 'ACCEPT' ? palette.textOnPrimary : palette.dangerText} /> : <AppIcon name={choice === 'ACCEPT' ? 'check' : 'close'} color={choice === 'ACCEPT' ? palette.textOnPrimary : palette.dangerText} />}</Pressable>)}
    </View> : <Text style={styles.body}>{proposal?.status === 'ACCEPTED' ? 'Đã chấp nhận. Xem lịch sử tại các màn quản lý hiện có.' : 'Đề xuất này hiện không thể quyết định.'}</Text>}
  </>;
  return <CoachModal title={title} subtitle={workout?.trainerDisplayName ? 'ĐỀ XUẤT TỪ ' + workout.trainerDisplayName.toUpperCase() : 'ĐỀ XUẤT TỪ HUẤN LUYỆN VIÊN'} onClose={onClose} busy={busy} footer={footer} testID="coach-proposal-modal">
    {query.isPending ? <ActivityIndicator color={palette.primary} /> : query.isError ? <><Text accessibilityRole="alert" style={styles.error}>{proposalErrorMessage(query.error)}</Text><AppButton isDark={false} label="Thử tải lại đề xuất" onPress={() => { void query.refetch(); }} /></> : !correctContext ? <Text accessibilityRole="alert" style={styles.error}>Đề xuất không thuộc quan hệ huấn luyện hiện tại. Hãy mở lịch sử đề xuất để kiểm tra quyền xem.</Text> : <>
      {workout ? <>
        <Text style={styles.body}>Khung giờ của đề xuất: {formatTimezoneDisplay(workout.timezone)}. Quyết định áp dụng toàn bộ lịch, không chỉ ngày đang xem.</Text>
        <CoachCalendar month={month} dates={dates} selected={selected} onSelect={setSelected} onMonth={delta => { const [year, number] = month.split('-').map(Number); const next = new Date(year, number - 1 + delta, 1); setMonth(next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0')); }} />
        <Text style={styles.body}>Ngày đỏ có buổi tập được huấn luyện viên đề xuất.</Text>
        {!selected ? <Text style={styles.body}>Chọn một ngày màu đỏ để xem bài tập.</Text> : selectedItems.length === 0 ? <Text style={styles.body}>Huấn luyện viên chưa đề xuất buổi tập cho ngày này.</Text> : selectedItems.map(item => {
          const session = source.data?.sessions.find(session => session.id === item.planSessionId);
          return <View key={item.clientItemId} style={styles.card}>
            <Text style={styles.h2}>{item.sourceSessionName || 'Buổi tập được đề xuất'}</Text>
            <Text style={styles.body}>{formatProposalLocal(item.localStart, item.startUtcOffset, workout.timezone)} → {formatProposalLocal(item.localEnd, item.endUtcOffset, workout.timezone)}</Text>
            {item.sourceSessionFocus ? <Text style={styles.body}>{item.sourceSessionFocus}</Text> : null}
            {source.isPending ? <ActivityIndicator color={palette.primary} /> : source.isError ? <><Text style={styles.error}>Chưa tải được bài tập từ phiên bản kế hoạch nguồn.</Text><AppButton isDark={false} label="Thử tải lại bài tập" variant="secondary" onPress={() => { void source.refetch(); }} /></> : !session ? <Text style={styles.body}>Buổi nguồn hiện không khả dụng. Không dùng bài mẫu để thay thế.</Text> : session.prescriptions.map(prescription => <View key={prescription.id} style={{ gap: 4 }}>
              <Text style={styles.label}>{prescription.exercise.exerciseName || prescription.exercise.variationName || 'Bài tập chưa có tên'}</Text>
              <Text style={styles.body}>{prescription.targetSets === null ? 'Chưa kê số set' : prescription.targetSets + ' set'}{prescription.durationSeconds !== null ? ' · ' + prescription.durationSeconds + ' giây' : prescription.targetRepsMin !== null ? ' × ' + prescription.targetRepsMin + (prescription.targetRepsMax !== null && prescription.targetRepsMax !== prescription.targetRepsMin ? '–' + prescription.targetRepsMax : '') + ' lần' : ' · Chưa kê số lần'}{prescription.targetLoad !== null ? ' · Tải kê: ' + prescription.targetLoad + ' (nguồn chưa ghi đơn vị)' : ''}</Text>
              {prescription.exercise.state !== 'ACTIVE' ? <Text style={styles.body}>Bài nguồn hiện không còn trong catalog hoạt động; giữ nguyên tham chiếu lịch sử.</Text> : null}
            </View>)}
            {item.appointmentId ? <AppButton isDark={false} label="Xem lịch hẹn liên kết" variant="secondary" onPress={() => { onClose(); router.push(`/appointments/${item.appointmentId}` as never); }} /> : null}
          </View>;
        })}
        <View style={styles.card}><Text style={styles.h2}>Thông tin dinh dưỡng</Text><Text style={styles.body}>Chưa có nguồn thực đơn món ăn theo ngày trong đề xuất lịch tập này. Mục tiêu dinh dưỡng dùng đề xuất và quyết định riêng; chấp nhận lịch tập không áp dụng dinh dưỡng.</Text><AppButton isDark={false} label="Xem mục tiêu dinh dưỡng" variant="secondary" onPress={() => { onClose(); router.push('/nutrition/strategy' as never); }} /></View>
      </> : nutrition ? <>
        <Text style={styles.body}>Đề xuất mục tiêu dinh dưỡng riêng · Hiệu lực từ {nutrition.effectiveFrom} · {formatTimezoneDisplay(nutrition.timezone)}</Text>
        {nutrition.reason ? <Text style={styles.body}>{nutrition.reason}</Text> : null}
        {nutrients.isPending ? <ActivityIndicator color={palette.primary} /> : nutrients.isError ? <><Text style={styles.error}>Chưa tải được tên và đơn vị dinh dưỡng.</Text><AppButton isDark={false} label="Thử tải lại chỉ tiêu" onPress={() => { void nutrients.refetch(); }} /></> : nutrition.targets.map((target, index) => {
          const nutrient = nutrients.data?.find(item => item.id === target.nutrientId);
          return <View key={index} style={styles.card}><Text style={styles.label}>{nutrient?.name || 'Chỉ tiêu chưa có tên'}</Text><Text style={styles.body}>{target.targetAmount}{nutrient?.defaultUnitId === target.unitId ? ' ' + nutrient.unitSymbol : ' · Đơn vị chưa có nguồn hiển thị'} · {target.dayType === 'TRAINING_DAY' ? 'Ngày tập' : target.dayType === 'REST_DAY' ? 'Ngày nghỉ' : 'Mặc định'}</Text></View>;
        })}
        <Text style={styles.body}>Đây là mục tiêu, không phải bữa ăn đã ghi. Quyết định này độc lập với đề xuất lịch tập.</Text>
      </> : null}
    </>}
  </CoachModal>;
}
