import { Pressable, View, Text } from '@/design-system/surfaces';
import { useState } from 'react';

import { GymStarSheet } from '../daily-diary/components/GymStarSheet';
import { PlannerTimeSelector } from '../daily-diary/components/PlannerTimePicker';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getSemanticColors } from '@/design-system/tokens/colors';

export function ScheduleTime({value,label,onChangeText}: {
  value: string; label: string; onChangeText: (time:string) => void; testID?: string;
}) {
  const [open,setOpen] = useState(false);
  const theme = getSemanticColors(useColorScheme() === 'dark');
  return <View style={{flex:1,gap:6}}>
    <Text style={{color:theme.textSecondary}}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={label+' '+value} onPress={() => setOpen(true)}
      style={{minHeight:46, justifyContent:'center', alignItems:'center', borderRadius:12, backgroundColor:theme.brandSoft}}>
      <Text style={{color:theme.primary,fontWeight:'600',fontSize:16}}>{value || 'Chọn giờ'}</Text>
    </Pressable>
    {open && <GymStarSheet title={label} onClose={() => setOpen(false)}>
      <PlannerTimeSelector initialValue={value || '18:00'} onCommit={() => {}} onDone={time => {
        setOpen(false);
        onChangeText(time);
      }} />
    </GymStarSheet>}
  </View>;
}

export function DurationChips({minutes,onSelect}: {minutes:number; onSelect:(value:number)=>void}) {
  const theme = getSemanticColors(useColorScheme() === 'dark');
  return <View style={{flexDirection:'row',flex:1,gap:6}}>
    {[30,45,60].map(n => <Pressable key={n} accessibilityRole="button" accessibilityState={{selected:minutes === n}}
      onPress={() => onSelect(n)} style={{flex:1,minHeight:44,justifyContent:'center',borderRadius:12,
        backgroundColor:minutes === n ? theme.primary : theme.surfaceSubtle}}>
      <Text style={{textAlign:'center',color:minutes === n ? '#fff' : theme.primary}}>{n} phút</Text>
    </Pressable>)}
  </View>;
}
