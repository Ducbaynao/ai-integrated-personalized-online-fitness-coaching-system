import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { ProgressDashboardScreen } from '@/features/progress/ProgressDashboardScreen';

export default function StudentProgressRoute() {
  return <ProgressDashboardScreen photosOnly={useLocalSearchParams().section === 'photos'} />;
}
