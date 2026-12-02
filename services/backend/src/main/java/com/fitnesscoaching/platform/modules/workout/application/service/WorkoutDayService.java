package com.fitnesscoaching.platform.modules.workout.application.service;
import com.fitnesscoaching.platform.modules.workout.application.port.in.*;
import com.fitnesscoaching.platform.modules.workout.application.port.out.*;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseReferenceQuery;
import org.springframework.stereotype.Service;
import java.util.*; import java.time.*; import java.time.temporal.TemporalAdjusters;
@Service
public class WorkoutDayService implements WorkoutDayPort {
 private final com.fitnesscoaching.platform.modules.schedule.application.port.in.LinkedWorkoutAppointmentQuery appointments; private final WorkoutPlanPersistencePort plans; private final WorkoutDayStore store; private final WorkoutScheduleChangeUseCase changes;
 private final WorkoutScheduleBatchUseCase batches; private final CurrentCoachingContextQuery contexts; private final ExerciseReferenceQuery catalog;
 public WorkoutDayService(WorkoutPlanPersistencePort plans,WorkoutDayStore store,WorkoutScheduleChangeUseCase changes,WorkoutScheduleBatchUseCase batches,CurrentCoachingContextQuery contexts,ExerciseReferenceQuery catalog,com.fitnesscoaching.platform.modules.schedule.application.port.in.LinkedWorkoutAppointmentQuery appointments){this.appointments=appointments;this.plans=plans;this.store=store;this.changes=changes;this.batches=batches;this.contexts=contexts;this.catalog=catalog;}
 public void lock(UUID student,UUID actor){plans.lockStudentAndActor(student,actor);}
 public Window read(UUID student,LocalDate date,String timezone){
  var window=store.read(student,date,timezone);
  return new Window(window.source(),window.workouts().stream().map(w->new Saved(w.id(),w.version(),w.name(),w.time(),w.endTime(),w.planVersionId(),w.exercises().stream().map(e->new Exercise(e.variationId(),catalog.resolveHistorical(e.variationId()).map(r->r.exerciseName()+" · "+r.variationName()).orElse("Bài tập không còn khả dụng"),e.sets(),e.kind(),e.count(),e.load())).toList(),w.editable())).toList());
 }
 public void replaceApproved(UUID student,UUID trainer,UUID proposal,LocalDate date,String timezone,UUID revision,String key,List<UUID> keep,List<Draft> drafts){replaceInternal(student,student,trainer,proposal,date,timezone,revision,key,keep,drafts);}
 public void replace(UUID student,UUID actor,LocalDate date,String timezone,UUID revision,String key,List<UUID> keep,List<Draft> drafts){replaceInternal(student,actor,null,null,date,timezone,revision,key,keep,drafts);}
 private void replaceInternal(UUID student,UUID actor,UUID trainer,UUID proposal,LocalDate date,String timezone,UUID revision,String key,List<UUID> keep,List<Draft> drafts){
  var context=contexts.findEffectiveContext(student,true).orElseThrow(()->fail("COACHING_PERIOD_REQUIRED",409));
  if(!student.equals(actor)||!(trainer==null?context.mode()==CurrentCoachingContextQuery.Mode.SELF_DIRECTED:context.mode()==CurrentCoachingContextQuery.Mode.HUMAN_COACH&&trainer.equals(context.trainerId())&&proposal!=null))throw fail("PLANNER_AUTHORITY_REQUIRED",403);
  var old=read(student,date,timezone).workouts(); var ids=old.stream().map(Saved::id).toList();
  if(new HashSet<>(keep).size()!=keep.size()||!ids.containsAll(keep))throw fail("PLANNER_SOURCE_CONFLICT",409);
  for(var row:old)if(!keep.contains(row.id())){
   if(!appointments.lockLinkedForChange(row.id()).isEmpty())throw fail("PLANNER_LINKED_APPOINTMENT_READ_ONLY",409);
   if(!row.editable())throw fail("PLANNER_WORKOUT_READ_ONLY",409);
   changes.cancel(new WorkoutScheduleChangeUseCase.Cancel(row.id(),actor,row.version(),"Thay kế hoạch ngày",key+":cancel:"+row.id()));
  }
  if(drafts.isEmpty())return;
  var variations=drafts.stream().flatMap(d->d.exercises().stream()).map(Exercise::variationId).distinct().toList();
  var available=catalog.lockAuthoringReferences(variations).stream().map(ExerciseReferenceQuery.AuthoringReference::variationId).toList();
  if(!available.containsAll(variations))throw fail("PLANNER_EXERCISE_UNAVAILABLE",409);
  var published=store.append(student,trainer==null?actor:trainer,context.periodId(),drafts);
  var zone=ZoneId.of(timezone); var items=new ArrayList<WorkoutScheduleBatchUseCase.Item>();
  for(int i=0;i<drafts.size();i++){
   var d=drafts.get(i); var start=LocalDateTime.of(date,LocalTime.parse(d.time()));var end=LocalDateTime.of(date,LocalTime.parse(d.endTime()));
   var offsets=zone.getRules().getValidOffsets(start);var ends=zone.getRules().getValidOffsets(end);
   if(offsets.size()!=1||ends.size()!=1)throw fail("PLANNER_AMBIGUOUS_LOCAL_TIME",400);
   items.add(new WorkoutScheduleBatchUseCase.Item(UUID.randomUUID(),published.sessionIds().get(i),1,1,published.firstSequence()+i+1,start,end,offsets.getFirst().toString().equals("Z")?"+00:00":offsets.getFirst().toString(),ends.getFirst().toString().equals("Z")?"+00:00":ends.getFirst().toString()));
  }
  var result=batches.confirmDirect(new WorkoutScheduleBatchUseCase.ConfirmBatch(actor,published.planId(),published.versionId(),published.aggregateVersion(),date.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)),timezone,items,key+":batch"));
  if(proposal!=null)store.markApproved(result.batchId(),proposal);
  for(var item:result.items())store.markRevision(item.occurrenceId(),revision);
 }
 public void move(UUID student,UUID actor,LocalDate from,LocalDate to,String timezone,UUID revision,String key){
  var context=contexts.findEffectiveContext(student,true).orElseThrow(()->fail("COACHING_PERIOD_REQUIRED",409));
  if(!student.equals(actor)||context.mode()!=CurrentCoachingContextQuery.Mode.SELF_DIRECTED)throw fail("PLANNER_AUTHORITY_REQUIRED",403);
  ZoneId zone=ZoneId.of(timezone);
  for(var row:read(student,from,timezone).workouts()){
   if(!appointments.lockLinkedForChange(row.id()).isEmpty()||row.time()==null||row.endTime()==null)throw fail("PLANNER_MOVE_SOURCE_UNSUPPORTED",409);
   var start=LocalDateTime.of(to,LocalTime.parse(row.time()));var end=LocalDateTime.of(to,LocalTime.parse(row.endTime()));
   var offsets=zone.getRules().getValidOffsets(start);var ends=zone.getRules().getValidOffsets(end);
   if(offsets.size()!=1||ends.size()!=1)throw fail("PLANNER_AMBIGUOUS_LOCAL_TIME",400);
   var result=changes.reschedule(new WorkoutScheduleChangeUseCase.Reschedule(row.id(),actor,row.version(),new WorkoutScheduleChangeUseCase.Destination(start,end,timezone,offsets.getFirst().equals(ZoneOffset.UTC)?"+00:00":offsets.getFirst().toString(),ends.getFirst().equals(ZoneOffset.UTC)?"+00:00":ends.getFirst().toString()),"Dời kế hoạch ngày",key+":move:"+row.id()));
   store.markRevision(result.replacementOccurrenceId(),revision);
  }
 }
 public void saveLibrary(UUID library,UUID actor,String name,List<LibraryWorkout> rows){
  var ids=rows.stream().flatMap(r->r.workout().exercises().stream()).map(Exercise::variationId).distinct().toList();
  if(!catalog.lockAuthoringReferences(ids).stream().map(ExerciseReferenceQuery.AuthoringReference::variationId).toList().containsAll(ids))throw fail("PLANNER_EXERCISE_UNAVAILABLE",409);
  store.saveLibrary(library,actor,name,rows);
 }
 public List<LibraryWorkout> readLibrary(UUID library){return store.readLibrary(library).stream().map(r->new LibraryWorkout(r.dayOffset(),new Draft(r.workout().name(),r.workout().time(),r.workout().endTime(),r.workout().exercises().stream().map(e->new Exercise(e.variationId(),catalog.resolveHistorical(e.variationId()).map(v->v.exerciseName()+" · "+v.variationName()).orElse("Bài tập không khả dụng"),e.sets(),e.kind(),e.count(),e.load())).toList()))).toList();}
 private static WorkoutScheduleFailure fail(String c,int s){return new WorkoutScheduleFailure(c,s);}
}
