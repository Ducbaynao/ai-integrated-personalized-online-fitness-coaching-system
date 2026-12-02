package com.fitnesscoaching.platform.modules.nutrition.adapter.out.persistence;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.PlannedMealPort;
import org.springframework.stereotype.Repository;
import org.springframework.jdbc.core.JdbcTemplate;
import java.util.*; import java.time.*;
@Repository
public class JdbcPlannedMeals implements PlannedMealPort {
 private final JdbcTemplate db;
 public JdbcPlannedMeals(JdbcTemplate db){this.db=db;}
 public void saveLibrary(UUID library,List<LibraryMeal> rows){int i=0;for(var row:rows){var m=row.meal();db.update("INSERT INTO fitness.planned_meal_template_rows(library_id,day_offset,sequence_number,name,food,local_time,kcal) VALUES (?,?,?,?,?,?::time,?)",library,row.dayOffset(),++i,m.name(),m.food(),m.time(),m.kcal());}}
 public List<LibraryMeal> readLibrary(UUID library){return db.query("SELECT day_offset,name,food,to_char(local_time,'HH24:MI'),kcal FROM fitness.planned_meal_template_rows WHERE library_id=? ORDER BY sequence_number",(r,n)->new LibraryMeal(r.getInt(1),new Meal(null,r.getString(2),r.getString(3),r.getString(4),r.getBigDecimal(5))),library);}
 public List<Meal> read(UUID student,LocalDate date,String timezone){
  return db.query("SELECT id,name,food,to_char((plan_date+local_time) AT TIME ZONE timezone AT TIME ZONE ?,'HH24:MI'),kcal FROM fitness.planned_meals WHERE student_id=? AND ((plan_date+local_time) AT TIME ZONE timezone AT TIME ZONE ?)::date=? AND superseded_at IS NULL ORDER BY sequence_number,id",(r,n)->new Meal(r.getObject(1,UUID.class),r.getString(2),r.getString(3),r.getString(4).substring(0,5),r.getBigDecimal(5)),timezone,student,timezone,date);
 }
 public void replace(UUID student,UUID actor,LocalDate date,String timezone,UUID revision,List<Meal> meals){
  db.update("UPDATE fitness.planned_meals SET superseded_at=clock_timestamp() WHERE student_id=? AND ((plan_date+local_time) AT TIME ZONE timezone AT TIME ZONE ?)::date=? AND superseded_at IS NULL",student,timezone,date);
  int i=0; for(var m:meals) db.update("INSERT INTO fitness.planned_meals(id,student_id,plan_date,timezone,name,food,local_time,kcal,sequence_number,created_by,planner_revision_id) VALUES (?,?,?,?,?,?,?::time,?,?,?,?)",UUID.randomUUID(),student,date,timezone,m.name(),m.food(),m.time(),m.kcal(),++i,actor,revision);
 }
}
