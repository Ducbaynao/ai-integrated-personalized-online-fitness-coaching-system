import React from 'react';
import {Animated,Pressable,StyleSheet,Text,View} from 'react-native';
import moment from 'moment-timezone';
import type {WeeklyProgress,WeekRow} from '../homeWeeklyProgress';
import {GymStarSheet} from './GymStarSheet';
import {plannerColors as c} from './plannerColors';
import {AppIcon} from '@/design-system/components/AppIcon';

const range=(dates:string[])=>moment.utc(dates[0]).format(dates[0].slice(0,7)===dates[6].slice(0,7)?'DD':'DD/MM')+' – '+moment.utc(dates[6]).format('DD/MM');
export function HomeWeeklyProgress({progress:p,open,opener}:{
  progress:WeeklyProgress;open:()=>void;opener:React.Ref<React.ComponentRef<typeof View>>;
}) {
  const ratio=p.ratio??0;
  const [fill]=React.useState(()=>new Animated.Value(ratio));
  React.useEffect(()=>{
    const animation=Animated.timing(fill,{toValue:ratio,duration:450,useNativeDriver:false});
    animation.start();
    return ()=>animation.stop();
  },[fill,ratio]);
  const done=p.ratio===1;
  const color=done?c.success:c.violet;
  return <Pressable ref={opener} accessibilityRole="button" testID="home-week-progress" onPress={open}
    accessibilityLabel={['Tiến độ tuần',range(p.dates),p.total?p.percent+'%':p.empty,...p.notes,'Chi tiết'].join(', ')}
    style={{marginHorizontal:3,marginTop:14,gap:9}}>
    <View style={s.row}>
      <Text style={s.title}>Tiến độ tuần</Text>
      <Text style={[s.meta,{flex:1}]}>{range(p.dates)}</Text>
      {p.total>0 && <Text style={{color,fontSize:18,fontWeight:'700'}}>{p.percent}%</Text>}
    </View>
    {p.total>0 && <View style={{height:10,borderRadius:5,backgroundColor:c.soft}} testID="home-week-bar">
      <Animated.View style={{height:10,borderRadius:5,width:fill.interpolate({inputRange:[0,1],outputRange:["0%","100%"]}),backgroundColor:color}}/>
    </View>}
    <View style={[s.row,{minHeight:35}]}>
      <View style={[s.row,{flexWrap:'wrap',flex:1}]}>
        {!p.total ? <Text style={s.meta}>{p.empty}</Text> : done ?
          <Text style={{color}}>✓ Đạt mục tiêu tuần</Text> : p.notes.map(note=><View key={note} style={[s.row,{gap:3}]}>
            <AppIcon name={note.startsWith('Bỏ lỡ')?'close':'workout'} size={14} color={note.startsWith('Bỏ lỡ')?c.danger:color}/>
            <Text style={s.meta}>{note}</Text></View>)}
      </View>
      <Text style={{fontWeight:'600',fontSize:13,color:c.violet}}>Chi tiết ›</Text>
    </View>
  </Pressable>;
}
export function WeeklySheet({progress:p,close,open}:{progress:WeeklyProgress;close:()=>void;open:(row:WeekRow)=>void}) {
  return <GymStarSheet title="Tiến độ tuần" bottom onClose={close}>
    <Text style={s.meta}>{range(p.dates)}/{p.dates[6].slice(0,4)}</Text>
    {!p.total && <Text style={s.meta}>{p.empty}</Text>}
    {p.personal && !!p.total && <Text style={s.meta}>Chỉ tính buổi có theo dõi kết quả</Text>}
    {p.rows.map(row=>{
      const done=row.status==='COMPLETED', missed=row.status==='MISSED';
      const color=done?c.success:missed?c.danger:c.violet;
      return <Pressable key={row.item.occurrenceId} testID={'week-session-'+row.item.occurrenceId}
        accessibilityRole="button" onPress={()=>open(row)} style={[s.row,{minHeight:58,borderBottomColor:c.line,borderBottomWidth:1}]}>
        <AppIcon name={done?'check':missed?'close':'workout'} size={20} color={color}/>
        <View style={{flex:1,gap:4}}><Text style={s.title}>{row.name}</Text>
          <Text style={s.meta}>{moment.utc(row.date).format('DD/MM')} · {row.time}</Text></View>
        <Text style={{color,fontSize:12,flexShrink:1}}>{row.label}</Text>
        <AppIcon name="chevron" size={15} color={c.dim}/>
      </Pressable>;
    })}
  </GymStarSheet>;
}
const s=StyleSheet.create({
  row:{flexDirection:'row',alignItems:'center',gap:9},title:{fontWeight:'700',color:c.ink,fontSize:14},meta:{fontSize:12,color:c.dim},
});
