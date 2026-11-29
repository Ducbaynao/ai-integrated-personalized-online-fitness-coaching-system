import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { StudentChatbotTabScreen } from '@/features/daily-diary/StudentChatbotTabScreen';

export default function ChatbotRoute() {
  const { user, activeCapability, isLoading } = useAuth();
  if (isLoading) return null;
  if (activeCapability !== 'STUDENT' || !user?.capabilities?.hasStudentProfile) {
    return <Redirect href="/(app)" />;
  }
  return <StudentChatbotTabScreen />;
}
