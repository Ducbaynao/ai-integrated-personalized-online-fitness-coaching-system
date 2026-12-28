import { Pressable, Text, TextInput, View } from '@/design-system/surfaces';
import React, {useState} from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import {createCommandKey} from '@/services/coachingApi';
import {AppButton} from '@/design-system/components/AppButton';
import {type PlannerDayDraft,type PlannerFood,type PlannerMeal,findDuplicateTimeConflict,nextPlannerOrder,validatePlannerMeal,withPlannerMealTimes} from '../plannerDraft';
import {clockText,minutes} from '../plannerSessions';
import {GymStarSheet} from './GymStarSheet';
import {Action,Heading,ItemLine,TimeCard,feedback} from './ManualEntry';
import {Reveal} from '@/features/chat/MotionSurface';
import {PlannerTimeSelector} from './PlannerTimePicker';
import {plannerColors as c} from './plannerColors';

const RevealError=React.createContext<React.RefObject<React.ComponentRef<typeof ScrollView>|null>|null>(null);
export function InlineProblem({message}:{message:string}){
  const scroll=React.useContext(RevealError);
  const ref=React.useRef<React.ComponentRef<typeof View>>(null);
  return <View ref={ref} onLayout={()=>{
    const list=scroll?.current;
    const content=list?.getInnerViewRef?.();
    if(list && content)ref.current?.measureLayout(content,(_x,y)=>list.scrollTo({y:Math.max(0,y-58),animated:false}));
  }}><Text style={{color:c.danger}}>{message}</Text></View>;
}

export type FormProps={
  day:PlannerDayDraft; context:string; close:()=>void; apply:(day:PlannerDayDraft)=>void;
  remove?:()=>void;
};
export function Choice({label,selected,press,id,danger,mint}:{label:string;selected?:boolean;press:()=>void;id?:string;danger?:boolean;mint?:boolean}) {
  return <Pressable testID={id} accessibilityRole="button" accessibilityState={{selected}} onPress={press}
    style={[s.option,selected && {borderColor:mint?c.success:c.accent,backgroundColor:mint?'#E0F7EE':c.soft}]}>
    <Text style={{fontSize:13,fontWeight:'600',textAlign:'center',color:danger?c.danger:selected?(mint?c.success:c.violet):c.ink}}>{selected?'✓ ':''}{label}</Text>
  </Pressable>;
}
export function Field({label,value,change,number=false}:{label:string;value:string;change:(v:string)=>void;number?:boolean}) {
  return <View style={{flexGrow:1,minWidth:85,gap:4}}><Text style={s.note}>{label}</Text>
    <TextInput accessibilityLabel={label} style={s.input} value={value} keyboardType={number?'decimal-pad':'default'} onChangeText={change}/></View>;
}
export function Order({i,count,move,drop,kind}:{kind?:string;i:number;count:number;move:(to:number)=>void;drop:()=>void}) {
  return <View style={s.row}>
    {i>0 && <Choice label="Lên" press={()=>move(i-1)}/>}
    {i+1<count && <Choice label="Xuống" press={()=>move(i+1)}/>}
    <Choice label={kind??"Bỏ món"} danger press={drop}/>
  </View>;
}
export function reorder<T>(rows:T[],i:number,to:number) {
  const next=rows.slice();
  next.splice(to,0,...next.splice(i,1));
  return next;
}
export function FormFrame({title,context,time,changeTime,options,summary,end,before,after,children,remove,close,
  dirty,submit,action,error,merge,meal=false}:{
  title:string;context:string;time:string;changeTime:(next:string)=>void;options:string[];summary:string;end?:string;
  before?:React.ReactNode;after?:React.ReactNode;children:React.ReactNode;remove?:()=>void;close:()=>void;
  dirty:boolean;submit:()=>void;action:string;error?:string|null;merge?:()=>void;meal?:boolean;
}) {
  const [settings,toggle]=useState(false);
  const [discard,setDiscard]=useState(false);
  const [picker,pick]=useState(false);
  const cancel=()=>dirty?setDiscard(true):close();
  const memory=React.useRef(0);
  const body=React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  if(picker)return <GymStarSheet key="picker" bottom swipeDown title={meal?'Giờ ăn':'Giờ bắt đầu'} onClose={()=>pick(false)}
    footer={<View style={s.foot}><Choice label="Hủy" press={()=>pick(false)}/></View>}>
    <PlannerTimeSelector explicit initialValue={time} onCommit={()=>{}} onDone={next=>{changeTime(next);pick(false);toggle(false);}}/>
  </GymStarSheet>;
  if(discard)return <GymStarSheet bottom title="Bỏ thay đổi vừa nhập?" onClose={()=>setDiscard(false)}>
    <AppButton label="Tiếp tục sửa" onPress={()=>setDiscard(false)}/>
    <AppButton label="Bỏ thay đổi" testID="discard-item" variant="danger" onPress={close}/>
  </GymStarSheet>;
  return <GymStarSheet key="form" bottom swipeDown bodyRef={body} title={title} onClose={cancel} scrollMemoryRef={memory}
    footer={(error||action)?<View style={s.foot}>
      {!!error && <Text style={{color:c.danger}} accessibilityRole="alert">{error}</Text>}
      {!!error && /giờ|trùng|vượt quá ngày/i.test(error) && <View style={s.row}><Choice label="Đổi giờ" press={()=>pick(true)}/>
        {merge && <Choice label="Thêm vào buổi đó" id="merge-session" press={merge}/>}</View>}
      {!!action && <Action id={action==='Thêm vào bữa'?'manual-confirm':'confirm-item-form'} label={action} press={submit}/>}
    </View>:undefined}>
    <Text style={s.note}>{context}</Text>
    <TimeCard meal={meal} label={meal?summary:time+' – '+end} detail={meal?time+' · Giờ ăn':summary}
      expanded={settings} press={()=>toggle(!settings)}/>
    {settings && <Reveal y={-6} style={{gap:10}}>
      {before}
      <Text style={s.title}>{meal?'Giờ ăn':'Giờ bắt đầu'}</Text>
      <View style={s.row}>{options.map(t=><Choice id={'hour-'+t} key={t} label={t} selected={time===t} press={()=>changeTime(t)}/>)}
        <Choice id="custom-time" label={options.includes(time)?'Khác':time || 'Khác'} selected={!options.includes(time)} press={()=>pick(true)}/>
      </View>
      {after}
      <Pressable accessibilityRole="button" style={s.cancel} onPress={()=>toggle(false)}><Text style={s.link}>Xong</Text></Pressable>
    </Reveal>}
    <RevealError.Provider value={body}>{children}</RevealError.Provider>
    {remove && <Choice id="remove-activity" label={meal?'Xóa bữa ăn':'Xóa buổi tập'} danger press={remove}/>}
  </GymStarSheet>;
}

const labels=['Sáng','Trưa','Tối','Phụ'];
const types=['BREAKFAST','LUNCH','DINNER','SNACK'] as const;
const defaults=['07:00','12:00','19:00','15:30'];
export function PlannerMealForm({day,context,close,apply,remove,meal,suggestions=[]}:FormProps & {meal?:PlannerMeal;suggestions?:PlannerFood[]}) {
  const [initial]=useState<PlannerMeal>(()=>meal??{name:'Bữa sáng',mealType:'BREAKFAST',itemId:createCommandKey(),
    time:defaults[0],food:'',kcal:'',items:[],order:nextPlannerOrder(day)});
  const [form,set]=useState(initial);
  const applying=React.useRef(false);
  const [renamed,rename]=useState(!!meal && !labels.some(l=>meal.name==='Bữa '+l.toLowerCase()));
  const [manual,setManual]=useState(!!meal);
  const [pending,setPending]=useState<PlannerFood|null>(null);
  const [undo,remember]=useState<PlannerFood[]|null>(null);
  const [expanded,expand]=useState(-1);
  const [error,report]=useState('');

  const index=types.findIndex(type=>type===form.mealType);
  const base=minutes(defaults[index]??form.time);
  const items=form.items??[];
  const change=(patch:Partial<PlannerMeal>)=>{report('');set({...form,...patch});};
  const update=(next:PlannerFood[],i:number)=>{remember(next.length<items.length?items:null);change({items:next});expand(i);};
  const submit=()=>{
    if(!items.length)return;
    if(!meal && day.meals.length>=10){report('Mỗi ngày tối đa 10 bữa ăn.');return;}
    const next={...form,food:items.map(i=>i.name.trim()+' · '+i.quantity+' '+i.unit).join(', ')};
    const problem=validatePlannerMeal(next)??findDuplicateTimeConflict(day,next.time,next.itemId);
    if(problem){
      const bad=items.findIndex(item=>validatePlannerMeal({...next,items:[item]})!==null);
      if(bad>=0)expand(bad);
      report(problem);return;
    }
    if(applying.current)return;
    applying.current=true;
    feedback();apply(withPlannerMealTimes({...day,meals:meal?day.meals.map(m=>m.itemId===meal.itemId?next:m):[...day.meals,next]}));
  };
  const adding=!items.length||!!pending;
  const draft=pending??{id:'',name:'',quantity:'1',unit:'phần'};
  const edit=(patch:Partial<PlannerFood>)=>{setPending({...draft,...patch});report('');};
  const normalize=(value:string)=>value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
  const name=normalize(draft.name);
  const choices=name?Array.from(new Map([...suggestions,...day.meals.flatMap(m=>m.items??[])].map(i=>[i.name,i])).values())
    .filter(i=>normalize(i.name).includes(name)&&i.name!==draft.name).slice(0,4):[];
  const addFood=()=>{
    const item={...draft,id:createCommandKey(),name:draft.name.trim(),quantity:draft.quantity.trim()};
    if(!item.name){report('Nhập tên món.');return;}
    const problem=validatePlannerMeal({...form,name:'Bữa ăn',items:[item],food:item.name});
    if(problem){report(problem);return;}
    feedback();update([...items,item],-1);setPending(null);
  };
  return <FormFrame summary={form.name||'Bữa ăn'} title={meal?'Sửa bữa ăn':'Thêm bữa ăn'} context={context} time={form.time} meal close={close}
    changeTime={time=>{setManual(true);change({time});}} options={[-30,0,30].map(d=>clockText((base+d+1440)%1440))}
    before={<><View style={s.row}>{labels.map((label,i)=><Choice label={label} selected={index===i} key={label} press={()=>
      change({mealType:types[i],time:manual?form.time:defaults[i],name:renamed?form.name:'Bữa '+label.toLowerCase()})}/>)}</View>
      {renamed?<Field label="Tên bữa" value={form.name} change={value=>change({name:value})}/>:
        <Pressable accessibilityRole="button" style={s.cancel} onPress={()=>rename(true)}><Text style={s.link}>{form.name} · Đổi tên</Text></Pressable>}</>}
    dirty={form!==initial || !!pending} remove={remove} submit={adding?addFood:submit} error={error}
    action={adding?'Thêm vào bữa':meal?'Cập nhật bữa ăn':'Thêm bữa vào ngày'}>
    {undo && <Choice label="Hoàn tác bỏ món" press={()=>{update(undo,-1);remember(null);}}/>}
    {adding && <Reveal y={8} style={{gap:11}}>
      <Text style={s.title}>{items.length?'Thêm món':'Món đầu tiên'}</Text>
      <TextInput style={s.input} testID="food-name" accessibilityLabel="Tên món" placeholder="Tên món, ví dụ cơm gà xé"
        placeholderTextColor={c.dim} value={draft.name} onChangeText={name=>edit({name})}/>
      {choices.map(food=><Choice key={food.id} label={food.name+' · '+food.quantity+' '+food.unit}
        press={()=>edit({name:food.name,quantity:food.quantity,unit:food.unit})}/>)}
      <Field number label="Số lượng" value={draft.quantity} change={quantity=>edit({quantity})}/>
      <Text style={s.note}>Đơn vị</Text>
      <View style={s.row}>{[...new Set(['g','ml','quả','bát','phần',draft.unit])].map(unit=>
        <Choice mint key={unit} label={unit} selected={unit===draft.unit} press={()=>edit({unit})}/>)}</View>
      {!!items.length && <Choice id="manual-cancel" label="Hủy thêm món" press={()=>{setPending(null);report('');}}/>}
    </Reveal>}
    {!adding && <View style={s.card}>
      <Heading meal count={items.length} open={()=>{expand(-1);report('');setPending(draft);}}/>
      {items.map((food,i)=>{
        const patch=(fields:Partial<PlannerFood>)=>update(items.map(row=>food===row?{...row,...fields}:row),i);
        return <Reveal key={food.id} y={5} run={i===items.length-1 && items.length>(initial.items?.length??0)} style={{gap:7}}>
          <ItemLine meal id={'meal-food-'+i} index={i} count={items.length} title={food.name} detail={food.quantity+' '+food.unit}
            open={expanded===i} toggle={()=>expand(expanded===i?-1:i)} move={to=>update(reorder(items,i,to),-1)}
            drop={()=>update(items.filter(x=>x!==food),-1)}/>
          {expanded===i && <>
            {!!error && !/giờ/i.test(error) && <InlineProblem message={error}/>}
            <Field label={'Tên món '+(i+1)} value={food.name} change={value=>patch({name:value})}/>
            <Field number label="Số lượng" value={food.quantity} change={quantity=>patch({quantity})}/>
            <View style={s.row}>{[...new Set(['g','ml','quả','bát','phần',food.unit])].map(unit=><Choice mint key={unit} label={unit} selected={unit===food.unit} press={()=>patch({unit})}/>)}</View>
            <Order i={i} count={items.length} move={to=>update(reorder(items,i,to),to)} drop={()=>update(items.filter(x=>x!==food),-1)}/></>}
        </Reveal>;
      })}
    </View>}
  </FormFrame>;
}

export const s=StyleSheet.create({
  option:{flexGrow:1,minHeight:44,minWidth:44,borderRadius:11,borderWidth:1,borderColor:c.line,alignItems:'center',justifyContent:'center',padding:5},
  row:{flexDirection:'row',alignItems:'center',gap:5,flexWrap:'wrap'},
  input:{minHeight:45,borderRadius:11,borderWidth:1,borderColor:'#D7D2E9',paddingHorizontal:10,color:c.ink,fontSize:16,backgroundColor:c.canvas},
  title:{fontWeight:'700',fontSize:14,color:c.ink},note:{fontSize:13,color:c.dim},
  link:{color:c.violet,fontWeight:'700'},card:{paddingHorizontal:3,gap:5,backgroundColor:'#fff'},
  line:{minHeight:48,borderTopWidth:1,borderTopColor:c.line,flexDirection:'row',alignItems:'center',gap:6},
  foot:{padding:12,gap:7,borderTopWidth:1,borderTopColor:c.line},cancel:{minHeight:44,minWidth:56,justifyContent:'center'},
});
