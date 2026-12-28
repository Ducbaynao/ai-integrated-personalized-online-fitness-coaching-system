import { ChangeCue } from '@/design-system/ChangeCue';
import { Pressable, ScrollView, Text, View } from '@/design-system/surfaces';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import moment from 'moment-timezone';
import { AppIcon } from '@/design-system/components/AppIcon';

export type SentEntry = {
  key: string; route: string; title: string; name: string; time: string;
  proposedAt?: number; coach: string; status: string; summary?: string; applied?: boolean;
  result: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN' | 'UPDATED' | 'PAUSED_SOURCE' | 'STOPPED';
};

export function sentInstant(value?: string) {
  if (!value || !/(?:Z|[+-]\d\d:\d\d)$/.test(value)) return;
  const parsed = moment.parseZone(value, moment.ISO_8601, true);
  return parsed.isValid() ? parsed.valueOf() : undefined;
}

// Both dates are already in the original workout's local DD/MM/YYYY format.
export function compactRange(first?: string, last?: string) {
  if (!first || !last) return 'Chưa đủ ngày tập';
  if (first === last) return first;
  if (first.slice(3) === last.slice(3)) return first.slice(0, 2) + '–' + last;
  if (first.slice(6) === last.slice(6)) return first.slice(0, 5) + '–' + last;
  return first + ' – ' + last;
}

const tabs = [
  ['ALL', 'Tất cả'], ['PENDING', 'Chờ phản hồi'], ['ACCEPTED', 'Đã nhận'], ['REJECTED', 'Từ chối'],
] as const;
const tones = {
  PENDING: { accent:'#e49416', ink:'#854600', bg:'#ffebbc', wash:'#fffaf0', border:'#efdfc3', label:'Chờ phản hồi' },
  ACCEPTED: { accent:'#13a077', ink:'#066249', bg:'#d5f6e9', wash:'#f1fdf8', border:'#cce9de', label:'Đã nhận' },
  REJECTED: { accent:'#e65768', ink:'#aa233d', bg:'#ffe1e6', wash:'#fff6f7', border:'#f4d4db', label:'Đã từ chối' },
  neutral: { accent:'#9798ae', ink:'#515369', bg:'#ebebf2', wash:'#f9f9ff', border:'#dfdfeb', label:'Đã rút' },
};

function SentCard({row, recipient, clock, onOpen}: {
  row: SentEntry; recipient: boolean; clock?: string; onOpen: (route:string)=>void;
}) {
  const result = row.result;
  const tone = result === 'PENDING' || result === 'ACCEPTED' || result === 'REJECTED' ? tones[result] : tones.neutral;
  const label = tone === tones.neutral && result !== 'WITHDRAWN' ? row.status : tone.label;
  const applied = result === 'ACCEPTED' && (row.applied || row.status === 'Đang áp dụng');
  const meta = [clock && 'Gửi lúc '+clock, applied && 'Đã áp dụng'].filter(Boolean).join(' · ');
  const id = 'sent'+React.useId().replace(/[^a-zA-Z0-9]/g,'');
  return <Pressable testID={'planner-proposal-'+row.key} accessibilityRole="button"
    onPress={()=>onOpen(row.route)} style={({pressed})=>[s.card, {
      borderColor:tone.border, borderLeftColor:tone.accent, opacity:pressed ? 0.76 : 1,
    }]}>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs><LinearGradient id={id} x1="0%" y1="0%" x2="62%" y2="20%">
          <Stop offset="0%" stopColor={tone.wash}/><Stop offset="100%" stopColor="#fff"/>
        </LinearGradient></Defs>
        <Rect width="100%" height="100%" fill={'url(#'+id+')'}/>
      </Svg>
    </View>
    {recipient && <Text style={s.person}>{row.coach}</Text>}
    <View style={s.line}>
      <Text style={s.name}>{row.summary ? row.name : row.title+' · '+row.name}</Text>
      <ChangeCue value={label} style={[s.badge,{backgroundColor:tone.bg}]}>
        {result === 'PENDING' ? <Svg width={15} height={15} viewBox="0 0 24 24">
          <Circle cx={12} cy={12} r={9} stroke={tone.ink} strokeWidth={2} fill="none"/>
          <Path d="M12 7v5l3 2" stroke={tone.ink} strokeWidth={2} fill="none" strokeLinecap="round"/>
        </Svg> : <AppIcon name={result==='ACCEPTED'?'tick':result==='REJECTED'?'close':'history'} size={15} color={tone.ink}/>}
        <Text style={[s.status,{color:tone.ink}]}>{label}</Text>
      </ChangeCue>
    </View>
    <View style={s.line}>
      <AppIcon name="calendar" size={16} color="#77718d"/>
      <Text style={s.summary}>{row.summary ?? row.time}</Text>
    </View>
    <View style={s.line}>
      <Text style={s.time}>{meta}</Text>
      <AppIcon name="chevron" size={16} color="#716b85"/>
    </View>
  </Pressable>;
}

export function SentProposalList({rows, zone, pendingOnly, showRecipient, incomplete, onOpen, children}: {
  rows: SentEntry[]; zone: string; pendingOnly: boolean; showRecipient: boolean;
  incomplete: boolean; onOpen: (route:string)=>void; children?: React.ReactNode;
}) {
  const [filter,setFilter] = useState<typeof tabs[number][0]>(pendingOnly?'PENDING':'ALL');
  const today = moment.tz(zone);
  const yesterday = today.clone().subtract(1,'day');
  const visible = rows.filter(row=>filter==='ALL' || row.result===filter)
    .sort((a,b)=>(b.proposedAt ?? -Infinity)-(a.proposedAt ?? -Infinity));
  const groups = new Map<string, {row:SentEntry; clock?:string}[]>();
  for (const row of visible) {
    const sent = row.proposedAt == null ? undefined : moment.tz(row.proposedAt,zone);
    const day = !sent ? 'Chưa rõ ngày gửi' : sent.isSame(today,'day') ? 'Hôm nay' :
      sent.isSame(yesterday,'day') ? 'Hôm qua' : sent.format('DD/MM/YYYY');
    if (!groups.has(day)) groups.set(day,[]);
    groups.get(day)?.push({row,clock:sent?.format('HH:mm')});
  }
  return <>
    <View style={s.tabs}>
      {tabs.map(([key,label])=><Pressable key={key} testID={'sent-filter-'+key}
        accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{selected:filter===key}}
        onPress={()=>setFilter(key)} style={[s.tab,filter===key && s.selected]}>
        <Text style={[s.tabText,filter===key && s.active]}>{label}</Text>
      </Pressable>)}
    </View>
    <ScrollView key={filter} style={s.scroll} contentContainerStyle={s.list}>
      {!incomplete && !visible.length && <Text style={s.day}>{filter==='ALL'?'Chưa có đề xuất đã gửi.':'Không có đề xuất ở trạng thái này.'}</Text>}
      {Array.from(groups,([day,entries])=><React.Fragment key={day}>
        <Text accessibilityRole="header" style={s.day}>{day}</Text>
        {entries.map(({row,clock})=><SentCard key={row.route} row={row} clock={clock}
          recipient={showRecipient} onOpen={onOpen}/>)}
      </React.Fragment>)}
      {children}
    </ScrollView>
  </>;
}

const s = StyleSheet.create({
  tabs:{flexDirection:'row',justifyContent:'space-between',paddingHorizontal:12,gap:3,borderBottomWidth:1,borderBottomColor:'#e0dfed'},
  tab:{minHeight:44,justifyContent:'center',paddingHorizontal:3,borderBottomWidth:3,borderBottomColor:'transparent',flexShrink:1},
  selected:{borderBottomColor:'#6946df'},
  tabText:{fontSize:13,fontWeight:'600',color:'#636079',textAlign:'center'},
  active:{color:'#603ed4'},
  scroll:{flexShrink:1,backgroundColor:'#f6f6fc'},
  list:{paddingHorizontal:14,paddingTop:8,paddingBottom:18,gap:11},
  day:{fontSize:13,fontWeight:'600',color:'#66607c',marginTop:8,marginLeft:2},
  card:{backgroundColor:'#fff',borderWidth:1,borderLeftWidth:4,borderRadius:17,overflow:'hidden',paddingHorizontal:13,paddingVertical:14,gap:9},
  line:{flexDirection:'row',alignItems:'center',gap:7},
  name:{fontSize:17,fontWeight:'700',color:'#211e39',letterSpacing:-0.3,flex:1},
  person:{fontSize:13,color:'#5936ca',fontWeight:'600'},
  badge:{flexDirection:'row',alignItems:'center',gap:5,paddingVertical:5,paddingHorizontal:9,borderRadius:20,maxWidth:'55%'},
  status:{fontSize:12,fontWeight:'700',flexShrink:1},
  summary:{color:'#524e69',fontSize:13,flex:1},
  time:{fontSize:12,color:'#68637d',flex:1},
});
