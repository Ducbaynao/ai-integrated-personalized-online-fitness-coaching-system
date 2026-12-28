import {Reveal,useChatMotion} from '@/features/chat/MotionSurface';
import {Platform} from 'react-native';
import { ChatBanner } from '@/features/chat/ChatBanner';
import React from 'react';
import { useCoachingRefresh } from '@/features/shared/useCoachingRefresh';
import { getAuthSessionBinding } from '@/services/apiClient';
import { ChatbotSessionProvider } from '@/features/chatbot/ChatbotSession';
import { PlannerSessionProvider } from '@/features/daily-diary/PlannerSession';
import { ExperienceProvider } from '@/features/experience/ExperienceProvider';
import { Redirect, Stack, useGlobalSearchParams, usePathname } from 'expo-router';
import { useAuth, PersonalScope } from '@/features/auth/AuthContext';
import { canAccessMainApp, getAuthenticatedHomeRoute } from '@/features/auth/routeGuard';
import { parseCoachingQrUri } from '@/features/coaching/coachingQrCodec';
import { setPendingCoachingQrIntent, socialQrIntent, clearPendingCoachingQrIntent } from '@/features/coaching/pendingQrIntent';

export default function AppLayout() {
  const motion=useChatMotion();
  const slideTransition={animation:motion?'slide_from_right' as const:'none' as const,animationDuration:220};
  const { status, user, isLoading, activeCapability } = useAuth();
  const binding = getAuthSessionBinding();
  const pathname = usePathname();
  useCoachingRefresh(pathname, status === 'AUTHENTICATED' ? user?.id : undefined);
  const params = useGlobalSearchParams<{ code?: string; c?: string; v?: string; targetRole?: string }>();

  if (isLoading) {
    return null;
  }

  if (status !== 'AUTHENTICATED') {
    if (pathname?.endsWith('/social')) {
      const intent = socialQrIntent(params.v, params.code);
      if (intent) setPendingCoachingQrIntent(intent);
      else clearPendingCoachingQrIntent();
    }
    if (pathname?.endsWith('/coaching/qr') && (typeof params.c === 'string' || typeof params.v === 'string')) {
      const rawUri = `ai-fitness-coaching://coaching/qr?v=${encodeURIComponent(params.v ?? '')}&c=${encodeURIComponent(params.c ?? '')}`;
      const parsed = parseCoachingQrUri(rawUri);
      if (!parsed.ok) clearPendingCoachingQrIntent();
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
    <PlannerSessionProvider key={sessionKey}><ChatBanner>
    <ExperienceProvider actorId={user?.capabilities?.hasStudentProfile ? user.id : undefined} binding={binding}>
    <Stack
      screenLayout={({ route, children }) => {
        const personal = ['(tabs)', 'planner-library', 'workouts', 'measurements', 'progress', 'inbody',
          'workout-plans', 'workout-change-proposals', 'workout-schedule-proposals', 'planned-workout-series',
          'profile', 'exercises'].includes(route.name.split('/')[0]);
        if(Platform.OS==='web' && ['chat/[conversationId]','chat/new','social-chat/[id]','settings','notifications/push'].includes(route.name)){
          return <Reveal x={24} duration={220} style={{flex:1}}>{children}</Reveal>;
        }
        return personal ? <PersonalScope>{children}</PersonalScope> : <>{children}</>;
      }}
      screenOptions={{
        headerShown: false,
      }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="planner-library" />
      <Stack.Screen name="trainer-profile" />
      <Stack.Screen name="exercises/[exerciseId]" />
      <Stack.Screen name="coaching/index" />
      <Stack.Screen name="coaching/trainers" />
      <Stack.Screen name="coaching/invite" />
      <Stack.Screen name="coaching/qr" />
      <Stack.Screen name="coaching/my-qr" />
      <Stack.Screen name="coaching/qr-profile" />
      <Stack.Screen name="coaching/[relationshipId]/index" />
      <Stack.Screen name="coaching/[relationshipId]/sharing" />
      <Stack.Screen name="workout-plans/index" />
      <Stack.Screen name="workout-plans/new" />
      <Stack.Screen name="workout-plans/[planId]/index" />
      <Stack.Screen name="workout-plans/[planId]/history" />
      <Stack.Screen name="workout-plans/[planId]/edit" />
      <Stack.Screen name="workout-plans/[planId]/series" />
      <Stack.Screen name="coaching/[relationshipId]/workout-schedule" />
      <Stack.Screen name="coaching/[relationshipId]/schedule-proposals/index" />
      <Stack.Screen name="coaching/[relationshipId]/schedule-proposals/new" />
      <Stack.Screen name="coaching/[relationshipId]/schedule-proposals/[proposalId]" />
      <Stack.Screen name="coaching/[relationshipId]/planned-workout-series/[seriesId]" />
      <Stack.Screen name="coaching/[relationshipId]/change-proposals/new" />
      <Stack.Screen name="coaching/[relationshipId]/change-proposals/[proposalId]" />
      <Stack.Screen name="students/[studentId]/workout-plans/[planId]/index" />
      <Stack.Screen name="students/[studentId]/workout-plans/[planId]/builder" />
      <Stack.Screen name="workouts/current" />
      <Stack.Screen name="workouts/schedule" />
      <Stack.Screen name="workouts/schedule/[occurrenceId]" />
      <Stack.Screen name="workout-schedule-proposals/index" />
      <Stack.Screen name="workout-schedule-proposals/[proposalId]" />
      <Stack.Screen name="planned-workout-series/[seriesId]" />
      <Stack.Screen name="workout-change-proposals/[proposalId]" />
      <Stack.Screen name="workouts/history" />
      <Stack.Screen name="workouts/[executionId]" />
      <Stack.Screen name="chat/index" />
      <Stack.Screen name="social-chat/[id]" options={slideTransition} />
      <Stack.Screen name="chat/new" options={slideTransition} />
      <Stack.Screen name="chat/[conversationId]" options={slideTransition} />
      <Stack.Screen name="chat/linked/[messageId]" />
      <Stack.Screen name="notifications/index" />
      <Stack.Screen name="settings" options={slideTransition} />
      <Stack.Screen name="notifications/push" options={slideTransition} />
      <Stack.Screen name="measurements/index" />
      <Stack.Screen name="progress/index" />
      <Stack.Screen name="coaching/[relationshipId]/progress" />
      <Stack.Screen name="coaching/[relationshipId]/measurements" />
    </Stack></ExperienceProvider></ChatBanner></PlannerSessionProvider></ChatbotSessionProvider>
  );
}
