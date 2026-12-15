import { queryReadScope } from '../shared/queryReadScope';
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

export function useActivePlannerSelection(actor: string, enabled: boolean) {
  const binding = getAuthSessionBinding();
  return useQuery({
    queryKey: ['monthly-planner-active-selection', actor, binding.authEpoch, binding.capabilityEpoch],
    queryFn: () => monthlyPlannerApi.activeSelection(binding), enabled: Boolean(actor) && enabled, gcTime: 0,
  });
}

export function useStudentWorkoutMonth(owner: string, studentId: string, month: string, zone: string, enabled: boolean) {
  const binding = getAuthSessionBinding();
  return useQuery({
    queryKey: ['planner-student-workouts', owner, studentId, month, zone, binding.authEpoch, binding.capabilityEpoch],
    enabled: enabled && !!studentId, gcTime: 0, retry: false, refetchInterval: 20000,
    queryFn: ({signal}) => monthlyPlannerApi.studentWorkouts(studentId, month, queryReadScope(binding, signal)),
  });
}
