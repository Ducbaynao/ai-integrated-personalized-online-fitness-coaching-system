import { useLocalSearchParams } from 'expo-router';
import { ConversationScreen } from '@/features/chat/ChatScreens';
export default function NewChatRoute() {
  const { studentId, periodId } = useLocalSearchParams<{ studentId: string; periodId?: string }>();
  return <ConversationScreen key={studentId + (periodId ?? '')} studentId={studentId} expectedCoachingPeriodId={periodId} />;
}
