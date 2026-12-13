import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { normalizeCoachingId } from '@/services/coachingApi';
import { TrainerCreateScheduleProposalScreen } from '@/features/workout-schedule-proposals/TrainerCreateScheduleProposalScreen';

export default function TrainerCreateScheduleProposalRoute() {
  const { date, relationshipId: rawId } = useLocalSearchParams<{ date?: string; relationshipId?: string }>();
  const relationshipId = normalizeCoachingId(rawId);
  if (!relationshipId) return <Redirect href={'/(app)/coaching' as never} />;
  return <TrainerCreateScheduleProposalScreen key={JSON.stringify([relationshipId, date])} selectedDate={typeof date === "string" ? date : undefined} relationshipId={relationshipId} />;
}
