import React from 'react';
import { getAuthSessionBinding } from '@/services/apiClient';
import { ChatbotSessionProvider } from '@/features/chatbot/ChatbotSession';
import { PlannerSessionProvider } from '@/features/daily-diary/PlannerSession';
import { Redirect, Stack, useGlobalSearchParams, usePathname } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { canAccessMainApp, getAuthenticatedHomeRoute } from '@/features/auth/routeGuard';
import { parseCoachingQrUri } from '@/features/coaching/coachingQrCodec';
import { setPendingCoachingQrIntent } from '@/features/coaching/pendingQrIntent';
import { CoachRouteHeader, coachPathHasHeader, coachRouteNavigation } from '@/features/coaching/components/CoachRouteHeader';
import { colors } from '@/design-system/tokens/colors';
import { WorkspaceNavigationProvider, WorkspacePresentationProvider } from '@/design-system/WorkspacePresentation';

export default function AppLayout() {
  const { status, user, isLoading, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ c?: string; v?: string; targetRole?: string }>();

  if (isLoading) {
    return null;
  }

  if (status !== 'AUTHENTICATED') {
    if (pathname?.endsWith('/coaching/qr') && (typeof params.c === 'string' || typeof params.v === 'string')) {
      const rawUri = `ai-fitness-coaching://coaching/qr?v=${encodeURIComponent(params.v ?? '')}&c=${encodeURIComponent(params.c ?? '')}`;
      const parsed = parseCoachingQrUri(rawUri);
      if (parsed.ok) {
        const targetRole = params.targetRole === 'TRAINER' || params.targetRole === 'STUDENT' ? params.targetRole : undefined;
        setPendingCoachingQrIntent({ publicCode: parsed.publicCode, payloadVersion: parsed.payloadVersion, targetRole });
      }
    }
    return <Redirect href="/(auth)/sign-in" />;
  }

  // Redirect to onboarding purpose selection if user has no profiles
  if (!canAccessMainApp(user)) {
    return <Redirect href={getAuthenticatedHomeRoute(user) as any} />;
  }

  const sessionKey = [user?.id, activeCapability, binding.authEpoch, binding.capabilityEpoch].join(':');
  return (
    <ChatbotSessionProvider key={sessionKey}>
    <PlannerSessionProvider key={sessionKey}>
    <WorkspacePresentationProvider value={activeCapability === 'TRAINER' || pathname.startsWith('/coaching')}>
    <WorkspaceNavigationProvider value={coachPathHasHeader(pathname, activeCapability === 'TRAINER')}>
    <Stack
      screenOptions={({ route }) => {
        const navigation = coachRouteNavigation(route.name, route.params, activeCapability === 'TRAINER');
        return { headerShown: Boolean(navigation), contentStyle: { backgroundColor: colors.neutral[50] },
          ...(navigation ? { header: () => <CoachRouteHeader {...navigation} /> } : {}) };
      }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="planner-library" />
      <Stack.Screen name="trainer-profile" />
      <Stack.Screen name="goals/index" />
      <Stack.Screen name="goals/[goalId]" />
      <Stack.Screen name="goal-proposals/[proposalId]" />
      <Stack.Screen name="exercises/[exerciseId]" />
      <Stack.Screen name="coaching/index" />
      <Stack.Screen name="coaching/trainers" />
      <Stack.Screen name="coaching/invite" />
      <Stack.Screen name="coaching/qr" />
      <Stack.Screen name="coaching/my-qr" />
      <Stack.Screen name="coaching/qr-profile" />
      <Stack.Screen name="coaching/[relationshipId]/index" />
      <Stack.Screen name="coaching/[relationshipId]/sharing" />
      <Stack.Screen name="coaching/[relationshipId]/workout-history" />
      <Stack.Screen name="workout-plans/index" />
      <Stack.Screen name="workout-plans/new" />
      <Stack.Screen name="workout-plans/[planId]/index" />
      <Stack.Screen name="workout-plans/[planId]/history" />
      <Stack.Screen name="workout-plans/[planId]/edit" />
      <Stack.Screen name="workout-plans/[planId]/series" />
      <Stack.Screen name="coaching/[relationshipId]/program" />
      <Stack.Screen name="coaching/[relationshipId]/workout-schedule" />
      <Stack.Screen name="coaching/[relationshipId]/schedule-proposals/index" />
      <Stack.Screen name="coaching/[relationshipId]/schedule-proposals/new" />
      <Stack.Screen name="coaching/[relationshipId]/schedule-proposals/[proposalId]" />
      <Stack.Screen name="coaching/[relationshipId]/planned-workout-series/index" />
      <Stack.Screen name="coaching/[relationshipId]/planned-workout-series/new" />
      <Stack.Screen name="coaching/[relationshipId]/planned-workout-series/[seriesId]" />
      <Stack.Screen name="coaching/[relationshipId]/change-proposals/index" />
      <Stack.Screen name="coaching/[relationshipId]/change-proposals/new" />
      <Stack.Screen name="coaching/[relationshipId]/change-proposals/[proposalId]" />
      <Stack.Screen name="coaching/[relationshipId]/workout-plans/new" />
      <Stack.Screen name="students/[studentId]/workout-plans/[planId]/index" />
      <Stack.Screen name="students/[studentId]/workout-plans/[planId]/builder" />
      <Stack.Screen name="workouts/current" />
      <Stack.Screen name="workouts/schedule" />
      <Stack.Screen name="workouts/schedule/[occurrenceId]" />
      <Stack.Screen name="workout-schedule-proposals/index" />
      <Stack.Screen name="workout-schedule-proposals/[proposalId]" />
      <Stack.Screen name="planned-workout-series/index" />
      <Stack.Screen name="planned-workout-series/[seriesId]" />
      <Stack.Screen name="workout-change-proposals/index" />
      <Stack.Screen name="workout-change-proposals/[proposalId]" />
      <Stack.Screen name="workouts/history" />
      <Stack.Screen name="workouts/[executionId]" />
      <Stack.Screen name="nutrition/index" />
      <Stack.Screen name="nutrition/strategy" />
      <Stack.Screen name="nutrition/food-analysis" />
      <Stack.Screen name="coaching/[relationshipId]/nutrition" />
      <Stack.Screen name="coaching/[relationshipId]/nutrition-strategy" />
      <Stack.Screen name="chat/index" />
      <Stack.Screen name="chat/new" />
      <Stack.Screen name="chat/[conversationId]" />
      <Stack.Screen name="chat/linked/[messageId]" />
      <Stack.Screen name="notifications/index" />
      <Stack.Screen name="notifications/push" />
      <Stack.Screen name="appointments/index" />
      <Stack.Screen name="appointments/new" />
      <Stack.Screen name="appointments/requests/[requestId]" />
      <Stack.Screen name="appointments/[appointmentId]/index" />
      <Stack.Screen name="appointments/[appointmentId]/reschedule" />
      <Stack.Screen name="attention/index" />
      <Stack.Screen name="coaching/[relationshipId]/attention" />
      <Stack.Screen name="ai-knowledge/index" />
      <Stack.Screen name="coaching/[relationshipId]/ai-knowledge" />
      <Stack.Screen name="progress-summary/index" />
      <Stack.Screen name="progress-summary/[runId]" />
      <Stack.Screen name="coaching/[relationshipId]/progress-summary" />
      <Stack.Screen name="measurements/index" />
      <Stack.Screen name="progress/index" />
      <Stack.Screen name="coaching/[relationshipId]/progress" />
    </Stack></WorkspaceNavigationProvider></WorkspacePresentationProvider></PlannerSessionProvider></ChatbotSessionProvider>
  );
}
