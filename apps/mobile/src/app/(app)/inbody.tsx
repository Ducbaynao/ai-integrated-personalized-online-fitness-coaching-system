import { InbodyBackdrop } from '@/features/measurements/InbodyBackdrop';
import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { InbodyScreen } from '@/features/measurements/InbodyScreen';

export default function InbodyRoute() {
  const { user, activeCapability, isLoading } = useAuth();
  if (isLoading) return null;
  if (activeCapability !== 'STUDENT' || !user?.capabilities?.hasStudentProfile) return <Redirect href="/profile" />;
  const binding = getAuthSessionBinding();
  return <InbodyBackdrop><InbodyScreen key={`${user.id}:${binding.authEpoch}:${binding.capabilityEpoch}`} /></InbodyBackdrop>;
}
