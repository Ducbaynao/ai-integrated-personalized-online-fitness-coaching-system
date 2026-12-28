import { Pressable, Text, View } from '@/design-system/surfaces';
import React, {useState} from 'react';

import moment from 'moment-timezone';
import {AppIcon} from '@/design-system/components/AppIcon';
import {DatePickerModal} from '@/components/ui/DatePickerModal';
import {DateInputField} from '@/components/ui/DateInputField';
import {GymStarSheet} from '../daily-diary/components/GymStarSheet';
import {plannerColors as c} from '../daily-diary/components/plannerColors';
import {ConfirmationSheet, ProposalButton, ui, useProposalTheme} from './ProposalUi';
import {ScheduleTime, DurationChips} from './ScheduleTime';
import {civilDate} from './proposalCalendarModel';
import {templateSlots, type Row} from './templateSlots';

function ProposalDate({label, value, onChange, minDate, error}: {
  label: string; value: string; onChange: (date: string) => void; minDate?: string; error?: string;
}) {
  const day = moment.utc(value, 'DD/MM/YYYY', true);
  return <DateInputField label={label} minDate={minDate} error={error} value={day.isValid() ? day.format('YYYY-MM-DD') : ''}
    onChange={iso => onChange(iso ? moment.utc(iso).format('DD/MM/YYYY') : '')} />;
}

export function ProposalStartPicker({start,today,tomorrow,blocked,expired,onChange}:{
  start:string; today:string; tomorrow:string; blocked:boolean; expired:boolean; onChange:(day:string)=>void;
}) {
  const theme=useProposalTheme();
  const [open,setOpen]=useState(false);
  const custom=start!==today && start!==tomorrow;
  const option=(id:string,label:string,day?:string,disabled=false)=>{
    const selected=day ? day===start : custom;
    const date=day ?? (custom ? start : undefined);
    const subtitle=date ? moment.utc(date).format('DD/MM') : '';
    const color=selected ? c.violet : disabled ? theme.muted : theme.ink;
    return <Pressable testID={'proposal-start-'+id} accessibilityRole="button"
      accessibilityLabel={[label,subtitle,disabled && 'Đã qua giờ tập'].filter(Boolean).join(', ')}
      accessibilityState={{selected,disabled}} disabled={disabled}
      onPress={()=>{if (disabled) return; if (day) onChange(day); else setOpen(true);}}
      style={({pressed})=>({flex:1,minWidth:44,minHeight:62,paddingVertical:8,alignItems:'center',
        justifyContent:'center',borderRadius:12,borderWidth:1,gap:4,opacity:pressed?0.75:1,
        borderColor:selected?c.violet:theme.border,backgroundColor:selected?c.soft:theme.surfaceSubtle})}>
      <Text style={{color,fontSize:13,fontWeight:'700',textAlign:'center'}}>{selected?'✓ ':''}{label}</Text>
      {subtitle ? <Text style={{color,fontSize:13,fontWeight:selected?'700':'500'}}>{subtitle}</Text> :
        <AppIcon name="calendar" size={16} color={theme.accent}/>}
    </Pressable>;
  };
  return <View style={[ui.card,{backgroundColor:theme.surface,borderColor:theme.border,gap:8,padding:12}]}>
    <Text style={[ui.name,{color:theme.ink}]}>Ngày bắt đầu</Text>
    <View style={[ui.row,{gap:6}]}>
      {option('today','Hôm nay',today,blocked)}
      {option('tomorrow','Ngày mai',tomorrow)}
      {option('custom','Chọn ngày')}
    </View>
    {blocked && !expired && <Text style={[ui.small,{color:theme.muted}]}>Hôm nay · Đã qua giờ tập</Text>}
    {open && <DatePickerModal visible title="Ngày bắt đầu" value={start} minDate={blocked?tomorrow:today}
      onCancel={()=>setOpen(false)} onConfirm={day=>{setOpen(false);onChange(day);}}/>}
  </View>;
}

export function ProposalSessionSheet({row,title,minDate,zone,warning,remove,save,close}:{
  row:Row; title:string; minDate?:string; zone:string; warning:string; remove?:()=>void;
  save:(draft:Row)=>void; close:()=>void;
}) {
  const [draft,setDraft]=useState(row);
  const [dropping,setDropping]=useState(false);
  const date=civilDate(draft.date);
  const early=minDate && date && date<minDate;
  const slot=templateSlots([draft],zone)[0];
  const duration=(moment.utc(draft.end,'HH:mm').diff(moment.utc(draft.start,'HH:mm'),'minutes')+1440)%1440;
  const dateError=early ? 'Chọn ngày tập từ '+moment.utc(minDate).format('DD/MM/YYYY')+' trở đi hoặc đổi ngày bắt đầu giáo án.' :
    !date ? 'Chọn ngày tập hợp lệ.' : undefined;
  const message=!slot && date ? 'Kiểm tra giờ bắt đầu và kết thúc, kể cả giờ đổi mùa.' : draft===row ? warning : '';
  if (dropping && remove) return <ConfirmationSheet title="Bỏ buổi này?"
    message="Chỉ bỏ buổi này khỏi đề xuất. Giáo án trong kho vẫn được giữ nguyên."
    cancel={()=>setDropping(false)} action={{label:'Bỏ buổi',testID:'confirm-drop',danger:true,onPress:remove}}/>;
  return <GymStarSheet bottom title={title} onClose={close} footer={<View style={[ui.footer,ui.row]}>
    {remove && <View style={{flex:2}}>
      <ProposalButton testID="drop-session" label="Bỏ buổi" subtle onPress={()=>setDropping(true)}/>
    </View>}
    <View style={{flex:3}}><ProposalButton label="Lưu buổi tập" testID="save-session" disabled={!!dateError || !slot}
      onPress={()=>{if(!dateError && slot) save(draft);}}/></View>
  </View>}>
    <ProposalDate label="Ngày tập" value={draft.date} minDate={minDate} error={dateError}
      onChange={value=>setDraft({...draft,date:value})}/>
    <View style={ui.row}>
      <ScheduleTime label="Bắt đầu" value={draft.start} onChangeText={start=>setDraft({...draft,start,
        end:duration ? moment.utc(start,'HH:mm').add(duration,'minutes').format('HH:mm') : draft.end})}/>
      <ScheduleTime label="Kết thúc" value={draft.end} onChangeText={end=>setDraft({...draft,end})}/>
    </View>
    <Text style={{color:c.dim}}>{'Thời lượng · '+duration+' phút'+(draft.end<draft.start?' · Kết thúc ngày hôm sau':'')}</Text>
    <View style={ui.row}>
      <DurationChips minutes={duration} onSelect={minutes=>setDraft({...draft,
        end:moment.utc(draft.start,'HH:mm').add(minutes,'minutes').format('HH:mm')})}/>
    </View>
    {!!message && <Text accessibilityRole="alert" style={{color:c.danger}}>{message}</Text>}
  </GymStarSheet>;
}
