import { estimatedKcal } from './estimatedEnergy';
import React, { useContext, useState } from 'react';
import { Keyboard, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppearance } from '@/design-system/appearance';
import { Reveal } from '../chat/MotionSurface';
import { useMotion } from '@/design-system/feedback';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors, darkSemanticColors, lightSemanticColors } from '@/design-system/tokens/colors';
import type { NutritionMealPlanDay, NutritionMealPlanFinding, PlanRangeExerciseItem, PlanRangeDay, PlanRangeValidationReport, WorkflowDraftView } from '@/types/aiAgent';
import { InbodyBlurTarget } from '../measurements/InbodyBackdrop';
import { compareTimelineEntries, previewMealTimes } from '../daily-diary/plannerDraft';
import { MealPlanMealContent, TimelineRow } from './MealPlanDayTimeline';
import { addDaysIso, enumerateIsoRange, formatDisplayDateVi, isoWeekdayMonZero, parseIsoDateParts } from './planRangeDateUtils';

export function dayEntries(items:PlanRangeExerciseItem[], food?:NutritionMealPlanDay) {
  const sessions = new Map<string,PlanRangeExerciseItem[]>();
  for(const item of items) {
    const time = item.time || '';
    if(!sessions.has(time)) sessions.set(time,[]);
    sessions.get(time)!.push(item);
  }
  const times = previewMealTimes(food?.meals ?? [], Array.from(sessions.keys()));
  return [
    ...Array.from(sessions,([time,items],order)=>({time,items,order})),
    ...(food?.meals??[]).map((meal,i)=>({time:times[i],meal,order:sessions.size+i})),
  ].sort(compareTimelineEntries);
}

function ExerciseLine({item:e}:{item:PlanRangeExerciseItem}) {
  const [expanded,toggle]=useState(false);
  const c=useAppearance().dark?darkSemanticColors:lightSemanticColors;
  const name=e.displayName?.trim()||'Bài tập';
  const variant=e.variationName?.trim();
  const extra=[variant&&variant.toLowerCase()!==name.toLowerCase()?variant:null,
    e.restSeconds!=null?'Nghỉ '+e.restSeconds+' giây':null,e.notes].filter(Boolean).join(' · ');
  const meta=[[e.sets?e.sets+' hiệp':'',e.count?e.count+(e.kind==='DURATION'?' giây':' lần'):''].filter(Boolean).join(' × '),e.load].filter(Boolean).join(' · ');
  return <Pressable disabled={!extra} accessibilityRole={extra?'button':'text'} accessibilityState={{expanded}}
    onPress={()=>toggle(!expanded)} style={[s.line,{minHeight:48,paddingVertical:10}]}>
    <View style={[s.flex,{gap:3}]}>
      <Text style={[s.label,{color:c.textPrimary}]}>{name}</Text>
      {!!meta&&<Text style={[s.small,{color:c.textSecondary}]}>{meta}</Text>}
      {expanded&&<Text style={[s.small,{color:c.textSecondary}]}>{extra}</Text>}
    </View>
    {!!extra&&<AppIcon name={expanded?'up':'down'} size={15} color={c.textSecondary}/>}
  </Pressable>;
}

function weekday(iso: string) {
  const d = parseIsoDateParts(iso)!;
  return ['T2','T3','T4','T5','T6','T7','CN'][isoWeekdayMonZero(d.year,d.month,d.day)];
}

export function planCalendar(draft: WorkflowDraftView) {
  const menu = draft.workflowType === 'NUTRITION_MEAL_PLAN';
  const days = (menu ? {} : draft.payload.days ?? {}) as Record<string, PlanRangeDay>;
  const food = (menu ? draft.payload : draft.payload.nutritionPlan) as {days?: Record<string, NutritionMealPlanDay>; findings?: NutritionMealPlanFinding[]} | undefined;
  const keys = [...Object.keys(days), ...Object.keys(food?.days ?? {})].filter(k => parseIsoDateParts(k)).sort();
  const period = draft.resolvedPeriod;
  const start = period?.startDate ?? keys[0];
  const end = period?.endExclusive ?? addDaysIso(period?.inclusiveEndDate ?? keys.at(-1),1);
  const dates = enumerateIsoRange(start,end);
  const workouts = dates.filter(k => !days[k]?.isRestDay && !days[k]?.explicitOneOffSkip && days[k]?.exercises?.length);
  const times = workouts.map(k => days[k].estimatedDurationMinutes).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v>0);
  const min = Math.min(...times), max = Math.max(...times);
  const stats = [dates.length % 7 ? dates.length+' ngày' : dates.length/7+' tuần', workouts.length+' buổi'];
  if (times.length) stats.push((min === max ? min : min+'–'+max)+' phút/buổi');
  const mealDates = dates.filter(k => food?.days?.[k]?.meals?.length && !food.days[k].explicitOneOffSkip);
  if(menu) stats.splice(0,2,dates.length+' ngày');
  if(food) {
    const count = mealDates.reduce((n,k)=>n+(food.days?.[k]?.meals?.length??0),0);
    const uniform = mealDates.length===dates.length && mealDates.every(k=>food.days?.[k]?.meals?.length===count/dates.length);
    stats.push(uniform && menu ? count/dates.length+' bữa/ngày' : count+' bữa');
  }
  return { days, food, dates, workouts, menu, mealDates, stats: stats.join(' · ') };
}

type Props = {
  calendar: ReturnType<typeof planCalendar>; draft: WorkflowDraftView; title: string; saved: boolean; busy: boolean;
  action: React.ReactNode; notes: React.ReactNode; error: React.ReactNode;
  hasWarning: boolean; reviewRequired: boolean;
};

export function WorkoutPlanPreview({calendar,draft,title,saved,busy,action,notes,error,hasWarning,reviewRequired}: Props) {
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [open,setOpen] = useState(false);
  const [index,setIndex] = useState(0);
  const [direction,setDirection] = useState(0);
  const [expanded,setExpanded] = useState(false);
  const {dark} = useAppearance();
  const c = dark ? darkSemanticColors : lightSemanticColors;
  const motion = useMotion();
  const target = useContext(InbodyBlurTarget);
  const {days,food,dates,workouts,menu,mealDates,stats} = calendar;
  if (!dates.length) return null;
  const current = Math.min(index,dates.length-1);
  const week = Math.floor(current/7);
  const weeks = Math.ceil(dates.length/7);
  const date = dates[current], day = days[date];
  const meal = food?.days?.[date];
  const estimate = meal && !meal.explicitOneOffSkip ? estimatedKcal(meal.meals ?? []) : null;
  const report = draft.payload.validationReport as PlanRangeValidationReport | undefined;
  const findings = Array.isArray(report?.findings) ? report.findings.filter(f=>f.message && f.severity!=='INFO') : [];
  const messages = [...new Set([
    ...findings.map(f => (f.date && !f.message.includes(formatDisplayDateVi(f.date)) ? formatDisplayDateVi(f.date)+' · ' : '')+f.message),
    ...(draft.warnings ?? []).filter(w => typeof w==='string' && w.trim() && !/^[A-Z0-9_]+$/.test(w)),
  ])];

  const primary = {color:c.textPrimary}, muted = {color:c.textSecondary};
  const first = formatDisplayDateVi(dates[0]), last = formatDisplayDateVi(dates[dates.length-1]);
  const period = dates.length===1 ? first : first.slice(0,5)+' – '+last.slice(0,5);
  const move = (i:number) => {
    setDirection(Math.sign(i-current));
    setIndex(Math.max(0,Math.min(i,dates.length-1)));
  };
  const swipe = PanResponder.create({
    onMoveShouldSetPanResponder: (_,g)=>Math.abs(g.dx)>15 && Math.abs(g.dx)>Math.abs(g.dy)*2,
    onPanResponderRelease: (_,g)=>{if(Math.abs(g.dx)>42)move(current+(g.dx<0?1:-1));},
  });
  const close = () => {setOpen(false);};
  const show = dates.slice(0,14);
  const duration = day?.estimatedDurationMinutes;
  const entries = open ? dayEntries(workouts.includes(date)?day.exercises:[],mealDates.includes(date)?meal:undefined) : [];
  const mealIssues = food?.findings?.filter(f=>!f.date||f.date===date) ?? [];
  const allergy = food?.findings?.some(f=>/ALLERG|RESTRICTION/.test(f.category+' '+f.reasonCode));
  const unverified = (menu ? draft.payload : draft.payload.nutritionPlan as Record<string,unknown> | undefined)?.validationStatus==='UNVERIFIED';
  const warning = hasWarning || !!messages.length || !!food?.findings?.length || unverified;
  const reminder = allergy ? 'Kiểm tra thành phần gây dị ứng'
    : draft.missingData?.includes('WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN') ? 'Cần kiểm tra giờ tập'
    : unverified ? 'Dinh dưỡng chưa xác minh' : 'Lưu ý về kế hoạch';
  const weekTab = (w:number) => (
    <Pressable key={w} accessibilityRole="tab" accessibilityState={{selected:w===week}}
      testID={'plan-week-'+w} onPress={()=>move(w*7+current%7)}
      style={[s.tab,{borderBottomColor:w===week?c.textPrimary:c.border}]}>
      <Text style={[s.label,w===week?primary:muted]}>Tuần {w+1}</Text>
    </Pressable>
  );
  return <>
    <Pressable testID={'open-workflow-draft-'+draft.draftId} accessibilityRole="button"
      accessibilityLabel={title+', '+period+', '+stats+(warning?', có lưu ý':'')+(saved?', đã lưu':'')}
      accessibilityHint="Mở chi tiết giáo án" onPress={()=>{Keyboard.dismiss();setExpanded(false);setOpen(true);}}
      style={({pressed})=>[s.cover,{backgroundColor:c.surfaceSubtle,borderColor:c.border,opacity:pressed ? 0.8 : 1}]}>
      <View style={s.line}>
        <AppIcon name={menu?'nutrition':'calendar'} size={22} color={c.textPrimary}/>
        <View style={s.flex}>
          <Text testID={'inline-plan-title-'+draft.draftId} numberOfLines={2} style={[s.title,primary]}>{title}</Text>
          <Text testID={'inline-plan-meta-'+draft.draftId} style={[s.small,muted]}>{period+(dates.length>14?' · 2 tuần đầu':'')+(draft.payload.generationProvider==='SIMULATED'?' · Mô phỏng':'')}</Text>
        </View>
        {saved && <Text style={[s.small,muted]}>✓ Đã lưu</Text>}
        <View style={{transform:[{rotate:'-45deg'}]}}><AppIcon name="arrow" color={c.textSecondary} size={20}/></View>
      </View>
      <View style={s.grid}>
        {show.slice(0,7).map(k=><Text key={'w'+k} style={[s.cell,s.small,muted]}>{weekday(k)}</Text>)}
        {show.map(k=>{
          const active=(workouts.includes(k)||mealDates.includes(k));
          return <View key={k} style={s.cell}><View style={[s.circle,active&&{backgroundColor:c.brandSoft}]}>
            <Text style={active?[s.label,{color:dark?colors.brand[300]:c.primaryPressed}]:muted}>{k.slice(-2)}</Text>
          </View></View>;
        })}
      </View>
      <View style={[s.line,s.stats,{borderColor:c.border}]}>
        <Text style={[s.flex,s.small,muted]}>{stats}{unverified?' · Chưa xác minh':''}</Text>
        {warning && <AppIcon name="attention" size={17} color={c.warningText}/>}
      </View>
    </Pressable>
    {open && <Modal visible transparent animationType={motion?'fade':'none'} onRequestClose={close}>
      <BlurView blurTarget={target} blurMethod="dimezisBlurViewSdk31Plus" pointerEvents="none" intensity={22} tint="dark" style={StyleSheet.absoluteFill}/>
      <View style={s.overlay}>
        <Pressable accessibilityLabel={menu?'Đóng thực đơn':'Đóng giáo án'} onPress={close} style={StyleSheet.absoluteFill}/>
        <Reveal y={32} scale={0.965} duration={240} style={s.sheet}>
        <SafeAreaView edges={['bottom']} style={{backgroundColor:c.surface,flex:1}}>
          <View style={[s.handle,{backgroundColor:c.borderStrong}]}/>
          <View style={[s.line,s.header]}>
            <View style={s.flex}>
              <Text accessibilityRole="header" numberOfLines={2} style={[s.heading,primary]}>{title}</Text>
              <Text style={[s.small,muted]}>{first}{first!==last?' – '+last:''}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={menu?'Đóng thực đơn':'Đóng giáo án'} testID="plan-close" onPress={close} accessibilityState={{busy}} style={[s.close,{backgroundColor:c.surfaceSubtle}]}>
              <AppIcon name="close" color={c.textPrimary} size={21}/>
            </Pressable>
          </View>
          {weeks>1 && (weeks<=3 ? <View style={s.tabs}>{Array.from({length:weeks},(_,i)=>weekTab(i))}</View> :
            <View style={[s.line,s.header]}>
              <Pressable accessibilityLabel="Tuần trước" disabled={!week} style={s.close} onPress={()=>move(current-7)}><AppIcon name="back" size={19} color={!week?c.border:c.textPrimary}/></Pressable>
              <Text style={[s.flex,s.label,primary,{textAlign:'center'}]}>Tuần {week+1} / {weeks}</Text>
              <Pressable accessibilityLabel="Tuần sau" disabled={week===weeks-1} style={s.close} onPress={()=>move(current+7)}><AppIcon name="arrow" size={19} color={week===weeks-1?c.border:c.textPrimary}/></Pressable>
            </View>)}
          <View style={s.flex} {...swipe.panHandlers}>
            <View testID="plan-strip" style={s.strip}>
              {dates.slice(week*7,week*7+7).map(k=>{
                const activities = [workouts.includes(k) && 'bài tập', mealDates.includes(k) && 'bữa ăn'].filter(Boolean);
                const selected=k===date, planned=activities.length > 0;
                return <Pressable key={k} testID={'plan-date-'+k} accessibilityRole="button" accessibilityState={{selected}}
                  accessibilityLabel={formatDisplayDateVi(k)+(planned?', có '+activities.join(' và '):'')} onPress={()=>move(dates.indexOf(k))}
                  style={[s.cell,s.day,selected&&{backgroundColor:c.brandSoft}]}>
                  <Text style={[s.small,muted]}>{weekday(k)}</Text>
                  <Text style={[s.title,selected?{color:dark?colors.brand[300]:c.primaryPressed}:primary]}>{k.slice(-2)}</Text>
                  <View style={[s.dot,{backgroundColor:planned?(dark?colors.brand[300]:c.primary):c.borderStrong},!planned&&{width:9,height:2}]}/>
                </Pressable>;
              })}
            </View>
            <Reveal key={date} x={direction*16} duration={155} style={s.flex}>
            <ScrollView ref={scroll} testID="plan-detail" contentContainerStyle={s.content}>
              {warning && <>
                <Pressable testID="plan-notes" accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(!expanded)} style={[s.line,s.notice,{borderColor:c.border}]}>
                  <AppIcon name="attention" color={c.warningText} size={16}/>
                  <Text style={[s.flex,s.small,primary]}>{reminder}</Text>
                  <AppIcon name={expanded?'up':'down'} color={c.textSecondary} size={16}/>
                </Pressable>
                {expanded&&<View style={{gap:6}}>{food?.findings?.filter(f=>!!f.message&&!!f.date&&f.date!==date&&/ALLERG|RESTRICTION/.test(f.category+' '+f.reasonCode)).map((f,i)=><Text key={i} style={[s.small,{color:c.warningText}]}>{formatDisplayDateVi(f.date)} · {f.message}</Text>)}{messages.map(m=><Text key={m} style={[s.small,muted]}>{m}</Text>)}{notes}</View>}
              </>}
              <View style={s.line}>
                <Text accessibilityLiveRegion="polite" style={[s.flex,s.title,primary]}>{menu?'Thực đơn ngày '+formatDisplayDateVi(date).slice(0,5):day?.explicitOneOffSkip?'Đã bỏ qua':day?.isRestDay?'Ngày nghỉ':day?.focus || (workouts.includes(date)?'Buổi tập':'Chưa có bài tập')}</Text>
                {workouts.includes(date)&&<Text style={[s.small,muted]}>{day.exercises.length} bài{duration && duration>0?' · '+duration+' phút':''}</Text>}
              </View>
              {!!day?.exercises?.[0]?.notes?.includes('khởi động 8 phút') &&
                !!day.exercises[day.exercises.length - 1]?.notes?.includes('thả lỏng 5 phút') &&
                <Text style={[s.small,muted]}>Đã tính 8 phút khởi động và 5 phút thả lỏng. Thời gian chuyển bài gồm cả chuẩn bị dụng cụ.</Text>}
              {!!day?.notes && <Text style={[s.small,muted]}>{day.notes}</Text>}
              {estimate != null && <Text testID="plan-estimated-kcal" style={[s.small,muted]}>
                AI ước tính khoảng {estimate} kcal cho các bữa trong ngày. Chưa đối chiếu với dữ liệu thực phẩm.
              </Text>}
              {meal?.explicitOneOffSkip && <Text style={muted}>Đã bỏ qua bữa ăn</Text>}
              {menu&&!meal?.explicitOneOffSkip&&!entries.length&&<Text style={muted}>Chưa có bữa ăn</Text>}
              {mealIssues.filter(f=>!f.itemId&&!f.mealSlot&&f.message).map((f,i)=><Text key={i} style={[s.small,{color:c.warningText}]}>{f.message}</Text>)}
              <View testID="plan-timeline">
                {entries.map((row,i)=><TimelineRow minimal key={row.order} time={row.time} last={i===entries.length-1}
                  suggested={'meal' in row && !row.meal.time && !!row.time}>
                  {'meal' in row ? <MealPlanMealContent minimal meal={row.meal} findings={mealIssues}/> :
                    row.items.map((item,k)=><ExerciseLine key={item.itemId??k} item={item}/>)}
                </TimelineRow>)}
              </View>
            </ScrollView>
            </Reveal>
          </View>
          <View style={[s.footer,{borderColor:c.border}]}>{error}
            {reviewRequired && !expanded ? (
              <Pressable accessibilityRole="button" testID="review-before-save" onPress={()=>{
                setExpanded(true);
                scroll.current?.scrollTo({y:0,animated:motion});
              }} style={[s.review,{backgroundColor:colors.brand[600]}]}>
                <Text style={[s.label,{color:c.textOnPrimary}]}>Xem lưu ý trước khi lưu</Text>
              </Pressable>
            ) : action}
          </View>
        </SafeAreaView>
        </Reveal>
      </View>
    </Modal>}
  </>;
}

const s=StyleSheet.create({
  flex:{flex:1}, line:{flexDirection:'row',alignItems:'center',gap:10},
  cover:{padding:15,borderWidth:1,borderRadius:18,gap:15,width:'100%'},
  grid:{flexDirection:'row',flexWrap:'wrap',rowGap:7},
  cell:{width:'14.28%',alignItems:'center',textAlign:'center'},
  circle:{width:30,height:30,borderRadius:15,alignItems:'center',justifyContent:'center'},
  stats:{paddingTop:11,borderTopWidth:StyleSheet.hairlineWidth},
  title:{fontSize:16,lineHeight:22,fontWeight:'600'},label:{fontSize:14,lineHeight:21,fontWeight:'600'},
  small:{fontSize:13,lineHeight:19},heading:{fontSize:20,lineHeight:26,fontWeight:'700'},
  overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'rgba(9,10,25,.36)'},
  sheet:{height:'92%',width:'100%',maxWidth:580,alignSelf:'center',borderTopLeftRadius:25,borderTopRightRadius:25,overflow:'hidden'},
  handle:{height:4,width:42,borderRadius:4,alignSelf:'center',marginVertical:10},
  header:{paddingHorizontal:18},close:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:22},
  tabs:{flexDirection:'row',marginHorizontal:18,marginTop:6},
  tab:{flex:1,borderBottomWidth:2,minHeight:44,justifyContent:'center',alignItems:'center'},
  strip:{flexDirection:'row',paddingHorizontal:9,paddingTop:9},
  day:{gap:3,paddingVertical:7,borderRadius:14},dot:{height:5,width:5,borderRadius:4},
  content:{padding:18,gap:9},row:{borderBottomWidth:StyleSheet.hairlineWidth,paddingVertical:8},
  notice:{minHeight:44,borderBottomWidth:StyleSheet.hairlineWidth,marginBottom:4},
  review:{alignItems:'center',justifyContent:'center',minHeight:48,borderRadius:15},
  footer:{padding:15,borderTopWidth:StyleSheet.hairlineWidth,gap:6},
});
