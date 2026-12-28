import { Pressable, Text, View } from '@/design-system/surfaces';
import {Reveal} from './ChatMotion';
import React, {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as c } from '@/design-system/tokens/colors';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { chatApi, type InboxMark, type ChatScope, type Dialogue } from '@/services/chatApi';
import type { InboxSignal } from './useChatUpdates';
import type { AuthSessionBinding } from '@/services/apiClient';

type Mark = 'pin'|'follow';
const field = {pin:'pinned',follow:'needsReply'} as const;
const threadId=(key:string)=>key.slice(key.indexOf('.')+1);

async function importMarks(key:string,scope:ChatScope,signal:AbortSignal){
  const raw=Platform.OS==='web'?localStorage.getItem(key):await SecureStore.getItemAsync(key);
  if(!raw)return false;
  const legacy=JSON.parse(raw);
  for(const [id,value] of Object.entries(legacy)){
    if(!/^(coach|social)\.[0-9a-f-]{36}$/i.test(id) || typeof value!=='number' || !(value&3))continue;
    if(signal.aborted || !scope.shouldContinue())return false;
    try {
      await chatApi.setMark(threadId(id),{
        importOnly:true, ...(value&1?{pinned:true}:{}), ...(value&2?{needsReply:true}:{})
      },scope);
    } catch(error){
      if((error as {status?:number}).status!==404)throw error;
    }
  }
  if(Platform.OS==='web')localStorage.removeItem(key);
  else await SecureStore.deleteItemAsync(key);
  return true;
}

export function useInboxMarks(actor:string,role:string,binding:AuthSessionBinding,live:()=>boolean,pairs:Dialogue[]=[]){
  const cache=useQueryClient();
  const queryKey=['chat',actor,binding.authEpoch,binding.capabilityEpoch,'marks',role];
  const scope={...binding,shouldContinue:live};
  const imported=useRef(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [importError,setImportError]=useState('');
  const [menu,setMenu]=useState('');
  const [connected,setConnected]=useState(false);
  const [revision,setRevision]=useState(0);
  const handled=useRef(0);
  const onInbox=useCallback((signal:InboxSignal)=>{
    if(signal!=='marks')setConnected(signal==='ready');
    // Reconcile after every subscription, including events missed while disconnected.
    if(signal!=='offline')setRevision(value=>value+1);
  },[]);
  const query=useQuery({
    queryKey,enabled:!!actor,gcTime:0,retry:1,refetchInterval:state=>
      busy || (connected && state.state.status!=='error' && !importError) ? false : 5000,
    queryFn:async({signal})=>{
      const rows=await chatApi.marks(scope,signal);
      if(imported.current || signal.aborted)return rows;
      try{
        const changed=await importMarks('gymstar.inbox.v1.'+actor+'.'+role,scope,signal);
        if(signal.aborted || !live())return rows;
        imported.current=true;
        setImportError('');
        if(changed)return chatApi.marks(scope,signal);
      }catch{
        if(live())setImportError('Chưa đồng bộ hết dấu cũ trên máy này.');
      }
      return rows;
    }
  });
  const {isFetching,refetch}=query;
  useEffect(()=>{
    // A signal racing an initial read, local write or device import needs one fresh read
    // after that operation settles. Multiple pending signals share the same read.
    if(!live() || busy || isFetching || revision===handled.current)return;
    handled.current=revision;
    void refetch();
  },[revision,busy,isFetching,live,refetch]);
  const ready=Array.isArray(query.data);
  const entries=useMemo(()=>new Map((Array.isArray(query.data)?query.data:[]).map(row=>[row.conversationId,row])),[query.data]);
  const aliases=new Map(pairs.flatMap(pair=>pair.sources.map(id=>[id,pair.sources] as const)));
  const has=(id:string,type:Mark)=>(aliases.get(threadId(id))??[threadId(id)]).some(key=>!!entries.get(key)?.[field[type]]);
  async function toggle(type:Mark){
    if(!ready || !menu || busy || !live())return;
    const id=threadId(menu);
    const patch={[field[type]]:!has(menu,type)};
    setBusy(true);
    setError('');
    try{
      await cache.cancelQueries({queryKey});
      const saved=await chatApi.setMark(id,patch,scope);
      if(live()){
        await cache.cancelQueries({queryKey});
        const ids=aliases.get(id)??[id];
        cache.setQueryData<InboxMark[]>(queryKey,rows=>[...(rows??[]).filter(row=>!ids.includes(row.conversationId)),
          ...ids.map(conversationId=>({...saved,conversationId}))]);
        void cache.invalidateQueries({queryKey});
      }
    }catch{if(live())setError('Chưa lưu được dấu hội thoại. Hãy thử lại.');}
    finally{if(live()){setBusy(false);setMenu('');}}
  }
  return {has,menu,onInbox,error:error || importError || (query.isError?'Chưa cập nhật được dấu hội thoại. Đang thử lại…':''),open:(id:string)=>{if(ready && !busy)setMenu(id);},
    badge:(id:string)=>has(id,'follow')||has(id,'pin')?<View style={{flexDirection:'row',gap:4,alignItems:'center',flexWrap:'wrap'}}>
      {has(id,'pin') && <Text style={{color:c.primary,fontSize:12,fontWeight:'600'}}>Đã ghim</Text>}
      {has(id,'follow') && <Reveal duration={160} scale={0.91} style={{backgroundColor:'#FFF1D6',paddingHorizontal:8,paddingVertical:2,borderRadius:10}}><Text style={{color:'#925010',fontSize:12,fontWeight:'600'}}>Cần phản hồi</Text></Reveal>}
    </View>:null,
    sheet:(name:string,info?:()=>void)=>name && menu ? <GymStarSheet chatMotion swipeDown bottom title={name} onClose={()=>setMenu('')}>
      {(['pin','follow'] as const).map(type=>{
        const label=type==='pin'?(has(menu,type)?'Bỏ ghim':'Ghim hội thoại'):(has(menu,type)?'Đã phản hồi':'Đánh dấu cần phản hồi');
        return <Pressable key={type} accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={()=>void toggle(type)}
          style={{flexDirection:'row',alignItems:'center',minHeight:56,gap:12}}>
          <AppIcon name={type==='pin'?'bookmark':'goal'} color={c.primary}/>
          <Text style={{color:c.textPrimary,fontSize:16}}>{label}</Text>
        </Pressable>;
      })}
      {info && <Pressable accessibilityRole="button" accessibilityLabel="Chi tiết cuộc trò chuyện"
        onPress={()=>{setMenu('');info();}} style={{flexDirection:'row',alignItems:'center',minHeight:54,gap:12}}>
        <AppIcon name="info" color={c.primary}/><Text style={{fontSize:16,color:c.textPrimary}}>Chi tiết cuộc trò chuyện</Text>
      </Pressable>}
      <Text style={{color:c.textSecondary,fontSize:13}}>Chỉ bạn thấy các dấu này trên các thiết bị đã đăng nhập.</Text>
    </GymStarSheet>:null};
}
