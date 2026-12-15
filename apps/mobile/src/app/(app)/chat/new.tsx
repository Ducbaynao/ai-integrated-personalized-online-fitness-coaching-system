import { useLocalSearchParams } from 'expo-router';
import { PeriodConversation } from '@/features/chat/ChatScreens';
import { useAuth } from '@/features/auth/AuthContext';
export default function NewChatRoute() {
  const { activeCapability } = useAuth();
  const { studentId, periodId, origin } = useLocalSearchParams<{ studentId: string; periodId?: string; origin?: string }>();
  return <PeriodConversation backLabel={origin === 'student' ? (activeCapability === 'TRAINER' ? 'Quay lại thông tin học viên' : 'Quay lại Huấn luyện cá nhân') : undefined} studentId={studentId} periodId={periodId} />;
}
