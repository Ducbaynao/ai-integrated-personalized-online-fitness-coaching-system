import { View } from '@/design-system/surfaces';
import { AppButton } from '@/design-system/components/AppButton';
import { usePlannerSession } from '@/features/daily-diary/PlannerSession';
import { getTodayInTimezone,resolveDiaryTimezone } from '@/features/daily-diary/dailyDiaryCalendar';
import { usePlannerRoster } from '@/features/daily-diary/plannerRoster';
import React from 'react';
import { StyleSheet } from 'react-native';
import { useLocalSearchParams,useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { ExerciseDetailScreen } from '@/features/exercise/ExerciseDetailScreen';
import {
  STUDENT_BOTTOM_NAV_CLEARANCE,
  StudentBottomNav,
} from '@/design-system/components/StudentBottomNav';

export default function ExerciseDetailRoute() {
  const { exerciseId,plannerActor,plannerTarget,plannerDate } = useLocalSearchParams<{
    exerciseId?: string | string[];plannerActor?:string;plannerTarget?:string;plannerDate?:string;
  }>();
  const { user, activeCapability,sessionCapability } = useAuth();
  const router=useRouter();
  const session=usePlannerSession();
  const valid=!!user && plannerActor===user.id && !!plannerDate && plannerDate===session?.focusDay &&
    (session.relationshipId||'')===(plannerTarget||'') && plannerDate>=getTodayInTimezone(resolveDiaryTimezone(user.timezone));
  const trainer=valid && !!plannerTarget && !!user.capabilities?.canCoach && (sessionCapability??activeCapability)==='TRAINER';
  const {current}=usePlannerRoster(user?.id??'',trainer,plannerTarget,false);
  const showStudentNav =
    activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);

  return (
    <View style={styles.root}>
      <ExerciseDetailScreen
        plannerAction={detail=>valid && (trainer ? current.isSuccess && current.data?.writable : !plannerTarget && showStudentNav && session.subject===user.id)
          ? <AppButton label={trainer?'Soạn đề xuất từ giáo án':'Thêm vào ngày '+plannerDate.split('-').reverse().join('/')}
              onPress={()=>{
                if(trainer) {
                  router.push(('/coaching/'+plannerTarget+'/schedule-proposals/new?date='+plannerDate) as never);
                } else {
                  session.setPendingExercise?.({actor:user.id,date:plannerDate,id:detail.id,name:detail.name});
                  router.dismissTo('/personalize' as never);
                }
              }}/> : null}
        libraryPresentation={showStudentNav}
        exerciseId={exerciseId}
        contentBottomInset={showStudentNav ? STUDENT_BOTTOM_NAV_CLEARANCE : 0}
      />
      {showStudentNav ? <StudentBottomNav activeTab="personalize" variant="light" allowActiveTabPress /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
