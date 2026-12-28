import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import React, {useContext} from 'react';
import { Platform, StyleSheet } from 'react-native';
import {SafeAreaInsetsContext} from 'react-native-safe-area-context';
import {useRouter} from 'expo-router';
import {AppIcon} from '@/design-system/components/AppIcon';
import {colors, getSemanticColors} from '@/design-system/tokens/colors';
import {useColorScheme} from '@/hooks/use-color-scheme';
import {coachFrame} from '../coaching/CoachHeading';
import {ChatAvatar} from '../chat/ConversationUi';
import {plannerColors as c} from '../daily-diary/components/plannerColors';
import {GymStarSheet} from '../daily-diary/components/GymStarSheet';
import {screenBack} from '../shared/screenBack';
import type {CalendarModel} from './proposalCalendarModel';

const white=colors.neutral[0];

export function useProposalTheme() {
  const dark=useColorScheme()==='dark';
  const theme=getSemanticColors(dark);
  return {...theme,canvas:dark?theme.canvas:c.canvas,ink:dark?theme.textPrimary:colors.neutral[900],
    muted:dark?theme.textSecondary:c.dim,accent:dark?colors.brand[300]:c.violet};
}

export function ProposalFrame({children,title,back,onBack,backLabel,person,coach,model,status,zone,footer,scroll,testID}: {
  children:React.ReactNode; title:string; back:string; onBack?:()=>void; backLabel?:string;
  person?:string; coach?:boolean; model?:CalendarModel; status?:React.ReactNode; zone?:string;
  footer?:React.ReactNode; scroll?:React.Ref<React.ElementRef<typeof ScrollView>>; testID?:string;
}) {
  const router=useRouter();
  const insets=useContext(SafeAreaInsetsContext);
  const theme=useProposalTheme();
  return <KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined}
    style={{flex:1,backgroundColor:theme.canvas}}>
    <View style={{height:insets?.top ?? 0,backgroundColor:c.violet}}/>
    <ScrollView testID={testID} ref={scroll} style={{flex:1}} keyboardShouldPersistTaps="handled">
      <View style={s.header}>
        {[230,268].map(size=><View key={size} pointerEvents="none" style={[s.arc,{width:size,height:size,top:143-size/2,right:3-size/2}]}/>)}
        <View style={[coachFrame,{gap:8}]}>
          <View style={ui.row}>
            <Pressable accessibilityRole="button" accessibilityLabel={backLabel || 'Quay lại'}
              style={[ui.row,{minWidth:44,minHeight:44,gap:3}]}
              onPress={onBack ?? (()=>screenBack(router,back as never))}>
              <AppIcon name="back" color={white} size={19}/>
              {!!backLabel && <Text style={s.identity}>{backLabel}</Text>}
            </Pressable>
            {status}
            {!!person && <View style={[ui.row,{flex:1,justifyContent:'flex-end'}]}>
              <ChatAvatar name={person} canCoach={coach} size={30}/>
              <Text style={[s.identity,{flexShrink:1,textAlign:'right'}]}>{coach && !/^(HLV |Huấn luyện viên |Chưa có tên )/i.test(person)?'HLV ':''}{person}</Text>
            </View>}
          </View>
          <Text accessibilityRole="header" style={s.title}>{title}</Text>
          {model && <View style={[ui.row,{gap:13,flexWrap:'wrap'}]}>
            <View style={ui.row}><AppIcon name="workout" size={16} color={white}/><Text style={s.meta}>{model.frequency}</Text></View>
            {!!model.length && <View style={ui.row}><Clock color={white}/><Text style={s.meta}>{model.length}</Text></View>}
            {!!zone && <Text style={s.meta}>{zone}</Text>}
          </View>}
        </View>
      </View>
      <View style={[coachFrame,s.content,{paddingBottom:footer ? 20 : 20+(insets?.bottom ?? 0)}]}>
        {children}
      </View>
    </ScrollView>
    {footer ? <View style={{backgroundColor:theme.surface,borderTopWidth:1,borderColor:theme.border}}>
      <View style={[coachFrame,ui.footer,{paddingBottom:Math.max(12,insets?.bottom ?? 0)}]}>{footer}</View>
    </View> : null}
  </KeyboardAvoidingView>;
}

export function Clock({color}:{color:string}) {
  return <View style={{width:15,height:15,borderWidth:1.5,borderRadius:8,borderColor:color}}>
    <View style={{position:'absolute',left:5,top:2,width:4,height:5,borderLeftWidth:1.5,borderBottomWidth:1.5,borderColor:color}}/>
  </View>;
}

export function ProposalStatus({label,success,pending,receipt}:{
  label:string;success:boolean;pending:boolean;receipt?:boolean;
}) {
  const color=success?c.success:pending?c.pending:c.dim;
  return <View style={[ui.row,s.pill,{backgroundColor:success?colors.success[100]:pending?colors.warning[100]:colors.neutral[50]}]}>
    {success || receipt ? <AppIcon name="check" size={15} color={c.success}/> : pending ? <Clock color={color}/> : null}
    <Text accessibilityLiveRegion="polite" style={{color,flexShrink:1,fontWeight:'700',fontSize:12}}>{label}</Text>
  </View>;
}

type Action = {
  label:string; onPress:()=>void; testID?:string; secondary?:boolean; danger?:boolean; busy?:boolean;
  disabled?:boolean; icon?:'send'|'edit'|'calendar'; subtle?:boolean;
};

export function ProposalButton({label,onPress,testID,secondary,danger,busy,disabled,icon,subtle}:Action) {
  const color=subtle?c.danger:secondary?c.violet:white;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} testID={testID}
    accessibilityState={{disabled:!!disabled || !!busy,busy}} disabled={disabled || busy}
    onPress={()=>{if(!disabled && !busy) onPress();}} style={({pressed})=>[ui.row,s.button,{
      backgroundColor:subtle?'transparent':secondary?c.soft:danger?c.danger:colors.brand[600],
      opacity:disabled || busy ? 0.55 : pressed ? 0.8 : 1,
    }]}>
    {busy ? <ActivityIndicator color={color}/> : icon ? <AppIcon name={icon} size={18} color={color}/> : null}
    <Text style={{color,fontWeight:'700',fontSize:subtle?14:15,textAlign:'center',flexShrink:1}}>{label}</Text>
  </Pressable>;
}

export function ConfirmationSheet({title,message,cancel,action,error,errorID,testID,cancelID}:{
  title:string; message:string; cancel:()=>void; action:Action; error?:string|null; errorID?:string; testID?:string; cancelID?:string;
}) {
  return <GymStarSheet bottom title={title} onClose={cancel}
    footer={<View style={[ui.footer,ui.row]}>
      <View style={{flex:2}}><ProposalButton label="Quay lại" secondary disabled={action.busy} testID={cancelID} onPress={cancel}/></View>
      <View style={{flex:3}}><ProposalButton {...action}/></View>
    </View>}>
    <View testID={testID} style={{gap:10}}>
      <Text style={{color:c.dim,lineHeight:21}}>{message}</Text>
      {!!error && <Text accessibilityRole="alert" testID={errorID} style={{color:c.danger}}>{error}</Text>}
    </View>
  </GymStarSheet>;
}

export const ui=StyleSheet.create({
  row:{flexDirection:'row',alignItems:'center',gap:7},
  footer:{padding:14,paddingTop:12,gap:9},
  card:{borderRadius:19,borderWidth:1,padding:14,boxShadow:'0px 2px 7px rgba(41,25,84,0.035)'},
  name:{fontSize:16,fontWeight:'700'},
  note:{fontSize:13,lineHeight:19},
  small:{fontSize:12,fontWeight:'700'},
});
const s=StyleSheet.create({
  header:{backgroundColor:c.violet,backgroundImage:'linear-gradient(118deg, '+c.violet+', '+colors.brand[600]+' 67%, #7960DF)',
    paddingHorizontal:16,paddingTop:10,paddingBottom:36,overflow:'hidden'},
  arc:{position:'absolute',borderColor:white+'20',borderWidth:1,borderRadius:140},
  title:{fontSize:23,fontWeight:'800',letterSpacing:-0.5,color:white},
  identity:{fontSize:13,fontWeight:'600',color:white},
  meta:{fontSize:13,color:white},
  content:{paddingHorizontal:12,marginTop:-19,gap:11},
  button:{minHeight:48,justifyContent:'center',borderRadius:14,paddingHorizontal:10,paddingVertical:9},
  pill:{maxWidth:'50%',paddingHorizontal:9,paddingVertical:6,borderRadius:18,gap:4},
});
