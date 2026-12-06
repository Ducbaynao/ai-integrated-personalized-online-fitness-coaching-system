import { useQuery } from '@tanstack/react-query';
import { getAuthSessionBinding } from '@/services/apiClient';
import { monthlyPlannerApi } from '@/services/monthlyPlannerApi';

export function useMonthlyPlannerMonth(actor: string, month: string, enabled: boolean) {
  const binding = getAuthSessionBinding();
  return useQuery({
    queryKey: ['monthly-planner-month', actor, binding.authEpoch, binding.capabilityEpoch, month],
    queryFn: () => monthlyPlannerApi.month(month, binding), enabled: Boolean(actor) && enabled, gcTime: 0,
  });
}
