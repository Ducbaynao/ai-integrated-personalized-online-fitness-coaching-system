import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { canAccessProgressSummary } from '@/features/auth/routeGuard';
import { ProgressSummaryScreen } from '@/features/progress-summary/ProgressSummaryScreen';

export default function StudentProgressSummaryRoute() {
  const { user, isLoading } = useAuth();
  const { studentId } = useLocalSearchParams<{ studentId?: string }>();

  if (isLoading) {
    return null;
  }

  if (!canAccessProgressSummary(user)) {
    return <Redirect href="/(app)/(tabs)" />;
  }

  return <ProgressSummaryScreen studentId={studentId} />;
}
