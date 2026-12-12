import { useLocalSearchParams } from 'expo-router';
import { PeriodConversation } from '@/features/chat/ChatScreens';
export default function NewChatRoute() {
  const { studentId, periodId, origin } = useLocalSearchParams<{ studentId: string; periodId?: string; origin?: string }>();
  return <PeriodConversation backLabel={origin === 'student' ? 'Quay lại thông tin học viên' : undefined} studentId={studentId} periodId={periodId} />;
}
