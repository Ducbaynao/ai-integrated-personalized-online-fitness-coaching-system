import { AppButton } from '@/design-system/components/AppButton';
import React, {useState} from 'react';
import moment from 'moment-timezone';
import {Text} from '@/design-system/surfaces';
import {DateInputField} from '@/components/ui/DateInputField';
import type {PlannerCalendarChange, PlannerMonth} from '@/services/monthlyPlannerApi';
import {PlannerCheckError, changedMessage, unavailableMessage, verifyPlannerDays} from '../plannerAvailability';
import {getTodayInTimezone} from '../dailyDiaryCalendar';
import {hasPlannerContent} from '../monthlyPlanner';
import {moveDay,moveNotice} from '../plannerDates';
import {useDiaryScope} from '../useDiaryScope';
import {GymStarSheet} from './GymStarSheet';

export function PlannerMove({source,date,today,zone,actor,adjacent,blocked,close,commit,refresh}:{
  actor:string;adjacent?:PlannerMonth;refresh:()=>void;source:PlannerMonth;date:string;today:string;zone:string;blocked:Set<string>;
  close:()=>void;commit:(changes:PlannerCalendarChange[],notice:string)=>void;
}){
  const [text,setText]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [confirm,setConfirm]=useState<number>();
  const [sourceVersion]=useState(source.version);
  const [neighbour]=useState(()=>adjacent && {month:adjacent.month,version:adjacent.version});
  const pending=React.useRef(false);
  const request=React.useRef<AbortController | null>(null);
  React.useEffect(()=>()=>request.current?.abort(),[]);
  const latest=React.useRef({blocked,version:source.version});
  React.useLayoutEffect(()=>{latest.current={blocked,version:source.version};});
  const copy=date<today;
  const live=useDiaryScope([actor,date,today,zone,text].join(':'));
  async function submit(){
    if(busy || pending.current || !live()) return;
    const target=moment.utc(text,'YYYY-MM-DD',true), iso=target.format('YYYY-MM-DD');
    if(!target.isValid() || iso<today || iso===date || blocked.has(iso)){
      setError('Chọn ngày khác từ hôm nay và không có nháp.');return;
    }
    if(source.version!==sourceVersion){setError(changedMessage);refresh();return;}
    pending.current=true;
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);setError('');
    try {
      const knownVersion=neighbour && iso.startsWith(neighbour.month)?neighbour.version:undefined;
      const check={source:{date,version:sourceVersion},target:{date:iso,version:confirm??knownVersion}};
      const {data}=await verifyPlannerDays(check,actor,zone,blocked,controller.signal);
      if(!live() || controller.signal.aborted)return;
      if(getTodayInTimezone(zone)!==today || latest.current.version!==sourceVersion || latest.current.blocked.has(iso) || latest.current.blocked.has(date)){
        throw new PlannerCheckError(changedMessage);
      }
      if(data.days[target.date()] && hasPlannerContent(data.days[target.date()]) && confirm===undefined){setConfirm(data.version);return;}
      const changes=moveDay(source,Number(date.slice(-2)),data,target.date(),copy);
      if(changes.length)commit(changes,moveNotice(date,iso,copy,confirm!==undefined));
    }catch(reason){
      if(live()){
        setConfirm(undefined);
        setError(reason instanceof PlannerCheckError?reason.message:unavailableMessage);
        refresh();
      }
    }finally{
      pending.current=false;
      if(live())setBusy(false);
    }
  }
  return <GymStarSheet bottom title={copy?'Sao chép lịch':'Đổi ngày'} onClose={()=>{request.current?.abort();close();}}>
    <DateInputField label="Ngày đích" minDate={today} value={text}
      onChange={value=>{if(!busy){setText(value);setConfirm(undefined);setError('');}}}/>
    {confirm!==undefined && <Text>{(copy?'Sao chép từ ':'Hoán đổi lịch ')+date.split('-').reverse().join('/')+(copy?' và thay thế ngày ':' với ')+text.split('-').reverse().join('/')+'?'}</Text>}
    {!!error && <Text accessibilityRole="alert">{error}</Text>}
    <AppButton label={confirm!==undefined?(copy?'Xác nhận thay thế':'Xác nhận hoán đổi'):'Tiếp tục'} loading={busy} onPress={()=>void submit()}/>
  </GymStarSheet>;
}
