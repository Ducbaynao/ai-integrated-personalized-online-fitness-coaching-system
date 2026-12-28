import { Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import React, {useEffect, useState} from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { Platform, Share, StyleSheet } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {AppIcon, type AppIconName} from '@/design-system/components/AppIcon';
import {lightSemanticColors as palette} from '@/design-system/tokens/colors';
import {getAuthSessionBinding, request} from '@/services/apiClient';
import {useDiaryScope} from '@/features/daily-diary/useDiaryScope';
import type {AiConversationTurn} from '@/types/aiAgent';
import {agentQa} from '@/services/agentQa';
import {answerText} from './ChatAnswer';

type Feedback = NonNullable<AiConversationTurn['feedback']>;
type Props = {
  text:string;
  turnId:string;
  question?:boolean;
  onEdit?:()=>void;
  onRegenerate?:()=>void;
  conversationId?:string|null;
  feedback?:Feedback|null;
  onFeedback?:(value:Feedback)=>void;
};

export function ChatMessageActions({text, turnId, question, onEdit, onRegenerate, conversationId, feedback, onFeedback}:Props) {
  const [sheet,setSheet] = useState<'more'|'text'|'feedback'|null>(null);
  const [status,setStatus] = useState('');
  const [copied,setCopied] = useState(false);
  const [busy,setBusy] = useState(false);
  const live = useDiaryScope((conversationId ?? '') + ':' + turnId);
  useEffect(()=>{
    if (!status) return;
    const t=setTimeout(()=>{setStatus('');setCopied(false);},copied?1600:4500);
    return ()=>clearTimeout(t);
  },[status,copied]);
  const plain = question ? text : answerText(text);
  const copy = async () => {
    setSheet(null);
    try {
      if (!await Clipboard.setStringAsync(plain)) throw Error();
      if(live()){ setCopied(true);setStatus('Đã sao chép'); }
    } catch {
      if(live()){setCopied(false);setSheet('text');}
    }
  };
  const share = async () => {
    setSheet(null);
    try {
      if (Platform.OS==='web') {
        if (!navigator.share) { setSheet('text'); return; }
        await navigator.share({text:plain});
      } else await Share.share({message:plain});
    } catch (e) {
      if(live() && (e as Error)?.name!=='AbortError') setStatus('Không thể mở chia sẻ.');
    }
  };
  const rate = async (rating:Feedback['rating'],reason:string|null=null) => {
    if (!conversationId||!live()||busy||!onFeedback||agentQa) return;
    const {authEpoch,capabilityEpoch}=getAuthSessionBinding();
    setBusy(true);
    setSheet(null);
    setCopied(false);
    setStatus('');
    try {
      const result=await request<Feedback>('/ai/conversations/'+encodeURIComponent(conversationId)+'/turns/'+encodeURIComponent(turnId)+'/feedback',{
        method:'PUT',body:{rating,reason},expectedAuthEpoch:authEpoch,expectedCapabilityEpoch:capabilityEpoch,
        shouldContinue:live,retryOn401:false,
      });
      if(live()){
        onFeedback(result);
        setStatus(rating?'Cảm ơn bạn đã góp ý':'Đã bỏ đánh giá');
      }
    } catch {
      if(live()) setStatus('Chưa lưu được đánh giá. Hãy thử lại.');
    } finally {
      if(live()) setBusy(false);
    }
  };
  const action=(name:AppIconName,label:string,run:()=>void,selected=false,disabled=false)=>(
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{selected,disabled}} disabled={disabled}
      style={({pressed})=>[s.icon,(pressed||selected)&&s.active,disabled&&{opacity:.45}]} onPress={run}>
      <AppIcon name={name} size={18} color={selected?palette.primary:'#696478'}/>
    </Pressable>
  );
  const item=(label:string,icon:AppIconName,run:()=>void)=>(
    <Pressable key={label} accessibilityRole="button" style={({pressed})=>[s.item,pressed&&s.active]} onPress={run}>
      <AppIcon name={icon} size={19} color={palette.primary}/><Text style={s.label}>{label}</Text>
    </Pressable>
  );
  return <View style={question?s.right:s.left}>
    <View style={s.tools}>
      {action(copied?'tick':'copy',question?'Sao chép câu hỏi':'Sao chép câu trả lời',copy,copied)}
      {onEdit && action('edit','Sửa câu hỏi',onEdit)}
      {onRegenerate && action('refresh','Trả lời lại',onRegenerate)}
      {!agentQa && !!conversationId && onFeedback && <>
        {action('like','Hữu ích',()=>void rate(feedback?.rating==='UP'?null:'UP'),feedback?.rating==='UP',busy)}
        {action('dislike','Chưa phù hợp',()=>feedback?.rating==='DOWN'?void rate(null):setSheet('feedback'),feedback?.rating==='DOWN',busy)}
      </>}
      {!question && action('more','Tùy chọn câu trả lời',()=>setSheet('more'))}
    </View>
    {!!status && <Text style={s.status} accessibilityLiveRegion="polite">{status}</Text>}
    {sheet && <Modal transparent animationType="fade" visible onRequestClose={()=>setSheet(null)}>
      <View style={s.shade}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Đóng tùy chọn" accessibilityRole="button" onPress={()=>setSheet(null)}/>
        <View style={s.sheet} accessibilityViewIsModal>
          <View style={s.head}>
            <Text style={s.title}>{sheet==='more'?'Câu trả lời':sheet==='text'?'Chọn văn bản':'Điều gì chưa phù hợp?'}</Text>
            {action('close','Đóng',()=>setSheet(null))}
          </View>
          <ScrollView>
            {sheet==='feedback' ? ['Chưa đúng yêu cầu','Thông tin không chính xác','Khó hiểu','Thiếu an toàn','Lý do khác'].map(reason=>item(reason,'chat',()=>void rate('DOWN',reason)))
            : sheet==='text' ? <Text selectable style={s.label}>{plain}</Text> : <>
              {item('Chọn văn bản','summary',()=>setSheet('text'))}
              {(Platform.OS!=='web'||typeof navigator.share==='function') && item('Chia sẻ câu trả lời','share',share)}
              {item('Sao chép','copy',copy)}
            </>}
          </ScrollView>
        </View>
      </View>
    </Modal>}
  </View>;
}
const s=StyleSheet.create({
  right:{alignItems:'flex-end',marginRight:-7}, left:{alignItems:'flex-start',marginLeft:-7},
  tools:{flexDirection:'row',flexWrap:'wrap',alignItems:'center'},
  icon:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center'},
  active:{backgroundColor:palette.brandSoft},
  status:{fontSize:13,lineHeight:18,paddingHorizontal:8,color:palette.textPrimary},
  shade:{flex:1,backgroundColor:'rgba(30,24,53,.32)',justifyContent:'flex-end',alignItems:'center'},
  sheet:{width:'100%',maxWidth:520,maxHeight:'84%',borderTopLeftRadius:25,borderTopRightRadius:25,
    backgroundColor:palette.surface,paddingHorizontal:20,paddingTop:10,paddingBottom:36},
  head:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:6},
  title:{fontSize:18,fontWeight:'600',color:palette.textPrimary,flexShrink:1},
  item:{flexDirection:'row',gap:12,borderRadius:12,paddingHorizontal:6,minHeight:50,alignItems:'center'},
  label:{fontSize:16,lineHeight:24,color:palette.textPrimary,flexShrink:1},
});
