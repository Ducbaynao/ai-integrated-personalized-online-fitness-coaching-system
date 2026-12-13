import { useLocalSearchParams } from 'expo-router';
import { TrainerRecurrenceCreateScreen } from '@/features/workout-recurrence/RecurrenceCreateScreen';
export default function Screen() {
  const { date, relationshipId } = useLocalSearchParams<{ date?: string; relationshipId: string }>();
  return <TrainerRecurrenceCreateScreen key={JSON.stringify([relationshipId, date])} selectedDate={typeof date === "string" ? date : undefined} relationshipId={relationshipId ?? ''} />;
}
