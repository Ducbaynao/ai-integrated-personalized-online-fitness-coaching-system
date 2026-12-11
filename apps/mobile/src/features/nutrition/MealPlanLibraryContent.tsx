import React from 'react';
import { PlannerLibraryContent, usePlannerLibrary } from '@/features/daily-diary/components/PlannerLibrary';

/** Compatibility export: one library controller and renderer for all saved plans. */
export function MealPlanLibraryContent() {
  const controller = usePlannerLibrary({ onApplied: () => {} });
  return <PlannerLibraryContent controller={controller} showBackToList />;
}
