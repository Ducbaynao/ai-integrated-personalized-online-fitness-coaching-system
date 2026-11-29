package com.fitnesscoaching.platform.modules.workout.application.port.in;

import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutExecutionViews.ExercisePresentation;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutExecutionViews.UnitPresentation;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface WorkoutExecutionBaselinePreviewUseCase {
    BaselinePreview preview(UUID actorId, UUID occurrenceId);

    record BaselinePreview(
            UUID occurrenceId, UUID studentId, long occurrenceVersion, String status,
            Instant plannedStartAt, Instant plannedEndAt, String supervisionRequirement,
            boolean startable, boolean hasInProgressExecution, String sessionNote,
            List<PreviewExercise> exercises
    ) {}

    record PreviewExercise(
            UUID sourcePrescriptionId, UUID variationId, ExercisePresentation variationPresentation,
            int sequenceNumber, int targetSets, Integer targetRepsMin, Integer targetRepsMax,
            BigDecimal targetLoad, Short loadUnitId, UnitPresentation loadUnit,
            BigDecimal targetRpe, BigDecimal targetRir, Integer restSeconds, String tempo,
            Integer durationSeconds, BigDecimal distanceValue, Short distanceUnitId,
            UnitPresentation distanceUnit, String instructions, String note
    ) {}
}
