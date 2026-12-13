import React from 'react';
import { useLocalSearchParams, Redirect } from 'expo-router';
import { TrainerWorkoutHistory } from '@/features/coaching/TrainerWorkoutHistory';
import { normalizeCoachingId } from '@/services/coachingApi';

export default function HistoryRoute() {
  const params = useLocalSearchParams();
  const relationshipId = normalizeCoachingId(params.relationshipId);
  const executionId = normalizeCoachingId(params.executionId);
  if (!relationshipId || !executionId) return <Redirect href="/coaching" />;
  return <TrainerWorkoutHistory relationshipId={relationshipId} executionId={executionId} />;
}
