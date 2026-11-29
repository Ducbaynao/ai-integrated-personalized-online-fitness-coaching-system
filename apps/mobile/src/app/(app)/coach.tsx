import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { StudentCoachTabScreen } from '@/features/daily-diary/StudentCoachTabScreen';

export default function CoachTabRoute() {
  const { user, activeCapability, isLoading } = useAuth();
  if (isLoading) return null;
  if (activeCapability !== 'STUDENT' || !user?.capabilities?.hasStudentProfile) {
    return <Redirect href="/(app)" />;
  }
  return <StudentCoachTabScreen />;
}
