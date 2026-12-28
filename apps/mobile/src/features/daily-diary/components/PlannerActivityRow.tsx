import { ChangeCue } from '@/design-system/ChangeCue';
import { Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';

import {AppIcon} from '@/design-system/components/AppIcon';
import {formatPlannedKcal,type TemplateTimelineEntry} from '../plannerDraft';
import {endClock} from '../plannerSessions';
import {exerciseSummary} from './PlannerWorkoutSessionForm';
import {plannerColors as c} from './plannerColors';
import {s} from './PlannerUi';

export function PlannerActivityRow({entry,error,edit,children}:{
  entry:TemplateTimelineEntry;error?:string;edit?:()=>void;children?:React.ReactNode;
}){
  const {itemId,time}=entry;
  const rows=entry.kind==='exercise'?entry.exercises??[entry.exercise]:[];
  const meal=entry.kind==='meal'?entry.meal:undefined;
  const title=meal?.name || 'Buổi tập';
  const interval=entry.kind==='exercise' && entry.session?' – '+endClock(entry.session):'';
  const detail=meal?(meal.items?.length?' · '+meal.items.length+' món':''):' · '+rows.length+' bài';
  const color=meal?c.success:c.violet;
  return <ChangeCue value={[time, title, detail, interval, meal?.kcal].join('|')} testID={'timeline-row-'+itemId} style={{borderRadius:16,borderColor:c.line,borderWidth:1,marginVertical:5}}>
    <Pressable testID={'timeline-card-'+itemId} accessibilityRole="button"
      accessibilityHint={edit?'Chạm để sửa':'Xem chi tiết'} onPress={edit} style={{minHeight:48,gap:5,padding:14}}>
      <View style={s.row}>
        <AppIcon name={meal?'nutrition':'workout'} size={20} color={color}/>
        <Text style={[s.main,s.grow]}>{title}</Text>
        {edit && <AppIcon name="edit" color={c.violet} size={17}/>}
      </View>
      <Text testID={'timeline-time-'+itemId} style={[s.secondary,{color,fontWeight:'600'}]}>{time||'Chưa chọn giờ'}{interval}{detail}</Text>
      {rows.map(row=><Text key={row.itemId||itemId} style={s.secondary}>{[row.name,exerciseSummary(row)].filter(Boolean).join(' · ')}</Text>)}
      {children ?? (meal?.items?.length ? meal.items.map(food=><Text key={food.id} style={s.secondary}>{food.name} · {food.quantity} {food.unit}</Text>):
        meal && <Text style={s.secondary}>{meal.food}{meal.kcal?' · '+formatPlannedKcal(meal.kcal)+' kcal dự kiến':''}</Text>)}
    </Pressable>
    {!!error && <Text testID={'item-error-'+itemId} accessibilityRole="alert" style={[s.secondary,{color:c.danger,padding:8}]}>{error}</Text>}
  </ChangeCue>;
}
