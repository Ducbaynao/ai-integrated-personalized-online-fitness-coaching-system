package com.fitnesscoaching.platform.modules.schedule.adapter.out.persistence;
import com.fitnesscoaching.platform.modules.schedule.application.port.out.PlannerStore;
import org.springframework.jdbc.core.JdbcTemplate;import org.springframework.stereotype.Repository;
import java.util.*; import java.time.*;
@Repository
public class JdbcPlannerStore implements PlannerStore {
 private final JdbcTemplate db; public JdbcPlannerStore(JdbcTemplate db){this.db=db;}
 public Metadata metadata(UUID student,LocalDate date,String timezone){return db.query("SELECT id,title FROM fitness.planner_day_revisions WHERE student_id=? AND plan_date=? AND timezone=? ORDER BY revision_number DESC LIMIT 1",(r,n)->new Metadata(r.getObject(1,UUID.class),r.getString(2)),student,date,timezone).stream().findFirst().orElse(new Metadata(null,""));}
 public UUID appendApproval(UUID student,UUID actor,LocalDate date,String timezone,String title,String key,UUID proposal){return append(student,actor,date,timezone,title,key,"ACCEPT_PROPOSAL",proposal);}
 public UUID append(UUID student,UUID actor,LocalDate date,String timezone,String title,String key,String op){return append(student,actor,date,timezone,title,key,op,null);}
 private UUID append(UUID student,UUID actor,LocalDate date,String timezone,String title,String key,String op,UUID proposal){UUID id=UUID.randomUUID();db.update("INSERT INTO fitness.planner_day_revisions(id,student_id,plan_date,timezone,revision_number,title,created_by,command_key,operation,source_proposal_id) SELECT ?,?,?,?,COALESCE(max(revision_number),0)+1,?,?,?,?,? FROM fitness.planner_day_revisions WHERE student_id=? AND plan_date=? AND timezone=?",id,student,date,timezone,title,actor,key,op,proposal,student,date,timezone);return id;}
 public Receipt receipt(UUID actor,String key){return db.query("SELECT request_json::text,response_json::text FROM fitness.planner_command_receipts WHERE actor_id=? AND command_key=?",(r,n)->new Receipt(r.getString(1),r.getString(2)),actor,key).stream().findFirst().orElse(null);}
 public void receipt(UUID actor,String key,String request,String response){db.update("INSERT INTO fitness.planner_command_receipts(actor_id,command_key,request_json,response_json) VALUES (?,?,?::jsonb,?::jsonb)",actor,key,request,response);}
}
