import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { normalizeCoachingId } from '@/services/coachingApi';
import { TrainerWorkoutHistoryScreen } from '@/features/workout-execution/TrainerWorkoutHistoryScreen';

export default function TrainerWorkoutHistoryRoute() {
  const { relationshipId: rawId } = useLocalSearchParams<{ relationshipId?: string }>();
  const relationshipId = normalizeCoachingId(rawId);
  if (!relationshipId) return <Redirect href={'/(app)/coaching' as never} />;
  return <TrainerWorkoutHistoryScreen key={relationshipId} relationshipId={relationshipId} />;
}
