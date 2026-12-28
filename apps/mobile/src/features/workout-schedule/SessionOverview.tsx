import { Pressable, Text, View } from '@/design-system/surfaces';
import moment from 'moment-timezone';

import { useRouter } from 'expo-router';
import { AppIcon } from '@/design-system/components/AppIcon';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { PlannedWorkoutOccurrence } from '@/types/workoutSchedule';
import { useWorkoutPlanVersion } from '../workout-plan/workoutPlanQueries';
import { ExerciseImage } from '../exercise/components/ExerciseImage';
import { ProposalDate } from '../workout-schedule-proposals/ProposalDate';
import { scheduleSummary } from './scheduleSummary';
import { plannedWorkoutStatusLabels } from './scheduleDisplay';

export function SessionOverview({item, onOpen}: {item: PlannedWorkoutOccurrence; onOpen?: () => void}) {
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const title = item.sessionSummary?.name?.trim() || item.planSummary?.planName || 'Buổi tập theo lịch';
  const day = moment.tz(item.plannedStartAt,item.timezone || 'UTC');
  const today = moment.tz(item.timezone || 'UTC');
  const label = item.status === 'SCHEDULED' && day.isSame(today,'day') ? 'Hôm nay' :
    item.status === 'SCHEDULED' && day.isAfter(today,'day') ? 'Sắp tới' : plannedWorkoutStatusLabels[item.status];
  const [date, ...time] = scheduleSummary(item.plannedStartAt, item.plannedEndAt, item.timezone).split(' · ');
  const info = <View style={{flexDirection:'row', alignItems:'center', gap:12}}>
    <ProposalDate start={item.plannedStartAt} zone={item.timezone} />
    <View style={{flex:1, gap:5}}>
      <Text style={{fontWeight:'600', fontSize:16, color:theme.textPrimary}}>{title}</Text>
      {!onOpen && item.planSummary?.planName && item.sessionSummary &&
        <Text style={{color:theme.textSecondary}}>{item.planSummary.planName.trim() === title ?
          'Buổi ' + item.sessionSummary.sequenceNumber : item.planSummary.planName}</Text>}
      {!onOpen && !item.planSummary?.planName && <Text style={{color:theme.textSecondary}}>Chưa có tên kế hoạch</Text>}
      <Text style={{color:theme.textSecondary}}>{date}</Text>
      {time.length > 0 && <Text style={{color:theme.textPrimary}}>{time.join(' · ')}</Text>}
      <Text style={{alignSelf:'flex-start', color:theme.primary, backgroundColor:theme.brandSoft,
        paddingVertical:4, paddingHorizontal:8, borderRadius:8}}>{label}</Text>
    </View>
    {onOpen && <AppIcon name="chevron" color={theme.textSecondary} />}
  </View>;
  return onOpen ? <Pressable accessibilityRole="button" testID={'schedule-detail-' + item.occurrenceId}
    onPress={onOpen}>{info}</Pressable> : info;
}

export function SessionExercises({item}: {item: PlannedWorkoutOccurrence}) {
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const plan = item.planSummary;
  const query = useWorkoutPlanVersion(item.studentId, plan?.planId ?? '', plan?.planVersionId ?? '',
    !!plan?.planId && !!plan.planVersionId && !!item.sessionSummary?.planSessionId);
  if (!plan?.planId || !plan.planVersionId || !item.sessionSummary?.planSessionId) return null;
  if (query.isError) return <Pressable accessibilityRole="button" onPress={() => void query.refetch()}>
    <Text style={{color:theme.primary,padding:12}}>Thử tải lại bài tập</Text></Pressable>;
  const session = query.data?.sessions.find(s => s.id === item.sessionSummary?.planSessionId);
  if (!session?.prescriptions.length) return null;
  return <View style={{gap:10}}>
    <Text accessibilityRole="header" style={{fontWeight:'600',color:theme.textPrimary}}>Bài tập</Text>
    {session.prescriptions.slice().sort((a,b) => a.sequenceNumber-b.sequenceNumber).map(p => {
      const id = p.exercise.state === 'ACTIVE' ? p.exercise.exerciseId : null;
      const name = p.exercise.exerciseName || p.exercise.variationName || 'Bài tập';
      const detail = [p.targetSets != null && p.targetSets + ' hiệp', p.durationSeconds != null ?
        p.durationSeconds + ' giây' : p.targetRepsMin != null && p.targetRepsMin +
          (p.targetRepsMax && p.targetRepsMax !== p.targetRepsMin ? '–' + p.targetRepsMax : '') + ' lần'].filter(Boolean).join(' × ');
      return <View key={p.id} style={{flexDirection:'row', alignItems:'center', gap:12, padding:12,
        borderRadius:16, backgroundColor:theme.surface}}>
        {id && <ExerciseImage compact exerciseId={id} name={name} />}
        <Pressable style={{flex:1, minHeight:44, justifyContent:'center'}} disabled={!id}
          accessibilityRole={id ? 'button' : 'text'} onPress={() => id && router.push({pathname:'/(app)/exercises/[exerciseId]',params:{exerciseId:id}} as never)}>
          <Text style={{color:theme.textPrimary,fontWeight:'600'}}>{name}</Text>
          {!!detail && <Text style={{color:theme.textSecondary}}>{detail}</Text>}
        </Pressable>
        {id && <AppIcon name="chevron" color={theme.textSecondary} />}
      </View>;
    })}
  </View>;
}
