import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { canAccessStudentProfile } from '@/features/auth/routeGuard';
import { StudentProfileScreen } from '@/features/student/StudentProfileScreen';
import { StudentPersonalScreen } from '@/features/student/StudentPersonalScreen';
import { getAuthSessionBinding } from '@/services/apiClient';
import {
  STUDENT_BOTTOM_NAV_CLEARANCE,
  StudentBottomNav,
} from '@/design-system/components/StudentBottomNav';

export default function ProfileRoute() {
  const { user, activeCapability, isLoading } = useAuth();

  if (isLoading) {
    return null;
  }

  // Deep-link guard: user must have student profile to access student profile screen
  if (!canAccessStudentProfile(user)) {
    return <Redirect href="/(app)" />;
  }

  const showStudentNav = activeCapability === 'STUDENT';
  const binding = getAuthSessionBinding();

  return (
    <View style={styles.root}>
      {showStudentNav ? <StudentPersonalScreen key={user?.id + ':' + binding.authEpoch + ':' + binding.capabilityEpoch} contentBottomInset={STUDENT_BOTTOM_NAV_CLEARANCE} /> : <StudentProfileScreen />}
      {showStudentNav ? <StudentBottomNav activeTab="profile" variant="light" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
