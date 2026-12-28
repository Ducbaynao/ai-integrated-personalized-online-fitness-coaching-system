import { Pressable, Text, View } from '@/design-system/surfaces';
import React from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import {AppIcon, type AppIconName} from '@/design-system/components/AppIcon';
import {lightSemanticColors as palette} from '@/design-system/tokens/colors';
import {fontFamily} from '@/design-system/tokens/typography';

type Starter = {label:string; icon:AppIconName; question:string; color:string; tint:string};
const starters:Starter[]=[
  {label:'Lập lịch tập cá nhân',icon:'calendar',question:'Lên giúp mình lịch tập trong 2 tuần, mỗi tuần 3 buổi, mỗi buổi 45 phút.',color:'#694DC4',tint:'#F0ECFF'},
  {label:'Lên thực đơn 7 ngày',icon:'nutrition',question:'Lên giúp mình thực đơn 7 ngày, bắt đầu từ ngày mai.',color:'#AE5C20',tint:'#FFF1E4'},
  {label:'Hướng dẫn một bài tập',icon:'workout',question:'Hướng dẫn mình cách tập squat đúng kỹ thuật.',color:'#117667',tint:'#E4F7F0'},
  {label:'Phân tích phiếu InBody',icon:'measurement',question:'Giúp mình đọc các chỉ số trên phiếu InBody này.',color:'#385FAF',tint:'#ECF2FF'},
];

export function ChatIntro({onChoose,inbody,student}:{onChoose:(text:string,photo:boolean)=>void;inbody:boolean;student:boolean}){
  const {height}=useWindowDimensions();
  const compact=height<640;
  const short=height<480;
  return <View style={[s.intro,compact && {paddingVertical:0,gap:6}]}>
    {!compact && <>
    <View style={s.star}><AppIcon name="sparkles" size={27} color={palette.primary}/></View>
    <Text accessibilityRole="header" style={s.title}>Hôm nay mình có thể{String.fromCharCode(10)}giúp gì cho bạn?</Text>
    </>}
    {compact && !short && <Text accessibilityRole="header" style={[s.title,{fontSize:20,marginBottom:6}]}>Bạn muốn làm gì hôm nay?</Text>}
    <View style={short?s.grid:{gap:compact?6:10}}>
    {starters.filter(item=>item.icon!=='measurement'||(inbody&&student)).map((item,index)=>
      <Pressable key={item.icon} accessibilityRole="button" testID={'chatbot-suggestion-'+index}
        accessibilityLabel={item.label} accessibilityHint={item.icon==='measurement'?'Chọn ảnh phiếu và điền câu hỏi':'Điền câu hỏi vào ô soạn để bạn chỉnh sửa trước khi gửi'}
        onPress={()=>onChoose(item.question,item.icon==='measurement')}
        style={({pressed})=>[s.row,compact&&{paddingVertical:5},short&&s.tile,pressed&&s.pressed]}>
        <View style={[s.mark,{backgroundColor:item.tint}]}><AppIcon name={item.icon} size={19} color={item.color}/></View>
        <Text style={s.label}>{item.label}</Text>
        {!short && <View style={{transform:[{rotate:'-45deg'}]}}><AppIcon name="arrow" size={18} color={palette.textSecondary}/></View>}
      </Pressable>)}
    </View>
  </View>;
}
const s=StyleSheet.create({
  grid:{flexDirection:'row',flexWrap:'wrap',gap:8},
  tile:{width:'48%',minHeight:66,paddingHorizontal:7,gap:6},
  intro:{flexGrow:1,justifyContent:'center',paddingVertical:18,width:'100%',maxWidth:410,alignSelf:'center',gap:10},
  star:{alignSelf:'center',marginBottom:2},
  title:{fontFamily:fontFamily.semiBold,fontWeight:'600',fontSize:25,lineHeight:32,letterSpacing:-.5,textAlign:'center',color:palette.textPrimary,marginBottom:16},
  row:{flexDirection:'row',alignItems:'center',paddingVertical:10,paddingHorizontal:12,borderRadius:18,borderWidth:1,borderColor:'#E7E5EE',gap:12,backgroundColor:palette.surface},
  mark:{width:34,height:34,borderRadius:12,alignItems:'center',justifyContent:'center'},
  label:{fontFamily:fontFamily.medium,fontWeight:'500',fontSize:15,lineHeight:21,color:palette.textPrimary,flex:1},
  pressed:{backgroundColor:palette.brandSoft},
});
