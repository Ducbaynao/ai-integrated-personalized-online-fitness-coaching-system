import React from 'react';
import { useRouter } from 'expo-router';
import { ApiError } from '@/types/auth';
import { useWorkoutPlans } from '@/features/workout-plan/workoutPlanQueries';
import { WorkoutButton, WorkoutCard, WorkoutState } from '@/features/workout-plan/components/WorkoutUi';

export function PlanAvailability({ student, relationshipId, manage }: {student:string; relationshipId:string; manage:boolean}) {
  const plans = useWorkoutPlans(student, true, student);
  const router = useRouter();
  const rows = plans.data?.pages.flatMap(page => page.items).filter(row => row.studentId === student) ?? [];
  const draft = rows.find(row => row.status === 'DRAFT');
  const paused = rows.find(row => row.status === 'PAUSED');
  if (plans.isPending) return <WorkoutState busy title="Đang kiểm tra kế hoạch" message="" />;
  if (plans.isError) return <WorkoutState title="Không thể tải kế hoạch" message={plans.error instanceof ApiError && [403,404].includes(plans.error.status) ? 'Hãy kiểm tra lại quan hệ và quyền xem kế hoạch.' : 'Kiểm tra kết nối và thử lại.'} onRetry={() => void plans.refetch()} />;
  const empty = !rows.length && !plans.hasNextPage;
  return <WorkoutCard>
    <WorkoutState title={empty ? 'Chưa có kế hoạch tập luyện' : draft ? 'Kế hoạch chưa phát hành' : paused ? 'Kế hoạch đang tạm dừng' : 'Chưa có kế hoạch còn hiệu lực'}
      message={empty ? 'Tạo kế hoạch trước khi xếp lịch cho học viên.' : 'Cần một phiên bản đang áp dụng để xếp lịch.'} />
    {empty && manage ? <WorkoutButton label="＋ Tạo kế hoạch" onPress={() => router.push(('/coaching/' + relationshipId + '/workout-plans/new') as never)} />
      : <WorkoutButton label="Xem chương trình tập" onPress={() => router.replace(('/coaching/' + relationshipId + '/program') as never)} />}
  </WorkoutCard>;
}
