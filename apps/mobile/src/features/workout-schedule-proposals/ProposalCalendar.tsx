import { Pressable, Text, View } from '@/design-system/surfaces';
import React, {useState} from 'react';
import { StyleSheet } from 'react-native';
import moment from 'moment-timezone';
import {AppIcon} from '@/design-system/components/AppIcon';
import {colors} from '@/design-system/tokens/colors';
import {plannerColors as c} from '../daily-diary/components/plannerColors';
import {Clock, ui, useProposalTheme} from './ProposalUi';
import {calendarPage, cellLabel, dateTitle, weekdays, type CalendarModel, type CalendarSession} from './proposalCalendarModel';

import type {AcceptancePreview} from '@/types/workoutScheduleProposal';
import {DayComparison, ImpactDot, ImpactTable, ProtectedSessions, impactColor, impactSurface} from './ProposalAcceptanceSheet';

type Props = {
  student?:boolean; preview?:AcceptancePreview; focus?:{date:string};
  model:CalendarModel; sessions:CalendarSession[]; selected?:string; select:(date:string)=>void;
  draft?:boolean; edit?:(row:CalendarSession)=>void; exercises:(row:CalendarSession)=>React.ReactNode;
};

export function ProposalCalendar({model,sessions,selected,select,draft,edit,exercises,preview,student,focus}:Props) {
  const [list,setList]=useState(false);
  const [tableToken,setTableToken]=useState<string>();
  const expanded=!!tableToken && tableToken===preview?.previewToken;
  const expand=(next:boolean)=>setTableToken(next?preview?.previewToken:undefined);
  const theme=useProposalTheme();
  const impacts=new Map(preview?.days.map(day=>[day.date,day]));
  const changed=preview?.days.filter(day=>day.current.length) ?? [];
  const choose=(date:string)=>{expand(false);select(date);};
  const [lastFocus,setLastFocus]=useState(focus);
  if (focus!==lastFocus) {
    setLastFocus(focus);
    setList(false);
    expand(false);
  }
  const card=[ui.card,{backgroundColor:theme.surface,borderColor:theme.border}];
  const groups=new Map<string,CalendarSession[]>();
  const missing:CalendarSession[]=[];
  for (const row of sessions) {
    if (!row.localDate) {missing.push(row);continue;}
    const group=groups.get(row.localDate) ?? [];
    group.push(row);
    groups.set(row.localDate,group);
  }
  const current=selected && selected>=model.start && selected<=model.last ? selected : model.first;
  const page=current ? calendarPage(model,current,list) : undefined;
  const single=sessions.length===1 && !student && (draft || !model.bounded || model.start===model.last);
  const impact=impacts.get(current);
  const comparing=!!impact?.current.length;
  const showTable=expanded && !!changed.length;
  const active=groups.get(current) ?? [];
  const next=sessions.find(r=>r.localDate && r.localDate>current)?.localDate;

  const nav=(direction:'previous'|'next')=>{
    const date=page?.[direction];
    return <Pressable testID={'proposal-'+direction} accessibilityRole="button"
      accessibilityLabel={direction==='previous'?'Trước':'Sau'} disabled={!date} accessibilityState={{disabled:!date}}
      style={[s.icon,{opacity:date?1:0.3,transform:[{rotate:direction==='previous'?'180deg':'0deg'}]}]}
      onPress={()=>{
        if (!date || !page) return;
        const start=date<model.start?model.start:date;
        const limit=direction==='previous'?page.first:moment.utc(date).add(list?1:3,'weeks').format('YYYY-MM-DD');
        choose(sessions.find(r=>r.localDate && r.localDate>=start && r.localDate<limit)?.localDate ?? start);
      }}>
      <AppIcon name="chevron" color={theme.accent} size={19}/>
    </Pressable>;
  };
  const mode=(weekly:boolean)=>{
    const color=list===weekly?c.violet:c.dim;
    return <Pressable testID={weekly?'proposal-list':'proposal-grid'} accessibilityRole="button"
      accessibilityLabel={weekly?'Danh sách theo tuần':'Xem lịch'} accessibilityState={{selected:list===weekly}}
      style={s.icon} onPress={()=>{setList(weekly);expand(false);}}>
      <View style={[s.switchIcon,list===weekly && s.on]}>
        <AppIcon name={weekly?'menu':'calendar'} size={19} color={color}/>
      </View>
    </Pressable>;
  };
  const dates=<View style={[ui.row,{gap:5}]}>
    <AppIcon name="calendar" color={theme.accent} size={17}/>
    <Text style={{fontSize:14,fontWeight:'700',color:theme.ink,flexShrink:1,letterSpacing:-0.3}}>{model.range}</Text>
  </View>;
  const hint=!student && !model.bounded && model.rest>0 && <Text style={{color:theme.muted,fontSize:12,textAlign:'center',paddingTop:7}}>
    {'Buổi đầu vào '+moment.utc(model.first).format('DD/MM')+', sau '+model.rest+' ngày trống.'}
  </Text>;
  const entries=page ? sessions.filter(row=>row.localDate && row.localDate>=page.first && row.localDate<=page.last) : [];

  const detail=(row:CalendarSession)=><View key={row.key || row.sourceIndex} testID={'proposal-item-'+row.key} style={[...card,{gap:6,padding:15}]}>
    <View style={ui.row}>
      <View style={{flex:1,gap:4}}>
        <Text style={[ui.small,{color:theme.accent}]}>{row.localDate ? dateTitle(row.localDate) : 'Chưa rõ ngày tập'}</Text>
        <Text accessibilityRole="header" style={{fontSize:18,fontWeight:'700',color:theme.ink}}>{row.title}</Text>
      </View>
      {edit && <Pressable accessibilityRole="button" accessibilityLabel={'Sửa buổi '+row.title}
        testID={'edit-session-'+row.key} style={[ui.row,s.edit]} onPress={()=>edit(row)}>
        <AppIcon name="edit" color={c.violet} size={15}/>
        <Text style={{fontWeight:'700',color:c.violet}}>Sửa</Text>
      </Pressable>}
    </View>
    <View style={ui.row}>
      <Clock color={theme.muted}/>
      <Text style={[ui.note,{color:theme.muted,flex:1}]}>{row.time}</Text>
    </View>
    {!!row.viewer && <Text style={{color:theme.muted}}>Giờ của bạn · {row.viewer}</Text>}
    {row.supervised && <Text style={{color:theme.ink}}>HLV giám sát</Text>}
    {single && model.start!==model.last && <>
      {dates}
      {hint}
    </>}
    {exercises(row)}
  </View>;

  return <>
    {!single && page && <View style={[...card,{padding:9,paddingBottom:12}]}>
      <View style={[ui.row,{marginHorizontal:3,marginBottom:4}]}>
        <View style={{flex:1}}>{dates}</View>
        <View style={s.switch}>{mode(false)}{mode(true)}</View>
      </View>
      {!!changed.length && <Pressable accessibilityRole="button" accessibilityState={{expanded:showTable}}
        testID="calendar-impact" style={[ui.row,{backgroundColor:impactSurface,borderRadius:12,minHeight:44,paddingHorizontal:11,margin:3}]}
        onPress={()=>{setList(false);expand(!showTable);select(changed[0].date);}}>
        <ImpactDot/><Text style={{color:impactColor,fontWeight:'700',flex:1,fontSize:13}}>{changed.length} ngày thay lịch</Text>
        <Text style={{color:impactColor,fontSize:13,fontWeight:'700'}}>{showTable?'Thu gọn':'Xem'}</Text>
        <View style={{transform:[{rotate:showTable?'-90deg':'0deg'}]}}><AppIcon name="chevron" size={14} color={impactColor}/></View>
      </Pressable>}
      {model.weeks>(list?1:3) && <View style={[ui.row,{borderRadius:12,backgroundColor:theme.surfaceSubtle}]}>
        {nav('previous')}
        <Text style={[ui.small,{flex:1,textAlign:'center',color:theme.muted}]}>
          {list ? 'Tuần '+(page.index+1)+' · '+moment.utc(page.first).format('DD/MM')+' – '+moment.utc(page.last).format('DD/MM') :
            'Tuần '+(page.index+1)+(page.stop>page.index+1?' – '+page.stop:'')+' / '+model.weeks}
        </Text>
        {nav('next')}
      </View>}
      {list && student ? page.dates.filter(date=>date>=model.start && date<=model.last).map(date=>{
        const rows=groups.get(date) ?? [], day=impacts.get(date);
        const on=date===current;
        const label=day?.retained.length?'Giữ lại':'Nghỉ';
        return <Pressable key={date} testID={'proposal-entry-'+(rows[0]?.key ?? date)} accessibilityRole="button"
          accessibilityState={{selected:on}} onPress={()=>choose(date)}
          accessibilityLabel={dateTitle(date)+', '+(day?.current.length?'Thay lịch, ':'')+(rows.map(r=>r.title+' '+r.time).join(', ') || label)}
          style={[ui.row,{backgroundColor:on?c.soft:theme.surface,minHeight:44,padding:7,borderRadius:12}]}>
          {!!day?.current.length && <ImpactDot/>}
          <Text style={{fontSize:12,color:on?c.violet:theme.accent}}>{weekdays[moment.utc(date).isoWeekday()-1]+' · '+moment.utc(date).format('DD/MM')}</Text>
          <View style={{flex:1,gap:4}}>
            {rows.map(row=><View key={row.key} style={ui.row}>
              <Text style={{flex:1,fontSize:13,fontWeight:'700',color:on?c.ink:theme.ink}}>{row.title}</Text>
              <Text style={{fontSize:12,color:on?c.violet:theme.muted}}>{row.time.slice(0,5)}</Text>
            </View>)}
            {!rows.length && <Text style={{color:on?c.ink:theme.ink,fontWeight:'600'}}>{label}</Text>}
          </View>
          <AppIcon name={on?'check':'chevron'} color={on?c.violet:theme.accent} size={15}/>
        </Pressable>;
      }) : list ? entries.length ? entries.map(row=>{
        const date=row.localDate!;
        const on=date===current;
        return <Pressable key={row.key} testID={'proposal-entry-'+row.key} accessibilityRole="button"
          accessibilityState={{selected:on}} onPress={()=>select(date)}
          style={[ui.row,s.entry,{backgroundColor:on?c.soft:theme.surface}]}>
          <Text style={[ui.small,{color:on?c.violet:theme.accent,textAlign:'center',width:54}]}>
            {weekdays[moment.utc(date).isoWeekday()-1]+'\n'+moment.utc(date).format('DD/MM')}
          </Text>
          <View style={{flex:1,gap:4}}>
            <Text style={{color:on?c.ink:theme.ink,fontWeight:'700'}}>{row.title}</Text>
            <Text style={[ui.note,{color:on?c.dim:theme.muted}]}>{row.time}</Text>
          </View>
          <AppIcon name={on?'down':'chevron'} color={on?c.violet:theme.accent} size={17}/>
        </Pressable>;
      }) : <Text style={[s.empty,{color:theme.muted}]}>Tuần này không có buổi tập.</Text> :
        <>
          <View style={s.week}>{weekdays.map(label=><Text key={label} style={[s.weekday,{color:theme.muted}]}>{label}</Text>)}</View>
          {Array.from({length:page.stop-page.index},(_,i)=><View key={i} style={s.week}>
            {page.dates.slice(i*7,i*7+7).map(date=>{
              const group=groups.get(date) ?? [];
              const dayImpact=impacts.get(date);
              const rest=dayImpact?.retained.length?'Giữ lại':'Nghỉ';
              const out=date<model.start || date>model.last;
              const on=date===current;
              const color=on?colors.neutral[0]:group.length?c.violet:theme.muted;
              const day=Number(date.slice(-2));
              const label=day===1?'1/'+Number(date.slice(5,7)):String(day);
              return <Pressable key={date} testID={'proposal-day-'+date} accessibilityRole="button"
                disabled={out} accessibilityState={{selected:on,disabled:out}}
                accessibilityLabel={dateTitle(date)+', '+(dayImpact?.current.length?'Thay lịch, ':'')+(group.length?group.map(row=>row.title+' '+row.time).join(', '):student?rest:'Không có buổi trong giáo án')}
                style={s.cell} onPress={()=>choose(date)}>
                <View style={[s.tile,on?s.chosen:group.length?s.work:null,out && {opacity:0.36}]}>
                  <Text style={{color,fontSize:day===1?13:15,fontWeight:on||group.length?'700':'500'}}>{label}</Text>
                  {!!group.length && <Text style={[s.short,{color}]}>{cellLabel(group)}</Text>}
                  {!out && student && !group.length && <Text style={{color,fontSize:10}}>{rest}</Text>}
                  {!!dayImpact?.current.length && <View style={{position:'absolute',top:2,right:1}}><ImpactDot/></View>}
                  {on && <View style={s.mark}/>}
                </View>
              </Pressable>;
            })}
          </View>)}
        </>}
      {hint}
    </View>}
    {showTable ? <View style={card}><ImpactTable days={changed} select={choose}/></View> :
      comparing ? <View style={[...card,{gap:10}]}>
        <Text style={[ui.small,{color:theme.accent}]}>{dateTitle(current)}</Text>
        <DayComparison day={impact}/>
        {active.map(row=><View key={row.key} testID={'proposal-item-'+row.key} style={{gap:5}}>
          {active.length>1 && <Text style={[ui.small,{color:theme.ink}]}>{row.title}</Text>}
          {row.supervised && <Text style={{color:theme.ink}}>HLV giám sát</Text>}
          {exercises(row)}
        </View>)}
      </View> : <>
        {active.map(detail)}
        {!!impact?.retained.length && <View style={[...card,{gap:7}]}>
          {!active.length && <Text style={[ui.small,{color:theme.accent}]}>{dateTitle(current)}</Text>}
          <ProtectedSessions day={impact}/>
        </View>}
      </>}
    {current && !active.length && !comparing && !showTable && !impact?.retained.length && <View style={[...card,{alignItems:'center',gap:9}]}>
      {!student && <AppIcon name="calendar" color={theme.accent}/>}
      <Text style={[ui.small,{color:theme.accent}]}>{dateTitle(current)}</Text>
      <Text style={[ui.name,{color:theme.ink}]}>{student?'☾ Nghỉ':'Không có buổi trong giáo án'}</Text>
      {!student && next && <Pressable accessibilityRole="button" onPress={()=>select(next)} style={[ui.row,{minHeight:44}]}>
        <Text style={{color:theme.accent,fontWeight:'700'}}>Buổi kế tiếp · {moment.utc(next).format('DD/MM')}</Text>
        <AppIcon name="chevron" color={theme.accent} size={16}/>
      </Pressable>}
    </View>}
    {missing.map(detail)}
  </>;
}

const s=StyleSheet.create({
  icon:{width:44,height:44,justifyContent:'center',alignItems:'center'},
  switch:{backgroundColor:colors.neutral[100],borderRadius:13,flexDirection:'row'},
  switchIcon:{width:38,height:36,borderRadius:10,justifyContent:'center',alignItems:'center'},
  on:{backgroundColor:colors.neutral[0],boxShadow:'0px 1px 4px rgba(41,25,84,0.12)'},
  edit:{backgroundColor:c.soft,paddingHorizontal:12,minHeight:44,borderRadius:12},
  entry:{borderRadius:12,minHeight:58,paddingHorizontal:8,paddingVertical:7,marginTop:4},
  empty:{textAlign:'center',padding:15},
  week:{flexDirection:'row',marginTop:4},
  weekday:{flex:1,textAlign:'center',fontSize:11,fontWeight:'600',paddingVertical:4},
  cell:{flex:1,minWidth:0},
  tile:{flex:1,minHeight:50,marginHorizontal:1.5,borderRadius:12,alignItems:'center',justifyContent:'center',paddingVertical:7,gap:2},
  work:{backgroundColor:c.soft},
  chosen:{backgroundColor:colors.brand[600],boxShadow:'0px 3px 7px rgba(98,65,206,0.16)'},
  short:{fontSize:10,fontWeight:'700',textAlign:'center',letterSpacing:-0.25},
  mark:{position:'absolute',bottom:3,width:12,height:2,borderRadius:1,backgroundColor:colors.neutral[0]},
});
