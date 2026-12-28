import { vibrationEnabled } from '@/design-system/feedback';
import { Pressable, Text, AnimatedView } from '@/design-system/surfaces';
import React,{useMemo,useLayoutEffect,useState} from 'react';
import { Animated, PanResponder, Platform } from 'react-native';
import {GymStarSheet} from '../daily-diary/components/GymStarSheet';
import {selectionAsync} from 'expo-haptics';
import {useChatMotion,chatMotionEnabled} from './MotionSurface';

export const replyDistance=(mine:boolean,dx:number,dy:number)=>
  Math.abs(dx)>Math.abs(dy)*1.6 ? Math.min(88,Math.max(0,mine?-dx:dx)) : 0;

export function useSwipeReply(mine:boolean,reply?:()=>void){
  const motion=useChatMotion();
  const [offset]=useState(()=>new Animated.Value(0));
  const [menu,setMenu]=useState(false);
  const [hover,setHover]=useState(false);
  const [actions]=useState(()=>{
    let active=reply;
    return {update:(next?:()=>void)=>{active=next;},canReply:()=>!!active,choose:()=>active?.()};
  });
  useLayoutEffect(()=>actions.update(reply),[actions,reply]);
  const pan=useMemo(()=>createReplyPan(mine,offset,actions),[actions,mine,offset]);
  useLayoutEffect(()=>{
    if(!motion)offset.setValue(0);
    return ()=>offset.stopAnimation();
  },[motion,offset]);
  const open=reply?()=>setMenu(true):undefined;
  const web=Platform.OS==='web' && reply?{
    onMouseEnter:()=>setHover(true),onMouseLeave:()=>setHover(false),
    onContextMenu:(e:{preventDefault:()=>void})=>{e.preventDefault();setMenu(true);},
    onKeyDown:(e:{nativeEvent:unknown;preventDefault:()=>void})=>{
      const key=e.nativeEvent as {shiftKey?:boolean;key?:string};
      if(key.shiftKey && key.key==='F10'){e.preventDefault();setMenu(true);}
    }
  }:{};
  const visuals=useMemo(()=>({
    transform:motion?[{translateX:Animated.multiply(offset,mine?-1:1)}]:[],
    opacity:offset.interpolate({inputRange:[0,12,60],outputRange:[0,0.12,1],extrapolate:'clamp'}),
    scale:offset.interpolate({inputRange:[0,54,60,75],outputRange:[0.65,0.92,1.14,1],extrapolate:'clamp'}),
    ready:offset.interpolate({inputRange:[59,60],outputRange:[0,1],extrapolate:'clamp'})
  }),[mine,motion,offset]);
  const {transform}=visuals;
  const icon=<Text style={{color:'#694DD0',fontSize:23}}>↩</Text>;
  const trigger=reply && hover?<Pressable accessibilityRole="button" accessibilityLabel="Trả lời nhanh" onPress={reply}
    style={{width:36,height:40,alignItems:'center',justifyContent:'center'}}>{icon}</Pressable>:null;
  const hint=reply?<AnimatedView pointerEvents="none" accessible={false} style={{position:'absolute',
    left:mine?undefined:10,right:mine?10:undefined,zIndex:motion?0:2,width:36,height:36,
    alignItems:'center',justifyContent:'center',backgroundColor:'#EEEAFD',borderRadius:18,
    opacity:visuals.opacity,transform:motion?[{scale:visuals.scale}]:[]}}>
    {icon}
    <AnimatedView style={{position:'absolute',opacity:visuals.ready,width:36,height:36,alignItems:'center',
      justifyContent:'center',borderRadius:18,backgroundColor:'#684BC9'}}>
      <Text style={{color:'white',fontSize:23}}>↩</Text>
    </AnimatedView>
  </AnimatedView>:null;
  const sheet=menu && reply?<GymStarSheet bottom swipeDown chatMotion title="Tin nhắn" onClose={()=>setMenu(false)}>
    <Pressable accessibilityRole="button" accessibilityLabel="Trả lời tin nhắn" onPress={()=>{setMenu(false);reply();}}
      style={{flexDirection:'row',alignItems:'center',gap:12,minHeight:52}}>{icon}<Text style={{fontSize:16,color:'#302A52'}}>Trả lời</Text></Pressable>
  </GymStarSheet>:null;
  return {open,handlers:{...pan.panHandlers,...web},transform,trigger,hint,sheet};
}

function createReplyPan(mine:boolean,offset:Animated.Value,actions:{canReply:()=>boolean;choose:()=>void}){
    let fired=false, cancelled=false;
    const reset=()=>{
      if(!chatMotionEnabled())offset.setValue(0);
      else Animated.spring(offset,{toValue:0,stiffness:420,damping:28,mass:0.75,
        isInteraction:false,useNativeDriver:Platform.OS!=='web'}).start();
    };
    const {canReply,choose}=actions;
    const drag=(dx:number,dy:number)=>{
      const distance=replyDistance(mine,dx,dy);
      offset.setValue(distance);
      if(!fired && distance>=60 && canReply()){
        fired=true;
        if(chatMotionEnabled() && vibrationEnabled())void selectionAsync().catch(()=>{});
      }
    };
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture:(_,g)=>canReply() && g.numberActiveTouches===1 && replyDistance(mine,g.dx,g.dy)>10,
      onPanResponderGrant:(_,g)=>{fired=false;cancelled=false;offset.stopAnimation();drag(g.dx,g.dy);},
      onPanResponderMove:(_,g)=>{
        if(g.numberActiveTouches>1)cancelled=true;
        if(!cancelled)drag(g.dx,g.dy);
      },
      onPanResponderTerminate:reset,
      onPanResponderRelease:(_,g)=>{
        if(!cancelled)drag(g.dx,g.dy);
        reset();
        if(!cancelled && replyDistance(mine,g.dx,g.dy)>=60)choose();
      }
    });
}
