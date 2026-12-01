import React from 'react';
import { StyleSheet, View } from 'react-native';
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
      {isStudent ? (
        <StudentLibraryScreen
          onBack={() => { if (router.canGoBack?.()) router.back(); else router.replace('/personalize' as never); }}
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
