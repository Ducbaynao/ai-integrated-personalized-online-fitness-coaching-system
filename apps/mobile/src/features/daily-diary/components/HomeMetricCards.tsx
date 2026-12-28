import { panY } from '@/design-system/webTouch';
import { ChangeCue } from '@/design-system/ChangeCue';
import { useAppearance } from '@/design-system/appearance';
import { AnimatedView, ActivityIndicator, Pressable, Text, View } from '@/design-system/surfaces';
import { useRouter } from 'expo-router';
import React, { useId, useState } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { colors } from '@/design-system/tokens/colors';
import { typography } from '@/design-system/tokens/typography';
import { formatIsoDateShort, type WeightSevenDaySummary } from '../dailyDiaryCalendar';
import moment from 'moment-timezone';
import type {WeeklyProgress} from '../homeWeeklyProgress';
import {HomeWeeklyProgress} from './HomeWeeklyProgress';
import { useChartIntro } from '../useChartIntro';
import { AppIcon } from '@/design-system/components/AppIcon';

export type MetricQuery<T> = { data?: T; isPending: boolean; isError: boolean; refetch: () => unknown };
export const metricNumber = (value: number, fraction = 0) => value.toLocaleString('vi-VN', { maximumFractionDigits: fraction, minimumFractionDigits: fraction });

type Kind = 'weight' | 'workout';
type Queries = {
  weight: MetricQuery<WeightSevenDaySummary>;
  workout: MetricQuery<WeeklyProgress>;
};
const ink = colors.dashboard;

function MetricPlot({ values, selected, intro }: {
  values: (number | null)[]; selected: number; intro: ReturnType<typeof useChartIntro>;
}) {
  const [width, setWidth] = useState(0);
  const trend = useAppearance().dark ? "#62E3CA" : ink.trendWeight;
  const id = 'weight' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const known = values.filter((v): v is number => v != null);
  const height = 78;
  const step = width / Math.max(1, values.length);
  const x = (i: number) => step * (i + 0.5);
  const max = Math.max(0, ...known);
  const range = Math.max(0.4, max - Math.min(...known));
  const y = (v: number) => 10 + (max - v) / range * (height - 26);
  // Start a new path after each missing measurement. A gap is not an observation.
  const lines: string[] = [];
  const areas: string[] = [];
  let first = 0;
  values.forEach((v, i) => {
    if (v == null) return;
    if (values[i - 1] == null) {
      first = i;
      lines.push(`M${x(i)} ${y(v)}`);
    } else lines[lines.length - 1] += ` L${x(i)} ${y(v)}`;
    if (values[i + 1] == null && i > first) {
      areas.push(`${lines.at(-1)} V${height} H${x(first)} Z`);
    }
  });
  return <AnimatedView testID="home-weight-plot" aria-hidden importantForAccessibility="no-hide-descendants"
    onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ height, opacity: intro }}>
    {width > 0 && known.length > 0 && <Svg width={width} height={height}>
      <>
        <Defs><LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor={trend} stopOpacity={0.25} />
          <Stop offset="100%" stopColor={trend} stopOpacity={0.01} />
        </LinearGradient></Defs>
        {areas.length > 0 && <Path d={areas.join(' ')} fill={`url(#${id})`} />}
        <Path d={lines.join(' ')} stroke={trend} strokeWidth={2.5} fill="none" strokeLinejoin="round" />
        {values.map((v, i) => v == null ? null : <Circle key={i} cx={x(i)} cy={y(v)}
          r={i === selected ? 5.5 : 2.5} fill={trend} stroke={colors.neutral[0]} strokeWidth={i === selected ? 2 : 0} />)}
      </>
    </Svg>}
  </AnimatedView>;
}

function MetricState({ query, children }: { query: MetricQuery<unknown>; children: React.ReactNode }) {
  if (query.isPending) return <View style={styles.state}><ActivityIndicator color={colors.brand[600]} /><Text style={styles.note}>Đang tải…</Text></View>;
  if (query.isError) return <View style={styles.state}><Text accessibilityRole="alert" style={styles.note}>Chưa tải được</Text><Pressable accessibilityRole="button" accessibilityLabel="Thử tải lại biểu đồ" onPress={e => { e.stopPropagation(); void query.refetch(); }} style={styles.retry}><Text style={styles.link}>Thử lại</Text></Pressable></View>;
  return <>{children}</>;
}

function weightContext(data?: WeightSevenDaySummary) {
  if (!data?.latestObservedDate) return { date: '', comparison: '' };
  const first = data.points.find(p => p.value != null);
  const date = 'Đo ngày ' + formatIsoDateShort(data.latestObservedDate)
    + (data.points.at(-1)?.dateKey.slice(0, 4) !== data.latestObservedDate.slice(0, 4) ? '/' + data.latestObservedDate.slice(0, 4) : '');
  const delta = data.deltaValue;
  if (!first || delta == null) return { date, comparison: '' };
  const change = delta === 0 ? 'Ổn định' : (delta > 0 ? 'Tăng ' : 'Giảm ')
    + metricNumber(Math.abs(delta), Math.abs(delta) < 0.1 ? 2 : 1) + ' kg';
  return { date, comparison: change + ' so với ' + formatIsoDateShort(first.dateKey) };
}

export function HomeMetricCards({ weight, workout, day, chooseDay, open, opener, lock }: Queries & {
  day:string; chooseDay:(date:string)=>void; open:()=>void; opener:React.Ref<React.ComponentRef<typeof View>>; lock:(active:boolean)=>void;
}) {
  const router=useRouter();
  const [kind,setKind]=useState<Kind>('workout');
  const w=weight.isError || weight.isPending ? undefined : weight.data;
  const p=workout.isError || workout.isPending ? undefined : workout.data;
  const context=weightContext(w);
  const latest=w?.latestValue;
  const total=p?.total ? p.completed+' / '+p.total : '—';
  const gesture=React.useRef<{x:number;y:number} | null>(null);
  const tabs = [
    { key:'weight',name:'Cân nặng',icon:'measurement',unit:'kg',value:latest==null?'—':metricNumber(latest,1),
      label:latest==null?'Cân nặng chưa có số đo':'Cân nặng '+metricNumber(latest,1)+' kg. '+context.date+'. '+context.comparison,query:weight },
    { key:'workout',name:'Tập luyện',icon:'workout',unit:'ngày',value:total,label:'Tập luyện '+total+' ngày',query:workout },
  ] as const;
  const points=w?.points??[];
  const selected=points.findIndex(x=>x.dateKey===day);
  const value=points[selected]?.value;
  const intro=useChartIntro(kind,!!w);
  const swipe=React.useRef(false);
  const unlock=React.useRef<(()=>void)|null>(null);
  React.useEffect(()=>()=>{unlock.current?.();},[]);
  return <View style={styles.card}>
    <View style={styles.row}>{tabs.map(tab=>{
      const active=kind===tab.key;
      const isWeight=tab.key==='weight';
      const tone=isWeight?ink.trendWeight:colors.brand[600];
      const status=tab.query.isError?'Chưa tải được':tab.query.isPending?'Đang tải':'';
      return <Pressable key={tab.key} testID={'home-'+tab.key+'-card'} accessibilityRole="button"
        accessibilityState={{selected:active}} accessibilityLabel={status?tab.name+', '+status:tab.label}
        onPress={()=>isWeight && !status && latest==null ? router.push('/measurements?metricCode=WEIGHT' as never):setKind(tab.key)} style={[styles.tab,active && (isWeight?styles.weight:styles.workout)]}>
        <View style={styles.cap}>
          <AppIcon name={tab.icon} size={16} color={tone}/>
          <Text style={[styles.label,active && {color:tone}]}>{tab.name}</Text>
          {active && <AppIcon name="check" size={16} color={tone}/>}
        </View>
        {status?<Text style={styles.note}>{status}</Text>:isWeight && latest==null ? <Text style={[styles.label,{color:tone,fontWeight:'700'}]}>+ Ghi số đo</Text>:!isWeight && !p?.total ? <Text style={styles.note}>Chưa có lịch</Text>:
          <Text testID={'home-'+tab.key+'-value'} style={styles.value}>{tab.value}<Text style={styles.unit}> {tab.unit}</Text></Text>}
        {isWeight && latest!=null && w?.latestObservedDate!==day && <Text style={styles.note}>{context.date}</Text>}
      </Pressable>;
    })}</View>
    <View testID="home-week-swipe" style={panY} onTouchStart={e=>{
      const point=e.nativeEvent.touches?.[0]??e.nativeEvent;
      gesture.current={x:point.pageX,y:point.pageY};
      swipe.current=false;lock(true);unlock.current=()=>lock(false);
    }} onTouchCancel={()=>{gesture.current=null;unlock.current?.();unlock.current=null;}} onTouchEnd={e=>{
      const from=gesture.current;gesture.current=null;unlock.current?.();unlock.current=null;
      if(!from)return;
      const point=e.nativeEvent.changedTouches?.[0]??e.nativeEvent;
      const dx=point.pageX-from.x;
      if(Math.abs(dx)>44 && Math.abs(dx)>1.5*Math.abs(point.pageY-from.y)){
        swipe.current=true;
        chooseDay(moment.utc(day).add(dx<0?1:-1,'week').format('YYYY-MM-DD'));
        setTimeout(()=>{swipe.current=false;},300);
      }
    }}>
      {kind==='workout'?<MetricState query={workout}>
        {p && <HomeWeeklyProgress progress={p} opener={opener} open={()=>{if(!swipe.current)open();}}/>}
      </MetricState>:<MetricState query={weight}>
        <View style={styles.info}>
          <Text style={styles.note}>Cân nặng · 7 ngày</Text>
          <ChangeCue value={day} kind="fade"><Text testID="selected-metric-value" style={styles.summary}>{formatIsoDateShort(day)} · {value==null?'Chưa ghi nhận':metricNumber(value,1)+' kg'}</Text></ChangeCue>
        </View>
        {context.comparison && <Text style={styles.note}>{context.comparison}</Text>}
        {points.filter(x=>x.value!=null).length>1 && <View>
          <MetricPlot intro={intro} selected={selected} values={points.map(x=>x.value)}/>
          <View style={styles.axis}>{points.map(x=><Pressable key={x.dateKey} accessibilityRole="button"
            accessibilityLabel={formatIsoDateShort(x.dateKey)} accessibilityState={{selected:x.dateKey===day}}
            onPress={()=>{if(!swipe.current)chooseDay(x.dateKey);}} style={styles.hit}>
            <Text style={[styles.axisLabel,x.dateKey===day && styles.activeDay]}>{Number(x.dateKey.slice(-2))}</Text>
          </Pressable>)}</View>
        </View>}
      </MetricState>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral[0], borderRadius: 20, padding: 13, paddingBottom: 8, borderWidth: 1, borderColor: colors.neutral[200] },
  row: { flexDirection: 'row', gap: 6 },
  tab: { flex: 1, minWidth: 0, minHeight: 68, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 13, borderWidth: 1, borderColor: 'transparent', backgroundColor:colors.neutral[50], justifyContent: 'center', gap: 2 },
  weight: { backgroundColor: ink.weightSoft, borderColor: ink.weight },
  workout: { backgroundColor: colors.brand[50], borderColor: colors.brand[500] },
  cap: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  label: { ...typography.caption, color: colors.neutral[700], flex: 1, fontWeight: '600' },
  value: { ...typography.h2, fontSize: 23, color: colors.neutral[900], letterSpacing: -0.6 },
  unit: { ...typography.caption, fontWeight: '400', color: ink.trendText, letterSpacing: 0 },
  info: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 3, marginTop: 10, marginBottom: 5, gap: 3 },
  selected: { flexDirection: 'row', flexWrap: 'wrap', flexShrink: 1 },
  summary: { ...typography.caption, fontWeight: '600', color: colors.neutral[900], flexShrink: 1 },
  axis: { flexDirection: 'row', marginTop: -78 },
  hit: { flex: 1, alignItems: 'center', paddingTop: 82, justifyContent: 'flex-end' },
  axisLabel: { ...typography.caption, minWidth: 26, padding: 5, textAlign: 'center', color: ink.trendText, borderRadius: 9, overflow: 'hidden' },
  activeDay: { color: colors.brand[700], backgroundColor: colors.brand[50], fontWeight: '700' },
  state: { minHeight: 122, alignItems: 'center', justifyContent: 'center' },
  note: { ...typography.caption, color: ink.trendText },
  retry: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  link: { ...typography.label, color: colors.brand[600] },
});
