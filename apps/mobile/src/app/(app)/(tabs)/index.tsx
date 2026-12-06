import React from 'react';
import { StudentDailyDiaryHome } from '@/features/daily-diary/StudentDailyDiaryHome';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
import { TrainerHomeScreen } from '@/features/trainer/TrainerHomeScreen';

export default function AppHomeRoute() {
  const { user, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  const sessionKey = [user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch].join(':');
  if (activeCapability === 'TRAINER' && user?.capabilities?.hasTrainerProfile) {
    return <TrainerHomeScreen key={sessionKey} />;
  }
  return <StudentDailyDiaryHome key={sessionKey} />;
}
