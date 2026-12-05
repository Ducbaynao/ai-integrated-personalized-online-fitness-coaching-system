package com.fitnesscoaching.platform.modules.schedule.application.service;
import com.fitnesscoaching.platform.modules.schedule.application.model.PlannerDay;
import com.fitnesscoaching.platform.modules.schedule.application.port.out.PlannerStore;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutDayPort;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.PlannedMealPort;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.*;
import com.fitnesscoaching.platform.modules.coaching.domain.*;
import com.fitnesscoaching.platform.modules.student.application.port.in.StudentCapabilityQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import com.fitnesscoaching.platform.modules.audit.*;
import org.springframework.stereotype.Service;import org.springframework.transaction.annotation.*;
import tools.jackson.databind.ObjectMapper;
import java.util.*;import java.time.*;import java.security.*;import java.nio.charset.StandardCharsets;
@Service
public class PlannerService {
 private final WorkoutDayPort workouts;private final PlannedMealPort meals;private final PlannerStore store;
 private final CurrentCoachingContextQuery contexts;private final CoachingAuthorityQuery authority;private final StudentCapabilityQuery students;private final AccountErasureFence accounts;private final ObjectMapper json;private final AuditService audit;
 public PlannerService(WorkoutDayPort workouts,PlannedMealPort meals,PlannerStore store,CurrentCoachingContextQuery contexts,CoachingAuthorityQuery authority,StudentCapabilityQuery students,AccountErasureFence accounts,ObjectMapper json,AuditService audit){this.workouts=workouts;this.meals=meals;this.store=store;this.contexts=contexts;this.authority=authority;this.students=students;this.accounts=accounts;this.json=json;this.audit=audit;}
 @Transactional(isolation=Isolation.REPEATABLE_READ)
 public PlannerDay read(UUID actor,UUID student,LocalDate date,String timezone){
  validateDate(date,timezone);authorizeRead(actor,student);
  var context=contexts.findEffectiveContext(student,false); var w=workouts.read(student,date,timezone);var m=meals.read(student,date,timezone);var meta=store.metadata(student,date,timezone);
  String mode=context.map(c->c.mode().name()).orElse("NO_PERIOD");
  String token=hash(encode(Arrays.asList(student,date,timezone,context.orElse(null),meta,w,m)));
  boolean past = date.isBefore(LocalDate.now(ZoneId.of(timezone)));
  boolean edit=actor.equals(student)&&mode.equals("SELF_DIRECTED")&&!past;
  boolean propose=!actor.equals(student)&&context.map(c->c.mode()==CurrentCoachingContextQuery.Mode.HUMAN_COACH&&actor.equals(c.trainerId())).orElse(false)&&!past;
  if(propose)for(var scope:List.of(DataScope.WORKOUT_PLAN,DataScope.NUTRITION_GOAL))propose=propose&&authority.evaluateCurrent(new CoachingSharing.AuthorityRequest(actor,student,scope,DataAccessLevel.MANAGE)).allowed();
  String lockReason = null;
  if (!edit && !propose) {
   if (past) lockReason = "PAST_DATE";
   else if (actor.equals(student) && mode.equals("HUMAN_COACH")) lockReason = "COACH_MANAGED";
   else lockReason = "NO_EDIT_AUTHORITY";
  }
  return new PlannerDay(date,timezone,meta.title(),token,edit,propose,mode,lockReason,w.workouts(),m);
 }
 @Transactional(isolation=Isolation.READ_COMMITTED)
 public PlannerDay save(UUID actor,UUID student,LocalDate date,String timezone,PlannerDay.Save command){
  validateDate(date,timezone);authorizeRead(actor,student);key(command==null?null:command.commandKey());
  workouts.lock(student,actor);if(!accounts.lockActiveWithoutErasure(actor))throw fail("PLANNER_ACCESS_DENIED",403);
  String body=encode(Arrays.asList("SAVE",student,date,timezone,command));var receipt=store.receipt(actor,command.commandKey());
  if(receipt!=null)return replay(receipt,body);
  var current=read(actor,student,date,timezone);
  if(!current.canEdit())throw fail("PLANNER_AUTHORITY_REQUIRED",403);
  if(!Objects.equals(current.sourceToken(),command.sourceToken()))throw fail("PLANNER_SOURCE_CONFLICT",409);
  validate(command.content());
  var content=command.content();
  for(var meal:content.meals())if(ZoneId.of(timezone).getRules().getValidOffsets(LocalDateTime.of(date,LocalTime.parse(meal.time()))).size()!=1)throw fail("PLANNER_AMBIGUOUS_LOCAL_TIME",400);
  if(!current.workouts().stream().map(WorkoutDayPort.Saved::id).toList().containsAll(content.keepOccurrenceIds()))throw fail("PLANNER_SOURCE_CONFLICT",409);
  UUID revision=store.append(student,actor,date,timezone,content.title()==null?"":content.title().trim(),command.commandKey(),"SAVE");
  workouts.replace(student,actor,date,timezone,revision,command.commandKey(),content.keepOccurrenceIds(),content.workouts());
  meals.replace(student,actor,date,timezone,revision,content.meals());
  audit.recordAudit(AuditRecord.builder().actorUserId(actor).action("PLANNER_DAY_SAVED").targetType("PLANNER_DAY_REVISION").targetId(revision).occurredAt(Instant.now()).build());
  var result=read(actor,student,date,timezone);store.receipt(actor,command.commandKey(),body,encode(result));return result;
 }
 @Transactional(isolation=Isolation.READ_COMMITTED)
 public PlannerDay applyApproved(UUID student,UUID trainer,UUID proposal,LocalDate date,String timezone,String key,PlannerDay.Content content){
  authorizeRead(student,student);workouts.lock(student,student);var context=contexts.findEffectiveContext(student,true).orElseThrow(()->fail("PLANNER_AUTHORITY_REQUIRED",403));
  if(context.mode()!=CurrentCoachingContextQuery.Mode.HUMAN_COACH||!trainer.equals(context.trainerId())||date.isBefore(LocalDate.now(ZoneId.of(timezone))))throw fail("PLANNER_AUTHORITY_REQUIRED",403);
  for(var scope:List.of(DataScope.WORKOUT_PLAN,DataScope.NUTRITION_GOAL))if(!authority.evaluateCurrent(new CoachingSharing.AuthorityRequest(trainer,student,scope,DataAccessLevel.MANAGE)).allowed())throw fail("PLANNER_ACCESS_DENIED",403);
  validate(content);for(var meal:content.meals())if(ZoneId.of(timezone).getRules().getValidOffsets(LocalDateTime.of(date,LocalTime.parse(meal.time()))).size()!=1)throw fail("PLANNER_AMBIGUOUS_LOCAL_TIME",400);UUID revision=store.appendApproval(student,student,date,timezone,content.title()==null?"":content.title(),key,proposal);
  workouts.replaceApproved(student,trainer,proposal,date,timezone,revision,key,content.keepOccurrenceIds(),content.workouts());meals.replace(student,student,date,timezone,revision,content.meals());return read(student,student,date,timezone);
 }
 public record Move(String commandKey,LocalDate destination,String sourceToken,String destinationToken) {}
 @Transactional(isolation=Isolation.READ_COMMITTED)
 public PlannerDay move(UUID actor,LocalDate from,String timezone,Move command){
  if(command==null)throw fail("PLANNER_VALIDATION_FAILED",400);key(command.commandKey());validateDate(from,timezone);validateDate(command.destination(),timezone);authorizeRead(actor,actor);workouts.lock(actor,actor);
  String body=encode(Arrays.asList("MOVE",from,timezone,command));var prior=store.receipt(actor,command.commandKey());if(prior!=null)return replay(prior,body);
  var source=read(actor,actor,from,timezone);var target=read(actor,actor,command.destination(),timezone);
  if(!source.canEdit()||!target.canEdit())throw fail("PLANNER_AUTHORITY_REQUIRED",403);
  if(!Objects.equals(source.sourceToken(),command.sourceToken())||!Objects.equals(target.sourceToken(),command.destinationToken()))throw fail("PLANNER_SOURCE_CONFLICT",409);
  if(!target.workouts().isEmpty()||!target.meals().isEmpty()||from.equals(command.destination()))throw fail("PLANNER_DESTINATION_OCCUPIED",409);
  if(source.workouts().isEmpty()&&source.meals().isEmpty())throw fail("PLANNER_EMPTY_DAY",409);
  for(var meal:source.meals())if(ZoneId.of(timezone).getRules().getValidOffsets(LocalDateTime.of(command.destination(),LocalTime.parse(meal.time()))).size()!=1)throw fail("PLANNER_AMBIGUOUS_LOCAL_TIME",400);
  UUID dest=store.append(actor,actor,command.destination(),timezone,source.title(),command.commandKey(),"MOVE_TO");
  UUID old=store.append(actor,actor,from,timezone,"",command.commandKey(),"MOVE_FROM");
  workouts.move(actor,actor,from,command.destination(),timezone,dest,command.commandKey());
  meals.replace(actor,actor,from,timezone,old,List.of());meals.replace(actor,actor,command.destination(),timezone,dest,source.meals());
  audit.recordAudit(AuditRecord.builder().actorUserId(actor).action("PLANNER_DAY_MOVED").targetType("PLANNER_DAY_REVISION").targetId(dest).occurredAt(Instant.now()).build());
  var result=read(actor,actor,command.destination(),timezone);store.receipt(actor,command.commandKey(),body,encode(result));return result;
 }
 public void authorizeRead(UUID actor,UUID student){
  if(actor==null||student==null||!accounts.isActiveWithoutErasure(actor)||!students.hasProfile(student))throw fail("PLANNER_ACCESS_DENIED",403);
  if(actor.equals(student))return;
  for(var scope:List.of(DataScope.WORKOUT_PLAN,DataScope.NUTRITION_GOAL))if(!authority.evaluateCurrent(new CoachingSharing.AuthorityRequest(actor,student,scope,DataAccessLevel.VIEW)).allowed())throw fail("PLANNER_ACCESS_DENIED",403);
 }
 public static void validate(PlannerDay.Content c){
  if(c==null||c.workouts()==null||c.meals()==null||c.keepOccurrenceIds()==null||c.workouts().size()>12||c.meals().size()>32||c.keepOccurrenceIds().size()>32||c.title()!=null&&c.title().length()>180)throw fail("PLANNER_VALIDATION_FAILED",400);
  if(c.workouts().isEmpty()&&c.meals().isEmpty()&&c.keepOccurrenceIds().isEmpty())throw fail("PLANNER_EMPTY_DAY",400);
  for(var w:c.workouts()){
   if(w==null||!time(w.time())||!time(w.endTime())||!LocalTime.parse(w.endTime()).isAfter(LocalTime.parse(w.time()))||w.exercises()==null||w.exercises().isEmpty()||w.exercises().size()>100||w.name()!=null&&w.name().length()>180)throw fail("PLANNER_VALIDATION_FAILED",400);
   for(var e:w.exercises())if(e==null||e.variationId()==null||e.sets()<1||e.sets()>1000||e.count()<1||e.count()>100000||(e.kind()==null||!List.of("reps","seconds").contains(e.kind()))||e.load()!=null&&(e.load().signum()<0||e.load().precision()>12||e.load().stripTrailingZeros().scale()>6))throw fail("PLANNER_VALIDATION_FAILED",400);
  }
  for(var m:c.meals())if(m==null||m.name()==null||m.name().isBlank()||m.name().length()>180||m.food()==null||m.food().isBlank()||m.food().length()>1000||!time(m.time())||m.kcal()!=null&&(m.kcal().signum()<0||m.kcal().precision()>12||m.kcal().stripTrailingZeros().scale()>6))throw fail("PLANNER_VALIDATION_FAILED",400);
 }
 private static boolean time(String v){return v!=null&&v.matches("([01]\\d|2[0-3]):[0-5]\\d");}
 private static void validateDate(LocalDate date,String timezone){if(date==null||date.getYear()<1||date.getYear()>9999||timezone==null||!ZoneId.getAvailableZoneIds().contains(timezone))throw fail("PLANNER_VALIDATION_FAILED",400);}
 private static void key(String key){if(key==null||!key.matches("[A-Za-z0-9_-]{1,60}"))throw fail("PLANNER_VALIDATION_FAILED",400);}
 private PlannerDay replay(PlannerStore.Receipt r,String body){try{if(!json.readTree(r.request()).equals(json.readTree(body)))throw fail("PLANNER_COMMAND_CONFLICT",409);return json.readValue(r.response(),PlannerDay.class);}catch(Failure e){throw e;}catch(Exception e){throw new IllegalStateException(e);}}
 private String encode(Object v){return json.writeValueAsString(v);}
 private static String hash(String v){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(v.getBytes(StandardCharsets.UTF_8)));}catch(Exception e){throw new IllegalStateException(e);}}
 public static Failure fail(String code,int status){return new Failure(code,status);}
 public static class Failure extends RuntimeException {public final String code;public final int status;public Failure(String code,int status){super(code);this.code=code;this.status=status;}}
}
