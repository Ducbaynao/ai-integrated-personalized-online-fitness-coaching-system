import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { StudentCoachTabScreen } from '@/features/daily-diary/StudentCoachTabScreen';

export default function CoachTabRoute() {
  const { user, activeCapability, isLoading } = useAuth();
  if (isLoading) return null;
  if (activeCapability !== 'STUDENT' || !user?.capabilities?.hasStudentProfile) {
    return <Redirect href="/(app)/(tabs)" />;
  }
  const binding = getAuthSessionBinding();
  return <StudentCoachTabScreen key={user.id + ':' + binding.authEpoch + ':' + binding.capabilityEpoch} />;
}
