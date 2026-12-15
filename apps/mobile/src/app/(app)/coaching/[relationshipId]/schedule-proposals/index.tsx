import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { normalizeCoachingId } from '@/services/coachingApi';
import { TrainerScheduleProposalsScreen } from '@/features/workout-schedule-proposals/TrainerScheduleProposalsScreen';

export default function TrainerScheduleProposalsRoute() {
  const { relationshipId: rawId, date } = useLocalSearchParams<{ relationshipId?: string; date?: string }>();
  const relationshipId = normalizeCoachingId(rawId);
  if (!relationshipId) return <Redirect href={'/(app)/coaching' as never} />;
  return <TrainerScheduleProposalsScreen relationshipId={relationshipId} date={typeof date === 'string' ? date : undefined} />;
}
