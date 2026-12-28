import { View } from '@/design-system/surfaces';
import { InbodyBackdrop } from '@/features/measurements/InbodyBackdrop';
import React from 'react';
import { StyleSheet } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { canAccessStudentProfile } from '@/features/auth/routeGuard';
import { StudentPersonalScreen } from '@/features/student/StudentPersonalScreen';
import { getAuthSessionBinding } from '@/services/apiClient';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { useTabCommands } from '@/features/daily-diary/StudentTabShellContext';

export default function ProfileRoute() {
  const { user, activeCapability, isLoading } = useAuth();
  const tabShell = useTabCommands();

  if (isLoading) {
    return null;
  }

  if (!(activeCapability === 'TRAINER' ? user?.capabilities?.hasTrainerProfile : canAccessStudentProfile(user))) {
    return <Redirect href="/(app)/(tabs)" />;
  }

  const binding = getAuthSessionBinding();

  return (
    <InbodyBackdrop>
      <View style={styles.root}>
        <StudentPersonalScreen
          key={user?.id + ':' + binding.authEpoch + ':' + binding.capabilityEpoch}
          contentBottomInset={tabShell?.hostedInTabs ? STUDENT_BOTTOM_NAV_CLEARANCE : 0}
        />
      </View>
    </InbodyBackdrop>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
