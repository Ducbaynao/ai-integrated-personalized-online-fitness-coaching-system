import { SafeAreaView, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from '@/design-system/surfaces';
import {HomeScheduleTimeline} from './HomeScheduleTimeline';
import {PlannerActivityRow} from './PlannerActivityRow';
import {PlannerMealForm,Choice} from './PlannerMealForm';
import {PlannerWorkoutSessionForm} from './PlannerWorkoutSessionForm';
import {copySession,workoutGroups,sessionProblem} from '../plannerSessions';
import {ProposalOverlay, useProposalOverlay} from '@/features/chat/ModalChat';
import {PlannerButton,s as ui,usePlannerMotion,type PlannerIdentity} from './PlannerUi';
import {plannerColors as c} from './plannerColors';
import {shortDay} from '../plannerDates';
import { ExerciseImage } from '@/features/exercise/components/ExerciseImage';
import { MealPlanMealContent } from '@/features/chatbot/MealPlanDayTimeline';
import React, { useState } from 'react';
import { Modal } from '@/design-system/FeedbackModal';
import { Platform, StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import { createCommandKey } from '@/services/coachingApi';
import { AppButton } from '@/design-system/components/AppButton';
import { AppIcon } from '@/design-system/components/AppIcon';
import { colors, lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { radius } from '@/design-system/tokens/radius';
import { layout, spacing } from '@/design-system/tokens/spacing';
import { fontFamily, typography } from '@/design-system/tokens/typography';
import { ExercisePicker } from '@/features/exercise/ExercisePicker';
import { ExerciseSummary } from '@/types/exercise';
import { TemplateDayDeleteConfirmation } from './TemplateDayDeleteConfirmation';
import {
  type WorkoutSession,type PlannerExercise,type PlannerFood,
  buildTemplateTimeline, withPlannerMealTimes, editFoodFields, editMealFoods, richPlannerMeal, displayPlannerMeal, type FoodEdit,
  emptyTemplatePlannerDay,
  findDuplicateTimeConflict,
  findFirstDuplicateTimeError,
  nextPlannerOrder,
  PlannerDayDraft,
  PlannerExerciseSource,
  PlannerMeal,
  validatePlannerDay,
  validatePlannerExercise,
  validatePlannerMeal,
  validateTemplateDayDetails,
} from '../plannerDraft';
import { hasPlannerContent } from '../monthlyPlanner';
import { GymStarSheet } from './GymStarSheet';
import { PlannerTimeSelector, PlannerTimeTrigger } from './PlannerTimePicker';

const MEAL_SUGGESTIONS = ['Bữa sáng', 'Bữa trưa', 'Bữa tối', 'Bữa phụ'] as const;

type CopyTargets={
  keys:string[];days:Record<string,PlannerDayDraft>;
  add:(key:string,next:PlannerDayDraft)=>void;
};
function CopySessionSheet({source,session,targets,close}:{
  source:PlannerDayDraft;session:WorkoutSession;targets:CopyTargets;close:(notice?:string)=>void;
}){
  const [key,choose]=useState('');
  const [time,change]=useState(session.start);
  const [picker,pick]=useState(false);
  const target=targets.days[key]??emptyTemplatePlannerDay();
  const preview=key?copySession(source,target,session.id,time,createCommandKey):undefined;
  const error=preview && (sessionProblem(preview) || findDuplicateTimeConflict(target,time));
  const label=(d:string)=>d.includes('-')?d.split('-').reverse().join('/'):'Ngày '+d;
  if(picker)return <GymStarSheet bottom title="Đổi giờ" onClose={()=>pick(false)}>
    <PlannerTimeSelector explicit initialValue={time} onCommit={()=>{}} onDone={v=>{change(v);pick(false);}}/>
    <Choice label="Hủy" press={()=>pick(false)}/>
  </GymStarSheet>;
  return <GymStarSheet bottom title="Nhân bản buổi tập" onClose={()=>close()}
    footer={<View style={{padding:12,gap:6}}>
      {!!key && <Text>{label(key)} · Giữ {workoutGroups(target).length} buổi, {target.meals.length} bữa · Thêm 1 buổi lúc {time}</Text>}
      {!!error && <Text accessibilityRole="alert" style={{color:c.danger}}>{error}</Text>}
      <View style={ui.row}>
        <Choice label="Hủy" press={()=>close()}/>
        <Choice label="Đổi giờ" press={()=>pick(true)}/>
        <PlannerButton label="Nhân bản" disabled={!preview || !!error} onPress={()=>{
          if(!preview || error)return;
          targets.add(key,preview);close('Đã thêm vào '+label(key)+' · Chưa lưu');
        }}/>
      </View>
    </View>}>
    <Text>{source.exercises.filter(e=>e.sessionId===session.id).map(e=>e.name).join(', ')}</Text>
    <Text style={ui.secondary}>Chọn ngày đích</Text>
    <View style={[ui.row,{flexWrap:'wrap'}]}>{targets.keys.map(d=>
      <Choice key={d} id={'copy-to-'+d} selected={d===key} label={label(d)} press={()=>choose(d)}/>)}</View>
  </GymStarSheet>;
}
type DayActions = {dirty?:boolean;person:PlannerIdentity; pending?:React.ReactNode; summary:string; canSave:boolean; frozen:boolean; saved:boolean; move?:()=>void};

export function PlannerField({
  label,
  value,
  onChange,
  numeric = false,
  multiline = false,
  labelStyle,
  placeholder = '',
  accessibilityLabel,
  editable = true,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  numeric?: boolean;
  multiline?: boolean;
  labelStyle?: StyleProp<TextStyle>;
  placeholder?: string;
  accessibilityLabel?: string;
  editable?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, labelStyle]}>{label}</Text>
      <TextInput
        accessibilityLabel={accessibilityLabel ?? label}
        editable={editable}
        style={[styles.input, multiline && { minHeight: 76 }]}
        value={value}
        onChangeText={onChange}
        keyboardType={numeric ? 'decimal-pad' : 'default'}
        multiline={multiline}
        maxLength={multiline ? 1000 : 160}
        placeholder={placeholder}
        placeholderTextColor={palette.textSecondary}
      />
    </View>
  );
}

type ExerciseFormDraft = {
  id: string;
  catalogName: string;
  name: string;
  source: PlannerExerciseSource;
  time: string;
  sets: string;
  kind: 'reps' | 'seconds';
  count: string;
  load: string;
  restSeconds: string;
};

type FloatingItemForm =
  | { kind: 'exercise'; mode: 'add' | 'edit'; itemId?: string; draft: ExerciseFormDraft }
  | { kind: 'meal'; mode: 'add' | 'edit'; itemId?: string; draft: PlannerMeal };

type SubPickerView = 'time' | 'catalog' | null;
function newFood(name = ''): FoodEdit {
  return { itemId: createCommandKey(), name, quantity: '', unit: '' };
}

function TemplateDayEditor({
  date,
  dayTitleLabel,
  deleteDayLabel,
  draft,
  onChange,
  onClose,
  saving = false,
  saveError,
  schedule,
  onSave,
  onDelete, actions, templateName,suggestions,targets,
}: {
  actions?:DayActions; templateName?:string;suggestions?:PlannerFood[];targets?:CopyTargets;
  date: string;
  dayTitleLabel?: string;
  deleteDayLabel?: string;
  draft: PlannerDayDraft;
  onChange: (draft: PlannerDayDraft) => void;
  onClose: () => void;
  saving?: boolean;
  saveError?: string | null;
  schedule?: DaySchedule;
  onSave?: () => void;
  onDelete?: () => void;
}) {
  const motion=usePlannerMotion(!!actions);
  const [copy,setCopy]=useState<WorkoutSession>();
  const [notice,notify]=useState<string>();
  const [menuOpen, setMenuOpen] = useState(false);
  // Keep the exact calendar version shown when deletion was requested.
  const [clearRequest,setClearRequest]=useState<{commit?:()=>void}>();
  const confirmClearDay=!!clearRequest;
  const setConfirmClearDay=(open:boolean)=>setClearRequest(open?{commit:onDelete}:undefined);
  const foodOffsets = React.useRef<Record<string, number>>({});
  const formScroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const revealFood = React.useRef(false);
  const [foods, setFoods] = useState<FoodEdit[]>([]);
  const [itemForm, setItemForm] = useState<FloatingItemForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [subView, setSubView] = useState<SubPickerView>(null);

  const dayNumber = Number(date.slice(-2));
  const dayTitle=dayTitleLabel ?? 'Ngày '+dayNumber;
  const dayHasPlan = hasPlannerContent(draft);

  const [activity,open]=useState<{kind:'meal';meal?:PlannerMeal}|{kind:'workout';session?:WorkoutSession;legacy?:PlannerExercise[]}>();
  const [undo,remember]=useState<PlannerDayDraft>();
  const remove=(next:PlannerDayDraft)=>{remember(draft);onChange(next);open(undefined);};
  const removeExerciseById=(itemId:string)=>remove({...draft,
    exercises:draft.exercises.filter((row,i)=>(row.itemId || 'exercise-'+i)!==itemId)});
  const removeMealById=(itemId:string)=>remove(withPlannerMealTimes({...draft,
    meals:draft.meals.filter((row,i)=>(row.itemId || 'meal-'+i)!==itemId)}));

  const openEditExercise = (itemId: string, exercise: PlannerDayDraft['exercises'][number]) => {
    setMenuOpen(false);
    setFormError(null);
    setSubView(null);
    const source: PlannerExerciseSource = exercise.source ?? (exercise.id ? 'CATALOG' : 'CUSTOM');
    setItemForm({
      kind: 'exercise',
      mode: 'edit',
      itemId,
      draft: {
        id: exercise.id,
        catalogName: source === 'CATALOG' ? exercise.name : '',
        name: exercise.name,
        source,
        time: exercise.time ?? '',
        sets: exercise.sets,
        kind: exercise.kind,
        count: exercise.count,
        load: exercise.load,
        restSeconds: typeof exercise.restSeconds === 'number' ? String(exercise.restSeconds) : '',
      },
    });
  };

  const openEditMeal = (itemId: string, meal: PlannerMeal) => {
    const items = richPlannerMeal(draft, itemId)?.items;
    setFoods(items?.length ? items.map(item => ({ ...editFoodFields(item), itemId: item.itemId || createCommandKey() })) : [newFood(meal.food)]);
    setMenuOpen(false);
    setFormError(null);
    setSubView(null);
    setItemForm({
      kind: 'meal',
      mode: 'edit',
      itemId,
      draft: { ...meal },
    });
  };

  const closeItemForm = () => {
    setSubView(null);
    setFormError(null);
    setItemForm(null);
  };

  const updateExerciseFormName = (nextName: string) => {
    setItemForm(previous => {
      if (!previous || previous.kind !== 'exercise') return previous;
      const diverged = previous.draft.source === 'CATALOG' && nextName.trim() !== previous.draft.catalogName.trim();
      return {
        ...previous,
        draft: {
          ...previous.draft,
          name: nextName,
          ...(diverged ? { source: 'CUSTOM' as const, id: '', catalogName: '' } : {}),
        },
      };
    });
    if (formError) setFormError(null);
  };

  const updateExerciseForm = (patch: Partial<ExerciseFormDraft>) => {
    setItemForm(previous =>
      previous && previous.kind === 'exercise' ? { ...previous, draft: { ...previous.draft, ...patch } } : previous
    );
    if (formError) setFormError(null);
  };

  const updateMealForm = (patch: Partial<PlannerMeal>) => {
    setItemForm(previous =>
      previous && previous.kind === 'meal' ? { ...previous, draft: { ...previous.draft, ...patch } } : previous
    );
    if (formError) setFormError(null);
  };

  const submitItemForm = () => {
    if (!itemForm) return;
    if (itemForm.kind === 'exercise') {
      const formDraft = itemForm.draft;
      const isCatalog = formDraft.source === 'CATALOG' && Boolean(formDraft.id);
      const rawRest = formDraft.restSeconds.trim();
      let parsedRest: number | null = null;
      if (rawRest) {
        if (!/^\d+$/.test(rawRest)) {
          setFormError('Thời gian nghỉ phải là số nguyên không âm (0–600 giây).');
          return;
        }
        parsedRest = Number(rawRest);
      }
      const candidate: PlannerDayDraft['exercises'][number] = {
        id: isCatalog ? formDraft.id : '',
        name: formDraft.name.trim(),
        sets: formDraft.sets.trim(),
        kind: formDraft.kind,
        count: formDraft.count.trim(),
        load: formDraft.load.trim(),
        time: formDraft.time.trim(),
        source: isCatalog ? 'CATALOG' : 'CUSTOM',
        restSeconds: parsedRest,
      };
      const error =
        validatePlannerExercise(candidate) ??
        findDuplicateTimeConflict(draft, candidate.time ?? '', itemForm.itemId);
      if (error) {
        setFormError(error);
        return;
      }
      if (itemForm.mode === 'add') {
        const itemId = createCommandKey();
        const order = nextPlannerOrder(draft);
        onChange({
          ...draft,
          exercises: [
            ...draft.exercises,
            {
              ...candidate,
              loadUnit: candidate.load ? 'kg' : null,
              itemId,
              order,
            },
          ],
        });
      } else if (itemForm.itemId) {
        onChange({
          ...draft,
          exercises: draft.exercises.map((row, index) => {
            if ((row.itemId || `exercise-${index}`) !== itemForm.itemId) return row;
            const nextLoadUnit = candidate.load ? (row.loadUnit ?? 'kg') : null;
            const nextLoadGuidance = candidate.load ? null : row.loadGuidance ?? null;
            const nextCatalogVarId = candidate.source === 'CATALOG' && candidate.id===row.id ? (row.catalogVariationId ?? null) : null;
            return {
              ...row,
              ...candidate,
              loadUnit: nextLoadUnit,
              loadGuidance: nextLoadGuidance,
              catalogVariationId: nextCatalogVarId,
              variantLabel:candidate.id===row.id?row.variantLabel:null,
              itemId: row.itemId ?? itemForm.itemId,
            };
          }),
        });
      }
      closeItemForm();
      return;
    }

    const itemId = itemForm.itemId || createCommandKey();
    const food = foods.map(field => field.name).join(', ');
    const candidate: PlannerMeal = {
      ...itemForm.draft, itemId, name: itemForm.draft.name.trim(), time: itemForm.draft.time.trim(),
      food, kcal: itemForm.draft.food === food ? itemForm.draft.kcal : '',
    };
    if (!foods.length || foods.some(row => !row.name.trim())) {
      setFormError('Nhập tên món ăn.');
      return;
    }
    const error =
      validatePlannerMeal(candidate) ??
      findDuplicateTimeConflict(draft, candidate.time, itemForm.itemId);
    if (error) {
      setFormError(error);
      return;
    }
    const meals = itemForm.mode === 'add'
      ? [...draft.meals, { ...candidate, order: nextPlannerOrder(draft) }]
      : draft.meals.map((row, index) => (row.itemId || `meal-${index}`) === itemId ? { ...row, ...candidate } : row);
    try {
      const flatOnly=!richPlannerMeal(draft,itemId) && foods.length===1 && !foods[0].unit && !foods[0].quantity;
      const updated = flatOnly?{...draft,meals}:editMealFoods({ ...draft, meals }, itemId, foods);
      if (!flatOnly && updated.nutritionDay && date.length === 10) updated.nutritionDay = { ...updated.nutritionDay, date };
      onChange(withPlannerMealTimes(updated));
    } catch {
      setFormError('Kiểm tra tên món, số lượng và đơn vị.');
      return;
    }
    closeItemForm();
  };

  const timeline = buildTemplateTimeline(draft);
  // Use the existing validation copy and keep a single alert beside the invalid control.
  const errorAt=!actions || !formError ? undefined :
    formError.startsWith('Giờ')?'time':
    formError.startsWith('Thời gian nghỉ')?'rest':
    formError.startsWith('Số lần')?'count':
    /^(Số hiệp|Tạ)/.test(formError)?'sets':
    formError.includes('món')?'food':'name';
  const inlineError=(field:string)=>errorAt===field ?
    <Text testID="item-form-error" accessibilityRole="alert" style={styles.errorText}
      onLayout={event=>formScroll.current?.scrollTo({y:Math.max(0,event.nativeEvent.layout.y-84),animated:false})}>
      {formError}
    </Text>:null;
  React.useEffect(() => {
    if (!formError?.startsWith('Nhập tên') || errorAt) return;
    const invalid = foods.find(row => !row.name.trim());
    const y = itemForm?.kind === 'meal' && invalid ? foodOffsets.current[invalid.itemId] : 0;
    formScroll.current?.scrollTo?.({ y: y ?? 0, animated: false });
  }, [formError, foods, itemForm,errorAt]);
  const errors = validateTemplateDayDetails(draft);
  const editEntry = (entry: (typeof timeline)[number]) => {
    if (entry.kind === 'exercise') {
      if (entry.session) open({kind:'workout',session:entry.session});
      else openEditExercise(entry.itemId,entry.exercise);
    } else if (entry.meal.items && !displayPlannerMeal(draft,entry.itemId)) {
      open({kind:'meal',meal:entry.meal});
    } else openEditMeal(entry.itemId,entry.meal);
  };
  const legacyTimeWarning = findFirstDuplicateTimeError(draft);
  const overlayOpen = Boolean(itemForm || subView || confirmClearDay);
  // Keep the editor mounted while a banner opens the proposal. An unfinished
  // exercise or meal exists only in this component until the user saves it.
  const {inDetail} = React.useContext(ProposalOverlay);
  const proposalBanner = useProposalOverlay(actions && !inDetail ? () => {} : undefined);

  const handleModalBack = () => {
    if (subView !== null) {
      setSubView(null);
      return;
    }
    if (itemForm !== null) {
      closeItemForm();
      return;
    }
    if (confirmClearDay) {
      setConfirmClearDay(false);
      return;
    }
    if (!saving) onClose();
  };

  const modalTitle = itemForm
    ? itemForm.kind === 'exercise'
      ? itemForm.mode === 'add' ? 'Thêm bài tập' : 'Chi tiết bài tập'
      : itemForm.mode === 'add' ? 'Thêm bữa ăn' : 'Chi tiết bữa ăn'
    : '';
  const context=(actions?'Lịch của tôi':templateName || 'Giáo án')+' · '+dayTitle;
  const untimed=draft.exercises.filter(row=>!row.time && !draft.workoutSessions?.some(s=>s.id===row.sessionId));
  const total=workoutGroups(draft).length;
  const close=()=>open(undefined);
  const apply=(next:PlannerDayDraft)=>{if(!actions?.frozen){remember(undefined);onChange(next);close();}};
  if(copy && targets)return <CopySessionSheet source={draft} session={copy} targets={targets}
    close={message=>{setCopy(undefined);notify(message);setMenuOpen(false);}}/>;
  if(activity?.kind==='workout'){
    const {session,legacy}=activity;
    return <PlannerWorkoutSessionForm {...{day:draft,session,legacy,context,apply,close}}
      remove={session?()=>remove({...draft,workoutSessions:draft.workoutSessions?.filter(s=>s.id!==session.id),
        exercises:draft.exercises.filter(row=>row.sessionId!==session.id)}):undefined}/>;
  }
  if(activity?.kind==='meal')return <PlannerMealForm {...{day:draft,context,apply,close,suggestions}} meal={activity.meal}
    remove={activity.meal?.itemId?()=>removeMealById(activity.meal!.itemId!):undefined}/>;

  return (
    <Modal visible={!actions || !inDetail} transparent animationType={actions?(motion?'slide':'none'):'fade'} onRequestClose={handleModalBack}>
      <View style={styles.sheetOverlayRoot}>
        <Pressable
          testID="gymstar-sheet-backdrop"
          accessibilityRole="button"
          accessibilityLabel="Đóng cửa sổ"
          onPress={overlayOpen || saving ? () => {} : onClose}
          style={StyleSheet.absoluteFill}
        />

        <SafeAreaView style={[styles.sheetSafeWrap,actions && styles.dock]} pointerEvents={overlayOpen ? 'none' : 'box-none'}>
          <View
            accessibilityViewIsModal={!overlayOpen}
            accessibilityElementsHidden={overlayOpen}
            importantForAccessibility={overlayOpen ? 'no-hide-descendants' : 'yes'}
            aria-modal={!overlayOpen}
            role="dialog"
            accessibilityLabel={dayTitle}
            style={actions?ui.sheet:styles.daySheetCard}
          >
            {actions && <View style={ui.handle}/>}
            <View style={actions?ui.head:styles.sheetHeader}>
              <Text accessibilityRole="header" style={actions?ui.headTitle:styles.sheetTitle}>
                {dayTitle}
              </Text>
              {actions ? <Text style={{color:c.violet,fontWeight:'600'}}>{actions.dirty?'Chưa lưu':actions.summary}</Text> :
                dayHasPlan && <Choice id="day-options" label="•••" press={()=>setMenuOpen(!menuOpen)}/>}
              <Pressable
                testID="gymstar-sheet-close"
                accessibilityRole="button"
                accessibilityLabel={`Đóng ${dayTitle}`}
                onPress={saving ? () => {} : onClose}
                style={actions?ui.icon:styles.sheetCloseBtn}
              >
                <AppIcon name="close" color={colors.neutral[700]} size={22} />
              </Pressable>
            </View>

            <ScrollView
              scrollEnabled={!overlayOpen}
              style={actions && {flexShrink:1}}
              contentContainerStyle={actions?{paddingHorizontal:16,paddingVertical:6}:styles.sheetBody}
              keyboardShouldPersistTaps="handled"
            >
              <View style={actions?undefined:styles.form} testID="planner-day-editor" pointerEvents={actions?.frozen?'none':'auto'}>
                <Text style={ui.secondary}>{actions?'Lịch của tôi':templateName || 'Giáo án'}</Text>
                {actions?.pending}
                {!!notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
                {menuOpen && !!targets?.keys.length && draft.workoutSessions?.map(session=>
                  <Choice id={'copy-session-'+session.start} key={session.id} label={'Nhân bản buổi '+session.start} press={()=>setCopy(session)}/>)}
                {menuOpen && <Choice id="template-clear-day" label="Xóa ngày" danger press={()=>setConfirmClearDay(true)}/>}
                <View style={[ui.row,{paddingVertical:10}]}>
                  {(['workout','meal'] as const).map(kind=>{
                    const workout=kind==='workout',label=workout?'+ Buổi tập':'+ Bữa ăn',color=workout?c.violet:c.success;
                    return <Pressable key={kind} accessibilityRole="button" accessibilityLabel={label} testID={'add-'+kind}
                      disabled={actions?.frozen} onPress={()=>open({kind})}
                      style={[ui.row,{flex:1,minHeight:50,padding:6,borderRadius:14,justifyContent:'center',backgroundColor:workout?c.soft:'#E5F7F0'}]}>
                      <AppIcon name={workout?'workout':'nutrition'} color={color} size={18}/>
                      <Text style={{color,fontWeight:'700',flexShrink:1}}>{label}</Text>
                    </Pressable>;
                  })}
                </View>
                {untimed.length>0 && <Choice label={'Đặt giờ cho '+untimed.length+' bài'} press={()=>open({kind:'workout',legacy:untimed})}/>}
                {undo && <View style={ui.row}><Text style={ui.secondary}>Đã xóa hoạt động</Text>
                  <Choice label="Hoàn tác" id="undo-activity" press={()=>apply(undo)}/></View>}
                {!actions && legacyTimeWarning ? (
                  <Text testID="template-legacy-time-warning" accessibilityRole="alert" style={styles.errorText}>
                    {legacyTimeWarning}
                  </Text>
                ) : null}

                {schedule && (timeline.length || schedule.occurrences.length) ? (
                  <HomeScheduleTimeline {...schedule} plannedDay={draft}
                    editor={{entries:timeline,edit:editEntry,errors:errors.items}} />
                ) : timeline.length === 0 ? (
                  <Text testID="template-timeline-empty" style={styles.emptyNote}>Chưa có lịch ăn và tập</Text>
                ) : (
                  <View testID="template-timeline" style={styles.timeline}>
                    {timeline.map(entry=>{
                      const rich=entry.kind==='meal'?displayPlannerMeal(draft,entry.itemId):undefined;
                      return <PlannerActivityRow key={entry.itemId} entry={entry} error={errors.items[entry.itemId]} edit={()=>editEntry(entry)}>
                        {rich?.items.length?<MealPlanMealContent meal={rich} showTitle={false} findings={draft.nutritionDay?.findings}/>:undefined}
                      </PlannerActivityRow>;
                    })}
                  </View>
                )}

              </View>
            </ScrollView>
            {actions?.saved && <View style={[ui.row,{paddingHorizontal:16}]}>
              {actions.move && <Pressable accessibilityRole="button" disabled={actions.frozen} onPress={actions.move} style={[ui.icon,ui.row]}>
                <AppIcon name="calendar" color={c.violet} size={16}/>
                <Text style={[ui.status,{color:c.violet}]}>Đổi ngày</Text>
              </Pressable>}
              <View style={ui.grow}/>
              <Pressable testID="template-clear-day" accessibilityRole="button" disabled={actions.frozen}
                accessibilityLabel={'Xóa toàn bộ kế hoạch ngày '+dayNumber} style={[ui.icon,ui.row]} onPress={()=>setConfirmClearDay(true)}>
                <AppIcon name="trash" color={c.danger} size={16}/>
                <Text style={[ui.status,{color:c.danger}]}>Xóa lịch ngày</Text>
              </Pressable>
            </View>}
            {!actions && <View style={{padding:12}}><PlannerButton label="Xong ngày" onPress={onClose}/></View>}
            {onSave && (actions?.dirty || saveError || saving) && <View style={{paddingHorizontal:16,paddingVertical:9,borderTopWidth:1,borderColor:c.line}}>
              {saveError ? <Text accessibilityRole="alert" style={styles.errorText}>{saveError}</Text> : null}
              <PlannerButton label={saveError && actions?.canSave?'Thử lại':'Lưu ngày '+shortDay(date)} busy={saving} disabled={actions && !actions.canSave} onPress={onSave}/>
            </View>}
          </View>
        </SafeAreaView>
        {itemForm && subView === null ? (
          <View style={styles.overlayLayer}>
            <Pressable
              testID="template-item-modal-backdrop"
              accessibilityRole="button"
              accessibilityLabel="Đóng biểu mẫu"
              onPress={closeItemForm}
              style={StyleSheet.absoluteFill}
            />
            <KeyboardAvoidingView
              style={styles.keyboard}
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            >
              <SafeAreaView style={[styles.sheetSafeWrap,actions && styles.dock]} pointerEvents="box-none">
                <View
                  testID="template-item-modal"
                  accessibilityViewIsModal
                  aria-modal
                  role="dialog"
                  accessibilityLabel={modalTitle}
                  style={actions?ui.sheet:styles.floatingCard}
                >
                  {actions && <View style={ui.handle}/>}
                  <View style={actions?ui.head:styles.sheetHeader}>
                    <Text accessibilityRole="header" style={actions?ui.headTitle:styles.sheetTitle}>{modalTitle}</Text>
                    <Pressable
                      testID="template-item-modal-close"
                      accessibilityRole="button"
                      accessibilityLabel={`Đóng ${modalTitle}`}
                      onPress={closeItemForm}
                      style={actions?ui.icon:styles.sheetCloseBtn}
                    >
                      <AppIcon name="close" color={colors.neutral[700]} size={22} />
                    </Pressable>
                  </View>

                  {actions && <Text numberOfLines={1} style={[ui.secondary,{paddingHorizontal:16,flexShrink:0}]}>{shortDay(date)} · {actions.person.name}</Text>}
                  <ScrollView ref={formScroll} onContentSizeChange={() => {
                    if (revealFood.current) {
                      revealFood.current = false;
                      formScroll.current?.scrollToEnd({animated:false});
                    }
                  }} style={actions && {flexShrink:1}} contentContainerStyle={[styles.floatingBody,actions && {gap:10,paddingVertical:10}]} keyboardShouldPersistTaps="handled">
                    {itemForm.kind === 'exercise' ? (
                      <>
                        {itemForm.draft.source === 'CATALOG' && itemForm.draft.id ? (
                          <View style={{flexDirection:'row',alignItems:'center',gap:10,padding:8,borderRadius:14,backgroundColor:colors.neutral[100]}}>
                            <ExerciseImage compact exerciseId={itemForm.draft.id} name={itemForm.draft.name} />
                            <View style={{flex:1,gap:6}}>
                              <Text style={{fontSize:16,fontWeight:'600'}}>{itemForm.draft.name}</Text>
                              <Pressable accessibilityRole="button" style={{minHeight:44,justifyContent:"center"}} accessibilityLabel="Nhập bài tập thủ công" onPress={() => updateExerciseFormName('')}><Text>Nhập thủ công</Text></Pressable>
                            </View>
                            <AppButton testID="form-exercise-pick-catalog" label="Đổi" variant="secondary" onPress={() => setSubView('catalog')} />
                          </View>
                        ) : <View style={styles.nameWithLibraryRow}>
                          <PlannerField
                            label="Tên bài tập"
                            accessibilityLabel="Tên bài tập trong form"
                            value={itemForm.draft.name}
                            onChange={updateExerciseFormName}
                            placeholder="Ví dụ: Nhảy dây khởi động"
                          />
                          <AppButton
                            testID="form-exercise-pick-catalog"
                            label="Thư viện"
                            icon="knowledge"
                            variant="secondary"
                            onPress={() => setSubView('catalog')}
                            style={styles.libraryPickBtn}
                          />
                        </View>}

                        {inlineError('name')}
                        <PlannerTimeTrigger
                          testID="form-time-trigger"
                          clearTestID="form-time-clear"
                          label="Giờ tập"
                          value={itemForm.draft.time}
                          onPress={() => setSubView('time')}
                          onClear={() => updateExerciseForm({ time: '' })}
                        />
                        {inlineError('time')}

                        <View style={styles.row}>
                          <PlannerField
                            label="Hiệp"
                            accessibilityLabel="Hiệp bài tập"
                            value={itemForm.draft.sets}
                            placeholder=""
                            numeric
                            onChange={sets => updateExerciseForm({ sets })}
                          />
                          <PlannerField
                            label="Tạ (kg)"
                            accessibilityLabel="Tạ bài tập"
                            value={itemForm.draft.load}
                            placeholder=""
                            numeric
                            onChange={load => updateExerciseForm({ load })}
                          />
                        </View>

                        {inlineError('sets')}
                        <View style={styles.countAndUnitRow}>
                          <PlannerField
                            label={itemForm.draft.kind === 'reps' ? 'Số lần' : 'Thời gian (giây)'}
                            accessibilityLabel={itemForm.draft.kind === 'reps' ? 'Số lần bài tập' : 'Thời gian giây bài tập'}
                            value={itemForm.draft.count}
                            placeholder=""
                            numeric
                            onChange={count => updateExerciseForm({ count })}
                          />
                          <View testID="exercise-kind-segmented" style={styles.segmentWrap}>
                            <Pressable
                              testID="exercise-kind-reps"
                              accessibilityRole="button"
                              accessibilityLabel="Đơn vị lần"
                              accessibilityState={{ selected: itemForm.draft.kind === 'reps' }}
                              onPress={() => updateExerciseForm({ kind: 'reps' })}
                              style={[styles.segmentBtn, itemForm.draft.kind === 'reps' && styles.segmentBtnActive]}
                            >
                              <Text style={[styles.segmentText, itemForm.draft.kind === 'reps' && styles.segmentTextActive]}>
                                lần
                              </Text>
                            </Pressable>
                            <Pressable
                              testID="exercise-kind-seconds"
                              accessibilityRole="button"
                              accessibilityLabel="Đơn vị giây"
                              accessibilityState={{ selected: itemForm.draft.kind === 'seconds' }}
                              onPress={() => updateExerciseForm({ kind: 'seconds' })}
                              style={[styles.segmentBtn, itemForm.draft.kind === 'seconds' && styles.segmentBtnActive]}
                            >
                              <Text style={[styles.segmentText, itemForm.draft.kind === 'seconds' && styles.segmentTextActive]}>
                                giây
                              </Text>
                            </Pressable>
                          </View>
                        </View>

                        {inlineError('count')}
                        <PlannerField
                          label="Thời gian nghỉ (giây)"
                          accessibilityLabel="Thời gian nghỉ giây"
                          value={itemForm.draft.restSeconds}
                          placeholder="Ví dụ: 90"
                          numeric
                          onChange={restSeconds => updateExerciseForm({ restSeconds })}
                        />
                        {inlineError('rest')}
                      </>
                    ) : (
                      <>
                        <View style={styles.suggestions}>
                          {MEAL_SUGGESTIONS.map((suggestion, suggestionIdx) => {
                            const active = itemForm.draft.name === suggestion;
                            return (
                              <Pressable
                                key={suggestion}
                                testID={`form-meal-suggestion-${suggestionIdx}`}
                                accessibilityRole="button"
                                accessibilityState={{ selected: active }}
                                onPress={() => updateMealForm({ name: suggestion })}
                                style={[styles.suggestionChip, active && styles.suggestionActive]}
                              >
                                <Text style={[styles.suggestionText, active && styles.suggestionTextActive]}>{suggestion}</Text>
                              </Pressable>
                            );
                          })}
                        </View>

                        <PlannerField
                          label="Tên bữa ăn"
                          accessibilityLabel="Tên bữa ăn trong form"
                          value={itemForm.draft.name}
                          onChange={name => updateMealForm({ name })}
                          placeholder="Ví dụ: Bữa sáng"
                        />

                        {inlineError('name')}
                        <PlannerTimeTrigger
                          testID="form-time-trigger"
                          clearTestID="form-time-clear"
                          label="Giờ ăn"
                          value={itemForm.draft.time}
                          onPress={() => setSubView('time')}
                          onClear={() => updateMealForm({ time: '' })}
                        />
                        {inlineError('time')}

                        {foods.map((field, index) => {
                          const change = (patch: Partial<FoodEdit>) => { setFormError(null); setFoods(rows => rows.map(row =>
                            row.itemId === field.itemId ? { ...row, ...patch } : row)); };
                          return <View key={field.itemId} onLayout={event => { foodOffsets.current[field.itemId] = event.nativeEvent.layout.y; }} style={{borderWidth:1,borderColor:palette.border,borderRadius:radius.md,padding:12,gap:8}}>
                            <View style={styles.row}>
                              <View style={{ flex: 1 }}>
                                <PlannerField label="Tên món" accessibilityLabel={index ? `Tên món ${index + 1}` : 'Món ăn dự kiến trong form'}
                                  value={field.name} onChange={name => change({ name })} />
                              </View>
                              <Pressable accessibilityRole="button" accessibilityLabel={`Xóa món ${index + 1}`}
                                style={{ minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}
                                onPress={() => setFoods(rows => rows.filter(row => row.itemId !== field.itemId))}>
                                <Text style={styles.title}>×</Text>
                              </Pressable>
                            </View>
                            <View style={styles.row}>
                              <PlannerField label="Số lượng" numeric value={field.quantity} onChange={quantity => change({ quantity })} />
                              <PlannerField label="Đơn vị" value={field.unit} onChange={unit => change({ unit })} />
                            </View>
                          </View>;
                        })}
                        {inlineError('food')}
                        <AppButton label="+ Thêm món ăn" variant="secondary" onPress={() => {
                          const row = newFood();
                          revealFood.current = true;
                          setFoods(rows => [...rows, row]);
                        }} />
                      </>
                    )}
                    {itemForm.itemId && <Choice label={itemForm.kind==='meal'?'Xóa bữa ăn':'Xóa bài'} danger press={()=>{
                      if(itemForm.kind==='meal')removeMealById(itemForm.itemId!);else removeExerciseById(itemForm.itemId!);
                      closeItemForm();
                    }}/>}
                  </ScrollView>
                  <View style={{paddingHorizontal:16,paddingVertical:8}}>
                    {formError && !errorAt ? (
                      <Text testID="item-form-error" accessibilityRole="alert" style={styles.errorText}>
                        {formError}
                      </Text>
                    ) : null}

                    {actions?<PlannerButton testID="confirm-item-form"
                      label={itemForm.kind==='meal'?'Lưu bữa ăn':itemForm.mode==='add'?'Thêm':'Lưu thay đổi'} onPress={submitItemForm}/>:
                    <AppButton
                      testID="confirm-item-form"
                      label={itemForm.kind === 'meal' ? 'Lưu bữa ăn' : itemForm.mode === 'add' ? 'Thêm' : 'Lưu thay đổi'}
                      onPress={submitItemForm}
                    />}
                  </View>
                </View>
              </SafeAreaView>
            </KeyboardAvoidingView>
          </View>
        ) : null}

        {itemForm && subView === 'time' ? (
          <View style={styles.overlayLayer}>
            <Pressable
              testID="template-time-backdrop"
              accessibilityRole="button"
              accessibilityLabel="Đóng chọn giờ"
              onPress={() => setSubView(null)}
              style={StyleSheet.absoluteFill}
            />
            <SafeAreaView style={[styles.sheetSafeWrap,actions && styles.dock]} pointerEvents="box-none">
              <View
                testID="template-time-overlay"
                accessibilityViewIsModal
                aria-modal
                role="dialog"
                accessibilityLabel={itemForm.kind === 'exercise' ? 'Chọn giờ tập' : 'Chọn giờ ăn'}
                style={[styles.floatingCard, {maxHeight:'100%'}]}
              >
                <View style={[styles.sheetHeader, {paddingVertical: 4}]}>
                  <Text accessibilityRole="header" style={actions?ui.headTitle:styles.sheetTitle}>
                    {itemForm.kind === 'exercise' ? 'Chọn giờ tập' : 'Chọn giờ ăn'}
                  </Text>
                  <Pressable
                    testID="template-time-close"
                    accessibilityRole="button"
                    accessibilityLabel={itemForm.kind === 'exercise' ? 'Đóng Chọn giờ tập' : 'Đóng Chọn giờ ăn'}
                    onPress={() => setSubView(null)}
                    style={actions?ui.icon:styles.sheetCloseBtn}
                  >
                    <AppIcon name="close" color={colors.neutral[700]} size={22} />
                  </Pressable>
                </View>

                <PlannerTimeSelector explicit
                  initialValue={itemForm.draft.time}
                  getConflict={candidate => findDuplicateTimeConflict(draft, candidate, itemForm.itemId)}
                  onCommit={nextTime => {
                    if (itemForm.kind === 'exercise') {
                      updateExerciseForm({ time: nextTime });
                    } else {
                      updateMealForm({ time: nextTime });
                    }
                  }}
                  onDone={() => setSubView(null)}
                />
              </View>
            </SafeAreaView>
          </View>
        ) : null}

        {itemForm?.kind === 'exercise' && subView === 'catalog' ? (
          <View
            testID="template-catalog-overlay"
            accessibilityViewIsModal
            aria-modal
            style={styles.fullOverlay}
          >
            <ExercisePicker
              instantSelect
              selectedExercise={null}
              onSelectionChange={() => {}}
              onCancel={() => setSubView(null)}
              onConfirm={exercise => {
                updateExerciseForm({
                  id: exercise.id,
                  catalogName: exercise.name,
                  name: exercise.name,
                  source: 'CATALOG',
                });
                setSubView(null);
              }}
            />
          </View>
        ) : null}

        {confirmClearDay ? (
          <TemplateDayDeleteConfirmation
            day={dayNumber}
            dayLabel={(deleteDayLabel || 'ngày '+dayNumber)+' ('+total+' buổi tập, '+draft.meals.length+' bữa ăn)'}
            onCancel={() => setConfirmClearDay(false)}
            onConfirm={() => {
              if (clearRequest?.commit) { setConfirmClearDay(false); clearRequest.commit(); return; }
              onChange(emptyTemplatePlannerDay());
              setConfirmClearDay(false);
              setMenuOpen(false);
              onClose();
            }}
          />
        ) : null}
        {proposalBanner}
      </View>
    </Modal>
  );
}

type DaySchedule = Omit<React.ComponentProps<typeof HomeScheduleTimeline>, 'editor' | 'plannedDay'>;

export function PlannerDayEditor({ date, dayTitleLabel, deleteDayLabel, draft, onChange, onClose, onLibrary, onManage, onSave, onDelete, saving = false, saveError, template = false, timeline = false, schedule, actions, templateName,suggestions,targets }: {
  actions?:DayActions; templateName?:string;suggestions?:PlannerFood[];targets?:CopyTargets;
  date: string; dayTitleLabel?: string; deleteDayLabel?: string; draft: PlannerDayDraft; onChange: (draft: PlannerDayDraft) => void; onClose: () => void; onLibrary: () => void; onManage: () => void;
  schedule?: DaySchedule;
  onSave?: () => void; saving?: boolean; saveError?: string | null; template?: boolean;
  timeline?: boolean; onDelete?: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<ExerciseSummary | null>(null);
  const [checking, setChecking] = useState(false);
  const [discard, setDiscard] = useState(false);

  if (template || timeline) {
    return (
      <TemplateDayEditor
        date={date}
        dayTitleLabel={dayTitleLabel}
        deleteDayLabel={deleteDayLabel}
        draft={draft}
        onChange={onChange}
        onClose={onClose}
        saving={saving}
        saveError={saveError}
        schedule={schedule} actions={actions} templateName={templateName} suggestions={suggestions} targets={targets}
        onSave={timeline ? onSave : undefined}
        onDelete={onDelete}
      />
    );
  }

  const updateExercise = (index: number, patch: Partial<PlannerDayDraft['exercises'][number]>) => onChange({ ...draft, exercises: draft.exercises.map((row, i) => i === index ? { ...row, ...patch } : row) });
  if (picking) return <GymStarSheet title="Chọn bài tập" onClose={() => setPicking(false)}><ExercisePicker selectedExercise={selected} onSelectionChange={setSelected} onCancel={() => setPicking(false)} onConfirm={exercise => { onChange({ ...draft, exercises: [...draft.exercises, { id: exercise.id, name: exercise.name, sets: '', kind: 'reps', count: '', load: '', time: '', source: 'CATALOG' }] }); setSelected(null); setPicking(false); }} /></GymStarSheet>;
  return <GymStarSheet title={`Kế hoạch ${date.split('-').reverse().join('/')}`} onClose={saving ? () => {} : onClose}>
    <View style={styles.form} testID="planner-day-editor">
      {!onSave ? <Text style={styles.note}>Bản soạn tạm · Chưa lưu vào lịch</Text> : null}
      <PlannerField label="Tên kế hoạch" value={draft.title} onChange={title => onChange({ ...draft, title })} />
      <View style={styles.heading}><Text style={styles.title}>Tập luyện</Text><AppButton label="+ Thêm bài" variant="secondary" onPress={() => setPicking(true)} /></View>
      <PlannerField label="Giờ tập (HH:mm)" value={draft.workoutTime} onChange={workoutTime => onChange({ ...draft, workoutTime })} />
      {!draft.exercises.length ? <Text style={styles.note}>Chưa có bài tập. Chọn từ danh mục để bắt đầu.</Text> : null}
      {draft.exercises.map((row, index) => <View key={`${row.id}-${index}`} style={styles.card}>
        <View style={styles.heading}><Text style={[styles.title, { flex: 1 }]}>{row.name}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Bỏ ${row.name} khỏi bản soạn`} style={styles.close} onPress={() => onChange({ ...draft, exercises: draft.exercises.filter((_, i) => i !== index) })}><Text style={styles.remove}>×</Text></Pressable></View>
        <View style={styles.row}><AppButton label="Số lần" variant={row.kind === 'reps' ? 'primary' : 'secondary'} onPress={() => updateExercise(index, { kind: 'reps', count: '' })} /><AppButton label="Số giây" variant={row.kind === 'seconds' ? 'primary' : 'secondary'} onPress={() => updateExercise(index, { kind: 'seconds', count: '' })} /></View>
        <View style={styles.row}><PlannerField label={`Hiệp · bài ${index + 1}`} value={row.sets} numeric onChange={sets => updateExercise(index, { sets })} /><PlannerField label={`${row.kind === 'reps' ? 'Lần' : 'Giây'} · bài ${index + 1}`} value={row.count} numeric onChange={count => updateExercise(index, { count })} /><PlannerField label={`Tạ (kg) · bài ${index + 1}`} value={row.load} numeric onChange={load => updateExercise(index, { load })} /></View>
      </View>)}
      <Text style={styles.title}>Bữa ăn</Text>
      {draft.meals.map((meal, index) => { const update = (patch: Partial<typeof meal>) => onChange({ ...draft, meals: draft.meals.map((row, i) => i === index ? { ...row, ...patch } : row) }); return <View key={meal.name} style={styles.card}><Text style={styles.title}>{meal.name}</Text><PlannerField label={`${meal.name} · món ăn dự kiến`} value={meal.food} multiline onChange={food => update({ food })} /><View style={styles.row}><PlannerField label={`${meal.name} · giờ (HH:mm)`} value={meal.time} onChange={time => update({ time })} /><PlannerField label={`${meal.name} · kcal`} value={meal.kcal} numeric onChange={kcal => update({ kcal })} /></View></View>; })}
      {!onSave ? <Text style={styles.note}>Bản soạn chưa lưu, chỉ giữ trong phiên này.</Text> : null}
      {checking ? <Text accessibilityRole="alert" style={styles.note}>{validatePlannerDay({ ...draft, title: draft.title || 'Kế hoạch ngày' }) ?? 'Thông tin hợp lệ.'}</Text> : null}
      {saveError ? <Text accessibilityRole="alert" style={styles.note}>{saveError}</Text> : null}
      <View style={styles.row}><AppButton label="Đóng" variant="secondary" disabled={saving} onPress={onClose} /><AppButton label="Lưu kế hoạch" loading={saving} disabled={!onSave} onPress={onSave ?? (() => undefined)} /></View>
      <AppButton label="Kiểm tra nội dung" variant="secondary" onPress={() => setChecking(true)} />
      <AppButton label="Lưu vào kho giáo án" variant="secondary" disabled={saving} onPress={onLibrary} />
      <AppButton label="Quản lý lịch tập đã lưu" variant="secondary" onPress={onManage} />
      <AppButton label="Bỏ bản soạn ngày này" variant="secondary" onPress={() => setDiscard(true)} />
      {discard ? <View accessibilityRole="alert" style={styles.card}><Text style={styles.note}>Bỏ bản soạn? Lịch đã lưu được giữ nguyên.</Text><View style={styles.row}><AppButton label="Giữ lại" variant="secondary" onPress={() => setDiscard(false)} /><AppButton label="Bỏ bản soạn" onPress={() => { onChange({ title: '', workoutTime: '', exercises: [], meals: draft.meals.map(row => ({ ...row, food: '', time: '', kcal: '' })) }); setDiscard(false); }} /></View></View> : null}
    </View>
  </GymStarSheet>;
}

export const plannerStyles = StyleSheet.create({
  form: { gap: spacing.md, padding: spacing.sm },
  field: { flex: 1, minWidth: 0, gap: spacing.xs },
  label: { ...typography.caption, color: palette.textSecondary },
  input: { ...typography.body, minHeight: layout.minimumTouchTarget, minWidth: 0, padding: 10, borderRadius: radius.md, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.canvas, color: palette.textPrimary },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { ...typography.h3, color: palette.textPrimary },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  flexBtn: { flex: 1 },
  card: { padding: spacing.md, gap: spacing.sm, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.brandSoft },
  choiceCard: { padding: spacing.md, gap: spacing.sm, borderRadius: radius.lg, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface },
  choiceTitle: { ...typography.label, color: palette.textPrimary },
  nameWithLibraryRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  libraryPickBtn: { flexShrink: 0 },
  countAndUnitRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  segmentWrap: {
    flexDirection: 'row',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    backgroundColor: palette.canvas,
    overflow: 'hidden',
  },
  segmentBtn: {
    minWidth: layout.minimumTouchTarget,
    minHeight: layout.minimumTouchTarget,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: { backgroundColor: palette.primary },
  segmentText: { ...typography.label, color: palette.textPrimary },
  segmentTextActive: { color: palette.textOnPrimary },
  sheetOverlayRoot: { flex: 1, backgroundColor: '#25203880', justifyContent: 'center', alignItems: 'center' },
  dock:{justifyContent:'flex-end',padding:0},
  sheetSafeWrap: { flex: 1, width: '100%', justifyContent: 'center', alignItems: 'center', padding: 12 },
  daySheetCard: { width: '100%', maxWidth: 420, maxHeight: '90%', borderRadius: 26, overflow: 'hidden', backgroundColor: colors.neutral[0] },
  sheetHeader: { padding: 16, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderColor: colors.neutral[200] },
  sheetTitle: { ...typography.h2, color: colors.neutral[900], flex: 1 },
  headerTrashBtn: {
    minWidth: layout.minimumTouchTarget,
    minHeight: layout.minimumTouchTarget,
    paddingHorizontal: spacing.sm,
    borderRadius: 22,
    backgroundColor: palette.dangerSurface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  headerTrashText: {
    ...typography.label,
    color: palette.dangerText,
  },
  sheetCloseBtn: { width: layout.minimumTouchTarget, height: layout.minimumTouchTarget, borderRadius: 22, backgroundColor: colors.neutral[50], alignItems: 'center', justifyContent: 'center' },
  sheetBody: { padding: 12, gap: 16 },
  overlayLayer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#25203880', justifyContent: 'center', alignItems: 'center' },
  keyboard: { flex: 1, width: '100%' },
  floatingCard: { width: '100%', maxWidth: 420, maxHeight: '88%', borderRadius: 24, overflow: 'hidden', backgroundColor: colors.neutral[0] },
  floatingBody: { padding: spacing.md, gap: spacing.md },
  fullOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: palette.canvas },
  cardSplitRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  cardPressArea: { flex: 1, minWidth: 0, gap: spacing.xs },
  cardPressed: { opacity: 0.78 },
  emptyNote: { ...typography.bodySmall, color: palette.textSecondary, textAlign: 'center', paddingVertical: spacing.lg },
  timeline: { paddingTop: spacing.xs },
  timelineRow: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
  timelineRail: { width: 64, alignItems: 'center', paddingTop: spacing.xs },
  timelineTime: { ...typography.caption, fontFamily: fontFamily.semiBold, fontWeight: '600', color: colors.neutral[900], textAlign: 'center', marginBottom: spacing.xs },
  timelineUntimed: { fontFamily: fontFamily.regular, fontWeight: '400', fontSize: 11, color: colors.neutral[500] },
  timelineDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.neutral[300], borderWidth: 2, borderColor: colors.neutral[0] },
  timelineDotTimed: { backgroundColor: colors.brand[600] },
  timelineLine: { flex: 1, width: 2, backgroundColor: colors.dashboard.timelineBorder, marginTop: spacing.xs },
  timelineCard: { flex: 1, minWidth: 0, padding: spacing.md, gap: spacing.xs, borderRadius: 15, borderWidth: 1, marginBottom: spacing.md },
  timelineCardLast: { marginBottom: 0 },
  exerciseCard: { backgroundColor: colors.dashboard.timeline, borderColor: colors.dashboard.timelineBorder },
  mealCard: { backgroundColor: colors.neutral[0], borderColor: colors.dashboard.energyBorder },
  itemCardError: { borderColor: palette.dangerText, backgroundColor: palette.dangerSurface },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  cardTitleWrap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs },
  kindTag: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: colors.brand[100], paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radius.sm },
  kindTagText: { ...typography.caption, color: colors.brand[700] },
  mealTag: { backgroundColor: colors.dashboard.energySoft },
  mealTagText: { color: colors.dashboard.energyText },
  sourceTag: { ...typography.caption, color: palette.textSecondary, backgroundColor: colors.neutral[0], paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs, borderRadius: radius.sm },
  cardTitle: { ...typography.label, fontSize: 15, color: palette.textPrimary },
  iconActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  iconBtn: { width: layout.minimumTouchTarget, height: layout.minimumTouchTarget, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.neutral[0] },
  cardMeta: { ...typography.bodySmall, color: palette.textSecondary },
  expandedBody: { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: palette.border, gap: spacing.sm },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  suggestionChip: { flexBasis: '47%', flexGrow: 1, minHeight: layout.minimumTouchTarget, paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: palette.borderStrong, backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center' },
  suggestionActive: { backgroundColor: palette.brandSoft, borderColor: palette.primary },
  suggestionText: { ...typography.bodySmall, color: palette.textPrimary },
  suggestionTextActive: { color: palette.primary, fontFamily: fontFamily.bold, fontWeight: '700' },
  errorText: { ...typography.bodySmall, color: palette.dangerText },
  note: { ...typography.bodySmall, color: palette.textSecondary },
  close: { minWidth: layout.minimumTouchTarget, minHeight: layout.minimumTouchTarget, alignItems: 'center', justifyContent: 'center' },
  remove: { fontSize: 26, color: palette.textSecondary },
});
const styles = plannerStyles;
