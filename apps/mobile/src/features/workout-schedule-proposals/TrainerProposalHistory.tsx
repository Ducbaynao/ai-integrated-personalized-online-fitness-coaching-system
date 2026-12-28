import { Pressable, Text, View } from '@/design-system/surfaces';

import { useRouter } from 'expo-router';
import moment from 'moment-timezone';
import { AppIcon } from '@/design-system/components/AppIcon';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { WorkoutState, WorkoutButton } from '../workout-plan/components/WorkoutUi';
import { useTrainerWorkoutScheduleChangeProposals } from '../workout-schedule-change-proposals/workoutScheduleChangeProposalQueries';
import { useTrainerWorkoutScheduleProposals } from './workoutScheduleProposalQueries';
import { proposalHistory } from './proposalHistory';

export function TrainerProposalHistory({trainer,student,relationshipId,zone}: {
  trainer:string; student:string; relationshipId:string; zone:string;
}) {
  const router = useRouter();
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const plans = useTrainerWorkoutScheduleProposals(trainer,student,undefined,true);
  const changes = useTrainerWorkoutScheduleChangeProposals(trainer,student,undefined,true);
  if (plans.isError || changes.isError) return <WorkoutState title="Chưa tải được lịch sử" message=""
    onRetry={() => {void plans.refetch();void changes.refetch();}} />;
  if (!plans.data || !changes.data) return <WorkoutState busy title="Đang tải lịch sử" message="" />;
  const rows = proposalHistory(plans.data.pages.flatMap(p => p.items),changes.data.pages.flatMap(p => p.items),trainer,student);
  const more = plans.hasNextPage || changes.hasNextPage;
  const busy = plans.isFetching || changes.isFetching;
  if (!more && !rows.length) return <WorkoutState testID="trainer-proposals-empty" title="Chưa có lịch sử đề xuất" message="" />;
  return <>
    {rows.map(row => <Pressable key={row.key} accessibilityRole="button"
      onPress={() => router.push(('/coaching/'+relationshipId+'/'+row.route) as never)}
      style={{padding:14, flexDirection:'row',gap:8,alignItems:'center',borderRadius:16,backgroundColor:theme.surface}}>
      <View style={{flex:1,gap:6}}>
        <Text style={{fontSize:16,fontWeight:'600',color:theme.textPrimary}}>{row.title}</Text>
        <Text style={{color:theme.primary}}>{row.label} · {moment.tz(row.at,zone).format('DD/MM/YYYY · HH:mm')}</Text>
        <Text style={{color:theme.textSecondary}}>{row.time}</Text>
      </View>
      <AppIcon name="chevron" color={theme.textSecondary} />
    </Pressable>)}
    {more && <WorkoutButton secondary busy={busy} disabled={busy} label="Tải thêm lịch sử" onPress={() => {
      if (plans.hasNextPage) void plans.fetchNextPage({cancelRefetch:false});
      if (changes.hasNextPage) void changes.fetchNextPage({cancelRefetch:false});
    }} />}
  </>;
}
