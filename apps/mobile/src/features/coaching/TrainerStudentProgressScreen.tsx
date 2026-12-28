import { ActivityIndicator, Text, View } from '@/design-system/surfaces';
import { useAuth } from '@/features/auth/AuthContext';
import React from 'react';
import { StyleSheet } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { ProgressDashboardScreen } from '@/features/progress/ProgressDashboardScreen';
import { CoachHeading } from './CoachHeading';
import { useRelationshipDetail } from './coachingQueries';

interface TrainerStudentProgressScreenProps {
  relationshipId: string;
}

export function TrainerStudentProgressScreen({ relationshipId }: TrainerStudentProgressScreenProps) {
  const {user, activeCapability} = useAuth();
  const isDark = useColorScheme() === 'dark';
  const theme = getSemanticColors(isDark);
  const relationshipQuery = useRelationshipDetail(relationshipId);
  const relationship = relationshipQuery.data?.relationship ?? null;
  const studentId = relationship?.studentId ?? null;

  if (relationshipQuery.isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: theme.canvas }]}>
        <ActivityIndicator size="large" color={theme.primary} />
        <Text style={[styles.loadingText, { color: theme.textSecondary }]}>Đang tải thông tin học viên...</Text>
      </View>
    );
  }

  if (relationshipQuery.isError || !relationship || !studentId || relationship.id !== relationshipId ||
      relationship.trainerId !== user?.id || activeCapability !== 'TRAINER' || !user?.capabilities?.canCoach ||
      relationship.status !== 'ACTIVE' || studentId === user.id) {
    return (
      <View style={[styles.center, { backgroundColor: theme.canvas }]}>
        <CoachHeading title="Tiến độ" back={"/coaching/" + relationshipId} />
        <Text style={[styles.errorText, { color: theme.dangerText }]}>
          Không tìm thấy thông tin mối quan hệ huấn luyện
        </Text>
      </View>
    );
  }

  return <ProgressDashboardScreen studentId={studentId} relationshipId={relationshipId} studentName={relationship.counterparty.displayName} />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    ...typography.bodySmall,
    marginTop: 12,
  },
  errorText: {
    ...typography.body,
    fontFamily: fontFamily.semiBold, fontWeight: '600',
    textAlign: 'center',
  },
});
