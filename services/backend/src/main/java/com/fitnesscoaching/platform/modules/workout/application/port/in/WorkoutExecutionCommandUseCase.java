package com.fitnesscoaching.platform.modules.workout.application.port.in;

import com.fitnesscoaching.platform.modules.workout.domain.SetExecution;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecution;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface WorkoutExecutionCommandUseCase {
    WorkoutExecution start(StartCommand command);
    PlannedResult skip(SkipCommand command);
    WorkoutExecution upsertSet(UpsertSetCommand command);
    WorkoutExecution substitute(SubstituteExerciseCommand command);
    WorkoutExecution complete(TerminalCommand command);
    WorkoutExecution abort(TerminalCommand command);
    WorkoutExecution logUnplanned(UnplannedLogCommand command);
    WorkoutExecution quickComplete(QuickCompleteCommand command);

    enum QuickCompleteMode { AS_PLANNED, MODIFIED }

    record StartCommand(UUID occurrenceId, UUID actorId, long expectedOccurrenceVersion, String commandKey) {}
    record SkipCommand(UUID occurrenceId, UUID actorId, long expectedOccurrenceVersion,
                       String reason, String commandKey) {}
    record UpsertSetCommand(UUID executionId, UUID exerciseExecutionId, UUID actorId, long expectedVersion,
                            SetExecution set) {}
    record SubstituteExerciseCommand(UUID executionId, UUID exerciseExecutionId, UUID actorId,
                                     long expectedVersion, UUID actualVariationId, String reason) {}
    record TerminalCommand(UUID executionId, UUID actorId, long expectedVersion, String commandKey,
                           BigDecimal overallRpe, String sessionNote) {}
    record UnplannedLogCommand(UUID actorId, String commandKey, LocalDate performedDate, String timezone,
                               Integer durationMinutes, BigDecimal overallRpe, String sessionNote,
                               List<UnplannedExerciseInput> exercises) {}
    record QuickCompleteCommand(UUID occurrenceId, UUID actorId, long expectedOccurrenceVersion,
                                String commandKey, QuickCompleteMode mode, String timezone,
                                BigDecimal overallRpe, String sessionNote,
                                List<QuickExerciseInput> exercises) {}
    record UnplannedExerciseInput(UUID variationId, String note, List<ActualSetInput> sets) {}
    record QuickExerciseInput(UUID sourcePrescriptionId, UUID actualVariationId, String substitutionReason,
                              String note, List<ActualSetInput> sets) {}
    record ActualSetInput(int setNumber, String setType, String completionStatus,
                          Integer repetitions, BigDecimal loadValue, String loadUnitCode,
                          Integer durationSeconds, BigDecimal distanceValue, BigDecimal rpe, String note) {}
    record PlannedResult(UUID occurrenceId, String status, long version, boolean replayed) {}
}
