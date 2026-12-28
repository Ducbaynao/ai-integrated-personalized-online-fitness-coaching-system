import { noTouch } from '@/design-system/webTouch';
import { SafeAreaView, ActivityIndicator, Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import React,{useMemo,useState,useLayoutEffect} from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { Animated, Easing, Platform, Image, PanResponder, useWindowDimensions, type GestureResponderEvent } from 'react-native';

import {useChatMotion,move} from './MotionSurface';

export function photoSize(width:number,height:number,viewport:number){
  const ratio=Math.min(Math.min(320,viewport*0.72)/width,360/height);
  return {width:width*ratio,height:height*ratio};
}
const distance=(e:GestureResponderEvent)=>{
  const [a,b]=e.nativeEvent.touches;
  return a&&b?Math.hypot(a.pageX-b.pageX,a.pageY-b.pageY):0;
};
export type PhotoOrigin={x:number;y:number;width:number;height:number};
export function photoTransition(origin:PhotoOrigin|undefined,width:number,height:number){
  if(!origin || origin.width<=0 || origin.height<=0 || origin.y>=height || origin.y+origin.height<=0)
    return {x:0,y:0,scale:0.92};
  return {x:origin.x+(origin.width-width)/2,y:origin.y+(origin.height-height)/2,
    scale:Math.min(1,Math.max(origin.width/Math.max(1,width-24),origin.height/Math.max(1,height-120)))};
}

export function PhotoViewer({origin,uri,close,fail,children,busy}:{origin?:PhotoOrigin;busy?:boolean;uri:string;close:()=>void;fail:()=>void;children:React.ReactNode}){
  const motion=useChatMotion();
  const {width,height}=useWindowDimensions();
  const [progress]=useState(()=>new Animated.Value(motion?0:1));
  const ready=!!uri;
  const [closing,setClosing]=useState(false);
  const source=photoTransition(origin,width,height);
  useLayoutEffect(()=>{
    if(!closing && ready)move(progress,1,250);
    return ()=>progress.stopAnimation();
  },[motion,progress,closing,ready]);
  const dismiss=()=>{
    if(closing)return;
    if(!motion || busy || !ready){close();return;}
    setClosing(true);
  };
  const [pose,set]=useState({scale:1,x:0,y:0});

  const zoom=(scale:number)=>set({scale:Math.max(1,Math.min(5,scale)),x:0,y:0});
  const [latest]=useState(()=>{
    let value={pose,close:dismiss,finish:close};
    return {read:()=>value,update:(next:typeof value)=>{value=next;}};
  });
  useLayoutEffect(()=>{latest.update({pose,close:dismiss,finish:close});});
  useLayoutEffect(()=>{
    if(!closing)return;
    if(!motion){latest.read().finish();return;}
    const animation=Animated.timing(progress,{toValue:0,duration:210,easing:Easing.out(Easing.cubic),
      useNativeDriver:Platform.OS!=='web',isInteraction:false});
    animation.start(({finished})=>{if(finished)latest.read().finish();});
    return ()=>animation.stop();
  },[latest,closing,progress,motion]);
  const from=(v:number,end=0)=>progress.interpolate({inputRange:[0,1],outputRange:[v,end]});
  const pan=useMemo(()=>{
    const read=latest.read;
    return photoResponder(width,height,read,set);
  },[latest,width,height]);
  return <Modal visible transparent animationType="none" onRequestClose={dismiss}>
    {!ready && <Pressable accessibilityLabel="Hủy tải ảnh" onPress={dismiss}
      style={{position:'absolute',inset:0,justifyContent:'center',alignItems:'center',backgroundColor:'#19123155'}}>
      <ActivityIndicator color="white"/>
    </Pressable>}
    <AnimatedView style={{flex:1,opacity:ready?progress:0}} pointerEvents={closing||!ready?'none':'auto'}>
    <SafeAreaView style={{flex:1,backgroundColor:'#11101B',padding:12}}>
      <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}>
        <Pressable accessibilityRole="button" accessibilityLabel="Đóng Ảnh" onPress={dismiss}><Text style={{color:'white',padding:12,fontSize:20}}>✕</Text></Pressable>
        <Text style={{color:'white'}}>Hình ảnh</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={pose.scale===1?'Phóng to':'Thu nhỏ'} onPress={()=>zoom(pose.scale===1?2:1)}>
          <Text style={{color:'white',padding:12,fontSize:18}}>{pose.scale===1?'2×':'1×'}</Text>
        </Pressable>
      </View>
      <View {...pan.panHandlers} style={{flex:1,overflow:'hidden',...noTouch}}>
        <AnimatedView style={{flex:1,transform:[{translateX:from(source.x)},{translateY:from(source.y)},{scale:from(source.scale,1)}]}}>
        {ready && <Image accessibilityLabel="Ảnh trong cuộc trò chuyện" source={{uri}} onError={fail} resizeMode="contain"
          style={{width:'100%',height:'100%',transform:[{translateX:pose.x},{translateY:pose.y},{scale:pose.scale}]}}/>}
        </AnimatedView>
      </View>
      {children}
    </SafeAreaView>
    </AnimatedView>
  </Modal>;
}

type Pose={scale:number;x:number;y:number};
function photoResponder(width:number,height:number,read:()=>{pose:Pose;close:()=>void},set:(value:Pose)=>void){
  const zoom=(scale:number)=>set({scale:Math.max(1,Math.min(5,scale)),x:0,y:0});
    let start={scale:1,x:0,y:0,d:0};
    let current={scale:1,x:0,y:0};
    return PanResponder.create({
    onStartShouldSetPanResponder:()=>true,
    onPanResponderGrant:e=>{current=read().pose;start={...current,d:distance(e)};},
    onPanResponderMove:(e,g)=>{
      const d=distance(e),s=start;
      if(d){
        if(!s.d)s.d=d;
        zoom(s.scale*d/s.d);
      }else if(!s.d){
        const bound=(v:number,max:number)=>Math.max(-max,Math.min(max,v));
        set({...current,x:bound(s.x+g.dx,width*(s.scale-1)/2),y:s.scale===1?Math.max(0,g.dy):bound(s.y+g.dy,height*(s.scale-1)/2)});
      }
    },
    onPanResponderRelease:(_,g)=>{if(!start.d&&start.scale===1){if(g.dy>100&&g.dy>Math.abs(g.dx))read().close();else zoom(1);}},
    onPanResponderTerminate:()=>zoom(1)
    });
}
