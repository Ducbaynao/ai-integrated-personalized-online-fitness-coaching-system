import { useLocalSearchParams } from 'expo-router';
import { ConversationScreen } from '@/features/chat/ChatScreens';
export default function NewChatRoute() {
  const { studentId, periodId, origin } = useLocalSearchParams<{ studentId: string; periodId?: string; origin?: string }>();
  return <ConversationScreen backLabel={origin === 'student' ? 'Quay lại thông tin học viên' : undefined} key={studentId + (periodId ?? '')} studentId={studentId} expectedCoachingPeriodId={periodId} />;
}
