import { vibrationEnabled } from '@/design-system/feedback';
import { useAppearance } from '@/design-system/appearance';
import { Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import React, {useState,useMemo} from 'react';
import { Animated, PanResponder, StyleSheet } from 'react-native';
import * as Haptics from 'expo-haptics';
import {AppIcon} from '@/design-system/components/AppIcon';
import {Reveal} from '@/features/chat/MotionSurface';
import {plannerColors as c} from './plannerColors';

export function feedback(){
  if(vibrationEnabled())void Haptics.selectionAsync().catch(()=>{});
}

export function Action({id,label,press,disabled=false,color='#2B2348',small=false}:{
  id:string;label:string;press:()=>void;disabled?:boolean;color?:string;small?:boolean;
}){
  const muted = useAppearance().dark && disabled;
  return <Pressable testID={id} accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    onPress={press} style={({pressed})=>[styles.action,{borderRadius:small?24:15,backgroundColor:muted ? "#25273B" : color,
      opacity:muted?0.8:disabled?0.5:pressed?0.82:1,transform:[{scale:pressed?0.98:1}]}]}>
    {small && <AppIcon name="plus" size={18} color="#fff"/>}
    <Text style={{fontWeight:'700',fontSize:15,color:'#fff',flexShrink:1}}>{label}</Text>
    {!small && <AppIcon name="arrow" size={18} color="#fff"/>}
  </Pressable>;
}

export function Heading({meal=false,count,open}:{meal?:boolean;count:number;open:()=>void}){
  return <View style={styles.row}>
    <Text style={{fontWeight:'700',color:c.ink,fontSize:16,flexShrink:1}}>{meal?'Món trong bữa':'Bài trong buổi'}</Text>
    <Reveal key={count} y={4}><Text style={{color:c.dim,fontWeight:'600'}}>{count}</Text></Reveal>
    <View style={{flex:1}}/>
    <Action small color={meal?c.success:c.accent} id={meal?'add-food':'add-exercise'} label={meal?'Thêm món':'Thêm bài'} press={open}/>
  </View>;
}

export function TimeCard({meal,label,detail,expanded,press}:{meal:boolean;label:string;detail:string;expanded:boolean;press:()=>void}){
  const color=meal?c.success:c.violet;
  return <Pressable accessibilityRole="button" accessibilityState={{expanded}} testID="form-time-trigger"
    onPress={press} style={[styles.row,{overflow:'hidden',padding:15,borderRadius:19,backgroundColor:meal?'#E0F7EE':c.soft}]}>
    {[0,12,24].map(d=><View key={d} pointerEvents="none" style={{position:'absolute',width:152+d,height:152+d,
      borderRadius:100,right:-37-d/2,bottom:-113-d/2,borderWidth:1,borderColor:meal?'#ADDCCB':'#D4C7FA'}}/>)}
    <View style={{position:'absolute',right:58,top:9,width:11,height:11,borderRadius:6,backgroundColor:'#FFBC64'}}/>
    <View style={styles.disc}><AppIcon name={meal?'nutrition':label<'12:00'?'morning':label<'18:00'?'daylight':'evening'} color={color} size={24}/></View>
    <View style={{flex:1}}><Text style={{fontSize:20,fontWeight:'800',color}}>{label}</Text>
      <Text style={{color,fontSize:13,marginTop:3}}>{detail}</Text></View>
    <View style={[styles.disc,{width:34,height:34}]}><AppIcon name={expanded?'up':'edit'} color={color} size={17}/></View>
  </Pressable>;
}

export function ItemLine({id,index,count,meal=false,title,detail,open,toggle,move,drop,thumbnail}:{
  id:string;index:number;count:number;meal?:boolean;title:string;detail:string;open:boolean;toggle:()=>void;
  move:(to:number)=>void;drop:()=>void;thumbnail?:React.ReactNode;
}){
  const [offset]=useState(()=>new Animated.ValueXY());
  const [dragging,setDragging]=useState(false);
  const [held,hold]=useState(false);
  const [height,measure]=useState(68);
  const pan=useMemo(()=>{
    function reset(){
      hold(false);setDragging(false);
      offset.setValue({x:0,y:0});
    }
    return PanResponder.create({
    onMoveShouldSetPanResponderCapture:(_,g)=>!open && ((held && count>1 && Math.abs(g.dy)>5)||
      (g.dx < -12 && Math.abs(g.dx)>Math.abs(g.dy)*2)),
    onPanResponderGrant:()=>setDragging(true),
    onPanResponderMove:(_,g)=>offset.setValue(held?{x:0,y:g.dy}:{x:Math.min(0,g.dx),y:0}),
    onPanResponderRelease:(_,g)=>{
      const vertical=held;
      reset();
      if(vertical){
        const to=Math.min(count-1,Math.max(0,index+Math.round(g.dy/height)));
        if(to!==index){feedback();move(to);}
      }else if(g.dx < -85){feedback();drop();}
    },
    onPanResponderTerminate:reset,
    });
  },[count,drop,height,held,index,move,offset,open]);
  return <View {...pan.panHandlers} style={{zIndex:dragging?10:0}}>
    {dragging && !held && <View style={[StyleSheet.absoluteFill,{backgroundColor:c.danger,borderRadius:12,alignItems:'flex-end',justifyContent:'center',padding:16}]}>
      <AppIcon name="trash" size={20} color="white"/></View>}
    <AnimatedView style={{transform:offset.getTranslateTransform(),backgroundColor:dragging?c.canvas:'#fff',borderRadius:13,elevation:dragging?5:0}}>
      <Pressable testID={id} accessibilityRole="button" accessibilityState={{expanded:open}} onPress={toggle}
        onLayout={e=>measure(e.nativeEvent.layout.height)}
        onPressIn={()=>hold(false)} onLongPress={()=>{if(count>1&&!open){hold(true);feedback();}}}
        style={[styles.row,{minHeight:68,paddingVertical:10,borderBottomWidth:1,borderColor:c.line}]}>
        {thumbnail??<View style={[styles.disc,{borderRadius:14,backgroundColor:meal?'#E0F7EE':c.soft}]}>
          <Text style={{fontWeight:'700',color:meal?c.success:c.violet}}>{String(index+1).padStart(2,'0')}</Text></View>}
        <View style={{flex:1}}><Text style={{color:c.ink,fontSize:15,fontWeight:'700'}}>{title}</Text>
          <Text style={{color:c.dim,fontSize:13,marginTop:3}}>{detail}</Text></View>
        <AppIcon name={open?'up':'chevron'} size={18} color={c.dim}/>
      </Pressable>
    </AnimatedView>
  </View>;
}
const styles=StyleSheet.create({
  action:{flexDirection:'row',justifyContent:'center',alignItems:'center',gap:7,minHeight:48,paddingHorizontal:16,paddingVertical:9},
  row:{flexDirection:'row',alignItems:'center',gap:12},
  disc:{width:44,height:44,borderRadius:24,alignItems:'center',justifyContent:'center',backgroundColor:'#fff'},
});
