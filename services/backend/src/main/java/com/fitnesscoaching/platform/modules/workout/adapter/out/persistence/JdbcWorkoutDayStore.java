package com.fitnesscoaching.platform.modules.workout.adapter.out.persistence;
import com.fitnesscoaching.platform.modules.workout.application.port.in.*;
import com.fitnesscoaching.platform.modules.workout.application.port.out.*;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutDayPort.*;
import com.fitnesscoaching.platform.modules.workout.domain.*;
import com.fitnesscoaching.platform.modules.audit.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import java.util.*; import java.time.*; import java.sql.Timestamp;
@Repository
public class JdbcWorkoutDayStore implements WorkoutDayStore {
 private final JdbcTemplate db; private final WorkoutPlanCommandUseCase commands; private final AuditService audit;
 public JdbcWorkoutDayStore(JdbcTemplate db,WorkoutPlanCommandUseCase commands,AuditService audit){this.db=db;this.commands=commands;this.audit=audit;}
 public Window read(UUID student,LocalDate date,String timezone){
  var zone=ZoneId.of(timezone); var start=Timestamp.from(date.atStartOfDay(zone).toInstant());var end=Timestamp.from(date.plusDays(1).atStartOfDay(zone).toInstant());
  var source=db.query("SELECT id::text||':'||version::text||':'||status::text FROM fitness.workout_plans WHERE student_id=? AND status IN ('ACTIVE','PAUSED') ORDER BY id",(r,n)->r.getString(1),student);
  var rows=db.query("""
   SELECT p.id,p.version,s.name,to_char(p.planned_start_at AT TIME ZONE ?,'YYYY-MM-DD"T"HH24:MI'),to_char(p.planned_end_at AT TIME ZONE ?,'YYYY-MM-DD"T"HH24:MI'),v.id AS vid,s.id AS sid,
    p.execution_started_at,p.supervision_requirement::text,
    EXISTS(SELECT 1 FROM fitness.workout_session_adjustments a WHERE a.planned_workout_id=p.id) OR EXISTS (WITH RECURSIVE lineage AS (
     SELECT id,rescheduled_from_id,schedule_batch_id FROM fitness.planned_workouts WHERE id=p.id
     UNION SELECT w.id,w.rescheduled_from_id,w.schedule_batch_id FROM fitness.planned_workouts w JOIN lineage l ON w.id=l.rescheduled_from_id)
     SELECT 1 FROM lineage l JOIN fitness.workout_schedule_batches b ON b.id=l.schedule_batch_id
     WHERE b.confirmation_source<>'STUDENT_DIRECT') AS adjusted
   FROM fitness.planned_workouts p LEFT JOIN fitness.workout_plan_sessions s ON s.id=p.workout_plan_session_id
   LEFT JOIN fitness.workout_plan_versions v ON v.id=s.workout_plan_version_id
   WHERE p.student_id=? AND p.planned_start_at>=? AND p.planned_start_at<? AND p.planner_replaced_at IS NULL AND p.status='SCHEDULED'
   ORDER BY p.planned_start_at,p.id
   """,(r,n)->{
    UUID sid=r.getObject("sid",UUID.class);
    var exercises=db.query("SELECT exercise_variation_id,target_sets,target_reps_min,target_reps_max,duration_seconds,target_load FROM fitness.workout_plan_session_exercises WHERE workout_plan_session_id=? ORDER BY sequence_number",(e,i)->new Exercise(e.getObject(1,UUID.class),null,e.getInt(2),e.getObject(5)==null?"reps":"seconds",e.getObject(5)==null?e.getInt(3):e.getInt(5),e.getBigDecimal(6),new Prescription(e.getObject(2,Integer.class),e.getObject(3,Integer.class),e.getObject(4,Integer.class),e.getObject(5,Integer.class))),sid);
    boolean simple=sid!=null&&!r.getBoolean("adjusted")&&r.getTimestamp("execution_started_at")==null&&r.getString(9).equals("SELF_ALLOWED")&&r.getString(4)!=null&&r.getString(5)!=null;
    simple=simple&&r.getString(4).substring(0,10).equals(r.getString(5).substring(0,10));
    simple=simple&&!Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM fitness.workout_plan_session_exercises WHERE workout_plan_session_id=? AND (superset_group IS NOT NULL OR target_reps_min IS DISTINCT FROM target_reps_max OR target_sets IS NULL OR rest_seconds IS NOT NULL OR target_rpe IS NOT NULL OR target_rir IS NOT NULL OR tempo IS NOT NULL OR distance_value IS NOT NULL OR instructions IS NOT NULL))",Boolean.class,sid));
    return new Saved(r.getObject(1,UUID.class),r.getLong(2),r.getString(3),r.getString(4)==null?null:r.getString(4).substring(11,16),r.getString(5)==null?null:r.getString(5).substring(11,16),r.getObject("vid",UUID.class),exercises,simple);
   },timezone,timezone,student,start,end);
  return new Window(String.join("|",source),rows);
 }
 public Published append(UUID student,UUID actor,UUID period,List<Draft> drafts){
  var active=db.query("SELECT id FROM fitness.workout_plans WHERE student_id=? AND status='ACTIVE' FOR UPDATE",(r,n)->r.getObject(1,UUID.class),student);
  if(active.isEmpty()){
   var templates=new ArrayList<WorkoutSessionTemplate>(); int i=0;
   for(var d:drafts){var ex=new ArrayList<ExercisePrescription>();int j=0;for(var e:d.exercises())ex.add(new ExercisePrescription(null,e.variationId(),++j,e.sets(),e.kind().equals("reps")?e.count():null,e.kind().equals("reps")?e.count():null,e.load(),null,e.kind().equals("seconds")?e.count():null,null));templates.add(new WorkoutSessionTemplate(null,1,1,++i,d.name()==null||d.name().isBlank()?"Buổi tập":d.name(),null,null,null,ex));}
   var created=commands.createDraft(new WorkoutPlanCommandUseCase.CreateDraftCommand(student,actor,"Kế hoạch cá nhân",null,templates,UUID.randomUUID().toString()));
   var published=commands.activate(new WorkoutPlanCommandUseCase.ActivateCommand(created.planId(),actor,created.aggregateVersion(),UUID.randomUUID().toString()));
   var ids=db.query("SELECT id FROM fitness.workout_plan_sessions WHERE workout_plan_version_id=? ORDER BY sequence_number",(r,n)->r.getObject(1,UUID.class),published.planVersionId());
   return new Published(published.planId(),published.planVersionId(),1,published.aggregateVersion(),0,ids);
  }
  UUID plan=active.getFirst();
  var owner=db.queryForMap("SELECT decision_owner_type::text AS owner,decision_owner_id,version,coaching_period_id FROM fitness.workout_plans WHERE id=?",plan);
  if(!(actor.equals(student)?"STUDENT":"TRAINER").equals(owner.get("owner"))||!actor.equals(owner.get("decision_owner_id"))||!period.equals(owner.get("coaching_period_id")))throw new WorkoutScheduleFailure("PLANNER_PLAN_AUTHORITY_CONFLICT",409);
  var previous=db.queryForMap("SELECT id,version_number,effective_from FROM fitness.workout_plan_versions WHERE workout_plan_id=? AND effective_until IS NULL FOR UPDATE",plan);
  UUID old=(UUID)previous.get("id"), version=UUID.randomUUID();int number=((Number)previous.get("version_number")).intValue()+1;
  var now=db.queryForObject("SELECT clock_timestamp()",Timestamp.class);
  db.update("UPDATE fitness.workout_plan_versions SET effective_until=? WHERE id=?",now,old);
  db.update("INSERT INTO fitness.workout_plan_versions(id,workout_plan_id,version_number,effective_from,change_level,change_reason,created_by) VALUES (?,?,?,?,'MAJOR','DAY_PLANNER',?)",version,plan,number,now,actor);
  // Clone every column of unchanged templates, including advanced prescriptions and supervision.
  var oldSessions=db.queryForList("SELECT id FROM fitness.workout_plan_sessions WHERE workout_plan_version_id=?",UUID.class,old);
  for(UUID source:oldSessions){UUID target=UUID.randomUUID();
   db.update("INSERT INTO fitness.workout_plan_sessions SELECT (jsonb_populate_record(NULL::fitness.workout_plan_sessions,to_jsonb(s)||jsonb_build_object('id',?::uuid,'workout_plan_version_id',?::uuid))).* FROM fitness.workout_plan_sessions s WHERE s.id=?",target,version,source);
   db.update("INSERT INTO fitness.workout_plan_session_exercises SELECT (jsonb_populate_record(NULL::fitness.workout_plan_session_exercises,to_jsonb(e)||jsonb_build_object('id',gen_random_uuid(),'workout_plan_session_id',?::uuid))).* FROM fitness.workout_plan_session_exercises e WHERE e.workout_plan_session_id=?",target,source);
  }
  int base=db.queryForObject("SELECT COALESCE(max(sequence_number),0) FROM fitness.workout_plan_sessions WHERE workout_plan_version_id=? AND week_number=1 AND day_number=1",Integer.class,version);
  var ids=new ArrayList<UUID>();int i=0;
  for(var d:drafts){UUID sid=UUID.randomUUID();ids.add(sid);
   db.update("INSERT INTO fitness.workout_plan_sessions(id,workout_plan_version_id,week_number,day_number,sequence_number,name) VALUES (?,?,1,1,?,?)",sid,version,base+(++i),d.name()==null||d.name().isBlank()?"Buổi tập":d.name());
   int j=0;for(var e:d.exercises())db.update("INSERT INTO fitness.workout_plan_session_exercises(id,workout_plan_session_id,exercise_variation_id,sequence_number,target_sets,target_reps_min,target_reps_max,target_load,duration_seconds) VALUES (?,?,?,?,?,?,?,?,?)",UUID.randomUUID(),sid,e.variationId(),++j,e.sets(),e.kind().equals("reps")?e.count():null,e.kind().equals("reps")?e.count():null,e.load(),e.kind().equals("seconds")?e.count():null);
  }
  db.update("UPDATE fitness.workout_plan_versions SET locked_at=?,locked_by=?,lock_reason='ACTIVATED' WHERE id=?",now,actor,version);
  db.update("UPDATE fitness.workout_plans SET version=version+1,updated_at=? WHERE id=?",now,plan);
  audit.recordAudit(AuditRecord.builder().actorUserId(actor).action("WORKOUT_PLAN_DAY_VERSION_PUBLISHED").targetType("WORKOUT_PLAN").targetId(plan).occurredAt(now.toInstant()).build());
  return new Published(plan,version,number,((Number)owner.get("version")).longValue()+1,base,ids);
 }
 public void saveLibrary(UUID library,UUID actor,String name,List<LibraryWorkout> rows){
  db.update("INSERT INTO fitness.workout_templates(id,name,created_by,status,is_public) VALUES (?,?,?,'DRAFT',false)",library,name,actor);
  UUID version=UUID.randomUUID();db.update("INSERT INTO fitness.workout_template_versions(id,template_id,version_number,created_by) VALUES (?,?,1,?)",version,library,actor);
  Map<Integer,Integer> sequences=new HashMap<>();
  for(var row:rows){var d=row.workout();UUID session=UUID.randomUUID();int seq=sequences.merge(row.dayOffset(),1,Integer::sum);
   db.update("INSERT INTO fitness.workout_template_sessions(id,template_version_id,week_number,day_number,sequence_number,name,planner_local_start,planner_local_end) VALUES (?,?,1,?,?,?,?::time,?::time)",session,version,row.dayOffset()+1,seq,d.name()==null||d.name().isBlank()?"Buổi tập":d.name(),d.time(),d.endTime());
   int i=0;for(var e:d.exercises())db.update("INSERT INTO fitness.workout_template_session_exercises(id,template_session_id,exercise_variation_id,sequence_number,target_sets,target_reps_min,target_reps_max,target_load,duration_seconds) VALUES (?,?,?,?,?,?,?,?,?)",UUID.randomUUID(),session,e.variationId(),++i,e.sets(),e.kind().equals("reps")?e.count():null,e.kind().equals("reps")?e.count():null,e.load(),e.kind().equals("seconds")?e.count():null);
  }
 }
 public List<LibraryWorkout> readLibrary(UUID library){
  return db.query("SELECT s.id,s.day_number-1,s.name,to_char(s.planner_local_start,'HH24:MI'),to_char(s.planner_local_end,'HH24:MI') FROM fitness.workout_template_sessions s JOIN fitness.workout_template_versions v ON v.id=s.template_version_id WHERE v.template_id=? AND v.version_number=1 ORDER BY s.day_number,s.sequence_number",(r,n)->new LibraryWorkout(r.getInt(2),new Draft(r.getString(3),r.getString(4),r.getString(5),db.query("SELECT exercise_variation_id,target_sets,target_reps_min,duration_seconds,target_load FROM fitness.workout_template_session_exercises WHERE template_session_id=? ORDER BY sequence_number",(e,i)->new Exercise(e.getObject(1,UUID.class),null,e.getInt(2),e.getObject(4)==null?"reps":"seconds",e.getObject(4)==null?e.getInt(3):e.getInt(4),e.getBigDecimal(5)),r.getObject(1,UUID.class)))),library);
 }
 public void markApproved(UUID batch,UUID proposal){db.update("UPDATE fitness.workout_schedule_batches SET confirmation_source='COMBINED_PROPOSAL',combined_source_proposal_id=? WHERE id=?",proposal,batch);}
 public void markRevision(UUID occurrence,UUID revision){db.update("UPDATE fitness.planned_workouts SET planner_revision_id=?,version=version+1 WHERE id=?",revision,occurrence);}
}
