import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { LegacyDailyDiaryScreen } from '@/features/daily-diary/LegacyDailyDiaryScreen';

// Compatibility entry while the owner decides where actual logging belongs in 3.10.
export default function DiaryRoute() {
  const { user, activeCapability } = useAuth();
  if (activeCapability !== 'STUDENT' || !user?.capabilities?.hasStudentProfile) return <Redirect href="/(app)/(tabs)" />;
  return <LegacyDailyDiaryScreen />;
}
