import { useAuth } from '@/features/auth/AuthContext';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getSemanticColors } from '@/design-system/tokens/colors';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { ProgressDashboardScreen } from '@/features/progress/ProgressDashboardScreen';
import { useQuery } from '@tanstack/react-query';
import { CoachHeading } from './CoachHeading';
import { sharingSummaryOptions, useRelationshipDetail } from './coachingQueries';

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

  const sharing = useQuery({...sharingSummaryOptions(relationshipId), refetchInterval: 10000, retry: false});
  const grants = !sharing.isError && sharing.data?.relationshipId === relationshipId &&
    sharing.data.relationshipStatus === 'ACTIVE' ? sharing.data.items : [];
  const grant = grants.find(item => item.dataScope === 'PROGRESS_PHOTOS' && item.state === 'ALLOWED' &&
    item.decision === 'ALLOW' && !!item.permissionId && item.version != null);
  const [checkedAt, setCheckedAt] = React.useState(() => Date.now());
  const expires = grant?.validUntil ? Date.parse(grant.validUntil) : Infinity;
  React.useEffect(() => {
    if (!Number.isFinite(expires) || expires <= checkedAt) return;
    const timer = setTimeout(() => setCheckedAt(Date.now()), Math.min(expires - Date.now(), 2147483647));
    return () => clearTimeout(timer);
  }, [expires, checkedAt]);
  const photo = expires > Math.max(checkedAt, sharing.dataUpdatedAt) ? grant : undefined;
  const canUpload = photo?.accessLevel === 'MANAGE' || photo?.accessLevel === 'CONTRIBUTE';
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

  return <ProgressDashboardScreen studentId={studentId} readOnly canViewPhotos={!!photo} canUploadPhoto={canUpload} relationshipId={relationshipId} studentName={relationship.counterparty.displayName} />;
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
