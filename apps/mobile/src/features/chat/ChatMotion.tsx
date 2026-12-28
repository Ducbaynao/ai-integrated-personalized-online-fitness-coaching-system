import { vibrationEnabled } from '@/design-system/feedback';
import { Pressable, View, AnimatedView } from '@/design-system/surfaces';
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import { Animated, Platform, StyleSheet, type ViewStyle, type StyleProp } from 'react-native';
import {selectionAsync} from 'expo-haptics';

import {move,useChatMotion} from './MotionSurface';
export {Reveal,useChatMotion} from './MotionSurface';

// Keep the last committed tail as the boundary. Prepending older pages and
// refreshing receipts must never animate already visible history.
export function appendedIds(previous:string|undefined,rows:readonly {id:string}[]){
  if(previous===undefined)return new Set<string>();
  const index=previous ? rows.findIndex(r=>r.id===previous) : -1;
  if(previous && index<0)return new Set<string>();
  return new Set(rows.slice(Math.max(index+1,rows.length-6)).map(r=>r.id));
}
export function useArrivals(rows:readonly {id:string}[],ready:boolean){
  const [batch,setBatch]=useState<{tail?:string;ids:Set<string>}>(()=>({ids:new Set()}));
  const next=rows.at(-1)?.id??'';
  if(ready && batch.tail!==next){
    const ids=appendedIds(batch.tail,rows);
    setBatch({tail:next,ids});
    return ids;
  }
  return batch.ids;
}

export function FilterRail({index,children,color}:{index:number;children:React.ReactNode;color:string}){
  const motion=useChatMotion();
  const [width,setWidth]=useState(0);
  const [position]=useState(()=>new Animated.Value(Math.max(0,index)));
  useLayoutEffect(()=>{
    if(index>=0)move(position,index,200);
    return ()=>position.stopAnimation();
  },[position,index,motion]);
  const stride=(width+2)/4;
  return <View style={s.track} onLayout={e=>setWidth(e.nativeEvent.layout.width)}>
    {index>=0 && width>0 && <AnimatedView pointerEvents="none" style={[s.indicator,{width:stride-2,backgroundColor:color,
      transform:[{translateX:Animated.multiply(position,stride)}]}]}/>}
    {children}
  </View>;
}

export function ThreadRow({children,style,selected,menu,buttonStyle,onPress,label,extra}:{
  children:React.ReactNode;style:StyleProp<ViewStyle>;selected:boolean;menu?:()=>void;
  buttonStyle:StyleProp<ViewStyle>;onPress:()=>void;label:string;extra?:React.ReactNode;
}){
  const motion=useChatMotion();
  const [scale]=useState(()=>new Animated.Value(1));
  const [offset]=useState(()=>new Animated.Value(0));
  const lastY=useRef<number|undefined>(undefined);
  useEffect(()=>{
    move(scale,motion && selected?1.012:1,150);
    if(!motion)offset.setValue(0);
    return ()=>scale.stopAnimation();
  },[motion,selected,scale,offset]);
  useEffect(()=>()=>offset.stopAnimation(),[offset]);
  const hold=menu?()=>{
    if(motion && vibrationEnabled())void selectionAsync().catch(()=>{});
    menu();
  }:undefined;
  const web=Platform.OS==='web' && menu?{
    onContextMenu:(e:{preventDefault:()=>void})=>{e.preventDefault();menu();},
    onKeyDown:(event:unknown)=>{
      const e=event as {key:string;shiftKey:boolean;preventDefault:()=>void};
      if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();menu();}
    }
  }:{};
  return <AnimatedView onLayout={event=>{
    const y=event.nativeEvent.layout.y;
    const old=lastY.current;
    lastY.current=y;
    if(old===undefined || Math.abs(y-old)<32 || !motion)return;
    offset.setValue(Math.max(-420,Math.min(420,old-y)));
    move(offset,0,280);
  }} style={[style,selected&&s.selected,{transform:[{translateY:offset},{scale}]}]}>
    <Pressable accessibilityHint={menu?'Nhấn giữ để ghim hoặc đánh dấu cần phản hồi':undefined}
      accessibilityActions={menu?[{name:'longpress',label:'Tùy chọn hội thoại'}]:undefined}
      onAccessibilityAction={menu} delayLongPress={400} onLongPress={hold} {...web}
      accessibilityRole="button" accessibilityLabel={label}
      onPressIn={()=>motion && move(scale,0.98,100)} onPressOut={()=>move(scale,1,140)}
      onPress={onPress} style={({pressed})=>[buttonStyle,pressed&&s.pressed]}>{children}</Pressable>
    {extra}
  </AnimatedView>;
}

export function StarterChip({text,choose,children,style}:{
  text:string;choose:(text:string)=>void;children:React.ReactNode;style:StyleProp<ViewStyle>
}){
  const motion=useChatMotion();
  const [scale]=useState(()=>new Animated.Value(1));
  useEffect(()=>{if(!motion)scale.setValue(1);return ()=>scale.stopAnimation();},[motion,scale]);
  return <AnimatedView style={{transform:[{scale}]}}>
    <Pressable accessibilityLabel={text} accessibilityRole="button" accessibilityHint="Gửi ngay"
      style={style} onPressIn={()=>motion && move(scale,0.95,80)} onPressOut={()=>move(scale,1,120)}
      onPress={()=>choose(text)}>{children}</Pressable>
  </AnimatedView>;
}

const s=StyleSheet.create({
  track:{flexDirection:'row',gap:2,marginHorizontal:10,marginVertical:8},
  indicator:{position:'absolute',top:0,bottom:0,left:0,borderRadius:16},
  pressed:{opacity:0.84,backgroundColor:'#EDE9FF',borderRadius:16},
  selected:{backgroundColor:'#ECE8FF',borderRadius:16,elevation:4,shadowColor:'#392676',shadowOpacity:0.16,shadowRadius:10,shadowOffset:{width:0,height:4}},
});
