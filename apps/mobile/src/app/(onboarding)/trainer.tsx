import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';

export default function LegacyOnboardingRoute() {
  const { user, isLoading } = useAuth();
  if (isLoading) return null;
  if (!user?.capabilities?.hasStudentProfile) return <Redirect href="/(onboarding)/student" />;
  return <Redirect href="/coach-application" />;
}
