import React from 'react';
import { Pressable, ScrollView, Text } from 'react-native';
import { colors } from '@/design-system/tokens/colors';
import type { ExerciseCatalogFilters, ExerciseFilterMetadata } from '@/types/exercise';
import { uniqueOptions } from '../filterLabels';

const rank = (name: string) => ['Ngực', 'Lưng', 'Chân', 'Vai'].indexOf(name) + 1 || 10;

export function MuscleStrip({groups, filters, onChange}: {
  groups?: ExerciseFilterMetadata['muscleGroups'];
  filters: ExerciseCatalogFilters;
  onChange: (filters: ExerciseCatalogFilters) => void;
}) {
  if (!groups?.length) return null;
  const options = uniqueOptions(groups).sort((a,b) => rank(a.name) - rank(b.name));
  const selected = filters.muscleGroupCodes ?? [];
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
    contentContainerStyle={{gap:8}}>
    {[{code:'',name:'Tất cả'}, ...options].map(group => {
      const active = group.code ? selected.includes(group.code) : selected.length === 0;
      return <Pressable key={group.code} testID={'library-muscle-' + group.code}
        accessibilityRole="button" accessibilityState={{selected:active}}
        onPress={() => onChange({...filters,muscleGroupCodes:group.code ? [group.code] : []})}
        style={{minHeight:44,paddingHorizontal:15,borderRadius:22,justifyContent:'center',
          backgroundColor:active ? colors.brand[600] : colors.neutral[0]}}>
        <Text style={{color:active ? colors.neutral[0] : colors.neutral[900]}}>{group.name}</Text>
      </Pressable>;
    })}
  </ScrollView>;
}
