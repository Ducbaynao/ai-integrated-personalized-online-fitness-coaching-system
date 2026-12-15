import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { StudentOnboardingScreen } from '@/features/student/StudentOnboardingScreen';

// Keep the conversation mounted while completing the existing personal profile.
export default function ChatProfileCompletion() {
  const { user, isLoading } = useAuth();
  const [owner] = React.useState(() => user?.capabilities?.hasTrainerProfile &&
    !user.capabilities.hasStudentProfile ? user.id : undefined);
  if (isLoading) return null;
  if (!owner || user?.id !== owner || !user.capabilities?.hasTrainerProfile) {
    return <Redirect href="/(app)/(tabs)/profile" />;
  }
  return <StudentOnboardingScreen fromChat />;
}
