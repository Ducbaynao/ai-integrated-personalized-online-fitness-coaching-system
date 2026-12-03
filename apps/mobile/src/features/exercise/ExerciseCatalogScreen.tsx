import React from 'react';
import { Href, useRouter } from 'expo-router';
import { ExerciseCatalogContent } from './components/ExerciseCatalogContent';
import { ExerciseListItem } from './components/ExerciseListItem';

export function ExerciseCatalogScreen({ contentBottomInset = 0 }: { contentBottomInset?: number } = {}) {
  const router = useRouter();

  return (
    <ExerciseCatalogContent
      title="Thư viện bài tập"
      subtitle="Tìm bài tập phù hợp theo nhóm cơ, thiết bị và độ khó."
      backLabel="Quay lại"
      onBack={() => { if (router.canGoBack?.()) router.back(); else router.replace('/personalize' as never); }}
      contentBottomInset={contentBottomInset}
      renderExercise={(exercise, isDark) => (
        <ExerciseListItem
          exercise={exercise}
          isDark={isDark}
          onPress={() =>
            router.push(
              {
                pathname: '/(app)/exercises/[exerciseId]',
                params: { exerciseId: exercise.id },
              } as unknown as Href
            )
          }
        />
      )}
    />
  );
}
