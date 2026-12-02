package com.fitnesscoaching.platform.modules.workout.application.port.out;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutDayPort;
import java.util.*; import java.time.*;
public interface WorkoutDayStore {
 WorkoutDayPort.Window read(UUID student,LocalDate date,String timezone);
 record Published(UUID planId,UUID versionId,int versionNumber,long aggregateVersion,int firstSequence,List<UUID> sessionIds) {}
 Published append(UUID student,UUID actor,UUID period,List<WorkoutDayPort.Draft> drafts);
 void saveLibrary(UUID library,UUID actor,String name,List<WorkoutDayPort.LibraryWorkout> workouts);
 List<WorkoutDayPort.LibraryWorkout> readLibrary(UUID library);
 void markApproved(UUID batch,UUID proposal);
 void markRevision(UUID occurrence,UUID revision);
}
