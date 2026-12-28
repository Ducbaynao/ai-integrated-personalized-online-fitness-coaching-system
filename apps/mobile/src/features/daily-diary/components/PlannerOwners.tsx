import { panY } from '@/design-system/webTouch';
import { Pressable, Text, TextInput, View, AnimatedView } from '@/design-system/surfaces';
import React, {useEffect, useRef, useState} from 'react';
import { Animated, Easing, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import {InvitationContext} from '../../chat/connectionData';
import {AppIcon} from '@/design-system/components/AppIcon';
import {AppButton} from '@/design-system/components/AppButton';
import {foldName,type PlannerPerson,type usePlannerRoster} from '../plannerRoster';
import {useTabCommands, usePlannerVisible} from '../StudentTabShellContext';
import {PlannerAvatar, s, usePlannerMotion, type PlannerIdentity} from './PlannerUi';
import {plannerColors as c} from './plannerColors';

type Props = ReturnType<typeof usePlannerRoster> & {
  account:PlannerIdentity;trainer:boolean;hasSelf:boolean;selected?:PlannerPerson;target?:string|null;
  disabled:boolean;picking:boolean;pick:(value:boolean)=>void;choose:(id:string)=>void;count?:number;countMonth?:number;time?:string;
};

export function swipeStep(dx:number,dy:number){
  return Math.abs(dx)>=35 && Math.abs(dx)>Math.abs(dy)*1.5 ? (dx<0?1:-1) : 0;
}

const identity=(person:PlannerPerson):PlannerIdentity=>({
  id:person.studentId,name:person.counterparty.displayName || 'Học viên',coach:person.counterparty.canCoach,
});

function OwnerChip({person,me,active,extra,animate,disabled,select,fresh}:{
  fresh:boolean;
  person:PlannerIdentity;me:boolean;active:boolean;extra:number;animate:boolean;disabled:boolean;select:()=>void;
}){
  const [progress]=useState(()=>new Animated.Value(active?1:0));
  useEffect(()=>{
    if(!animate){progress.setValue(active?1:0);return;}
    const animation=Animated.timing(progress,{toValue:active?1:0,duration:200,easing:Easing.inOut(Easing.ease),useNativeDriver:false});
    animation.start();
    return ()=>animation.stop();
  },[animate,active,progress]);
  const label=me?'Lịch của tôi':person.name;
  return <AnimatedView style={{width:progress.interpolate({inputRange:[0,1],outputRange:[44,44+extra]})}}>
    <Pressable accessibilityRole="button" accessibilityHint={fresh?'Học viên mới':undefined} accessibilityLabel={me?'Tôi':person.name} accessibilityState={{selected:active,disabled}}
      disabled={disabled} onPress={select} style={[styles.chip,active && styles.selected]}>
      <View style={[styles.circle,active && {borderColor:c.accent}]}>
        <PlannerAvatar person={person} me={me}/>
        {active && <View style={styles.check}><AppIcon name="tick" color="white" size={11}/></View>}
      </View>
      <AnimatedView style={{width:Math.max(1,extra-14),marginLeft:7,opacity:progress}} accessible={false}>
        <Text style={styles.role}>{me?'Cá nhân':'Lịch học viên'}</Text>
        <Text numberOfLines={2} style={[s.main,{lineHeight:20}]}>{label}</Text>
      </AnimatedView>
    </Pressable>
    {!active && !me && <Text numberOfLines={1} style={[styles.role,{textAlign:'center',fontWeight:'700'}]}>
      {person.name.trim().split(/\s+/).at(-1)}
    </Text>}
  </AnimatedView>;
}

export function PlannerOwners({account,trainer,hasSelf,selected,target,people,roster,term='',search,searching,disabled,picking,pick,choose,count,countMonth,time}:Props){
  const shell=useTabCommands();
  const tabVisible = usePlannerVisible();
  const acquire=shell?.acquireSwipeLock,release=shell?.releaseSwipeLock;
  const motion=usePlannerMotion();
  const {width,fontScale}=useWindowDimensions();
  const [space,measure]=useState(Math.min(width,440)-46);
  const [visited,visit]=useState<string[]>([]);
  const {since}=React.useContext(InvitationContext);
  if(selected && !visited.includes(selected.id)) visit([...visited,selected.id]);
  useEffect(()=>{if(!picking && term)search('');},[picking,term,search]);
  const [recent,remember]=useState<string[]>([]);
  const start=useRef<{x:number;y:number;order:string[];current:string;cancelled:boolean} | null>(null);
  const suppress=useRef(false);
  const current=target||'';
  const available=new Map(people.map(person=>[person.id,person]));
  if(selected)available.set(selected.id,selected);
  const fresh=people.filter(p=>!visited.includes(p.id) && p.id!==current &&
    Date.parse(p.acceptedAt??'')>=since).map(p=>p.id);
  const candidates=Array.from(new Set([...fresh,...recent,...available.keys()])).filter(id=>available.has(id));
  const max=Math.min(3,Math.max(1,Math.floor((space-44-100*fontScale)/47)-Number(hasSelf)));
  const ids=candidates.slice(0,max);
  if(current && available.has(current) && !ids.includes(current))ids.splice(max-1,1,current);
  const order=hasSelf?['',...ids]:ids;
  const extra=Math.max(0,space-47*order.length-44);
  const active=tabVisible;
  useEffect(()=>()=>{
    start.current=null;
    release?.('planner-avatars');
  },[release,current,disabled,active,selected?.periodId,selected?.grantVersion]);

  if(!trainer) return <View style={[styles.bar,{gap:10,paddingHorizontal:6}]}>
    <PlannerAvatar person={account} size={40}/>
    <View style={s.grow}><Text style={s.secondary}>Lịch của tôi</Text>
      <Text numberOfLines={2} style={[s.main,{fontSize:16,lineHeight:21}]}>{account.name}</Text></View>
    {count!==undefined && <Text style={styles.pill}>{count} buổi{countMonth?' tháng '+countMonth:''}</Text>}
  </View>;

  const select=(id:string)=>{
    if(disabled || !active || (id?!available.has(id):!hasSelf))return;
    // Only a new search result changes the stable sequence used by a swipe.
    if(id && (!ids.includes(id) || !recent.includes(id))) {
      remember(prev=>ids.includes(id) ? Array.from(new Set([...ids,...prev])).slice(0,3) : [id,...ids.filter(old=>old!==id)].slice(0,3));
    }
    choose(id);
  };
  const begin=(x:number,y:number)=>{
    suppress.current=false;
    if(disabled || !active)return;
    start.current={x,y,order,current,cancelled:false};
    acquire?.('planner-avatars');
  };
  const move=(x:number,y:number)=>{
    const finger=start.current;
    if(!finger)return;
    const dx=Math.abs(x-finger.x),dy=Math.abs(y-finger.y);
    if(Math.max(dx,dy)>10)suppress.current=true;
    if(dy>12 && dy>dx)finger.cancelled=true;
  };
  const cancel=()=>{
    start.current=null;release?.('planner-avatars');
  };
  const finish=(x:number,y:number)=>{
    const finger=start.current;
    cancel();
    if(!finger || current!==finger.current)return;
    if(Math.max(Math.abs(x-finger.x),Math.abs(y-finger.y))>10)suppress.current=true;
    if(finger.cancelled)return;
    const step=swipeStep(x-finger.x,y-finger.y);
    const index=finger.order.indexOf(current);
    const next=finger.order[index+step];
    if(step && index>=0){
      suppress.current=true;
      if(next!==undefined)select(next);
    }
  };
  const matching=people.filter(row=>foldName(row.counterparty.displayName||'').includes(foldName(term)));
  const single=space<292 || fontScale>1.2;
  return <>
    <View testID="planner-owner-rail" style={[styles.bar,panY]}
      onLayout={e=>measure(e.nativeEvent.layout.width)}
      onTouchStart={e=>{if(Platform.OS!=='web')begin(e.nativeEvent.pageX,e.nativeEvent.pageY);}}
      onTouchMove={e=>{if(Platform.OS!=='web')move(e.nativeEvent.pageX,e.nativeEvent.pageY);}}
      onTouchEnd={e=>{if(Platform.OS!=='web')finish(e.nativeEvent.pageX,e.nativeEvent.pageY);}}
      onTouchCancel={()=>{suppress.current=true;cancel();}}
      onPointerDown={e=>{if(Platform.OS==='web')begin(e.nativeEvent.pageX,e.nativeEvent.pageY);}}
      onPointerMove={e=>{if(Platform.OS==='web')move(e.nativeEvent.pageX,e.nativeEvent.pageY);}}
      onPointerUp={e=>{if(Platform.OS==='web')finish(e.nativeEvent.pageX,e.nativeEvent.pageY);}}
      onPointerCancel={()=>{suppress.current=true;cancel();}} onPointerLeave={e=>{if(Platform.OS==='web' && e.nativeEvent.pointerType==='mouse')cancel();}}>
      {order.map(id=><OwnerChip fresh={fresh.includes(id)} key={id||'me'} person={id?identity(available.get(id)!):account} me={!id}
        active={id===current} extra={extra} animate={motion} disabled={disabled}
        select={()=>{if(!suppress.current)select(id);}}/>)}
      {!order.length && <Text style={s.secondary}>Chọn học viên</Text>}
      <Pressable accessibilityRole="button" accessibilityLabel={picking?'Đóng tìm kiếm':'Tìm học viên'} testID="planner-subject"
        disabled={disabled} style={[s.icon,{marginLeft:'auto'}]} onPress={()=>{
          if(suppress.current)return;
          search('');pick(!picking);if(!picking && roster.isStale)void roster.refetch();
        }}><AppIcon name={picking?'close':'search'} size={20} color={c.violet}/>
          {!picking && (roster.hasNextPage || people.length>ids.length) && <Text style={styles.role}>{roster.hasNextPage?'•••':'+'+(people.length-ids.length)}</Text>}
        </Pressable>
    </View>
    {!picking && fresh.length>0 && <Pressable accessibilityRole="button" style={[styles.result,{paddingHorizontal:8}]}
      disabled={disabled} onPress={()=>select(fresh[0])}>
      <Text style={[s.main,s.grow]}>{available.get(fresh[0])?.counterparty.displayName}</Text><Text style={styles.pill}>Mới</Text>
    </Pressable>}
    {picking && <View style={{paddingVertical:10,gap:6}}>
      <TextInput autoFocus accessibilityLabel="Tìm kiếm học viên" value={term} onChangeText={search}
        placeholder="Tìm học viên" placeholderTextColor={c.dim} style={styles.input}/>
      <View style={styles.results}>{matching.map(row=>{
        const person=identity(row);
        const duplicate=matching.some(p=>p.id!==row.id && foldName(p.counterparty.displayName||'')===foldName(person.name));
        const display=duplicate?person.name+' · '+row.studentId.slice(-6):person.name;
        return <Pressable key={row.id} testID={'planner-result-'+row.id} accessibilityRole="button" accessibilityLabel={display}
          disabled={disabled} accessibilityState={{selected:current===row.id}} onPress={()=>select(row.id)}
          style={[styles.result,{width:single?'100%':'49%'}]}>
          <PlannerAvatar person={person}/>
          <View style={s.grow}><Text numberOfLines={2} style={[s.main,{fontSize:13}]}>{display}{fresh.includes(row.id)?' · Mới':''}</Text>
            {selected?.id===row.id && !!time && <Text style={s.secondary}>{time}</Text>}
          </View>
          {current===row.id && <AppIcon name="check" size={16} color={c.accent}/>}
        </Pressable>;
      })}</View>
      {searching || roster.isFetching ? <Text style={s.secondary}>Đang tải học viên…</Text> : roster.isError ?
        <AppButton label="Thử lại học viên" variant="secondary" onPress={()=>void roster.refetch()}/> :
        roster.hasNextPage ? <AppButton label="Tải thêm học viên" variant="secondary" onPress={()=>void roster.fetchNextPage()}/> :
        !matching.length ? <Text style={s.secondary}>Không tìm thấy học viên</Text> : null}
    </View>}
  </>;
}

const styles=StyleSheet.create({
  bar:{flexDirection:'row',alignItems:'center',minHeight:72,gap:3,borderBottomWidth:1,borderColor:c.line,paddingVertical:8},
  chip:{width:'100%',minHeight:54,flexDirection:'row',alignItems:'center',paddingLeft:2,overflow:'hidden',borderRadius:14},
  selected:{backgroundColor:c.soft,paddingLeft:6},
  circle:{width:40,height:40,borderWidth:2,borderColor:'transparent',borderRadius:20,alignItems:'center',justifyContent:'center',backgroundColor:'white'},
  check:{position:'absolute',bottom:-3,right:-3,borderRadius:9,borderWidth:1.5,borderColor:'white',backgroundColor:c.accent,width:17,height:17,alignItems:'center',justifyContent:'center'},
  role:{...s.secondary,fontSize:11,color:c.violet},
  pill:{...s.secondary,color:c.violet,fontWeight:'700',backgroundColor:c.soft,paddingVertical:5,paddingHorizontal:10,borderRadius:22},
  input:{...s.main,fontWeight:'400',fontSize:16,minHeight:46,backgroundColor:c.canvas,borderRadius:13,paddingHorizontal:12},
  results:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between'},
  result:{minHeight:55,flexDirection:'row',alignItems:'center',gap:6,borderBottomWidth:1,borderColor:c.line},
});
