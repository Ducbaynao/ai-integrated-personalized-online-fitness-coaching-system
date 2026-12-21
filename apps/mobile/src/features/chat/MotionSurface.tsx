import React,{useLayoutEffect,useState,useSyncExternalStore} from 'react';
import {AccessibilityInfo,Animated,Easing,Platform,View,type StyleProp,type ViewStyle} from 'react-native';

const media = Platform.OS==='web' && typeof window!=='undefined'
  ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined;
let enabled = media ? !media.matches : false;
const listeners=new Set<()=>void>();
let disconnect: (()=>void)|undefined;
function subscribe(notify:()=>void) {
  listeners.add(notify);
  if(listeners.size===1){
    let active=true;
    const update=(reduce:boolean)=>{
      if(!active || enabled===!reduce)return;
      enabled=!reduce;
      listeners.forEach(listener=>listener());
    };
    if(media){
      const change=()=>update(media.matches);
      media.addEventListener?.('change',change);
      change();
      disconnect=()=>media.removeEventListener?.('change',change);
    } else {
      let changed=false;
      const sub=AccessibilityInfo.addEventListener?.('reduceMotionChanged',value=>{changed=true;update(value);});
      void AccessibilityInfo.isReduceMotionEnabled?.()?.then(value=>{if(!changed)update(value);}).catch(()=>{});
      disconnect=()=>{active=false;sub?.remove();};
    }
  }
  return ()=>{listeners.delete(notify);if(!listeners.size)disconnect?.();};
}
export const chatMotionEnabled=()=>enabled;
export const useChatMotion=()=>useSyncExternalStore(subscribe,chatMotionEnabled,()=>false);

export function move(value:Animated.Value,toValue:number,duration:number){
  value.stopAnimation();
  if(!enabled){value.setValue(toValue);return;}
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
  return <Animated.View {...props} style={[style,{opacity:progress,transform:[
    {translateX:from(x)},{translateY:from(y)},{scale:from(scale,1)}
  ]}]}>{children}</Animated.View>;
}

