import { ChangeCue } from '@/design-system/ChangeCue';
import { Text, View } from '@/design-system/surfaces';
import {ProposalStatus, ui, useProposalTheme} from './ProposalUi';
import {ProposalCalendar} from './ProposalCalendar';
import {sessionTitle, type CalendarModel} from './proposalCalendarModel';
import type {proposalSessionDisplay} from './proposalSessionDisplay';
import type {PlannerExercise} from '../daily-diary/plannerDraft';
import {formatTemplateExerciseMeta} from '../daily-diary/plannerDraft';
import type {WorkoutPrescription} from '@/types/workoutPlan';
import { AppIcon } from '@/design-system/components/AppIcon';
import React, { useState } from 'react';

import moment from 'moment-timezone';
import { WorkoutCard, WorkoutButton, workoutStyles as styles } from '../workout-plan/components/WorkoutUi';
import { useWorkoutPlanVersion } from '../workout-plan/workoutPlanQueries';
import { SchedulePerson } from '../workout-recurrence/SchedulePerson';
import { scheduleSummary } from '../workout-schedule/scheduleSummary';
import { formatTimezoneDisplay } from '../shared/timezoneUtils';
import { sessionTime } from '../shared/sessionTime';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getSemanticColors } from '@/design-system/tokens/colors';
import type { WorkoutScheduleChangeProposal } from '@/types/workoutScheduleChangeProposal';
import type { WorkoutScheduleProposal } from '@/types/workoutScheduleProposal';
import type { PermissionSummary } from '@/types/coaching';
import { isPrivateProposalSource } from './proposalSource';

export function ProposalSummary({proposal, name, coach, status, receipt}: {
  proposal: WorkoutScheduleChangeProposal | WorkoutScheduleProposal;
  name?: string | null;
  receipt?:boolean;
  coach: boolean;
  status: string;
}) {
  const theme = getSemanticColors(useColorScheme() === 'dark');
  const change = 'changeType' in proposal ? proposal : null;
  const dest = change?.destination;
  const stamp = proposal.decidedAt || proposal.withdrawnAt;
  const zone = 'timezone' in proposal ? proposal.timezone : proposal.oldTimezone;
  const current = change && scheduleSummary(change.oldPlannedStartAt,change.oldPlannedEndAt,zone);
  const nextRange = dest && sessionTime(dest.localStart.slice(0,16)+dest.startUtcOffset,dest.localEnd.slice(0,16)+dest.endUtcOffset);
  const nextTime = dest && zone === dest.timezone && change && moment.tz(change.oldPlannedStartAt,zone).format('YYYY-MM-DD') === dest.localStart.slice(0,10)
    ? nextRange?.replace(/^.*? · /,'') : nextRange;
  const body = {color: theme.textSecondary};
  if (!('changeType' in proposal)) {
    const pending = proposal.status === 'PENDING' && !proposal.supersededByProposalId;
    const accepted=proposal.status==='ACCEPTED';
    const label=pending ? (coach?'Chờ bạn nhận':receipt?'Đã gửi · Chờ phản hồi':'Chờ phản hồi') :
      accepted && proposal.libraryProgram ? (proposal.applied ? 'Đã áp dụng' : 'Đã nhận giáo án') :
      accepted && coach ? 'Đã nhận '+proposal.items.length+' buổi' : status;
    return <ChangeCue value={label}><ProposalStatus label={label} pending={pending} success={accepted} receipt={receipt}/></ChangeCue>;
  }
  return <WorkoutCard>
    <SchedulePerson name={name} coach={coach} />
    <Text style={[styles.h2, {color: theme.textPrimary}]}>{proposal.sourcePlanName?.trim() || 'Chưa có tên kế hoạch'}</Text>
    <Text style={{color:theme.primary, alignSelf:'flex-start', padding: 6, borderRadius: 8, backgroundColor:theme.brandSoft}}>{status}</Text>
    {change ? <>
      <Text style={[styles.label, {color:theme.textPrimary}]}>{change.sourceSessionName === change.sourcePlanName ? 'Buổi tập' : change.sourceSessionName || 'Buổi tập theo lịch'}</Text>
      <View style={{flexDirection:'row',gap:8,alignItems:'center'}}>
        <AppIcon name="calendar" color={theme.primary} />
        <Text style={body}>{zone && moment.tz.zone(zone) ? moment.tz(change.oldPlannedStartAt,zone).format('DD/MM/YYYY') : 'Giờ UTC'}</Text>
      </View>
      <Text style={body}>Lịch hiện tại</Text>
      <Text style={{color:theme.textPrimary}}>{current?.replace(/^[0-9/]+ · /,'').replace(' phút','\u00a0phút')}</Text>
      {change.changeType === 'RESCHEDULE' && (dest ? <>
        <View style={{backgroundColor:theme.brandSoft,padding:10,borderRadius:12,gap:4}}>
          <Text style={body}>Lịch mới</Text>
          <Text style={{color:theme.primary,fontSize:16,fontWeight:'600'}}>{nextTime?.replace(' phút','\u00a0phút')}</Text>
        </View>
        {dest.timezone !== zone && <Text style={body}>{formatTimezoneDisplay(dest.timezone)}</Text>}
      </> : <Text style={body}>Thiếu thời gian đề xuất. Hãy tải lại trước khi quyết định.</Text>)}
      {!!change.reason && <Text style={body}>Lý do · {change.reason}</Text>}
      {!!change.appointmentId && <Text style={body}>{change.changeType === 'CANCEL' ? 'Hủy buổi tập không hủy lịch hẹn giám sát.' : 'Chỉ có thể đổi giờ trong khoảng HLV đã xác nhận.'}</Text>}
    </> : null}
    {!!stamp && <Text style={body}>Đã xử lý · {moment.tz(stamp, zone || "UTC").format('DD/MM/YYYY · HH:mm')}</Text>}
  </WorkoutCard>;
}

export function ProposalNotes({proposal}:{proposal:WorkoutScheduleProposal}) {
  const theme=useProposalTheme();
  const stamp=proposal.decidedAt || proposal.withdrawnAt;
  return <>
    {!!proposal.decisionNote && <Text style={{color:theme.ink}}>{proposal.decisionNote}</Text>}
    {!!stamp && <Text style={{color:theme.muted}}>Đã xử lý · {moment.tz(stamp,proposal.timezone || 'UTC').format('DD/MM/YYYY · HH:mm')}</Text>}
  </>;
}

function dose(p:WorkoutPrescription) {
  const sets=p.targetSets!=null ? p.targetSets+' hiệp' : '';
  const reps=p.targetRepsMin!=null ? p.targetRepsMin+(p.targetRepsMax!=null && p.targetRepsMax!==p.targetRepsMin?'–'+p.targetRepsMax:'')+' lần' : '';
  const duration=p.durationSeconds!=null?p.durationSeconds+' giây':'';
  return [sets,[reps,duration].filter(Boolean).join(' · ')].filter(Boolean).join(' × ');
}

// Template snapshots may encode the structured dose again before the exercise time.
// Compact only that exact prefix. Preserve free-form coaching instructions.
function prescriptionText(p:WorkoutPrescription) {
  const name=p.exercise.exerciseName || p.exercise.variationName;
  const prefix=[name,p.targetSets+' hiệp',p.targetRepsMin].join(' · ')+' · ';
  if (p.targetSets!=null && p.targetRepsMin!=null && p.instructions?.startsWith(prefix)) {
    const tail=p.instructions.slice(prefix.length);
    if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(tail)) return {name:name+' · '+tail,note:null};
  }
  return {name,note:p.instructions};
}

export function Exercises({items=[],draft=[]}:{items?:WorkoutPrescription[];draft?:PlannerExercise[]}) {
  const theme=useProposalTheme();
  const rows=items.map(p=>{
    const {name,note}=prescriptionText(p);
    return {id:p.id,name,amount:dose(p),
      note:[p.targetLoad!=null && 'Tải '+p.targetLoad,p.restSeconds!=null && 'Nghỉ '+p.restSeconds+' giây',note].filter(Boolean).join(' · ')};
  });
  for (const ex of draft) {
    const [amount,...other]=formatTemplateExerciseMeta({...ex,sets:ex.sets??'',count:ex.count??'',load:ex.load??''}).split(' · ');
    rows.push({id:ex.itemId ?? ex.id,name:ex.name,amount,note:[...other,ex.notes].filter(Boolean).join(' · ')});
  }
  if (!rows.length) return null;
  return <View style={{borderTopWidth:1,borderColor:theme.border,marginTop:6,paddingTop:6}}>
    {rows.map((row,i)=><View key={row.id || i}>
      <View style={[ui.row,{minHeight:35,paddingVertical:4}]}>
        <View style={{minWidth:22,minHeight:22,alignItems:'center',justifyContent:'center',borderRadius:14,backgroundColor:theme.surfaceSubtle}}>
          <Text style={{color:theme.muted,fontSize:11,fontWeight:'700'}}>{i+1}</Text>
        </View>
        <Text style={{flex:1,fontSize:13,fontWeight:'600',color:theme.ink}}>{row.name}</Text>
        <Text style={{maxWidth:'48%',fontSize:13,textAlign:'right',color:theme.muted}}>{row.amount}</Text>
      </View>
      {!!row.note && <Text style={[ui.note,{marginLeft:29,color:theme.muted}]}>{row.note}</Text>}
    </View>)}
  </View>;
}

export function ProposalSessions({proposal,display,sharing,model,student,preview,focus}:{
  student?:boolean;
  preview?:import('@/types/workoutScheduleProposal').AcceptancePreview;
  focus?:{date:string};
  proposal:WorkoutScheduleProposal;
  sharing?:PermissionSummary;
  model:CalendarModel;
  display:ReturnType<typeof proposalSessionDisplay<WorkoutScheduleProposal['items'][number]>>;
}) {
  const [selected,select]=useState<string>();
  const [applied,setApplied]=useState(focus);
  if (focus!==applied) {
    setApplied(focus);
    select(focus?.date);
  }
  const theme=useProposalTheme();
  const source=useWorkoutPlanVersion(proposal.studentId,proposal.planId,proposal.sourcePlanVersionId);
  const privateSource=isPrivateProposalSource(sharing,source.error,source.data?.version);
  const visible=!privateSource && !source.isError ? source.data?.sessions : undefined;
  const sessions=display.ordered.map((row,index)=>{
    const item=row.item;
    const session=visible?.find(s=>s.id===item.planSessionId);
    return {...row,title:sessionTitle(item.sourceSessionName,proposal.sourcePlanName,index),
      supervised:!!(item.coachRequired || item.appointmentId || session?.supervisionRequirement==='COACH_REQUIRED')};
  });
  return <ProposalCalendar model={model} student={student} preview={preview} focus={focus} sessions={sessions} selected={selected} select={select} exercises={row=>{
    if (privateSource) return <Text style={{color:theme.muted}}>Chi tiết bài tập chưa được chia sẻ.</Text>;
    if (source.isPending) return <Text style={{color:theme.muted}}>Đang tải bài tập…</Text>;
    const session=visible?.find(s=>s.id===proposal.items[row.sourceIndex].planSessionId);
    return session?.prescriptions ? <>
      <Exercises items={session.prescriptions}/>
      {!!session.notes && <Text style={[ui.note,{color:theme.muted}]}>{session.notes}</Text>}
    </> : <WorkoutButton secondary label="Thử tải lại bài tập" onPress={()=>void source.refetch()}/>;
  }}/>;
}
