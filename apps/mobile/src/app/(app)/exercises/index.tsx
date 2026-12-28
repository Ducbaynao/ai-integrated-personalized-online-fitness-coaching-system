import { View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/features/auth/AuthContext';
import { ExerciseCatalogScreen } from '@/features/exercise/ExerciseCatalogScreen';
import { StudentLibraryScreen } from '@/features/exercise/StudentLibraryScreen';
import { STUDENT_BOTTOM_NAV_CLEARANCE } from '@/design-system/components/StudentBottomNav';
import { useTabCommands } from '@/features/daily-diary/StudentTabShellContext';

export default function ExerciseCatalogRoute() {
  const {plannerDate,plannerActor,plannerTarget}=useLocalSearchParams<{plannerDate?:string;plannerActor?:string;plannerTarget?:string}>();
  const router = useRouter();
  const { user, activeCapability } = useAuth();
  const tabShell = useTabCommands();
  const isStudent =
    activeCapability === 'STUDENT' && Boolean(user?.capabilities?.hasStudentProfile);

  return (
    <View style={styles.root}>
      {isStudent || plannerDate ? (
        <StudentLibraryScreen planner={plannerDate && plannerActor ? {plannerDate,plannerActor,plannerTarget:plannerTarget??""}:undefined}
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
