package com.fitnesscoaching.platform.modules.workout.application.service;

import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseReferenceQuery;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementUnitReferenceQuery;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutExecutionViews.ExercisePresentation;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutExecutionViews.UnitPresentation;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionBaselinePreviewUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionSnapshotUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutExecutionReadPort;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionError;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionFailure;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
@Transactional(readOnly = true)
public class WorkoutExecutionBaselinePreviewService implements WorkoutExecutionBaselinePreviewUseCase {
    private final WorkoutExecutionSnapshotUseCase snapshots;
    private final WorkoutExecutionReadPort readPort;
    private final WorkoutExecutionAccessPolicy access;
    private final ExerciseReferenceQuery exercises;
    private final MeasurementUnitReferenceQuery units;

    public WorkoutExecutionBaselinePreviewService(
            WorkoutExecutionSnapshotUseCase snapshots,
            WorkoutExecutionReadPort readPort,
            WorkoutExecutionAccessPolicy access,
            ExerciseReferenceQuery exercises,
            MeasurementUnitReferenceQuery units) {
        this.snapshots = snapshots;
        this.readPort = readPort;
        this.access = access;
        this.exercises = exercises;
        this.units = units;
    }

    @Override
    public BaselinePreview preview(UUID actorId, UUID occurrenceId) {
        if (actorId == null || occurrenceId == null) {
            throw new WorkoutExecutionFailure(WorkoutExecutionError.VALIDATION_FAILED, "Invalid preview parameters");
        }
        access.requireStudentMutation(actorId, actorId);
        var raw = snapshots.previewBaseline(occurrenceId, actorId);
        boolean hasInProgress = readPort.findCurrent(actorId).isPresent();
        Set<Short> unitIds = new LinkedHashSet<>();
        raw.prescriptions().forEach(p -> {
            if (p.loadUnitId() != null) unitIds.add(p.loadUnitId());
            if (p.distanceUnitId() != null) unitIds.add(p.distanceUnitId());
        });
        Map<Short, MeasurementUnitReferenceQuery.UnitReference> resolvedUnits =
                unitIds.isEmpty() ? Map.of() : units.resolveAll(unitIds);
        var items = raw.prescriptions().stream().map(p -> new PreviewExercise(
                p.prescriptionId(), p.prescribedVariationId(), presentation(p.prescribedVariationId()),
                p.sequenceNumber(), p.targetSets(), p.targetRepsMin(), p.targetRepsMax(),
                p.targetLoad(), p.loadUnitId(), unit(p.loadUnitId(), resolvedUnits),
                p.targetRpe(), p.targetRir(), p.restSeconds(), p.tempo(), p.durationSeconds(),
                p.distanceValue(), p.distanceUnitId(), unit(p.distanceUnitId(), resolvedUnits),
                p.instructions(), p.note())).toList();
        return new BaselinePreview(raw.occurrenceId(), raw.studentId(), raw.occurrenceVersion(),
                raw.status(), raw.plannedStartAt(), raw.plannedEndAt(),
                presentSupervision(raw.supervisionRequirement()),
                raw.startable() && !hasInProgress, hasInProgress, raw.sessionNote(), items);
    }

    private static String presentSupervision(String dbSupervision) {
        return switch (dbSupervision) {
            case "SELF_ALLOWED", "SELF_PERFORMABLE" -> "SELF_PERFORMABLE";
            case "COACH_PREFERRED", "COACH_OPTIONAL" -> "COACH_OPTIONAL";
            case "COACH_REQUIRED" -> "COACH_REQUIRED";
            case null -> null;
            default -> throw new IllegalStateException("Unsupported workout supervision value: " + dbSupervision);
        };
    }

    private ExercisePresentation presentation(UUID variationId) {
        if (variationId == null) return null;
        return exercises.resolveHistorical(variationId).map(ref -> new ExercisePresentation(
                ref.variationId(), ref.exerciseId(), ref.exerciseName(), ref.variationName(),
                ref.state().name(), ref.canonicalExerciseId(), ref.canonicalExerciseName()))
                .orElseGet(() -> new ExercisePresentation(variationId, null, null, null,
                        ExerciseReferenceQuery.PresentationState.UNAVAILABLE.name(), null, null));
    }

    private static UnitPresentation unit(Short id, Map<Short, MeasurementUnitReferenceQuery.UnitReference> map) {
        if (id == null) return null;
        var ref = map.get(id);
        return ref == null ? null : new UnitPresentation(ref.id(), ref.code(), ref.symbol(), ref.dimension());
    }
}
