import { ActivityIndicator, Text, View } from '@/design-system/surfaces';
import {Reveal} from './ChatMotion';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { CoachingActions } from '../coaching/CoachingActions';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppButton } from '@/design-system/components/AppButton';
import { typography } from '@/design-system/tokens/typography';
import { getAuthSessionBinding } from '@/services/apiClient';
import { coachingApi, createCommandKey } from '@/services/coachingApi';
import { useFrozenAction } from '@/features/shared/useFrozenAction';
import { reconcileConnections } from './connectionData';

type Props = { actor: string; peer: string; trainer: boolean; live: () => boolean; close?: () => void };
type Choice = 'send' | 'accept' | 'reject' | 'cancel';

export function FriendCoaching({actor,peer,trainer,live,close}:Props) {

  const cache = useQueryClient();
  const binding = getAuthSessionBinding();
  const role = trainer ? 'TRAINER' : 'STUDENT';
  const scope = {...binding,shouldContinue:live};
  const action = useFrozenAction(live);
  const [intent, confirm] = useState<{choice:Choice; stamp:string}>();
  const query = useQuery({
    queryKey:['friend-coaching',actor,binding.authEpoch,binding.capabilityEpoch,role,peer,close?'details':'status'],
    gcTime:0, retry:false, refetchInterval:close ? 5000 : 15000,
    queryFn: async () => {
      const options = await coachingApi.friendOptions(peer,role,scope);
      if(options.userId!==peer) throw new Error('Unexpected peer');
      if(!close || options.state!=='PENDING') return {options};
      const id = options.relationshipId;
      if(!id || !live()) throw new Error('Missing invitation');
      const row = (await coachingApi.getRelationship(id,scope)).relationship;
      if(!row || row.id!==id || row.studentId!==(trainer?peer:actor) || row.trainerId!==(trainer?actor:peer)
        || row.status!=='PENDING' || row.direction!==options.direction) throw new Error('Invitation changed');
      return {options,row};
    }
  });
  const options = query.isSuccess ? query.data.options : undefined;
  const row = query.isSuccess ? query.data.row : undefined;
  const state = options?.state;
  const id = options?.relationshipId;
  const connected = state==='ACTIVE' || state==='PAUSED';
  const status = state==='PAUSED' ? 'Huấn luyện đang tạm dừng' : 'Đã kết nối huấn luyện';
  if(!close) return connected && id ? <View style={s.notice}><Reveal scale={0.94} duration={240}><Text style={s.success}>✓ {status}</Text></Reveal></View> : null;
  if (connected && id) return <View style={s.card}><CoachingActions relationshipId={id}/></View>;
  const stamp = [state,id,row?.version,row?.canAccept,row?.direction].join('/');
  const incoming = row?.direction==='INCOMING';
  const choice = intent?.stamp===stamp ? intent.choice : undefined;
  const sendLabel = trainer ? 'Mời làm học viên' : 'Yêu cầu huấn luyện';
  const prompts = {
    send:trainer?'Gửi lời mời làm học viên?':'Gửi yêu cầu đến HLV này?',
    accept:trainer?'Nhận người này làm học viên chính thức?':'Chọn người này làm HLV chính thức?',
    reject:'Từ chối lời mời huấn luyện?', cancel:'Hủy lời mời đã gửi?'
  };
  const submit = () => {
    if(!choice || !live() || action.locked || (choice==='accept' && !row?.canAccept)) return;
    const key = createCommandKey();
    action.run(async()=>{
      try {
        if(choice==='send'){
          const send = trainer ? coachingApi.inviteStudent : coachingApi.requestTrainer;
          return await send(peer,key,{...scope,fromFriend:true});
        }
        if(!row) throw new Error('Missing invitation');
        return await coachingApi.relationshipAction(row.id,choice,row.version,undefined,key,scope);
      } finally {
        if(live()) reconcileConnections(cache,actor);
      }
    },async()=>{
      confirm(undefined);
      await query.refetch();
    });
  };
  const ask = (next:Choice) => confirm({choice:next,stamp});
  return <View style={s.card}>
    <Text style={s.title}>Huấn luyện</Text>
    {action.busy || query.isPending ? <ActivityIndicator/> :
      action.uncertain ? <AppButton label="Thử lại" onPress={action.retry}/> :
      !options ? <AppButton label="Tải lại thông tin huấn luyện" variant="secondary" onPress={()=>void query.refetch()}/> :
      choice ? <>
        <Text style={s.text}>{prompts[choice]}</Text>
        <View style={s.row}>
          <AppButton style={s.flex} label="Quay lại" variant="secondary" onPress={()=>confirm(undefined)}/>
          <AppButton style={s.flex} label="Xác nhận" onPress={submit}/>
        </View>
      </> : state==='READY' ? <>
        <Text style={s.text}>Quan hệ huấn luyện bắt đầu khi bên nhận đồng ý. Hai bạn vẫn giữ cuộc trò chuyện này.</Text>
        <AppButton label={sendLabel} icon="invitations" onPress={()=>ask('send')}/>
      </> : row && incoming ? <>
        <Text style={s.text}>{!row.canAccept?'Hiện chưa thể chấp nhận lời mời này.':trainer?'Bạn nhận được yêu cầu huấn luyện.':'HLV mời bạn làm học viên.'}</Text>
        <View style={s.row}>
          <AppButton style={s.flex} label="Từ chối" variant="secondary" onPress={()=>ask('reject')}/>
          {row.canAccept && <AppButton style={s.flex} label="Chấp nhận" onPress={()=>ask('accept')}/>}
        </View>
      </> : row?.direction==='OUTGOING' ? <>
        <Text style={s.text}>Đã gửi · Đang chờ xác nhận</Text>
        <AppButton label="Hủy lời mời" variant="secondary" onPress={()=>ask('cancel')}/>
      </> : <Text style={s.text}>{state==='ASSIGNED' ? trainer?'Học viên đã có HLV chính thức.':'Bạn đã có HLV chính thức.':'Hiện chưa thể kết nối huấn luyện.'}</Text>}
    {!!action.error && <Text accessibilityRole="alert" style={s.text}>{action.error}</Text>}
  </View>;
}
const s = StyleSheet.create({
  card:{backgroundColor:'#F4F2FF',borderRadius:18,padding:14,gap:9,marginVertical:10},
  title:{...typography.body,fontWeight:'700',color:'#332D58'},
  text:{...typography.bodySmall,color:'#514D67'},
  success:{...typography.bodySmall,color:'#08675F',fontWeight:'600'},
  notice:{alignItems:'center',justifyContent:'center',minHeight:44,backgroundColor:'#E9F8F4'},
  row:{flexDirection:'row',gap:8},flex:{flex:1},
});
