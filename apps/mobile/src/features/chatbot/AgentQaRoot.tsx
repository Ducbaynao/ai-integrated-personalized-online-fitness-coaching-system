import { Text, View } from '@/design-system/surfaces';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Button } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as SecureStore from 'expo-secure-store';
import * as SplashScreen from 'expo-splash-screen';
import { AuthContext } from '@/features/auth/AuthContext';
import { StudentChatbotTabScreen } from '@/features/daily-diary/StudentChatbotTabScreen';
import { bindQa, parseTicket, qaStore, revokeQa, verifyQa, Ticket } from '@/services/agentQa';
import { ApiError } from '@/types/auth';

async function disabled():Promise<never>{ throw new Error('QA'); }

export function AgentQaRoot({ready}:{ready:boolean}){
 const [permission,requestPermission]=useCameraPermissions();
 const [session,setSession]=useState<Ticket>();
 const [message,setMessage]=useState('Đang kiểm tra phiên…');
 const [scan,setScan]=useState(false);
 const busy=useRef(false);
 const generation=useRef(0);

 const clear=useCallback(async (reason:string)=>{
   generation.current++;
   bindQa(undefined);
   setSession(undefined);
   setScan(false);
   setMessage(reason);
   await SecureStore.deleteItemAsync(qaStore).catch(()=>undefined);
 },[]);

 const connect=useCallback(async (code?:string)=>{
   if(busy.current)return;
   busy.current=true;
   const stamp=++generation.current;
   try{
     const raw=code??await SecureStore.getItemAsync(qaStore);
     if(stamp!==generation.current)return;
     setScan(false);
     if(!raw){setMessage('Quét mã trên máy tính.');return;}
     let ticket:Ticket;
     try{ticket=parseTicket(raw);}catch{await clear('Mã không hợp lệ hoặc đã hết hạn.');return;}
     await verifyQa(ticket);
     if(stamp!==generation.current)return;
     if(code)await SecureStore.setItemAsync(qaStore,raw);
     if(stamp!==generation.current)return;
     bindQa(ticket,()=>void clear('Phiên đã kết thúc.'));
     setSession(ticket);
   }catch(e){
     if(stamp!==generation.current)return;
     if(e instanceof ApiError && [401,403].includes(e.status))await clear('Phiên không còn quyền truy cập.');
     else setMessage('Không thể kết nối QA. Kiểm tra kết nối hoặc quét lại mã.');
   }finally{busy.current=false;}
 },[clear]);

 useEffect(()=>{
   if(!ready)return;
   let active=true;
   void SplashScreen.hideAsync().catch(()=>undefined).then(()=>{if(active)void connect();});
   const counter=generation;
   return ()=>{active=false;counter.current++;busy.current=false;bindQa(undefined);};
 },[ready,connect]);

 useEffect(()=>{
   if(!session)return;
   const stamp=generation.current;
   const check=async()=>{
     try{await verifyQa(session);}
     catch(e){
       if(stamp!==generation.current)return;
       if(e instanceof ApiError&&[401,403].includes(e.status))await clear('Phiên đã kết thúc.');
       else {
         generation.current++;
         bindQa(undefined);
         setSession(undefined);
         setMessage('Mất kết nối QA. Kết nối lại để xem lịch sử.');
       }
     }
   };
   const sub=AppState.addEventListener('change',state=>{if(state==='active')void check();});
   const timer=setInterval(check,30000);
   const end=setTimeout(()=>void clear('Phiên đã hết hạn.'),Math.max(0,session.expires-Date.now()));
   return ()=>{sub.remove();clearInterval(timer);clearTimeout(end);};
 },[session,clear]);

 if(!ready)return null;
 if(session)return <AuthContext.Provider value={{
   user:{id:session.actor,email:'',displayName:'QA',status:'ACTIVE',preferredLocale:'vi',timezone:'Asia/Ho_Chi_Minh',
     emailVerifiedAt:null,createdAt:'',phoneNumber:null,roles:['STUDENT'],permissions:[],
     capabilities:{hasStudentProfile:true,hasTrainerProfile:false,canCoach:false},
     settings:{weekStartsOn:1,measurementSystem:'METRIC',accessibilityPreferences:{},privacyPreferences:{}}},
   activeCapability:'STUDENT',status:'AUTHENTICATED',isLoading:false,restoreError:null,sessionNotice:null,
   login:disabled,register:disabled,confirmEmail:disabled,resendVerification:disabled,refreshUser:disabled,setActiveCapability:disabled,retrySessionRestore:disabled,
   logout:async()=>{const job=revokeQa(session).catch(()=>undefined);await clear('Đã thoát trên thiết bị.');await job;}
 }}><StudentChatbotTabScreen /></AuthContext.Provider>;

 return <View style={{flex:1,padding:24,gap:16,justifyContent:'center',backgroundColor:'white'}}>
   <Text>ChatGiHiHi · QA</Text>
   <Text>{message}</Text>
   {scan && permission?.granted ? <>
     <CameraView style={{aspectRatio:1}} barcodeScannerSettings={{barcodeTypes:['qr']}} onBarcodeScanned={({data})=>void connect(data)}/>
     <Button title="Đóng" onPress={()=>setScan(false)}/>
   </> : <>
     <Button title="Quét mã QA" onPress={async()=>{
       if(permission?.granted||(await requestPermission()).granted)setScan(true);
       else setMessage('Cho phép dùng camera trong Cài đặt để quét mã.');
     }}/>
     <Button title="Kết nối lại" onPress={()=>void connect()}/>
   </>}
 </View>;
}
