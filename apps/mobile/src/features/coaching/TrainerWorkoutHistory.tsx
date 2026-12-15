import React, { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePathname, useRouter } from 'expo-router';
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

import { MeasurementsScreen } from '@/features/measurements/MeasurementsScreen';

type Props = { relationshipId: string; executionId?: string; measurements?: boolean };

// The URL identifies the relationship, never the account whose logs should be fetched.
async function readAccess(actor: string, id: string, metrics = false): Promise<(TrainerHistoryScope & { validUntil: string | null }) | null> {
  const binding = getAuthSessionBinding();
  const { relationship: row, currentPeriod: period } = await coachingApi.getRelationship(id);
  if (!row || row.id !== id || row.trainerId !== actor || !row.studentId || row.studentId === actor ||
      row.status !== 'ACTIVE' || period?.mode !== 'HUMAN_COACH' ||
      period.relationshipId !== id || period.trainerId !== actor || period.endedAt) return null;
  const summary = await coachingApi.getSharingSummary(id);
  const grant = summary.items.find(item => item.dataScope === (metrics ? 'BODY_METRICS' : 'WORKOUT_HISTORY'));
  if (summary.relationshipId !== id || summary.relationshipStatus !== 'ACTIVE' ||
      grant?.state !== 'ALLOWED' || grant.decision !== 'ALLOW' || !grant.historyFrom ||
      !grant.accessLevel || !Number.isFinite(Date.parse(grant.historyFrom))) return null;
  // The server returns no grant identity for a period-bound default read.
  const implicit = grant.permissionId == null && grant.version == null &&
    grant.accessLevel === 'VIEW' && grant.validFrom === grant.historyFrom &&
    Date.parse(grant.historyFrom) === Date.parse(period.startedAt) &&
    !grant.historyUntil && !grant.validUntil;
  if (!implicit && (!grant.permissionId || grant.version == null)) return null;
  return { ...binding, actor, studentName: row.counterparty?.displayName, student: row.studentId, relationship: id, period: period.id,
    grant: grant.permissionId, version: grant.version, from: grant.historyFrom,
    until: grant.historyUntil, validUntil: grant.validUntil };
}

export function TrainerWorkoutHistory(props: Props) {
  const { user, activeCapability } = useAuth();
  const path = usePathname();
  const base = '/coaching/' + props.relationshipId + (props.measurements ? '/measurements' : '/workout-history');
  // Keep the list observer and ScrollView alive only underneath its own detail.
  const inScope = props.executionId ? path === base + '/' + props.executionId
    : path === base || (!props.measurements && path.startsWith(base + '/'));
  const [visible, setVisible] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setVisible(state === 'active'));
    return () => subscription.remove();
  }, []);
  if (!visible || !inScope) return null;
  if (activeCapability !== 'TRAINER' || !user?.capabilities?.canCoach || user.status !== 'ACTIVE') {
    return <AccessState metrics={props.measurements} id={props.relationshipId} />;
  }
  return <AuthorizedHistory key={user.id + ':' + props.relationshipId} actor={user.id} {...props} />;
}

function AuthorizedHistory({ actor, relationshipId, executionId, measurements }: Props & { actor: string }) {
  const access = useQuery({
    queryKey: ['coaching', measurements ? 'measurement-access' : 'workout-access', actor, relationshipId, getAuthSessionBinding()],
    queryFn: () => readAccess(actor, relationshipId, measurements),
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
    return <AccessState metrics={measurements} id={relationshipId} busy={access.isPending || (!access.isFetchedAfterMount && access.isFetching)} failed={access.isError && ![403, 404].includes(Number((access.error as {status?: number})?.status))}
      retry={() => { void access.refetch(); }} />;
  }
  if (measurements) return <MeasurementsScreen key={JSON.stringify(scope)} studentId={scope.student}
    studentName={scope.studentName} relationshipId={relationshipId} readOnly />;
  if (executionId) return <WorkoutExecutionDetailScreen scope={scope} executionId={executionId} />;
  return <SafeAreaView style={{ flex: 1 }}><WorkoutHistoryScreen scope={scope} /></SafeAreaView>;
}

function AccessState({ id, busy, failed, retry, metrics }: { metrics?: boolean; id: string; busy?: boolean; failed?: boolean; retry?: () => void }) {
  const router = useRouter();
  return <SafeAreaView style={{ flex: 1 }}><View style={{ padding: 16, gap: 12 }}>
    <AppButton label="Quay lại" icon="back" variant="ghost" onPress={() => screenBack(router, `/coaching/${id}${metrics ? "/progress" : ""}` as never)} />
    {busy ? <AppCard state="loading" title="Đang tải dữ liệu" /> :
      <AppCard state={failed ? 'error' : 'info'} title={failed ? 'Chưa tải được dữ liệu' : metrics ? 'Chưa có quyền xem số đo' : 'Chưa có quyền xem lịch sử'}
        message={failed ? 'Hãy kiểm tra kết nối và thử lại.' : undefined}
        onRetry={failed ? retry : undefined} />}
  </View></SafeAreaView>;
}
