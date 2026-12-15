import React from 'react';
import { Text, View } from 'react-native';
import { ChatAvatar } from '../chat/ConversationUi';

export function SchedulePerson({name, coach}: {name?: string | null; coach: boolean}) {
  const role = coach ? 'Huấn luyện viên' : 'Học viên';
  return <View style={{flexDirection:'row', gap: 10, alignItems:'center'}}>
    <ChatAvatar name={name || role} canCoach={coach} />
    <View style={{flex:1}}>
      {name ? <Text>{name}</Text> : null}
      <Text style={{fontSize:13}}>{role}</Text>
    </View>
  </View>;
}
