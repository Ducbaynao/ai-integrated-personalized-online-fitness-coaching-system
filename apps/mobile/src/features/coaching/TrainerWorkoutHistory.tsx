import React, { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AppButton } from '@/design-system/components/AppButton';
import { AppCard } from '@/design-system/components/AppCard';
import { getAuthSessionBinding } from '@/services/apiClient';
import { coachingApi } from '@/services/coachingApi';
import { useAuth } from '@/features/auth/AuthContext';
import { screenBack } from '@/features/shared/screenBack';
import { WorkoutHistoryScreen } from '@/features/workout-execution/WorkoutHistoryScreen';
import { WorkoutExecutionDetailScreen } from '@/features/workout-execution/WorkoutExecutionScreen';
import type { TrainerHistoryScope } from '@/features/workout-execution/workoutExecutionQueries';

type Props = { relationshipId: string; executionId?: string };

// The URL identifies the relationship, never the account whose logs should be fetched.
async function readAccess(actor: string, id: string): Promise<(TrainerHistoryScope & { validUntil: string | null }) | null> {
  const binding = getAuthSessionBinding();
  const { relationship: row, currentPeriod: period } = await coachingApi.getRelationship(id);
  if (!row || row.id !== id || row.trainerId !== actor || !row.studentId || row.studentId === actor ||
      row.status !== 'ACTIVE' || period?.mode !== 'HUMAN_COACH' ||
      period.relationshipId !== id || period.trainerId !== actor || period.endedAt) return null;
  const summary = await coachingApi.getSharingSummary(id);
  const grant = summary.items.find(item => item.dataScope === 'WORKOUT_HISTORY');
  if (summary.relationshipId !== id || summary.relationshipStatus !== 'ACTIVE' ||
      grant?.state !== 'ALLOWED' || grant.decision !== 'ALLOW' || !grant.historyFrom ||
      !grant.permissionId || grant.version === null || !grant.accessLevel) return null;
  return { ...binding, actor, student: row.studentId, relationship: id, period: period.id,
    grant: grant.permissionId, version: grant.version, from: grant.historyFrom,
    until: grant.historyUntil, validUntil: grant.validUntil };
}

export function TrainerWorkoutHistory(props: Props) {
  const { user, activeCapability } = useAuth();
  const [visible, setVisible] = useState(false);
  useFocusEffect(useCallback(() => {
    setVisible(AppState.currentState !== 'background');
    const subscription = AppState.addEventListener('change', state => setVisible(state === 'active'));
    return () => { subscription.remove(); setVisible(false); };
  }, []));
  if (!visible) return null;
  if (activeCapability !== 'TRAINER' || !user?.capabilities?.canCoach || user.status !== 'ACTIVE') {
    return <AccessState id={props.relationshipId} />;
  }
  return <AuthorizedHistory key={user.id + ':' + props.relationshipId} actor={user.id} {...props} />;
}

function AuthorizedHistory({ actor, relationshipId, executionId }: Props & { actor: string }) {
  const access = useQuery({
    queryKey: ['coaching', 'workout-access', actor, relationshipId, getAuthSessionBinding()],
    queryFn: () => readAccess(actor, relationshipId),
    staleTime: 0, gcTime: 0, retry: false, refetchOnMount: 'always', refetchInterval: 10000,
  });
  const scope = access.data;
  const [checkedAt, setCheckedAt] = useState(0);
  // If connectivity drops, close stale views even when the next permission check cannot finish.
  const expires = Math.min(scope?.validUntil ? Date.parse(scope.validUntil) : Infinity, access.dataUpdatedAt + 30000);
  useEffect(() => {
    if (!access.dataUpdatedAt || !Number.isFinite(expires) || expires <= checkedAt) return;
    const timer = setTimeout(() => setCheckedAt(Date.now()), Math.min(expires - Date.now(), 2147483647));
    return () => clearTimeout(timer);
  }, [expires, checkedAt, access.dataUpdatedAt]);
  if (access.isError || !access.isFetchedAfterMount || !scope || !(expires > Math.max(checkedAt, access.dataUpdatedAt))) {
    return <AccessState id={relationshipId} busy={access.isPending} failed={access.isError}
      retry={() => { void access.refetch(); }} />;
  }
  if (executionId) return <WorkoutExecutionDetailScreen scope={scope} executionId={executionId} />;
  return <SafeAreaView style={{ flex: 1 }}><WorkoutHistoryScreen scope={scope} /></SafeAreaView>;
}

function AccessState({ id, busy, failed, retry }: { id: string; busy?: boolean; failed?: boolean; retry?: () => void }) {
  const router = useRouter();
  return <SafeAreaView style={{ flex: 1 }}><View style={{ padding: 16, gap: 12 }}>
    <AppButton label="Quay lại" icon="back" variant="ghost" onPress={() => screenBack(router, `/coaching/${id}` as never)} />
    {busy ? <AppCard state="loading" title="Đang tải lịch sử" /> :
      <AppCard state={failed ? 'error' : 'info'} title={failed ? 'Chưa tải được lịch sử' : 'Chưa có quyền xem lịch sử'}
        message={failed ? 'Hãy kiểm tra kết nối và thử lại.' : 'Cần được chia sẻ lịch sử tập luyện trong khoảng thời gian này.'}
        onRetry={retry} />}
  </View></SafeAreaView>;
}
