import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { ExerciseDetailScreen } from '@/features/exercise/ExerciseDetailScreen';
import {
  STUDENT_BOTTOM_NAV_CLEARANCE,
  StudentBottomNav,
} from '@/design-system/components/StudentBottomNav';

export default function ExerciseDetailRoute() {
  const { exerciseId } = useLocalSearchParams<{ exerciseId?: string | string[] }>();
  const { user, activeCapability } = useAuth();
  const showStudentNav =
    activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);

  return (
    <View style={styles.root}>
      <ExerciseDetailScreen
        libraryPresentation={showStudentNav}
        exerciseId={exerciseId}
        contentBottomInset={showStudentNav ? STUDENT_BOTTOM_NAV_CLEARANCE : 0}
      />
      {showStudentNav ? <StudentBottomNav activeTab="personalize" variant="light" allowActiveTabPress /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
