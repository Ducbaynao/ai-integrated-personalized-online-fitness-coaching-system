import React from 'react';
import { StudentDailyDiaryHome } from '@/features/daily-diary/StudentDailyDiaryHome';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';


export default function AppHomeRoute() {
  const { user, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  const sessionKey = [user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch].join(':');
  return <StudentDailyDiaryHome key={sessionKey} />;
}
