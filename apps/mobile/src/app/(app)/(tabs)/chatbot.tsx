import React from 'react';
import { getAuthSessionBinding } from '@/services/apiClient';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { StudentChatbotTabScreen } from '@/features/daily-diary/StudentChatbotTabScreen';

export default function ChatbotRoute() {
  const { user, activeCapability, privateGate, isLoading } = useAuth();
  if (isLoading || privateGate) return null;
  if (!(activeCapability === 'STUDENT' ? user?.capabilities?.hasStudentProfile : activeCapability === 'TRAINER' && user?.capabilities?.hasTrainerProfile)) {
    return <Redirect href="/(app)/(tabs)" />;
  }
  const binding = getAuthSessionBinding();
  return <StudentChatbotTabScreen key={[user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch].join(':')} />;
}
