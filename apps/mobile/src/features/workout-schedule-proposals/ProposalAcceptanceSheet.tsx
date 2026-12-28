import { Pressable, Text, View } from '@/design-system/surfaces';
import React, {useState} from 'react';
import { StyleSheet } from 'react-native';
import moment from 'moment-timezone';
import {AppIcon} from '@/design-system/components/AppIcon';
import {colors} from '@/design-system/tokens/colors';
import type {AcceptancePreview, DayImpact, ImpactSession} from '@/types/workoutScheduleProposal';
import {GymStarSheet} from '../daily-diary/components/GymStarSheet';
import {plannerColors as c} from '../daily-diary/components/plannerColors';
import {compactRange} from './proposalCalendarModel';
import {ProposalButton, ui, useProposalTheme} from './ProposalUi';

export const impactColor='#A44805';
export const impactSurface='#FFF4E5';
export function ImpactDot() {
  return <View style={s.dot}/>;
}

function Sessions({items,retained=[],full,ink}:{items:ImpactSession[];retained?:ImpactSession[];full?:boolean;ink:string}) {
  if (!items.length && !retained.length) return <Text style={{color:ink,fontWeight:'700'}}>☾ Nghỉ</Text>;
  return <>{[...items,...retained].map((item,i)=><View key={i} style={{gap:2}}>
    {i>=items.length && <View style={[ui.row,{gap:3}]}>
      <AppIcon name="plannerLock" size={12} color={ink}/><Text style={{color:ink,fontSize:12}}>Giữ lại</Text>
    </View>}
    <Text style={{color:ink,fontWeight:full?'700':'500',fontSize:full?15:12}}>{item.name || 'Buổi tập'}</Text>
    {!!item.start && <Text style={{color:ink,fontSize:12}}>{item.start}{full && !!item.end?' – '+item.end:''}</Text>}
  </View>)}</>;
}

export function DayComparison({day}:{day:DayImpact}) {
  return <View style={[ui.row,{gap:6}]}>
    <View style={[s.panel,{backgroundColor:colors.neutral[100]}]}>
      <Text style={{fontSize:12,color:c.dim}}>Hiện tại</Text>
      <Sessions items={day.current} retained={day.retained} full ink={c.ink}/>
    </View>
    <Text style={{color:c.violet,fontSize:18}}>→</Text>
    <View style={[s.panel,{backgroundColor:c.soft}]}>
      <Text style={{fontSize:12,color:c.violet}}>Sau khi nhận</Text>
      <Sessions items={day.incoming} retained={day.retained} full ink={c.ink}/>
    </View>
  </View>;
}

export function ProtectedSessions({day}:{day:DayImpact}) {
  const theme=useProposalTheme();
  return <Sessions items={[]} retained={day.retained} full ink={theme.ink}/>;
}

export function ImpactTable({days,select}:{days:DayImpact[];select?:(date:string)=>void}) {
  const theme=useProposalTheme();
  const ink=select?theme.ink:c.ink;
  const accent=select?theme.accent:c.violet;
  const title={color:select?theme.ink:impactColor,fontSize:12,fontWeight:'600' as const};
  return <View testID={select?'calendar-comparison':'sheet-comparison'} style={{gap:2}}>
    <View style={[ui.row,{gap:3,paddingVertical:5}]}>
      <Text style={[title,s.date]}>Ngày</Text>
      <Text style={[title,{flex:1}]}>Hiện tại</Text>
      <View style={{width:22}}/>
      <Text style={[title,{flex:1}]}>Sau khi nhận</Text>
    </View>
    {days.filter(day=>day.current.length).map(day=>{
      const content=<View style={[ui.row,s.line]}>
        <Text style={[s.date,{color:accent,fontSize:12,fontWeight:'600'}]}>{moment.utc(day.date).format('DD/MM')}</Text>
        <View style={s.column}><Sessions items={day.current} retained={day.retained} ink={ink}/></View>
        <Text style={{width:22,fontSize:17,color:ink}}>→</Text>
        <View style={s.column}><Sessions items={day.incoming} retained={day.retained} ink={ink}/></View>
      </View>;
      return select?<Pressable key={day.date} accessibilityRole="button" testID={'impact-'+day.date}
        onPress={()=>select(day.date)} style={{borderBottomWidth:StyleSheet.hairlineWidth,borderColor:theme.border}}>
        {content}
      </Pressable>:<View key={day.date}>{content}</View>;
    })}
  </View>;
}

export function ProposalAcceptanceSheet({preview,save,toggle,cancel,confirm,busy,disabled,error,retry,uncertain}:{
  preview:AcceptancePreview; save:boolean; toggle:()=>void; cancel:()=>void; confirm:()=>void;
  busy:boolean; disabled:boolean; error?:string|null; retry:boolean; uncertain:boolean;
}) {
  const [expanded,expand]=useState(false);
  const replace=preview.replacedDays>0;
  const unavailable=replace && save && !preview.canSaveCopy;
  const count=preview.sessionCount;
  const label=retry?'Thử lại':replace?'Thay lịch và nhận':'Xác nhận thêm';
  return <GymStarSheet bottom customBody={!replace && !error} title={replace?'Nhận '+count+' buổi từ HLV?':'Thêm '+count+' buổi vào lịch?'}
    onClose={cancel} footer={<View style={[ui.footer,ui.row]}>
      <View style={{flex:2}}><ProposalButton testID="proposal-cancel" label="Quay lại" secondary disabled={busy} onPress={cancel}/></View>
      <View style={{flex:3}}><ProposalButton testID="proposal-confirm-decision" label={label} busy={busy}
        onPress={confirm} disabled={disabled || unavailable}/></View>
    </View>}>
    <View testID="proposal-confirmation" style={{gap:10}}>
      {replace && <>
        <View style={ui.row}>
          <AppIcon name="calendar" color={c.dim} size={16}/>
          <Text style={{color:c.dim,fontSize:13}}>{compactRange(preview.startDate,preview.endExclusive)}</Text>
        </View>
        <View style={{backgroundColor:impactSurface,borderRadius:16,paddingHorizontal:12}}>
          <Pressable accessibilityRole="button" accessibilityState={{expanded}} testID="sheet-impact"
            onPress={()=>expand(!expanded)} style={[ui.row,{paddingVertical:11,minHeight:48}]}>
            <View style={{flex:1,gap:4}}>
              <View style={ui.row}><ImpactDot/><Text style={s.strong}>{preview.replacedDays} ngày thay lịch</Text></View>
              {preview.restDays>0 && <Text style={{color:impactColor,fontSize:13}}>{preview.restDays} ngày chuyển thành ngày nghỉ</Text>}
            </View>
            <Text style={s.strong}>{expanded?'Thu gọn':'Xem'}</Text>
            <View style={{transform:[{rotate:expanded?'180deg':'0deg'}]}}><AppIcon name="down" size={14} color={impactColor}/></View>
          </Pressable>
          {expanded && <View style={{paddingVertical:7,borderTopWidth:1,borderColor:colors.warning[100]}}>
            <ImpactTable days={preview.days}/>
          </View>}
        </View>
        <Pressable accessibilityRole="checkbox" accessibilityState={{checked:save,disabled:busy||uncertain}}
          accessibilityLabel="Lưu lịch cũ vào Kho giáo án" testID="save-personal-copy" onPress={toggle}
          disabled={busy||uncertain} style={[ui.row,{minHeight:44}]}>
          <View style={[s.checkbox,save && {backgroundColor:colors.brand[600],borderColor:colors.brand[600]}]}>
            {save && <AppIcon name="check" color={colors.neutral[0]} size={17}/>}
          </View>
          <Text style={{color:c.ink,flex:1,fontWeight:'500'}}>Lưu lịch cũ vào Kho giáo án</Text>
        </Pressable>
        {!save && <Text style={{color:c.danger,paddingLeft:28}}>Lịch cũ sẽ không được lưu.</Text>}
        {unavailable && <Text accessibilityRole="alert" style={{color:c.danger}}>Chưa thể lưu lịch cũ. Có buổi không đủ dữ liệu để lưu vào Kho.</Text>}
      </>}
      {!!error && <Text accessibilityRole="alert" testID="proposal-decision-error" style={{color:c.danger}}>{error}</Text>}
    </View>
  </GymStarSheet>;
}

const s=StyleSheet.create({
  dot:{width:10,height:10,borderRadius:5,borderWidth:1,borderColor:colors.neutral[0],backgroundColor:'#F3821B'},
  strong:{color:impactColor,fontWeight:'700',fontSize:13,flexShrink:1},
  panel:{flex:1,borderRadius:12,padding:10,gap:6},
  date:{width:44},
  line:{minHeight:46,paddingVertical:7,gap:3},
  column:{flex:1,gap:6},
  checkbox:{width:20,height:20,borderWidth:1,borderColor:c.dim,borderRadius:3,alignItems:'center',justifyContent:'center'},
});
