import React, {useEffect, useState} from 'react';
import {AccessibilityInfo, ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {ChatAvatar} from '@/features/chat/ConversationUi';
import {releaseAvatarUri, userAvatarApi} from '@/services/userProfileMediaApi';
import {AppIcon, type AppIconName} from '@/design-system/components/AppIcon';
import {typography} from '@/design-system/tokens/typography';
import {plannerColors as c} from './plannerColors';

// Seed newly mounted modals from the active rail before their first native frame.
let reducedPreference=true;
export function usePlannerMotion(enabled=true){
  const [reduced,setReduced]=useState(reducedPreference);
  useEffect(()=>{
    if(!enabled)return;
    let active=true;
    const change=(value:boolean)=>{if(active){reducedPreference=value;setReduced(value);}};
    const sub=AccessibilityInfo.addEventListener('reduceMotionChanged',change);
    void AccessibilityInfo.isReduceMotionEnabled()?.then(change).catch(()=>{});
    return ()=>{active=false;sub?.remove?.();};
  },[enabled]);
  return !reduced;
}

export function useOwnerPhoto(mediaId?:string|null){
  const [photo,setPhoto]=useState<{key:string;uri:string}>();
  useEffect(()=>{
    if(!mediaId)return;
    const controller=new AbortController();
    let resource:string|undefined;
    void userAvatarApi.loadOwnAvatarUri(mediaId,()=>!controller.signal.aborted,controller.signal).then(uri=>{
      if(controller.signal.aborted) releaseAvatarUri(uri);
      else {resource=uri;setPhoto({key:mediaId,uri});}
    }).catch(()=>{});
    return ()=>{controller.abort();if(resource)releaseAvatarUri(resource);};
  },[mediaId]);
  return photo && photo.key===mediaId ? {uri:photo.uri} : undefined;
}

const palette=[['#C3EFE6','#155D54'],['#FFE3CA','#944314'],['#D7E8FF','#18528B'],
  ['#FFDBEB','#97335E'],['#FFEEC1','#744410'],['#E8DEFF','#5233A4']] as const;
export type PlannerIdentity={id:string;name:string;coach?:boolean;photo?:{uri:string}};
export function PlannerAvatar({person,size=34,me=false}:{person:PlannerIdentity;size?:number;me?:boolean}){
  const hash=Array.from(person.id).reduce((seed,ch)=>(seed*31+ch.charCodeAt(0))>>>0,0);
  if(me && !person.photo) return <View style={s.me}><Text style={s.meText}>Tôi</Text></View>;
  return <ChatAvatar name={person.name} size={size} source={person.photo} canCoach={!!person.coach}
    initialsPalette={palette[hash%palette.length]}/>;
}
export function DayOwner({person,summary,personal}:{person:PlannerIdentity;summary:string;personal:boolean}){
  const low=useWindowDimensions().height<=540;
  return <View style={[s.owner,low && {paddingVertical:4}]}>
    <PlannerAvatar person={person}/>
    <View style={s.grow}>
      <Text numberOfLines={low?1:2} style={s.ownerName}>{personal?'Lịch của tôi · ': 'Lịch của '}{person.name}</Text>
      <Text style={s.secondary}>{summary}</Text>
    </View>
  </View>;
}

export function PlannerButton({label,icon,disabled=false,onPress,soft,fill,busy,testID}:{
  label:string;icon?:AppIconName;disabled?:boolean;onPress:()=>void;soft?:boolean;fill?:boolean;busy?:boolean;testID?:string;
}){
  const color=soft?c.violet:'white';
  return <Pressable accessibilityRole="button" accessibilityLabel={label} testID={testID}
    disabled={disabled||busy} accessibilityState={{disabled:disabled||busy,busy}}
    onPress={onPress} style={({pressed})=>[s.button,soft && {backgroundColor:c.soft},fill && {flex:1},
      {opacity:disabled?0.52:pressed?0.8:1}]}>
    {busy?<ActivityIndicator size="small" color={color}/>:icon && <AppIcon name={icon} size={17} color={color}/>}
    <Text style={[s.buttonText,{color}]}>{label}</Text>
  </Pressable>;
}

export const s=StyleSheet.create({
  grow:{flex:1,minWidth:0},row:{flexDirection:'row',alignItems:'center',gap:8},
  main:{...typography.label,fontWeight:'700',color:c.ink},
  secondary:{...typography.caption,color:c.dim},
  me:{width:34,height:34,borderRadius:17,alignItems:'center',justifyContent:'center',backgroundColor:'#E6DDFF'},
  meText:{...typography.caption,color:c.violet,fontWeight:'700'},
  owner:{flexDirection:'row',alignItems:'center',gap:9,padding:10,borderRadius:14,backgroundColor:c.soft},
  ownerName:{...typography.label,fontWeight:'700',color:c.violet},
  button:{minHeight:44,borderRadius:13,paddingHorizontal:11,backgroundColor:c.accent,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:5},
  buttonText:{...typography.label,fontSize:13,fontWeight:'700',flexShrink:1,textAlign:'center'},
  foot:{minHeight:59,flexDirection:'row',gap:7,paddingVertical:7,borderTopWidth:1,borderColor:c.line,alignItems:'center'},
  status:{...typography.label,fontSize:13,fontWeight:'700',color:c.ink},
  handle:{alignSelf:'center',width:40,height:4,borderRadius:2,backgroundColor:c.line,marginTop:8},
  sheet:{width:'100%',maxWidth:440,maxHeight:'99%',borderTopLeftRadius:25,borderTopRightRadius:25,overflow:'hidden',backgroundColor:'white'},
  head:{flexShrink:0,flexDirection:'row',alignItems:'center',paddingHorizontal:16,gap:6,minHeight:48},
  headTitle:{...typography.h3,fontSize:18,fontWeight:'700',color:c.ink,flex:1},
  icon:{minWidth:44,minHeight:44,alignItems:'center',justifyContent:'center'},
});
