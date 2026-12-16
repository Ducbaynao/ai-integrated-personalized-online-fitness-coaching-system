import { useQuery } from '@tanstack/react-query';
import { getAuthSessionBinding } from '@/services/apiClient';
import { coachingApi } from '@/services/coachingApi';
import { assertQueryReadScope, queryReadScope } from '@/features/shared/queryReadScope';

type Source = {
  studentId: string;
  coachingPeriodId?: string | null;
  trainerId?: string | null;
  proposingTrainerId?: string | null;
  status: string;
};

export function useProposalAcceptance(actor: string, source?: Source | null) {
  const binding = getAuthSessionBinding();
  const trainer = source?.trainerId ?? source?.proposingTrainerId;
  const period = source?.coachingPeriodId;
  const enabled = !!actor && actor === source?.studentId && source.status === 'PENDING' && !!trainer && !!period;
  const access = useQuery({
    queryKey: ['proposal-acceptance', actor, binding.authEpoch, binding.capabilityEpoch, trainer, period],
    enabled, gcTime: 0, retry: false, refetchInterval: 15000, refetchOnMount: 'always',
    queryFn: async ({ signal }) => {
      const scope = queryReadScope(binding, signal);
      const { relationship: rel, currentPeriod: current } = await coachingApi.getCurrentContext(scope);
      assertQueryReadScope(scope);
      if (!rel || rel.status !== 'ACTIVE' || rel.studentId !== actor || rel.trainerId !== trainer ||
          !current || current.mode !== 'HUMAN_COACH' || current.endedAt || current.id !== period ||
          current.relationshipId !== rel.id || current.trainerId !== trainer) return 'inactive';
      const sharing = await coachingApi.getSharingSummary(rel.id, scope);
      assertQueryReadScope(scope);
      if (sharing.relationshipId !== rel.id || sharing.relationshipStatus !== 'ACTIVE') return 'inactive';
      const grant = sharing.items.find(item => item.dataScope === 'WORKOUT_PLAN');
      return grant?.state === 'ALLOWED' && (grant.accessLevel === 'CONTRIBUTE' || grant.accessLevel === 'MANAGE')
        ? 'allowed' : 'revoked';
    },
  });
  if (!enabled || access.data === 'inactive') return 'Đề xuất không thuộc kỳ huấn luyện hiện tại.';
  if (access.isError) return 'Chưa kiểm tra được quyền của HLV. Ứng dụng sẽ tự thử lại.';
  if (access.isPending || access.fetchStatus === 'paused') return 'Đang kiểm tra quyền của HLV…';
  if (access.data !== 'allowed') return 'HLV hiện không có quyền cập nhật lịch tập của bạn. Bạn có thể cấp lại quyền để chấp nhận đề xuất này.';
  return null;
}
