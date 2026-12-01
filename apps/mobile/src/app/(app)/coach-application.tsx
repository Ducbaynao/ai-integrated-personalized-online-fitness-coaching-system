import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { CoachApplicationPreview } from '@/features/trainer/CoachApplicationPreview';

export default function CoachApplicationRoute() {
  const { user, activeCapability, isLoading } = useAuth();
  if (isLoading) return null;
  if (activeCapability !== 'STUDENT' || !user?.capabilities?.hasStudentProfile) return <Redirect href="/profile" />;
  const binding = getAuthSessionBinding();
  return <CoachApplicationPreview key={`${user.id}:${binding.authEpoch}:${binding.capabilityEpoch}`} />;
}
