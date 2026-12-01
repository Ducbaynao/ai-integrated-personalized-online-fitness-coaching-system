import React from 'react';
import { PersonalizationTabScreen } from '@/features/daily-diary/PersonalizationTabScreen';
import { useAuth } from '@/features/auth/AuthContext';
import { getAuthSessionBinding } from '@/services/apiClient';
export default function PersonalizeRoute() {
  const { user, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  return <PersonalizationTabScreen key={[user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch].join(':')} />;
}
