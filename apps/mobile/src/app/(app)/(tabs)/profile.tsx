import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { canAccessStudentProfile } from '@/features/auth/routeGuard';
import { TrainerProfileScreen } from '@/features/trainer/TrainerProfileScreen';
import { StudentPersonalScreen } from '@/features/student/StudentPersonalScreen';
import { getAuthSessionBinding } from '@/services/apiClient';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';

export default function ProfileRoute() {
  const { user, activeCapability, isLoading } = useAuth();
  const tabShell = useStudentTabShell();

  if (isLoading) {
    return null;
  }

  // Deep-link guard: user must have student profile to access student profile screen
  if (!(activeCapability === 'TRAINER' ? user?.capabilities?.hasTrainerProfile : canAccessStudentProfile(user))) {
    return <Redirect href="/(app)/(tabs)" />;
  }

  const isStudent = activeCapability === 'STUDENT';
  const binding = getAuthSessionBinding();

  return (
    <View style={styles.root}>
      {isStudent ? (
        <StudentPersonalScreen
          key={user?.id + ':' + binding.authEpoch + ':' + binding.capabilityEpoch}
          contentBottomInset={tabShell?.hostedInTabs ? STUDENT_BOTTOM_NAV_CLEARANCE : 0}
        />
      ) : (
        <View style={{ flex: 1, paddingBottom: STUDENT_BOTTOM_NAV_CLEARANCE }}><TrainerProfileScreen isTabActive={!tabShell || tabShell.activeTab === 'profile'} /></View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
