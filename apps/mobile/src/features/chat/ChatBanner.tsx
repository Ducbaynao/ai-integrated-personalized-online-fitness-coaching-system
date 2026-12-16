import React, {useEffect, useRef, useState} from 'react';
import {Animated, AppState, Pressable, StyleSheet, Text, View} from 'react-native';
import {usePathname, useRouter} from 'expo-router';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useQuery} from '@tanstack/react-query';
import {useAuth} from '@/features/auth/AuthContext';
import {chatApi} from '@/services/chatApi';
import {lightSemanticColors as c} from '@/design-system/tokens/colors';
import {useChatUpdates} from './useChatUpdates';
import {incoming, destination, bannerPath, type BannerCursor} from './chatBannerState';
import {ModalChat, PeriodBannerThread} from './ModalChat';

export function ChatBanner({ children }: React.PropsWithChildren) {
  const {user,activeCapability,privateGate} = useAuth();
  const actor = user?.id ?? '';
  const role = activeCapability ?? '';
  const [modalPath, setPath] = useState('');
  const route = usePathname();
  const [periodThread,setPeriodThread] = useState<string>();
  const path = bannerPath(route, modalPath, periodThread);
  const cursor = useRef<BannerCursor>({});
  const router = useRouter();
  const top = useSafeAreaInsets().top;
  const seen = useRef(new Set<string>());
  const seeded = useRef(false);
  const [queue,setQueue] = useState<string[]>([]);
  const [active,setActive] = useState(AppState.currentState === 'active');
  const enabled = active && !!actor && !privateGate;
  useChatUpdates(enabled ? actor : '', role);
  const query = useQuery({
    queryKey:['chat',actor,role,'notifications','banner'], enabled, gcTime:0,
    queryFn: () => chatApi.notifications(0,true), refetchInterval:15000, retry:false,
  });
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      setActive(state === 'active');
      if (state !== 'active') { seeded.current = false; setQueue([]); }
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!enabled || query.isError) return;
    if (!query.data || query.isFetching) return;
    const rows = query.data.items;
    const fresh = incoming(rows,seen.current,actor,path,seeded.current,cursor.current);
    seeded.current = true;
    const stillVisible = new Set(rows.filter(row=>!row.readAt && row.chat?.unread &&
      destination(row)!==path).map(row=>row.id));
    // Commit the queue together with the seen IDs even when a socket hint refetches immediately.
    setQueue(ids => [...ids, ...fresh].filter(id => stillVisible.has(id)));
  },[query.data,query.isFetching,query.isError,enabled,actor,path]);
  const row = query.data?.items.find(item => item.id === queue[0]);
  const [offset] = useState(()=>new Animated.Value(-140));
  const rowId=row?.id;
  useEffect(() => {
    if (!rowId) return;
    offset.setValue(-140);
    const animation = Animated.timing(offset,{toValue:0,duration:210,useNativeDriver:true});
    animation.start();
    const timer = setTimeout(() => setQueue(ids => ids.filter(id => id !== rowId)),4000);
    return () => { clearTimeout(timer); animation.stop(); };
  },[rowId,offset]);
  const banner = (close?: () => void) => {
    if (!enabled || query.isError || !row?.chat?.unread || row.readAt || path === destination(row)) return null;
    return <Animated.View style={[styles.banner,{top:top+6,transform:[{translateY:offset}]}]}>
      <Pressable style={styles.touch} accessibilityRole="button" accessibilityLiveRegion="polite" onPress={() => {
        if (AppState.currentState !== 'active' || privateGate) return;
        setQueue(ids => ids.slice(1));
        close?.();
        router.push(destination(row) as never);
      }}>
        <View style={{flex:1}}>
          <Text style={styles.title} numberOfLines={1}>{row.chat.senderName}</Text>
          <Text style={{color:c.textPrimary}} numberOfLines={1}>{row.chat.preview}</Text>
        </View>
        <Text style={{color:c.textSecondary}}>{new Date(row.createdAt).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'})}</Text>
      </Pressable>
    </Animated.View>;
  };
  return <ModalChat.Provider value={{setPath, banner}}>
    <PeriodBannerThread.Provider value={setPeriodThread}>{children}</PeriodBannerThread.Provider>
    {!modalPath && banner()}
  </ModalChat.Provider>;
}
const styles = StyleSheet.create({
  banner:{position:'absolute',left:12,right:12,zIndex:100,elevation:8,borderRadius:18,backgroundColor:'white',borderColor:c.border,borderWidth:1},
  touch:{flexDirection:'row',alignItems:'center',gap:10,minHeight:64,padding:14},
  title:{fontWeight:'700',color:c.primary},
});
