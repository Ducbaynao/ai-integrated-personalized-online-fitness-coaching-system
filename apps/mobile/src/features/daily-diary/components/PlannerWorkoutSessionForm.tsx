import { Text, View } from '@/design-system/surfaces';
import React,{useRef,useState} from 'react';

import {createCommandKey} from '@/services/coachingApi';
import {ExerciseCatalogContent,rememberExercise} from '../../exercise/components/ExerciseCatalogContent';
import {ExerciseImage} from '../../exercise/components/ExerciseImage';
import {ExerciseListItem} from '../../exercise/components/ExerciseListItem';
import type {ExerciseCatalogItem} from '@/types/exercise';
import {GymStarSheet} from './GymStarSheet';
import {plannerColors as c} from './plannerColors';
import {Action,Heading,ItemLine,feedback} from './ManualEntry';
import {Reveal} from '@/features/chat/MotionSurface';
import {type PlannerExercise,type WorkoutSession,findDuplicateTimeConflict,nextPlannerOrder,validatePlannerExercise} from '../plannerDraft';
import {endClock,overlappingSession,sessionProblem} from '../plannerSessions';
import {Choice,Field,FormFrame,type FormProps,InlineProblem,Order,reorder,s} from './PlannerMealForm';

export function exerciseSummary(row:PlannerExercise) {
  return [row.sets && row.sets+' hiệp',row.count && row.count+(row.kind==='seconds'?' giây':' lần')].filter(Boolean).join(' × ')+
    (row.load?' · '+row.load+' '+(row.loadUnit || 'kg'):'');
}

export function PlannerWorkoutSessionForm({day,context,close,apply,remove,session,legacy}:FormProps & {
  session?:WorkoutSession;legacy?:PlannerExercise[];
}) {
  const [initial]=useState(()=>session??{id:createCommandKey(),start:'07:00',durationMinutes:45});
  const [form,set]=useState(initial);
  const applying=useRef(false);
  const [original]=useState(()=>legacy??day.exercises.filter(row=>row.sessionId===initial.id)
    .sort((a,b)=>(a.order??0)-(b.order??0)));
  const [rows,update]=useState(()=>original.map(row=>row.itemId?row:{...row,itemId:createCommandKey()}));
  const [expanded,expand]=useState('');
  const [details,show]=useState(false);
  const [error,report]=useState('');
  const [pending,setPending]=useState<PlannerExercise|null>(null);
  const [restInput,setRestInput]=useState('');
  const [previousQuery,setPreviousQuery]=useState('');
  const [selecting,select]=useState(false);
  const [custom,tab]=useState(false);
  const [picked,pick]=useState<ExerciseCatalogItem[]>([]);
  const [undo,remember]=useState<PlannerExercise[]|null>(null);
  const change=(patch:Partial<WorkoutSession>)=>{set({...form,...patch});report('');};
  const replace=(next:PlannerExercise[],id='')=>{remember(next.length<rows.length?rows:null);update(next);expand(id);report('');};
  function makeRow(name:string,id=''):PlannerExercise {
    return {id,name,source:id?'CATALOG':'CUSTOM',itemId:createCommandKey(),
      sets:'3',kind:'reps',count:'10',load:''};
  }
  function exitPicker(){
    select(false);tab(false);pick([]);setPending(null);setPreviousQuery('');setRestInput('');report('');
  }
  function add(extra?:PlannerExercise){
    if(!picked.length&&!extra)return;
    const additions=picked.map(item=>makeRow(item.name,item.id));
    picked.forEach(item=>rememberExercise(item));
    if(extra)additions.push(extra);
    feedback();replace([...rows,...additions]);exitPicker();
  }
  const rest={...day,exercises:day.exercises.filter(row=>!original.includes(row)),
    workoutSessions:day.workoutSessions?.filter(s=>s.id!==form.id)??[]};
  const conflict=overlappingSession(rest,form);
  function submit(merge?:WorkoutSession) {
    if(!rows.length)return;
    const target=merge??form;
    const startOrder=original[0]?.order??nextPlannerOrder(day);
    const additions=rows.map((row,i)=>({...row,sets:row.sets.trim(),count:row.count.trim(),load:row.load.trim(),
      time:target.start,sessionId:target.id,order:startOrder+i}));
    const next={...rest,workoutSessions:merge?rest.workoutSessions:[...rest.workoutSessions,target],
      exercises:[...rest.exercises,...additions]};
    for(const [i,row] of additions.entries()) {
      const problem=validatePlannerExercise(row) || (!row.sets.trim() || !row.count.trim()?'Nhập số hiệp và số lần hoặc giây.':'');
      if(problem){report('Bài '+(i+1)+' · '+problem);expand(row.itemId!);show(true);return;}
    }
    const problem=(!merge && conflict?'Trùng buổi '+conflict.start+'–'+endClock(conflict):sessionProblem(next)) || (!merge && findDuplicateTimeConflict(rest,target.start));
    if(problem){report(problem);return;}
    if(applying.current)return;
    applying.current=true;
    feedback();apply(next);
  }
  if(selecting){
    const draft:PlannerExercise=pending??{id:'',name:'',sets:'3',count:'10',kind:'reps',load:''};
    const edit=(patch:Partial<PlannerExercise>)=>{setPending({...draft,...patch});report('');};
    const seconds=draft.kind==='seconds';
    const openCustom=(name:string)=>{
      if(!pending)setPending(makeRow(name));
      tab(true);report('');
    };
    const confirm=()=>{
      if(!custom){add();return;}
      const row={...draft,name:draft.name.trim(),sets:draft.sets.trim(),count:draft.count.trim(),
        restSeconds:restInput.trim()?Number(restInput):null};
      const problem=validatePlannerExercise(row)||(!row.sets||!row.count?'Nhập số hiệp và số lần hoặc giây.':'');
      if(problem){report(problem);return;}
      add(row);
    };
    const total=picked.length+Number(custom);
    return <GymStarSheet bottom title="Thêm bài tập" onClose={exitPicker} swipeDown
      footer={<View style={s.foot}>
        {!!error && <Text accessibilityRole="alert" style={{color:c.danger}}>{error}</Text>}
        <Action id="manual-confirm" label={total?'Thêm '+total+' bài vào buổi':'Chọn bài từ thư viện'} disabled={!total} press={confirm}/>
      </View>}>
      <View style={[s.row,{padding:4,borderRadius:16,backgroundColor:c.canvas}]}>
        <Choice id="library-tab" label="Thư viện" selected={!custom} press={()=>{tab(false);report('');}}/>
        <Choice id="custom-exercise" label="Tự nhập" selected={custom} press={()=>openCustom(previousQuery)}/>
      </View>
      {custom?<Reveal key="custom" x={10} style={{gap:10}}>
      <Field label="Tên bài" value={draft.name} change={name=>edit({name})}/>
      <View style={s.row}>
        <Field number label="Hiệp" value={draft.sets} change={sets=>edit({sets})}/>
        <Field number label={seconds?'Giây':'Lần'} value={draft.count} change={count=>edit({count})}/>
      </View>
      <Choice label={seconds?'Đổi sang lần':'Đổi sang giây'} press={()=>edit({kind:seconds?'reps':'seconds'})}/>
      <Field number label="Tạ (kg, tùy chọn)" value={draft.load} change={load=>edit({load})}/>
      <Field number label="Nghỉ (giây, tùy chọn)" value={restInput} change={text=>{setRestInput(text);report('');}}/>
      </Reveal>:<Reveal key="library" x={-10}>
        <ExerciseCatalogContent embedded title="Thêm bài" backLabel="Hủy" onBack={exitPicker}
          initialSearch={previousQuery} onSearch={setPreviousQuery} excluded={rows.map(row=>row.id)} manual={openCustom}
          renderExercise={(item,isDark)=>{
            const pos=picked.findIndex(p=>p.id===item.id);
            return <ExerciseListItem exercise={item} isDark={isDark} mode="multi-select" selected={pos>=0}
              order={pos>=0?pos+1:undefined} onPress={()=>{
                feedback();pick(prev=>prev.some(p=>p.id===item.id)?prev.filter(p=>p.id!==item.id):[...prev,item]);
              }}/>;
          }}/>
      </Reveal>}
    </GymStarSheet>;
  }
  return <FormFrame summary={form.durationMinutes+' phút'} title={session?'Sửa buổi tập':'Thêm buổi tập'} time={form.start}
    context={context} options={['07:00','17:00','20:00']} changeTime={start=>change({start})}
    end={endClock(form)} after={<View style={s.row}>
      {[...new Set([30,45,60,initial.durationMinutes])].map(n=><Choice key={n} label={n+' phút'}
        selected={form.durationMinutes===n} press={()=>change({durationMinutes:n})}/>)}</View>}
    close={close} remove={remove} dirty={form!==initial || !!legacy || JSON.stringify(rows)!==JSON.stringify(original)}
    merge={!session && conflict && error.startsWith('Trùng buổi')?()=>submit(conflict):undefined}
    error={error} submit={()=>submit()} action={!rows.length?'':legacy?'Gom và đặt giờ · '+rows.length+' bài':
      (session?'Cập nhật':'Thêm buổi vào ngày')+' · '+rows.length+' bài'}>
    {legacy && <Text style={s.note}>Gom các bài bên dưới vào một buổi lúc {form.start} khi xác nhận.</Text>}
    <View style={s.card}>
      <Heading count={rows.length} open={()=>{report('');select(true);}}/>
      {undo && <Choice label="Hoàn tác bỏ bài" press={()=>{replace(undo);remember(null);}}/>}
      {!rows.length && <Text style={[s.note,{paddingVertical:12}]}>Chọn từ thư viện hoặc tự nhập bài đầu tiên.</Text>}
      {rows.map((row,i)=>{
        const patch=(fields:Partial<PlannerExercise>)=>replace(rows.map(x=>x===row?{...row,...fields}:x),row.itemId);
        const open=expanded===row.itemId;
        return <Reveal key={row.itemId} y={5} run={i===rows.length-1 && rows.length>original.length} style={{gap:7}}>
          <ItemLine id={'session-exercise-'+i} index={i} count={rows.length} title={row.name}
            thumbnail={row.id?<ExerciseImage compact exerciseId={row.id} name={row.name}
              miniature={<View style={{width:46,height:46,borderRadius:14,backgroundColor:c.soft,alignItems:'center',justifyContent:'center'}}>
                <Text style={s.link}>{i+1}</Text></View>}/>:undefined}
            detail={exerciseSummary(row)} open={open} toggle={()=>{expand(open?'':row.itemId!);show(false);}}
            move={to=>replace(reorder(rows,i,to))} drop={()=>replace(rows.filter(x=>x!==row))}/>
          {open && <>
            {error.startsWith('Bài ') && <InlineProblem message={error}/>}
            {row.source==='CUSTOM' && <Field label="Tên bài" value={row.name} change={name=>patch({name})}/>}
            <View style={s.row}>
              <Field number label="Hiệp" value={row.sets} change={sets=>patch({sets})}/>
              <Field number label={row.kind==='seconds'?'Giây':'Lần'} value={row.count} change={count=>patch({count})}/>
              <Choice label={row.kind==='seconds'?'Đổi sang lần':'Đổi sang giây'} press={()=>patch({kind:row.kind==='seconds'?'reps':'seconds'})}/>
            </View>
            <Choice label="Thông số khác" selected={details} press={()=>show(!details)}/>
            {details && <>
              <View style={s.row}>
                <Field number label="Tạ" value={row.load} change={load=>patch({load})}/>
                <Field label="Đơn vị tạ" value={row.loadUnit??'kg'} change={loadUnit=>patch({loadUnit})}/>
              </View>
              {row.loadGuidance && <Text style={s.note}>{row.loadGuidance}</Text>}
              <Field number label="Nghỉ (giây)" value={String(row.restSeconds??'')}
                change={text=>patch({restSeconds:text===''?null:Number(text)})}/>
              <Field label="Biến thể" value={row.variantLabel??''} change={variantLabel=>patch({variantLabel})}/>
              <Field label="Ghi chú" value={row.notes??''} change={notes=>patch({notes})}/>
            </>}
            <Order kind="Bỏ bài" i={i} count={rows.length} move={to=>replace(reorder(rows,i,to),row.itemId)}
              drop={()=>replace(rows.filter(x=>x!==row))}/>
          </>}
        </Reveal>;
      })}
    </View>
  </FormFrame>;
}
