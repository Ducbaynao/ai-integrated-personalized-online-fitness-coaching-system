import { ChangeCue } from '@/design-system/ChangeCue';
import { Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import React from 'react';

import { colors } from '@/design-system/tokens/colors';
import type { ExerciseCatalogFilters, ExerciseFilterMetadata } from '@/types/exercise';
import { uniqueOptions } from '../filterLabels';

const rank = (name: string) => ['Ngực', 'Lưng', 'Chân', 'Vai'].indexOf(name) + 1 || 10;

export function MuscleStrip({groups, filters, onChange}: {
  groups?: ExerciseFilterMetadata['muscleGroups'];
  filters: ExerciseCatalogFilters;
  onChange: (filters: ExerciseCatalogFilters) => void;
}) {
  const strip = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [width, setWidth] = React.useState(0);
  const [content, setContent] = React.useState(0);
  const [offset, setOffset] = React.useState(0);
  if (!groups?.length) return null;
  const options = uniqueOptions(groups).sort((a,b) => rank(a.name) - rank(b.name));
  const selected = filters.muscleGroupCodes ?? [];
  const overflow = width > 0 && content > width + 1;
  const atEnd = offset + width >= content - 2;
  return <View style={{flexDirection:'row',alignItems:'center'}}>
    <ScrollView ref={strip} style={{flex:1}} onLayout={e => setWidth(e.nativeEvent.layout.width)}
      onContentSizeChange={value => setContent(value)} scrollEventThrottle={64}
      onScroll={e => setOffset(e.nativeEvent.contentOffset.x)} horizontal showsHorizontalScrollIndicator accessibilityLabel="Nhóm cơ, cuộn ngang để xem thêm" keyboardShouldPersistTaps="handled"
    contentContainerStyle={{gap:8}}>
    {[{code:'',name:'Tất cả'}, ...options].map(group => {
      const active = group.code ? selected.includes(group.code) : selected.length === 0;
      return <Pressable key={group.code} testID={'library-muscle-' + group.code}
        accessibilityRole="button" accessibilityState={{selected:active}}
        onPress={() => onChange({...filters,muscleGroupCodes:group.code ? [group.code] : []})}
        style={{minHeight:44,paddingHorizontal:15,borderRadius:22,justifyContent:'center',
          backgroundColor:active ? colors.brand[600] : colors.neutral[0]}}>
        <ChangeCue kind="select" value={active}><Text style={{color:active ? colors.neutral[0] : colors.neutral[900]}}>{group.name}</Text></ChangeCue>
      </Pressable>;
    })}
    </ScrollView>
    {overflow && <Pressable accessibilityRole="button" accessibilityLabel={atEnd ? 'Về nhóm cơ đầu tiên' : 'Xem thêm nhóm cơ'}
      onPress={() => strip.current?.scrollTo({x:atEnd ? 0 : offset + width * 0.8, animated:true})}
      style={{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'}}>
      <Text style={{color:colors.brand[600],fontSize:22}}>{atEnd ? '‹' : '›'}</Text>
    </Pressable>}
  </View>;
}
