import { LibraryProposal } from '@/features/workout-schedule-proposals/LibraryProposal';
import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { normalizeCoachingId } from '@/services/coachingApi';

export default function TrainerCreateScheduleProposalRoute() {
  const { date, revise, relationshipId: rawId } = useLocalSearchParams<{ date?: string; revise?: string; relationshipId?: string }>();
  const relationshipId = normalizeCoachingId(rawId);
  if (!relationshipId) return <Redirect href={'/(app)/coaching' as never} />;
  const revisionId = normalizeCoachingId(revise);
  if (revise !== undefined && !revisionId) return <Redirect href="/coaching" />;
  return <LibraryProposal key={JSON.stringify([relationshipId, revisionId])} revisionId={revisionId || undefined} relationshipId={relationshipId} date={typeof date === "string" ? date : undefined} />;
}
