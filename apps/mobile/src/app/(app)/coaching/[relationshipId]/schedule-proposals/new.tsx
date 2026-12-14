import { LibraryProposal } from '@/features/workout-schedule-proposals/LibraryProposal';
import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { normalizeCoachingId } from '@/services/coachingApi';
import { TrainerCreateScheduleProposalScreen } from '@/features/workout-schedule-proposals/TrainerCreateScheduleProposalScreen';

export default function TrainerCreateScheduleProposalRoute() {
  const { date, revise, relationshipId: rawId } = useLocalSearchParams<{ date?: string; revise?: string; relationshipId?: string }>();
  const relationshipId = normalizeCoachingId(rawId);
  if (!relationshipId) return <Redirect href={'/(app)/coaching' as never} />;
  const revisionId = normalizeCoachingId(revise);
  if (revise !== undefined && !revisionId) return <Redirect href="/coaching" />;
  if (!revisionId) return <LibraryProposal key={relationshipId} relationshipId={relationshipId} date={typeof date === "string" ? date : undefined} />;
  return <TrainerCreateScheduleProposalScreen key={JSON.stringify([relationshipId, date, revisionId])} revisionId={revisionId || undefined} selectedDate={typeof date === "string" ? date : undefined} relationshipId={relationshipId} />;
}
