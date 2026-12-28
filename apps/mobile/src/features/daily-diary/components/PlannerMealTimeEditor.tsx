import React from 'react';
import { View } from 'react-native';
import { PlannerTimeSelector, PlannerTimeTrigger } from './PlannerTimePicker';
import { richPlannerMeal, type PlannerDayDraft } from '../plannerDraft';

/** Explicit edit mode only; reference foods and verification cannot be changed here. */
export function PlannerMealTimeEditor({ draft, onChange, disabled, selected, setSelected }: {
  selected: string | null; setSelected: (id: string | null) => void;
  draft: PlannerDayDraft; onChange: (next: PlannerDayDraft) => void; disabled: boolean;
}) {
  const meal = draft.meals.find(row => row.itemId === selected);
  const change = (itemId: string, time: string) => {
    if (!disabled) onChange({ ...draft, meals: draft.meals.map(row => row.itemId === itemId ? { ...row, time } : row) });
  };
  return <View testID="planner-meal-time-editor">
    {draft.meals.map(row => <PlannerTimeTrigger key={row.itemId} label={row.name} value={row.time}
      suggestion={richPlannerMeal(draft, row.itemId)?.suggestedTime}
      testID={`planner-meal-time-${row.itemId}`} onPress={() => { if (!disabled) setSelected(row.itemId!); }}
      onClear={() => change(row.itemId!, '')} />)}
    {meal && !disabled ? <PlannerTimeSelector explicit key={selected} initialValue={meal.time || richPlannerMeal(draft, selected ?? '')?.suggestedTime || ''}
      onCommit={() => {}} onDone={time => { change(meal.itemId!, time); setSelected(null); }} /> : null}
  </View>;
}
