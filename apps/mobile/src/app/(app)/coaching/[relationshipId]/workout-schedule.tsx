import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { normalizeCoachingId } from '@/services/coachingApi';
import { TrainerWorkoutScheduleScreen } from '@/features/workout-schedule/TrainerWorkoutScheduleScreen';

export default function TrainerWorkoutScheduleRoute() {
  const { mode, relationshipId: rawId } = useLocalSearchParams<{ mode?: string; relationshipId?: string }>();
  const relationshipId = normalizeCoachingId(rawId);
  if (!relationshipId) return <Redirect href={'/(app)/coaching' as never} />;
  return <TrainerWorkoutScheduleScreen key={JSON.stringify([relationshipId, mode])} pickChange={mode === "change"} relationshipId={relationshipId} />;
}
