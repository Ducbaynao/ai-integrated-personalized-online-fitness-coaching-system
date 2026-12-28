import { motionEnabled, useMotion } from '@/design-system/feedback';
import { View, AnimatedView } from '@/design-system/surfaces';
import React,{useLayoutEffect,useState} from 'react';
import { Animated, Easing, Platform, type StyleProp, type ViewStyle } from 'react-native';

export const chatMotionEnabled = motionEnabled;
export const useChatMotion = useMotion;

export function move(value:Animated.Value,toValue:number,duration:number){
  value.stopAnimation();
  if(!motionEnabled()){value.setValue(toValue);return;}
  Animated.timing(value,{toValue,duration,easing:Easing.out(Easing.cubic),
    useNativeDriver:Platform.OS!=='web',isInteraction:false}).start();
}

export function Reveal({children,run=true,duration=180,y=0,x=0,scale=1,style,...props}:{
  children:React.ReactNode;run?:boolean;duration?:number;y?:number;x?:number;scale?:number;style?:StyleProp<ViewStyle>
} & Pick<React.ComponentProps<typeof View>,'accessibilityViewIsModal'|'aria-modal'|'role'|'accessibilityLabel'>){
  const motion=useChatMotion();
  const [animate]=useState(run && motion);
  const [progress]=useState(()=>new Animated.Value(animate?0:1));
  useLayoutEffect(()=>{
    if(!animate)return;
    if(!motion)progress.setValue(1);
    else move(progress,1,duration);
    return ()=>progress.stopAnimation();
  },[motion,progress,duration,animate]);
  if(!animate)return <View {...props} style={style}>{children}</View>;
  const from=(start:number,end=0)=>progress.interpolate({inputRange:[0,1],outputRange:[start,end]});
  return <AnimatedView {...props} style={[style,{opacity:progress,transform:[
    {translateX:from(x)},{translateY:from(y)},{scale:from(scale,1)}
  ]}]}>{children}</AnimatedView>;
}

