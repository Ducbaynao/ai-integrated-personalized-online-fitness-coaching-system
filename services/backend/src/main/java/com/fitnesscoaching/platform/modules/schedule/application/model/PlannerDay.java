package com.fitnesscoaching.platform.modules.schedule.application.model;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutDayPort;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.PlannedMealPort;
import java.time.*; import java.util.*;
public record PlannerDay(LocalDate date,String timezone,String title,String sourceToken,boolean canEdit,boolean canPropose,String authority,String lockReason,List<WorkoutDayPort.Saved> workouts,List<PlannedMealPort.Meal> meals) {
 public record Content(String title,List<UUID> keepOccurrenceIds,List<WorkoutDayPort.Draft> workouts,List<PlannedMealPort.Meal> meals) {}
 public record Save(String commandKey,String sourceToken,Content content) {}
}
