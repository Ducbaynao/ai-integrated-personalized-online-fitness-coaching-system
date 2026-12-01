import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { ExerciseCatalogScreen } from '@/features/exercise/ExerciseCatalogScreen';
import { StudentLibraryScreen } from '@/features/exercise/StudentLibraryScreen';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { useStudentTabShell } from '@/features/daily-diary/StudentTabShellContext';

export default function ExerciseCatalogRoute() {
  const router = useRouter();
  const { user, activeCapability } = useAuth();
  const tabShell = useStudentTabShell();
  const isStudent =
    activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);

  return (
    <View style={styles.root}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.canGoBack() ? router.back() : router.replace('/(app)/(tabs)/personalize' as never)} style={{ minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' }}><Text>‹ Quay lại</Text></Pressable>
      {isStudent ? (
        <StudentLibraryScreen
          contentBottomInset={tabShell?.hostedInTabs ? STUDENT_BOTTOM_NAV_CLEARANCE : 0}
        />
      ) : (
        <ExerciseCatalogScreen contentBottomInset={0} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
