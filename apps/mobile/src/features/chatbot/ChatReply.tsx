import React, {useEffect, useRef, useState} from 'react';
import {Animated, Platform, StyleSheet, useWindowDimensions} from 'react-native';
import {AnimatedView, Pressable, Text, View} from '@/design-system/surfaces';
import {AppIcon, type AppIconName} from '@/design-system/components/AppIcon';
import {useMotion} from '@/design-system/feedback';
import {lightSemanticColors as c} from '@/design-system/tokens/colors';
import {typography} from '@/design-system/tokens/typography';
import {Reveal} from '../chat/MotionSurface';

type Point = {x:number;y:number};
export type Pick = {key:string;label:string;icon?:AppIconName;exclusive?:boolean;testID?:string;
  origin?:Point; commit?:()=>Promise<void>; commitGroup?:(items:Pick[])=>Promise<void>; open?:()=>void};
export type Reply = {picks:Pick[]; choose:(p:Pick,multi?:boolean)=>void; busy:boolean; typing:boolean};
export function togglePick(old:Pick[], item:Pick, multi=false) {
  if(old.some(p=>p.key===item.key)) return old.filter(p=>p.key!==item.key);
  return multi && !item.exclusive ? [...old.filter(p=>!p.exclusive),item] : [item];
}
export function replyText(picks:Pick[], text:string) {
  const typed=text.trim();
  const values=picks.map(p=>p.label);
  if (!values.length) return typed;
  if (!typed) return values.join(', ');
  const has=(v:string)=>values.some(s=>s.toLocaleLowerCase('vi')===v.trim().toLocaleLowerCase('vi'));
  const parts=typed.split(/[,;]/);
  const distinct=parts.some(has)?parts.filter(v=>v.trim()&&!has(v)).map(v=>v.trim()):[typed];
  if(!distinct.length)return values.join(', ');
  return values.join(', ')+(/^(tôi|mình|em|ngoài ra|tớ)\s/i.test(typed)?'. ':', ')+distinct.join(', ');
}
export const equipment:Pick[]=[
  {key:'eq-db',label:'Tạ đơn',icon:'workout'},
  {key:'eq-BARBELL',label:'Tạ đòn',icon:'workout'},
  {key:'eq-BENCH',label:'Ghế tập',icon:'exercise'},
  {key:'eq-CABLE_MACHINE',label:'Máy cáp',icon:'link'},
  {key:'eq-band',label:'Dây kháng lực',icon:'link'},
  {key:'eq-bw',label:'Không dùng dụng cụ',icon:'profile',exclusive:true},
];
export const limitations:Pick[]=[
  {key:'lim-shoulder',label:'Đau vai'},{key:'lim-knee',label:'Đau gối'},
  {key:'lim-back',label:'Đau lưng'},{key:'lim-wrist',label:'Đau cổ tay'},
  {key:'lim-none',label:'Không có hạn chế',exclusive:true,icon:'shield'},
];
export function suggestions(body:string): Pick[] {
  const list = /tiếp tục yêu cầu hay giáo án đang có|tạo giáo án mới hay chỉnh lịch đang có/i.test(body)
    ? ['Tạo lịch tập mới','Tiếp tục bản nháp']
    : /bao nhiêu ngày|mấy tuần|trong bao lâu|1 đến 90 ngày/i.test(body)
    ? ['1 tuần','2 tuần','3 tuần','4 tuần']
    : /dụng cụ|thiết bị tập/i.test(body)?equipment
    : /chấn thương|hạn chế vận động/i.test(body)?limitations
    : /dị ứng/i.test(body)?['Không dị ứng','Hải sản','Đậu phộng','Sữa']
    : /mục tiêu/i.test(body)?['Tăng cơ','Giảm mỡ','Giữ cân','Ăn cân bằng']
    : /bao nhiêu phút|thời lượng/i.test(body)?['30 phút','45 phút','60 phút','90 phút']
    : /mấy buổi|bao nhiêu buổi/i.test(body)?['2 buổi/tuần','3 buổi/tuần','4 buổi/tuần','5 buổi/tuần']
    : /phòng (tập|gym)|tại nhà/i.test(body)?['Tại nhà','Phòng gym']:[];
  return list.map((v,i)=>typeof v==='string'?{label:v,key:'answer-'+i,exclusive:v==='Không dị ứng'}:v);
}
const equipmentCodes:Record<string,string>={
  'eq-db':'DUMBBELL','eq-BARBELL':'BARBELL','eq-BENCH':'BENCH',
  'eq-CABLE_MACHINE':'CABLE_MACHINE','eq-band':'RESISTANCE_BAND',
};
export function rangeSelection(items:Pick[], field:'equipment'|'limitations'){
  if(field==='equipment'){
    const bodyweightOnly=items.some(item=>item.key==='eq-bw');
    return {equipment:bodyweightOnly?[]:items.map(item=>equipmentCodes[item.key]),bodyweightOnly,allowBodyweight:true};
  }
  const noLimitations=items.some(item=>item.key==='lim-none');
  return {limitations:noLimitations?[]:items.map(item=>item.label),noLimitations,requireGeneration:true};
}
export function hintFor(body:string, field?:string|null){
  if(field==='preferredDaysPerWeek')return 'Ví dụ 3 buổi mỗi tuần…';
  if(field==='preferredSessionMinutes')return 'Ví dụ 30 phút mỗi buổi…';
  if(/dụng cụ|thiết bị tập/i.test(body))return 'Nhập dụng cụ bạn có…';
  if(/hạn chế|chấn thương/i.test(body))return 'Mô tả tình trạng của bạn…';
  if(/bao nhiêu ngày|bao lâu|mấy tuần/i.test(body))return 'Ví dụ 3 tuần tiếp theo…';
  if(/dị ứng/i.test(body))return 'Nhập thực phẩm cần tránh…';
  if(/mục tiêu/i.test(body))return 'Chia sẻ mục tiêu của bạn…';
  if(/ngày đo|đo ngày/i.test(body))return 'Nhập ngày đo…';
  return 'Nhập câu trả lời…';
}
const driver=Platform.OS!=='web';
function Waiting({reply,hasChoices}:{reply:Reply;hasChoices:boolean}){
  const motion=useMotion();
  const [pulse]=useState(()=>new Animated.Value(1));
  const animate=motion&&!reply.typing&&!reply.busy;
  useEffect(()=>{
    if(!animate){pulse.setValue(1);return;}
    const beat=(toValue:number)=>Animated.timing(pulse,{toValue,duration:1000,isInteraction:false,useNativeDriver:driver});
    const loop=Animated.loop(Animated.sequence([beat(.4),beat(1)]));
    loop.start();return ()=>loop.stop();
  },[animate,pulse]);
  return <View style={s.wait}><AnimatedView style={[s.dot,{opacity:pulse}]}/>
    <Text style={s.note}>{reply.busy?'Đang gửi…':reply.typing?'Nhấn ↑ để gửi câu trả lời':reply.picks.length?'Chọn thêm hoặc nhập câu trả lời':hasChoices?'Chọn gợi ý hoặc nhập câu trả lời':'Nhập câu trả lời bên dưới'}</Text></View>;
}
function Option({item,reply,multi,full,index}:{item:Pick;reply:Reply;multi:boolean;full:boolean;index:number}){
  const checked=reply.picks.some(p=>p.key===item.key);
  const motion=useMotion();
  const [intro]=useState(()=>new Animated.Value(motion?0:1));
  useEffect(()=>{
    if(!motion){intro.setValue(1);return;}
    const animation=Animated.timing(intro,{toValue:1,duration:170,delay:index*30,isInteraction:false,useNativeDriver:driver});
    animation.start();return ()=>animation.stop();
  },[intro,index,motion]);
  return <AnimatedView style={{width:full?'100%':'48.7%',opacity:intro}}>
    <Pressable testID={item.testID??'inline-chip-'+item.key} accessibilityLabel={item.label}
      accessibilityRole={item.open?'button':'checkbox'} accessibilityState={{checked,disabled:reply.busy}} disabled={reply.busy}
      onPress={e=>{
        if(item.open){item.open();return;}
        const point=e?.nativeEvent;
        reply.choose({...item,origin:point&&Number.isFinite(point.pageX)?{x:point.pageX,y:point.pageY}:undefined},multi);
      }} style={({pressed})=>[s.choice,checked&&s.selected,pressed&&motion&&{transform:[{scale:.97}]}]}>
      <AppIcon name={item.icon??'sparkles'} color={checked?c.primary:c.textSecondary} size={16}/>
      <Text style={[s.label,checked&&s.active]}>{item.label}</Text>
      <View style={{width:16}}>{checked&&<Reveal scale={.55} duration={160} y={0}><AppIcon name="check" size={16} color={c.primary}/></Reveal>}</View>
    </Pressable>
  </AnimatedView>;
}
export function ReplyGrid({reply,items,multi=false}:{reply:Reply;items:Pick[];multi?:boolean}){
  const {width,fontScale}=useWindowDimensions();
  return <View style={{gap:10}}>
    {!!items.length&&<View style={s.grid}>{items.map((item,i)=><Option key={item.key} item={item} reply={reply}
      index={i} multi={multi} full={width/fontScale<315||item.key==="eq-band"||item.label.length>15||items.length%2===1&&i===items.length-1}/>)}</View>}
    <Waiting reply={reply} hasChoices={!!items.length}/>
  </View>;
}
function Tag({item,reply}:{item:Pick;reply:Reply}){
  const motion=useMotion();
  const ref=useRef<React.ComponentRef<typeof View>>(null);
  const [xy]=useState(()=>new Animated.ValueXY());
  useEffect(()=>{
    if(!motion||!item.origin)return;
    const origin=item.origin;
    let live=true;
    ref.current?.measureInWindow?.((x,y,w,h)=>{
      if(!live||!w||!h)return;
      xy.setValue({x:origin.x-x-w/2,y:origin.y-y-h/2});
      Animated.timing(xy,{toValue:{x:0,y:0},duration:240,useNativeDriver:driver,isInteraction:false}).start();
    });
    return ()=>{live=false;xy.stopAnimation();xy.setValue({x:0,y:0});};
  },[motion,item,xy]);
  return <AnimatedView ref={ref} collapsable={false} style={{maxWidth:'100%',transform:xy.getTranslateTransform()}}>
    <Pressable testID={'reply-remove-'+item.key} accessibilityRole="button" accessibilityLabel={'Bỏ '+item.label}
      disabled={reply.busy} onPress={()=>reply.choose(item)} style={s.tag}>
      <Text style={[s.label,s.active,{flex:undefined,flexShrink:1}]}>{item.label}</Text><AppIcon name="close" color={c.primary} size={14}/>
    </Pressable>
  </AnimatedView>;
}
export function ReplyTags({reply}:{reply:Reply}){
  return <View style={s.tags}>{reply.picks.map(p=><Tag key={p.key} item={p} reply={reply}/>)}</View>;
}
const s=StyleSheet.create({
  grid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',rowGap:8},
  choice:{flex:1,flexDirection:'row',alignItems:'center',gap:6,minHeight:46,borderWidth:1,borderColor:c.borderStrong,backgroundColor:c.surface,paddingHorizontal:10,paddingVertical:9,borderRadius:15},
  selected:{backgroundColor:c.brandSoft,borderColor:c.primary},
  label:{...typography.bodySmall,flex:1,color:c.textPrimary,fontWeight:'500'},
  active:{color:c.primaryPressed},
  wait:{flexDirection:'row',alignItems:'center',gap:9,paddingLeft:4,paddingVertical:5},
  dot:{width:7,height:7,backgroundColor:c.primary,borderRadius:5},
  note:{...typography.caption,color:c.textSecondary,flexShrink:1},
  tags:{flexDirection:'row',flexWrap:'wrap',gap:6,paddingHorizontal:9,paddingTop:4},
  tag:{flexDirection:'row',alignItems:'center',gap:6,minHeight:38,backgroundColor:c.brandSoft,borderRadius:12,paddingHorizontal:10},
});
