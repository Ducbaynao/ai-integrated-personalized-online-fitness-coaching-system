import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { PlannerLibraryScreen } from '@/features/daily-diary/PlannerLibraryScreen';

export default function PlannerLibraryRoute() {
  const { user, activeCapability, isLoading } = useAuth();
  if (isLoading) return null;
  const canUsePlanner =
    (activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile)) ||
    (activeCapability === 'TRAINER' && Boolean(user?.capabilities?.canCoach));
  if (!canUsePlanner) {
    return <Redirect href="/(app)/(tabs)/personalize" />;
  }
  const binding = getAuthSessionBinding();
  return (
    <PlannerLibraryScreen
      key={[user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch].join(':')}
    />
  );
}
