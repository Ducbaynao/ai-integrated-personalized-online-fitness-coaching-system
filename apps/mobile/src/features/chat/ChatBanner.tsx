import { Pressable, Text, View, AnimatedView } from '@/design-system/surfaces';
import React, {useEffect, useRef, useState} from 'react';
import { Animated, AppState, StyleSheet } from 'react-native';
import {usePathname, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {useAuth} from '@/features/auth/AuthContext';
import {chatApi} from '@/services/chatApi';
import {lightSemanticColors as c} from '@/design-system/tokens/colors';
import {useChatUpdates} from './useChatUpdates';
import { coachingApi } from '@/services/coachingApi';
import { socialChatApi } from '@/services/socialChatApi';
import { getAuthSessionBinding } from '@/services/apiClient';
import { assertQueryReadScope, queryReadScope } from '@/features/shared/queryReadScope';
import { workoutScheduleProposalApi } from '@/services/workoutScheduleProposalApi';
import { readProposalContext } from '@/features/workout-schedule-proposals/studentProposalReads';
import { AppIcon } from '@/design-system/components/AppIcon';
import { InvitationContext, reconcileConnections, useConnectionList } from './connectionData';
import { usePlannerMotion } from '@/features/daily-diary/components/PlannerUi';
import { invitationText } from './ConnectionCards';
import {needsConnectionRefresh, incoming, connectionNotice, connectionLabel, destination, bannerPath, scheduleNotice, scheduleText, type BannerCursor} from './chatBannerState';
import {ModalChat, PeriodBannerThread, ProposalOverlay} from './ModalChat';
import { layout } from '@/design-system/tokens/spacing';

export function ChatBanner({ children }: React.PropsWithChildren) {
  const {user,activeCapability,sessionCapability} = useAuth();
  const binding=getAuthSessionBinding();
  return <SessionBanners key={[user?.id,activeCapability,sessionCapability,binding.authEpoch,binding.capabilityEpoch].join(':')}>{children}</SessionBanners>;
}

function SessionBanners({children}:React.PropsWithChildren){
  const {user,activeCapability,privateGate,sessionCapability}=useAuth();
  const binding=getAuthSessionBinding();
  const [shown,visible]=useState('');
  const motion=usePlannerMotion();
  const [since]=useState(()=>Date.now());
  const actor = user?.id ?? '';
  const role = sessionCapability ?? activeCapability ?? '';
  const [modalPath, setPath] = useState('');
  const [hosted,setHosted] = useState(false);
  const route = usePathname();
  const [periodThread,setPeriodThread] = useState<string>();
  const path = bannerPath(route, modalPath, periodThread);
  const cache = useQueryClient();
  const cursor = useRef<BannerCursor>({});
  const router = useRouter();
  const top = useSafeAreaInsets().top;
  const seen = useRef(new Set<string>());
  const seeded = useRef(false);
  const [wasLocked,lock]=useState(privateGate);
  const [queue,setQueue] = useState<string[]>([]);
  if(wasLocked!==privateGate){lock(privateGate);setQueue([]);visible('');}
  const [active,setActive] = useState(!AppState.currentState || AppState.currentState === 'active');
  const enabled = active && !!actor && !privateGate;
  useChatUpdates(enabled ? actor : '', role);
  const invites=useConnectionList(enabled?actor:'',role,'INCOMING');
  const friends=useQuery({
    queryKey:['social',actor,binding.authEpoch,binding.capabilityEpoch,'inbox','connections'],
    enabled,gcTime:0,refetchInterval:45000,retry:false,
    queryFn:({signal})=>socialChatApi.connections(queryReadScope(binding,signal).shouldContinue),
  });
  const pending=enabled && (invites.rows.length>0 || (!friends.isError &&
    !!friends.data?.some(item=>item.status==='PENDING' && item.incoming)));
  const query = useQuery({
    queryKey:['chat',actor,role,'notifications',binding.authEpoch,binding.capabilityEpoch,'banner'], enabled, gcTime:0,
    queryFn: () => chatApi.notifications(0,true), refetchInterval:role==='STUDENT' && route==='/personalize' ? 5000 : 15000, retry:false,
  });
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      setActive(state === 'active');
      if (state !== 'active') setQueue([]);
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!enabled || query.isError) return;
    if (!query.data || query.isFetching) return;
    const rows = query.data.items;
    if (needsConnectionRefresh(rows,seen.current,seeded.current,since)) reconcileConnections(cache,actor);
    const fresh = incoming(rows,seen.current,actor,path,seeded.current,cursor.current,since);
    seeded.current = true;
    // REST can discover a proposal even when the WebSocket hint was missed.
    if (role==='STUDENT' && rows.some(item=>scheduleNotice(item) && fresh.includes(item.id))) {
      void cache.invalidateQueries({queryKey:['planner-proposals',actor,binding.authEpoch,binding.capabilityEpoch]},
        {cancelRefetch:false});
    }
    const stillVisible = new Set(rows.filter(row=>!row.readAt && (row.chat?.unread ||
      role==='STUDENT' && scheduleNotice(row) ||
      connectionNotice(row) && !(path==='/messages' && row.eventType==='COACHING_REQUEST_PENDING' && shown===row.relatedEntityId)) &&
      destination(row)!==path).map(row=>row.id));
    // Commit the queue together with the seen IDs even when a socket hint refetches immediately.
    setQueue(ids => [...ids, ...fresh].filter(id => stillVisible.has(id)));
  },[query.data,query.isFetching,query.isError,enabled,actor,role,path,shown,since,cache,binding.authEpoch,binding.capabilityEpoch]);
  const row = query.data?.items.find(item => item.id === queue[0]);
  const isSchedule=role==='STUDENT' && !!row && scheduleNotice(row);
  const proposal = useQuery({
    queryKey:['schedule-notice',actor,binding.authEpoch,binding.capabilityEpoch,row?.id,row?.relatedEntityId],
    enabled:enabled && isSchedule, gcTime:0,
    retry:(count,error)=>count<1 && ![401,403,404].includes((error as {status?:number}).status ?? 0),
    queryFn:async ({signal})=>{
      const scope=queryReadScope(binding,signal);
      const [plan,context]=await Promise.all([
        workoutScheduleProposalApi.detail(row!.relatedEntityId!,scope),
        readProposalContext(actor,binding,signal),
      ]);
      assertQueryReadScope(scope);
      if (!context || plan.status!=='PENDING' || plan.supersededByProposalId ||
        context.period.id!==plan.coachingPeriodId || context.rel.trainerId!==plan.trainerId) return null;
      return scheduleText(row!,plan,actor) ?? null;
    },
  });
  const scheduleCaption = isSchedule && proposal.isSuccess ? proposal.data : null;
  const isConnection=!!row && connectionNotice(row);
  const source = useQuery({
    queryKey:['connection-target',actor,binding.authEpoch,binding.capabilityEpoch,'banner',row?.relatedEntityId],
    enabled:enabled && isConnection, gcTime:0, retry:false,
    queryFn:({signal})=>coachingApi.getRelationship(row!.relatedEntityId!,queryReadScope(binding,signal)),
  });
  const rel=!source.isError && source.data?.relationship?.id===row?.relatedEntityId?source.data?.relationship:null;
  const valid=rel && (rel.studentId===actor || rel.trainerId===actor) &&
    (row?.eventType==='COACHING_REQUEST_PENDING'?rel.status==='PENDING' && rel.direction==='INCOMING':
      rel.status==='ACTIVE' && rel.direction==='OUTGOING');
  const caption=rel && valid ? rel.status==='PENDING'?invitationText(rel.counterparty.displayName,rel.studentId===actor)
    :(rel.studentId===actor?'HLV ':'')+rel.counterparty.displayName+' đã chấp nhận':undefined;
  const [offset] = useState(()=>new Animated.Value(-140));
  const rowId=queue[0];
  const waiting = isSchedule ? proposal.isPending :
    isConnection && !valid && !source.isError && (source.isPending || source.isFetching);
  const showBanner = enabled && !query.isError && !!row && !row.readAt &&
    (isSchedule ? !!scheduleCaption : isConnection ? !!valid : !!row.chat?.unread) && path !== destination(row) &&
    !(path==='/messages' && row.eventType==='COACHING_REQUEST_PENDING' && shown===row.relatedEntityId);
  useEffect(() => {
    if (!rowId) return;
    const dismiss = () => setQueue(ids => ids.filter(id => id !== rowId));
    // Verification has a separate deadline. Only a visible banner spends its four seconds.
    if (!showBanner) {
      const deadline = setTimeout(dismiss, waiting ? 15000 : 0);
      return () => clearTimeout(deadline);
    }
    offset.setValue(-140);
    const animation = Animated.timing(offset,{toValue:0,duration:motion?210:0,useNativeDriver:true});
    animation.start();
    const timer = setTimeout(dismiss,4000);
    return () => { clearTimeout(timer); animation.stop(); };
  },[rowId,offset,motion,showBanner,waiting]);
  const banner = (close?: () => void) => {
    if (!showBanner || !row) return null;
    return <AnimatedView style={[styles.banner,isSchedule && styles.schedule,{top:top+6,transform:[{translateY:offset}]}]}>
      <Pressable style={[styles.touch,{flex:1}]} accessibilityRole="button" accessibilityLiveRegion="polite"
        testID={isSchedule?'proposal-banner':undefined} onPress={() => {
        if (AppState.currentState !== 'active' || privateGate || !queryReadScope(binding).shouldContinue()) return;
        setQueue(ids => ids.filter(id => id !== row.id));
        if (isSchedule) {
          void chatApi.readNotification(row.id).then(()=>{
            if (queryReadScope(binding).shouldContinue()) {
              void cache.invalidateQueries({queryKey:['chat',actor,role,'notifications',binding.authEpoch,binding.capabilityEpoch]});
            }
          }).catch(()=>{ /* Opening the proposal does not depend on the read receipt. */ });
        }
        close?.();
        router.push(destination(row) as never);
      }}>
        {isSchedule && <AppIcon name="calendar" size={21} color={c.primary}/>}
        <View style={{flex:1}}>
          <Text style={styles.title} numberOfLines={2}>{scheduleCaption ?? caption ?? row.chat?.senderName ?? connectionLabel(row)}</Text>
          <Text style={{color:c.textPrimary}} numberOfLines={1}>{isSchedule?'Xem đề xuất':row.chat?.preview ?? (row.eventType==='COACHING_REQUEST_PENDING'?'Xem lời mời':'Đã kết nối')}</Text>
        </View>
        {!isConnection && !isSchedule && <Text style={{color:c.textSecondary}}>{new Date(row.createdAt).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'})}</Text>}
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Đóng thông báo" style={{width:44,minHeight:44,justifyContent:'center',alignItems:'center'}}
        onPress={()=>setQueue(ids=>ids.filter(id=>id!==row.id))}><Text style={styles.title}>×</Text></Pressable>
    </AnimatedView>;
  };
  return <InvitationContext.Provider value={{since,pending,visible}}><ModalChat.Provider value={{setPath, banner}}>
    <ProposalOverlay.Provider value={{setHosted,inDetail:route.startsWith('/workout-schedule-proposals/'),
      banner:close=>isSchedule && !modalPath ? banner(close) : null}}>
      <PeriodBannerThread.Provider value={setPeriodThread}>{children}</PeriodBannerThread.Provider>
    </ProposalOverlay.Provider>
    {!modalPath && !(isSchedule && hosted) && banner()}
  </ModalChat.Provider></InvitationContext.Provider>;
}
const styles = StyleSheet.create({
  banner:{flexDirection:'row',alignItems:'center',position:'absolute',left:12,right:12,zIndex:100,elevation:8,borderRadius:18,backgroundColor:'white',borderColor:c.border,borderWidth:1},
  schedule:{maxWidth:layout.prototypeContentMaxWidth, marginHorizontal:'auto',boxShadow:'0 4px 16px #30205126'},
  touch:{flexDirection:'row',alignItems:'center',gap:10,minHeight:64,padding:14},
  title:{fontWeight:'700',color:c.primary},
});
