import { Pressable, Text, View } from '@/design-system/surfaces';
import {Reveal} from './ChatMotion';
import React from 'react';
import { StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { AppIcon } from '@/design-system/components/AppIcon';
import { AppButton } from '@/design-system/components/AppButton';
import { lightSemanticColors as c } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import type { CoachingRelationship } from '@/types/coaching';
import type { SocialConnection } from '@/services/socialChatApi';
import { ChatAvatar } from './ConversationUi';
import { calendarPath, composePath } from './connectionData';

export type Invite = { id: string; incoming: boolean; name: string; coach: boolean; relation?: CoachingRelationship; friend?: SocialConnection };
export type Decision = { row: Invite; action: 'accept'|'reject'|'cancel' };
export function coachingInvite(r: CoachingRelationship, actor: string): Invite {
  return {id:r.id, incoming:r.direction==='INCOMING', name:r.counterparty.displayName,
    coach:r.studentId===actor, relation:r};
}
export function invitationText(name: string, coach: boolean) {
  return coach ? 'HLV '+name+' mời bạn làm học viên' : name+' muốn tập cùng bạn';
}
export function InvitationCard({row, disabled, decide, open}: {
  row: Invite; disabled: boolean; decide:(value:Decision)=>void; open?:()=>void;
}) {
  const {name, coach, incoming, relation} = row;
  const unavailable = relation && incoming && !relation.canAccept;
  const body = <View style={s.row}>
    <ChatAvatar name={name} canCoach={coach} />
    <View style={s.fill}>
      <Text style={s.name}>{relation && incoming ? invitationText(name,coach) : name}</Text>
      <Text style={[s.note,!incoming && s.amber]}>{relation?'Huấn luyện':'Bạn bè'}{incoming
        ? unavailable ? ' · Chưa thể kết nối' : ' · Đã nhận lời mời' : ' · Đã gửi · Chờ xác nhận'}</Text>
    </View>
  </View>;
  return <View style={[s.card,s.invite]}>
    {open ? <Pressable accessibilityRole="button" onPress={open}>{body}</Pressable> : body}
    {incoming ? <View style={s.row}>
      <AppButton style={s.button} disabled={disabled} label="Từ chối" variant="ghost" onPress={()=>decide({row,action:'reject'})}/>
      {!unavailable && <AppButton style={s.button} disabled={disabled} label="Chấp nhận" onPress={()=>decide({row,action:'accept'})}/>}
    </View> : !open && <AppButton label="Hủy lời mời" disabled={disabled} variant="ghost" onPress={()=>decide({row,action:'cancel'})}/>}
  </View>;
}

export function ContactCard({row,actor,connected,close,online}: {
  row: CoachingRelationship; actor:string; connected?:boolean; close?:()=>void; online?:boolean;
}) {
  const router=useRouter();
  const go=(path:string)=>{close?.();router.push(path as never);};
  const name=row.counterparty.displayName;
  const coach=actor===row.studentId;
  return <View style={[s.card,connected ? s.connected : s.plain]}>
    <Pressable accessibilityRole="button" testID={'coaching-contact-'+row.periodId}
      accessibilityLabel={'Nhắn tin với '+name} style={s.row} onPress={()=>go(composePath(row))}>
      <ChatAvatar name={name} size={connected?52:46} canCoach={row.counterparty.canCoach===true} online={online}/>
      <View style={s.fill}><Text style={s.name}>{name}</Text>
        {connected ? <Reveal duration={240} scale={0.9} style={s.status}>
          <AppIcon name="check" size={16} color="#08746D"/>
          <Text style={s.success} accessibilityLiveRegion="polite">Đã kết nối · {coach?'HLV của bạn':'Học viên'}</Text>
        </Reveal> : <Text style={s.note}>{coach?'Huấn luyện viên':'Học viên'} · Bắt đầu trò chuyện</Text>}</View>
    </Pressable>
    {connected && <View style={s.row}>
      {!coach && !!row.workoutAccess && <AppButton style={s.button} icon="calendar" variant="ghost" label="Xem lịch" onPress={()=>go(calendarPath(row))}/>}
      <AppButton style={s.button} icon="chat" label="Nhắn tin" onPress={()=>go(composePath(row))}/>
    </View>}
  </View>;
}

const s=StyleSheet.create({
  card:{borderRadius:20,padding:14,gap:14},
  invite:{backgroundColor:'#F8F8FD',borderColor:'#E8E7F3',borderWidth:1},
  connected:{backgroundColor:'#F0F9F7'},
  status:{flexDirection:'row',alignItems:'center',gap:4,marginTop:4},
  plain:{backgroundColor:'white',borderBottomWidth:1,borderColor:c.border,paddingHorizontal:0,borderRadius:0,minHeight:76,justifyContent:'center'},
  row:{minHeight:44,flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:10},
  fill:{flex:1,minWidth:80}, button:{flexBasis:110,flexGrow:1,paddingHorizontal:6},
  name:{...typography.label,fontSize:16,fontWeight:'600',color:c.textPrimary},note:{...typography.bodySmall,fontSize:14,color:c.textSecondary},
  amber:{color:'#895100'},success:{...typography.bodySmall,fontSize:13,color:'#08746D',flexShrink:1},
});
