package com.fitnesscoaching.platform.modules.workout.application.port.in;
import java.util.*; import java.time.*; import java.math.BigDecimal;
public interface WorkoutDayPort {
 record Prescription(Integer sets,Integer repsMin,Integer repsMax,Integer durationSeconds) {}
 record Exercise(UUID variationId,String name,int sets,String kind,int count,BigDecimal load,
                 @com.fasterxml.jackson.annotation.JsonIgnore Prescription prescription) {
  public Exercise(UUID variationId,String name,int sets,String kind,int count,BigDecimal load) {
   this(variationId,name,sets,kind,count,load,null);
  }
 }
 record Draft(String name,String time,String endTime,List<Exercise> exercises) {}
 record Saved(UUID id,long version,String name,String time,String endTime,UUID planVersionId,List<Exercise> exercises,boolean editable) {}
 record Window(String source,List<Saved> workouts) {}
 void move(UUID student,UUID actor,LocalDate from,LocalDate to,String timezone,UUID revision,String commandKey);
 record LibraryWorkout(int dayOffset,Draft workout) {}
 void saveLibrary(UUID library,UUID actor,String name,List<LibraryWorkout> workouts);
 List<LibraryWorkout> readLibrary(UUID library);
 void lock(UUID student,UUID actor);
 Window read(UUID student,LocalDate date,String timezone);
 void replaceApproved(UUID student,UUID trainer,UUID proposal,LocalDate date,String timezone,UUID revision,String commandKey,List<UUID> keep,List<Draft> drafts);
 void replace(UUID student,UUID actor,LocalDate date,String timezone,UUID revision,String commandKey,List<UUID> keep,List<Draft> drafts);
}
