import { View, AnimatedView } from '@/design-system/surfaces';
import React,{useLayoutEffect,useState} from 'react';
import { Animated, Easing } from 'react-native';
import {Reveal,useChatMotion} from './MotionSurface';

export function ReplyBar({id,children}:{id?:string;children:React.ReactNode}){
  const motion=useChatMotion();
  const [progress]=useState(()=>new Animated.Value(0));
  const [height,measure]=useState(58);
  const maxHeight=React.useMemo(()=>Animated.multiply(progress,height),[height,progress]);
  const shown=!!id;
  useLayoutEffect(()=>{
    const toValue=shown?1:0;
    if(!motion)progress.setValue(toValue);
    else Animated.timing(progress,{toValue,duration:shown?180:150,easing:Easing.out(Easing.cubic),
      isInteraction:false,useNativeDriver:false}).start();
    return ()=>progress.stopAnimation();
  },[progress,shown,motion]);
  return <AnimatedView style={{overflow:'hidden',backgroundColor:'white',maxHeight}}
    pointerEvents={shown?'auto':'none'}>
    <View style={{height:shown?undefined:height}} onLayout={e=>{
      const size=e.nativeEvent.layout.height;
      if(shown&&size>0)measure(size);
    }}>
      {shown && <Reveal key={id} duration={120} y={6}>{children}</Reveal>}
    </View>
  </AnimatedView>;
}
