import React from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { canAccessAiKnowledge } from '@/features/auth/routeGuard';
import { AiAgentConversationScreen } from '@/features/ai-knowledge/AiAgentConversationScreen';
import { screenBack } from '@/features/shared/screenBack';

export default function AiAgentConversationRoute() {
  const { user, activeCapability, isLoading } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{
    conversationId?: string;
    studentId?: string;
  }>();

  if (isLoading) {
    return null;
  }

  if (!canAccessAiKnowledge(user)) {
    return <Redirect href="/(app)/(tabs)" />;
  }

  const studentId =
    typeof params.studentId === 'string' && params.studentId.trim().length > 0
      ? params.studentId.trim()
      : undefined;
  const actorRole = activeCapability === 'TRAINER' && studentId ? 'TRAINER' : 'STUDENT';

  return (
    <AiAgentConversationScreen
      initialConversationId={params.conversationId}
      subjectId={studentId}
      actorRole={actorRole}
      onBack={() => screenBack(router, '/chatbot')}
    />
  );
}
