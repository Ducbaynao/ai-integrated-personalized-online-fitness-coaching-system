import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '@/features/auth/AuthContext';
import { ExerciseCatalogScreen } from '@/features/exercise/ExerciseCatalogScreen';
import { StudentLibraryScreen } from '@/features/exercise/StudentLibraryScreen';
import {
  STUDENT_BOTTOM_NAV_CLEARANCE,
  StudentBottomNav,
} from '@/design-system/components/StudentBottomNav';

export default function ExerciseCatalogRoute() {
  const { user, activeCapability } = useAuth();
  const showStudentNav =
    activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);

  return (
    <View style={styles.root}>
      {showStudentNav ? <StudentLibraryScreen contentBottomInset={STUDENT_BOTTOM_NAV_CLEARANCE} /> : <ExerciseCatalogScreen
        contentBottomInset={showStudentNav ? STUDENT_BOTTOM_NAV_CLEARANCE : 0}
      />}
      {showStudentNav ? <StudentBottomNav activeTab="library" variant="light" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
