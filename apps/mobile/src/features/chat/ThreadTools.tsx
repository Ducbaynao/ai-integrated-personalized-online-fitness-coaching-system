import { Pressable, Text, TextInput, View } from '@/design-system/surfaces';
import {ReplyBar} from './ReplyBar';
import {StarterChip} from './ChatMotion';
import React, { useState } from 'react';
import { Image, Keyboard, StyleSheet } from 'react-native';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as c } from '@/design-system/tokens/colors';
import { GymStarSheet } from '@/features/daily-diary/components/GymStarSheet';
import { messageTime } from './chatMessageTime';

type Row = {replyToMessageId?:string|null; id:string; senderId:string|null; senderName?:string; body:string; sentAt:string; revoked?:boolean; contentKind?:string|null; attachmentName?:string|null};
const normalize = (s:string)=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/\s+/g,' ').trim();

// Send only a same-thread reference. Quoted text always comes from current readable rows.
const kinds:Record<string,string>={PLAN:'Giáo án',METRICS:'Số đo cơ thể',PHOTO:'Ảnh',VOICE:'Tin nhắn âm thanh'};
function snippet(row:Row){
  if(row.revoked)return 'Nội dung đã thu hồi';
  return (row.contentKind && kinds[row.contentKind]!=='Ảnh' ? kinds[row.contentKind] : null) ||
    row.attachmentName || row.body || 'Ảnh';
}

export function useThreadTools(rows:Row[],actor:string,peer:string,jump:(id:string,offset?:number)=>void,initial:string|undefined, history:{more:boolean;busy:boolean;failed:boolean;load:()=>void;rememberPosition:(id:string)=>Promise<number|undefined>}) {
  const focusRef=React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const [origin,setOrigin]=useState('');
  const originOffset=React.useRef<Promise<number|undefined>|null>(null);
  const [replyId,reply]=useState<string|undefined>(initial);
  const quoted=React.useMemo(()=>{
    const ids=new Set(rows.filter(r=>!r.revoked).map(r=>r.replyToMessageId));
    if(replyId)ids.add(replyId);
    return ids;
  },[rows,replyId]);
  const [media,setMedia]=useState<Record<string,{uri?:string;label?:string}>>({});
  const preview=React.useCallback((id:string,uri?:string,label?:string)=>{
    setMedia(prev=>{
      if(prev[id]?.uri===uri && prev[id]?.label===label)return prev;
      const next={...prev};
      if(uri||label)next[id]={uri,label};else delete next[id];
      return next;
    });
  },[]);

  const [open,show]=useState(false);
  const [term,setTerm]=useState('');
  const [selected,select]=useState('');
  React.useEffect(()=>{
    if(!selected)return;
    const timer=setTimeout(()=>select(''),1200);
    return ()=>clearTimeout(timer);
  },[selected]);
  const [target,setTarget]=useState('');
  const byId=React.useMemo(()=>new Map(rows.map(row=>[row.id,row])),[rows]);
  const source=replyId && byId.get(replyId);
  const author=(row:Row)=>row.senderId===actor?'Bạn':row.senderName||peer;
  const close=()=>{show(false);setTerm('');setTarget('');};
  // Wait for the selected row and any modal dismissal to commit before measuring.
  const [destination,navigate]=useState<{id:string;offset?:number}>();
  React.useLayoutEffect(()=>{
    if(!destination)return;
    const frame=requestAnimationFrame(()=>jump(destination.id,destination.offset));
    return ()=>cancelAnimationFrame(frame);
  },[destination,jump]);
  const go=(id:string)=>{
    if(!byId.has(id)){setTarget(id);show(true);return;}
    close(); Keyboard.dismiss(); select(id);
    navigate({id});
  };
  const oldest=rows[0]?.id;
  const found=byId.has(target);
  const {more:canLoad,busy:loading,failed:failedPage,load:loadPage}=history;
  const attempted=React.useRef('');
  React.useEffect(()=>{
    if(!target){attempted.current='';return;}
    if(found){
      const frame=requestAnimationFrame(()=>{
        setTarget('');show(false);select(target);
        navigate({id:target});
      });
      return ()=>cancelAnimationFrame(frame);
    }
    const key=target+':'+oldest;
    if(canLoad&&!loading&&!failedPage&&attempted.current!==key){
      attempted.current=key;loadPage();
    }
  },[target,found,canLoad,loading,failedPage,loadPage,oldest,jump]);
  const thumbnail=(row:Row)=>{
    if(!row.contentKind||row.revoked)return null;
    const uri=media[row.id]?.uri;
    return uri?<Image source={{uri}} style={{width:38,height:38,borderRadius:7}}/>:
      <View style={{borderRadius:8,padding:6,backgroundColor:'#EEEAFD'}}><AppIcon size={18} color={c.primary}
        name={row.contentKind==='VOICE'?'microphone':row.contentKind==='PLAN'?'calendar':row.contentKind==='PHOTO'?'photo':'measurement'}/></View>;
  };
  const summary=(row:Row)=>row.revoked?snippet(row):media[row.id]?.label||snippet(row);
  const search=(more:boolean,busy:boolean,failed:boolean,load:()=>void)=>{
    if(!open)return null;
    if(target && !failed && (found||busy||more))return null;
    const q=normalize(term);
    const results=target ? rows.filter(row=>row.id===target) : q ? rows.filter(row=>!row.revoked && normalize(snippet(row)).includes(q)).reverse() : [];
    return <GymStarSheet title={target?'Tin nhắn gốc':'Tìm trong hội thoại'} onClose={()=>{if(target)setOrigin('');close();}}
      footer={more ? <Pressable accessibilityRole="button" disabled={busy} onPress={load} style={s.button}><Text style={s.action}>{busy?'Đang tải…':failed?'Thử tải lại':'Tìm tiếp trong tin cũ'}</Text></Pressable>:null}>
      {!target && <TextInput testID="thread-search" autoFocus placeholder="Nhập từ khóa" accessibilityLabel="Tìm nội dung tin nhắn" placeholderTextColor={c.textSecondary} style={s.field} value={term} onChangeText={setTerm}/>}
      {(!!q || !!target) && <Text style={s.hint} accessibilityLiveRegion="polite">{results.length?results.length+' kết quả'+(more?' trong tin đã tải':''):more?'Chưa thấy trong tin đã tải.':target?'Tin gốc không còn khả dụng.':'Không tìm thấy tin nhắn.'}</Text>}
      {results.map(row=>{
        const time=messageTime(row.sentAt);
        return <Pressable key={row.id} accessibilityRole="button" style={s.result} onPress={()=>go(row.id)}>
          <Text style={s.action}>{author(row)}{time?' · '+time.clock+' · '+time.date:''}</Text>
          <Text style={s.body}>{snippet(row)}</Text>
        </Pressable>;
      })}
    </GymStarSheet>;
  };
  return {quoted,focusRef,preview,replyId,reply,selected,search,open,
    backButton:target && !failedPage && (found||loading||canLoad)?
      <Pressable accessibilityRole="button" accessibilityLabel="Hủy tìm tin gốc" onPress={()=>{close();setOrigin('');}}
        style={{position:'absolute',bottom:12,left:16,padding:12,borderRadius:22,backgroundColor:c.brandSoft}}>
        <Text style={s.action} accessibilityLiveRegion="polite">Đang tìm tin gốc…  ×</Text>
      </Pressable>:origin && !open?<Pressable accessibilityRole="button" accessibilityLabel="Quay lại vị trí đọc"
      style={{position:'absolute',bottom:12,left:16,padding:12,borderRadius:22,backgroundColor:c.primary}}
      onPress={async()=>{const offset=await originOffset.current;setOrigin('');select(origin);navigate({id:origin,offset:offset??undefined});}}><Text style={{color:'white'}}>↓  Quay lại</Text></Pressable>:null,
    showSearch:()=>show(true),
    quote:(row:Row)=>{
      const id=!row.contentKind && !row.revoked && row.replyToMessageId;
      if(!id || id===row.id)return null;
      const original=byId.get(id);
      const mine=row.senderId===actor;
      return <Pressable accessibilityRole="button" accessibilityLabel="Xem tin nhắn gốc"
        onPress={event=>{event.stopPropagation();originOffset.current=history.rememberPosition(row.id);setOrigin(row.id);go(id);}}
        style={[s.quote,mine&&{backgroundColor:'rgba(255,255,255,0.16)',borderLeftColor:'#DAD0FF'}]}>
        <View style={{flexShrink:1}}>
          <Text style={[s.action,{fontSize:13},mine&&{color:'white'}]} numberOfLines={1}>{original?author(original):'Tin nhắn gốc'}</Text>
          <Text style={[s.body,{fontSize:13},mine&&{color:'#F6F3FF'}]} numberOfLines={2}>{original?summary(original):'Xem tin trước đó'}</Text>
        </View>
        {original && thumbnail(original)}
      </Pressable>;
    },
    startReply:(row:Row)=>row.revoked?undefined:()=>{reply(row.id);select('');focusRef.current?.focus();},
    banner:(locked:boolean)=><ReplyBar id={replyId}>{replyId ? <View style={s.banner} accessibilityLiveRegion="polite">
      {source && thumbnail(source)}<View style={{flex:1,paddingLeft:10,borderLeftWidth:3,borderColor:c.primary}}><Text numberOfLines={1} style={s.action}>Trả lời {source?author(source):'tin nhắn'}</Text>
      <Text numberOfLines={1} style={s.body}>{source?summary(source):'Tin gốc chưa được tải'}</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Hủy trả lời" disabled={locked} onPress={()=>reply(undefined)} style={s.button}><AppIcon name="close" color={c.primary}/></Pressable>
    </View>:null}</ReplyBar>};
}

export function Starters({trainer, social, choose}:{trainer?:boolean; social?:boolean; choose:(text:string)=>void}){
  const options=social?['Chào bạn!','Hôm nay bạn tập gì?']:trainer?
    ['Buổi tập hôm nay của em thế nào?', 'Em muốn trao đổi gì về giáo án mới?', 'Mình xem lại lịch tập tuần này nhé.']:
    ['Em muốn hỏi về buổi tập hôm nay.', 'Em muốn đổi giờ tập.', 'Mình cùng xem lại số đo của em nhé.'];
  return <View style={s.starters}><Text style={s.hint}>Chạm để gửi lời mở đầu</Text>
    {options.map(text=><StarterChip key={text} text={text} choose={choose} style={s.chip}><Text style={s.action}>{text}  ➤</Text></StarterChip>)}
  </View>;
}
const s=StyleSheet.create({
  hint:{color:c.textSecondary,fontSize:14,paddingVertical:10},
  field:{minHeight:46,borderRadius:14,backgroundColor:c.canvas,paddingHorizontal:14,fontSize:16,color:c.textPrimary},
  body:{color:c.textPrimary,fontSize:14,lineHeight:20},
  action:{color:c.primary,fontWeight:'600',fontSize:14},
  button:{minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center',paddingHorizontal:8},
  result:{paddingVertical:12,borderBottomWidth:1,borderColor:c.border,gap:4},
  quote:{flexDirection:"row",gap:8,alignItems:"center",borderLeftWidth:3,borderLeftColor:c.primary,padding:9,backgroundColor:c.brandSoft,borderRadius:9,minHeight:44},
  banner:{flexDirection:'row',alignItems:'center',backgroundColor:'white',gap:10,borderTopWidth:1,borderColor:c.border,paddingLeft:16,paddingVertical:6},
  starters:{alignItems:'center',gap:8,paddingTop:12},
  chip:{minHeight:44,paddingHorizontal:16,paddingVertical:10,justifyContent:'center',borderRadius:19,backgroundColor:c.brandSoft}
});
