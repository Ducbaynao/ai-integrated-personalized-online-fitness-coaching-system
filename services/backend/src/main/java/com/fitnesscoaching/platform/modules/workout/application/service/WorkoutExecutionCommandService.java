package com.fitnesscoaching.platform.modules.workout.application.service;

import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseReferenceQuery;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementUnitReferenceQuery;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionCommandUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionSnapshotUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutOccurrenceExecutionStateUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutExecutionPersistencePort;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutExecutionPersistencePort.Receipt;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutExecutionPersistencePort.UnplannedExerciseCreate;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutExecutionPersistencePort.UnplannedExecutionCreate;
import com.fitnesscoaching.platform.modules.workout.domain.*;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.SQLException;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

@Service
@Transactional(isolation = Isolation.READ_COMMITTED)
public class WorkoutExecutionCommandService implements WorkoutExecutionCommandUseCase {
    private static final String DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";
    private final WorkoutExecutionPersistencePort store;
    private final WorkoutExecutionSnapshotUseCase snapshots;
    private final WorkoutOccurrenceExecutionStateUseCase occurrences;
    private final WorkoutExecutionAccessPolicy access;
    private final ExerciseReferenceQuery exercises;
    private final MeasurementUnitReferenceQuery units;
    private final AuditService audit;

    public WorkoutExecutionCommandService(WorkoutExecutionPersistencePort store,
                                          WorkoutExecutionSnapshotUseCase snapshots,
                                          WorkoutOccurrenceExecutionStateUseCase occurrences,
                                          WorkoutExecutionAccessPolicy access,
                                          ExerciseReferenceQuery exercises,
                                          MeasurementUnitReferenceQuery units,
                                          AuditService audit) {
        this.store = store;
        this.snapshots = snapshots;
        this.occurrences = occurrences;
        this.access = access;
        this.exercises = exercises;
        this.units = units;
        this.audit = audit;
    }

    @Override
    public WorkoutExecution start(StartCommand command) {
        if (command == null || command.occurrenceId() == null || command.actorId() == null
                || command.expectedOccurrenceVersion() < 0) throw invalid();
        String key = key(command.commandKey());
        UUID studentId = occurrences.studentForOccurrence(command.occurrenceId());
        store.lockStudent(studentId);
        access.requireStudentMutation(command.actorId(), studentId);
        String payload = hash("START", command.occurrenceId(), command.expectedOccurrenceVersion());
        var replay = replay(key, command.actorId(), "START", payload);
        if (replay != null) return requiredExecution(replay.executionId());
        if (store.hasInProgress(studentId)) throw failure(WorkoutExecutionError.ACTIVE_WORKOUT_EXECUTION_EXISTS);
        WorkoutExecutionSnapshotUseCase.FrozenExecutionSnapshot frozen;
        try {
            frozen = snapshots.freezeForExecution(new WorkoutExecutionSnapshotUseCase.FreezeExecutionCommand(
                    command.occurrenceId(), command.actorId(), command.expectedOccurrenceVersion()));
        } catch (CannotAcquireLockException concurrentUpdate) {
            if (!isSerializationFailure(concurrentUpdate)) throw concurrentUpdate;
            throw failure(WorkoutExecutionError.WORKOUT_EXECUTION_VERSION_CONFLICT);
        }
        WorkoutExecution execution = store.create(frozen, command.actorId());
        saveReceipt(command.actorId(), key, "START", payload, command.occurrenceId(), execution,
                "SCHEDULED", frozen.frozenAt());
        record(command.actorId(), "WORKOUT_EXECUTION_STARTED", execution.id(), frozen.frozenAt());
        return execution;
    }

    @Override
    public PlannedResult skip(SkipCommand command) {
        if (command == null || command.occurrenceId() == null || command.actorId() == null
                || command.expectedOccurrenceVersion() < 0) throw invalid();
        String key = key(command.commandKey());
        UUID studentId = occurrences.studentForOccurrence(command.occurrenceId());
        store.lockStudent(studentId);
        access.requireStudentMutation(command.actorId(), studentId);
        String payload = hash("SKIP", command.occurrenceId(), command.expectedOccurrenceVersion(), command.reason());
        Receipt replay = replay(key, command.actorId(), "SKIP", payload);
        if (replay != null) return new PlannedResult(replay.plannedWorkoutId(), replay.plannedStatus(),
                replay.resultingVersion(), true);
        var result = occurrences.skip(command.occurrenceId(), command.actorId(),
                command.expectedOccurrenceVersion(), command.reason());
        Instant at = result.effectiveAt();
        store.saveReceipt(new Receipt(command.actorId(), key, "SKIP", payload, command.occurrenceId(), null,
                null, result.status(), result.version(), at, "{}", at));
        record(command.actorId(), "PLANNED_WORKOUT_SKIPPED", command.occurrenceId(), at);
        return new PlannedResult(result.occurrenceId(), result.status(), result.version(), false);
    }

    @Override
    public WorkoutExecution upsertSet(UpsertSetCommand command) {
        if (command == null || command.executionId() == null || command.exerciseExecutionId() == null
                || command.actorId() == null || command.expectedVersion() < 0 || command.set() == null) throw invalid();
        WorkoutExecution observed = requiredExecution(command.executionId());
        store.lockStudent(observed.studentId());
        access.requireStudentMutation(command.actorId(), observed.studentId());
        WorkoutExecution locked = store.lockExecution(command.executionId());
        locked.requireInProgress();
        var existing = store.findSet(command.set().clientSetId());
        if (existing.isPresent()) {
            var identity = existing.get();
            if (!identity.executionId().equals(command.executionId())
                    || !identity.exerciseId().equals(command.exerciseExecutionId()))
                throw failure(WorkoutExecutionError.WORKOUT_SET_IDENTITY_CONFLICT);
            if (sameSet(identity.set(), command.set())) return locked;
        }
        requireVersion(locked, command.expectedVersion());
        Instant at = store.databaseNow();
        if (existing.isPresent()) store.updateSet(command.executionId(), command.exerciseExecutionId(), command.set(),
                command.expectedVersion(), at);
        else store.insertSet(command.executionId(), command.exerciseExecutionId(), command.set(),
                command.expectedVersion(), at);
        record(command.actorId(), existing.isPresent() ? "WORKOUT_SET_UPDATED" : "WORKOUT_SET_CREATED",
                command.executionId(), at);
        return store.lockExecution(command.executionId());
    }

    @Override
    public WorkoutExecution substitute(SubstituteExerciseCommand command) {
        if (command == null || command.executionId() == null || command.exerciseExecutionId() == null
                || command.actorId() == null || command.actualVariationId() == null
                || command.expectedVersion() < 0) throw invalid();
        WorkoutExecution observed = requiredExecution(command.executionId());
        store.lockStudent(observed.studentId());
        access.requireStudentMutation(command.actorId(), observed.studentId());
        WorkoutExecution locked = store.lockExecution(command.executionId());
        locked.requireInProgress();
        requireVersion(locked, command.expectedVersion());
        boolean known = exercises.lockAuthoringReferences(java.util.List.of(command.actualVariationId())).stream()
                .anyMatch(reference -> reference.variationId().equals(command.actualVariationId()));
        if (!known) throw invalid();
        Instant at = store.databaseNow();
        store.substitute(command.executionId(), command.exerciseExecutionId(), command.actualVariationId(),
                command.reason(), command.expectedVersion(), at);
        record(command.actorId(), "WORKOUT_EXERCISE_SUBSTITUTED", command.executionId(), at);
        return store.lockExecution(command.executionId());
    }

    @Override public WorkoutExecution complete(TerminalCommand command) { return terminal(command, false); }
    @Override public WorkoutExecution abort(TerminalCommand command) { return terminal(command, true); }

    private WorkoutExecution terminal(TerminalCommand command, boolean abort) {
        if (command == null || command.executionId() == null || command.actorId() == null
                || command.expectedVersion() < 0) throw invalid();
        if (command.overallRpe() != null && (command.overallRpe().compareTo(BigDecimal.ONE) < 0
                || command.overallRpe().compareTo(BigDecimal.TEN) > 0)) throw invalid();
        String name = abort ? "ABORT" : "COMPLETE";
        String key = key(command.commandKey());
        WorkoutExecution observed = requiredExecution(command.executionId());
        store.lockStudent(observed.studentId());
        access.requireStudentMutation(command.actorId(), observed.studentId());
        String payload = hash(name, command.executionId(), command.expectedVersion(), command.overallRpe(),
                command.sessionNote());
        Receipt replay = replay(key, command.actorId(), name, payload);
        if (replay != null) return requiredExecution(replay.executionId());
        long occurrenceVersion = occurrences.lockForExecutionMutation(observed.plannedWorkoutId(), command.actorId());
        WorkoutExecution locked = lockExecutionOrConflict(command.executionId());
        requireVersion(locked, command.expectedVersion());
        WorkoutExecutionStatus target;
        if (abort) {
            locked.requireAbortable();
            target = WorkoutExecutionStatus.ABORTED;
        } else target = locked.deriveCompletion();
        Instant at = store.databaseNow();
        store.terminal(locked.id(), locked.status(), target, command.actorId(), command.expectedVersion(),
                command.overallRpe(), command.sessionNote(), at);
        var planned = occurrences.synchronizeTerminal(locked.plannedWorkoutId(), command.actorId(), occurrenceVersion,
                target, at);
        WorkoutExecution result = requiredExecution(locked.id());
        saveReceipt(command.actorId(), key, name, payload, locked.plannedWorkoutId(), result, planned.status(), at);
        record(command.actorId(), "WORKOUT_EXECUTION_" + target.name(), result.id(), at);
        return result;
    }

    @Override
    public WorkoutExecution logUnplanned(UnplannedLogCommand command) {
        if (command == null || command.actorId() == null || command.performedDate() == null
                || command.exercises() == null || command.exercises().isEmpty()
                || command.exercises().size() > 50) throw invalid();
        if (command.durationMinutes() != null && (command.durationMinutes() < 1 || command.durationMinutes() > 600))
            throw invalid();
        validateRpe(command.overallRpe());
        String key = key(command.commandKey());
        ZoneId zone = parseZone(command.timezone());
        validateUnplannedExercises(command.exercises());

        store.lockStudent(command.actorId());
        access.requireStudentMutation(command.actorId(), command.actorId());
        String payload = hash("LOG_UNPLANNED", command.performedDate(), zone.getId(), command.durationMinutes(),
                command.overallRpe(), command.sessionNote(), hashUnplannedExercises(command.exercises()));
        Receipt replay = replay(key, command.actorId(), "LOG_UNPLANNED", payload);
        if (replay != null) return requiredExecution(replay.executionId());

        Instant now = store.databaseNow();
        LocalDate today = now.atZone(zone).toLocalDate();
        if (command.performedDate().isAfter(today)) {
            throw failure(WorkoutExecutionError.FUTURE_WORKOUT_EXECUTION_NOT_ALLOWED);
        }

        Set<UUID> variationIds = new LinkedHashSet<>();
        Set<String> unitCodes = new LinkedHashSet<>();
        for (UnplannedExerciseInput ex : command.exercises()) {
            variationIds.add(ex.variationId());
            for (ActualSetInput s : ex.sets()) collectUnitCode(s, unitCodes);
        }
        requireKnownVariations(variationIds);
        Map<String, MeasurementUnitReferenceQuery.UnitDetails> resolvedUnits = resolveUnits(unitCodes);

        long durationSeconds = (command.durationMinutes() == null ? 45L : command.durationMinutes()) * 60L;
        Instant startOfDay = command.performedDate().atStartOfDay(zone).toInstant();
        Instant performedEnd;
        Instant performedStart;
        if (command.performedDate().equals(today)) {
            performedEnd = now.isAfter(startOfDay.plusSeconds(60)) ? now : startOfDay.plusSeconds(60);
            Instant candidate = performedEnd.minusSeconds(durationSeconds);
            performedStart = candidate.isBefore(startOfDay) ? startOfDay : candidate;
        } else {
            performedStart = command.performedDate().atTime(12, 0).atZone(zone).toInstant();
            performedEnd = performedStart.plusSeconds(durationSeconds);
        }

        List<UnplannedExerciseCreate> exerciseCreates = new ArrayList<>();
        int seq = 1;
        for (UnplannedExerciseInput ex : command.exercises()) {
            List<SetExecution> sets = new ArrayList<>();
            int setNum = 1;
            for (ActualSetInput s : ex.sets()) {
                sets.add(buildSetExecution(null, setNum++, s, resolvedUnits));
            }
            exerciseCreates.add(new UnplannedExerciseCreate(ex.variationId(), seq++, blankToNull(ex.note()), sets));
        }

        WorkoutExecution created = store.createUnplanned(new UnplannedExecutionCreate(
                command.actorId(), command.actorId(), performedStart, performedEnd,
                command.overallRpe(), blankToNull(command.sessionNote()), exerciseCreates, now));
        store.saveReceipt(new Receipt(command.actorId(), key, "LOG_UNPLANNED", payload, null,
                created.id(), created.status().name(), null, created.version(), now, "{}", now));
        record(command.actorId(), "WORKOUT_EXECUTION_UNPLANNED_LOGGED", created.id(), now);
        return created;
    }

    @Override
    public WorkoutExecution quickComplete(QuickCompleteCommand command) {
        if (command == null || command.occurrenceId() == null || command.actorId() == null
                || command.expectedOccurrenceVersion() < 0 || command.mode() == null) throw invalid();
        validateRpe(command.overallRpe());
        String key = key(command.commandKey());
        ZoneId zone = parseZone(command.timezone());
        if (command.mode() == QuickCompleteMode.MODIFIED) {
            if (command.exercises() == null || command.exercises().isEmpty()) throw invalid();
            validateQuickExercises(command.exercises(), true);
        } else if (command.exercises() != null && !command.exercises().isEmpty()) {
            validateQuickExercises(command.exercises(), false);
        }

        UUID studentId = occurrences.studentForOccurrence(command.occurrenceId());
        store.lockStudent(studentId);
        access.requireStudentMutation(command.actorId(), studentId);
        String payload = hash("QUICK_COMPLETE", command.occurrenceId(), command.expectedOccurrenceVersion(),
                command.mode().name(), zone.getId(), command.overallRpe(), command.sessionNote(),
                hashQuickExercises(command.exercises()));
        Receipt replay = replay(key, command.actorId(), "QUICK_COMPLETE", payload);
        if (replay != null) return requiredExecution(replay.executionId());
        if (store.hasInProgress(studentId)) throw failure(WorkoutExecutionError.ACTIVE_WORKOUT_EXECUTION_EXISTS);

        WorkoutExecutionSnapshotUseCase.FrozenExecutionSnapshot frozen;
        try {
            frozen = snapshots.freezeForExecution(new WorkoutExecutionSnapshotUseCase.FreezeExecutionCommand(
                    command.occurrenceId(), command.actorId(), command.expectedOccurrenceVersion()));
        } catch (CannotAcquireLockException concurrentUpdate) {
            if (!isSerializationFailure(concurrentUpdate)) throw concurrentUpdate;
            throw failure(WorkoutExecutionError.WORKOUT_EXECUTION_VERSION_CONFLICT);
        }

        Instant now = store.databaseNow();
        LocalDate today = now.atZone(zone).toLocalDate();
        if (frozen.plannedStartAt() != null && frozen.plannedStartAt().atZone(zone).toLocalDate().isAfter(today)) {
            throw failure(WorkoutExecutionError.FUTURE_WORKOUT_EXECUTION_NOT_ALLOWED);
        }

        WorkoutExecution execution = store.create(frozen, command.actorId());
        long version = execution.version();
        long occurrenceVersion = occurrences.lockForExecutionMutation(command.occurrenceId(), command.actorId());

        Map<UUID, QuickExerciseInput> byPrescription = new LinkedHashMap<>();
        List<QuickExerciseInput> extraExercises = new ArrayList<>();
        Set<UUID> requestedVariations = new LinkedHashSet<>();
        Set<String> unitCodes = new LinkedHashSet<>();
        if (command.exercises() != null) {
            for (QuickExerciseInput ex : command.exercises()) {
                if (ex.sourcePrescriptionId() != null) {
                    if (byPrescription.put(ex.sourcePrescriptionId(), ex) != null) throw invalid();
                } else {
                    if (command.mode() == QuickCompleteMode.AS_PLANNED) throw invalid();
                    extraExercises.add(ex);
                }
                if (ex.actualVariationId() != null) requestedVariations.add(ex.actualVariationId());
                if (ex.sets() != null) {
                    for (ActualSetInput s : ex.sets()) collectUnitCode(s, unitCodes);
                }
            }
        }
        Set<UUID> frozenPrescriptionIds = new HashSet<>();
        for (ExerciseExecution ex : execution.exercises()) frozenPrescriptionIds.add(ex.sourcePrescriptionId());
        if (!frozenPrescriptionIds.containsAll(byPrescription.keySet())) throw invalid();
        requireKnownVariations(requestedVariations);
        Map<String, MeasurementUnitReferenceQuery.UnitDetails> resolvedUnits = resolveUnits(unitCodes);

        Instant at = now;
        int maxSeq = execution.exercises().stream().mapToInt(ExerciseExecution::sequenceNumber).max().orElse(0);
        for (ExerciseExecution ex : execution.exercises()) {
            QuickExerciseInput input = byPrescription.get(ex.sourcePrescriptionId());
            if (command.mode() == QuickCompleteMode.AS_PLANNED) {
                int baselineCount = ex.baselineSetCount();
                List<ActualSetInput> providedSets = input != null ? input.sets() : List.of();
                for (int setNum = 1; setNum <= baselineCount; setNum++) {
                    SetExecution set;
                    if (setNum <= providedSets.size()) {
                        set = buildSetExecution(setNum, setNum, providedSets.get(setNum - 1), resolvedUnits);
                    } else {
                        Integer exactReps = Objects.equals(ex.targetRepsMin(), ex.targetRepsMax())
                                ? ex.targetRepsMin() : null;
                        set = new SetExecution(null, UUID.randomUUID(), setNum, setNum, "WORKING", "COMPLETED",
                                exactReps, ex.targetLoad(), ex.loadUnitId(), ex.durationSeconds(),
                                ex.distanceValue(), ex.distanceUnitId(), ex.targetRpe(), ex.targetRir(),
                                ex.tempo(), ex.restSeconds(), null);
                    }
                    store.insertSet(execution.id(), ex.id(), set, version++, at);
                }
            } else if (input != null) {
                if (input.actualVariationId() != null && !input.actualVariationId().equals(ex.prescribedVariationId())) {
                    store.substitute(execution.id(), ex.id(), input.actualVariationId(),
                            blankToNull(input.substitutionReason()), version++, at);
                }
                int baselineCount = ex.baselineSetCount();
                List<ActualSetInput> sets = input.sets();
                int totalSets = Math.max(baselineCount, sets.size());
                for (int idx = 0; idx < totalSets; idx++) {
                    int setNum = idx + 1;
                    Integer baselineNum = setNum <= baselineCount ? setNum : null;
                    SetExecution set;
                    if (idx < sets.size()) {
                        set = buildSetExecution(baselineNum, setNum, sets.get(idx), resolvedUnits);
                    } else {
                        set = new SetExecution(null, UUID.randomUUID(), baselineNum, setNum, "WORKING", "SKIPPED",
                                null, null, null, null, null, null, null, null, null, null, null);
                    }
                    store.insertSet(execution.id(), ex.id(), set, version++, at);
                }
            } else {
                int baselineCount = ex.baselineSetCount();
                for (int setNum = 1; setNum <= baselineCount; setNum++) {
                    SetExecution skipped = new SetExecution(null, UUID.randomUUID(), setNum, setNum,
                            "WORKING", "SKIPPED", null, null, null, null, null, null, null, null, null, null, null);
                    store.insertSet(execution.id(), ex.id(), skipped, version++, at);
                }
            }
        }

        for (QuickExerciseInput extra : extraExercises) {
            if (extra.actualVariationId() == null || extra.sets() == null || extra.sets().isEmpty()) throw invalid();
            UUID extraExerciseId = store.insertExtraExercise(execution.id(), extra.actualVariationId(),
                    ++maxSeq, blankToNull(extra.note()), version++, at);
            int setNum = 1;
            for (ActualSetInput s : extra.sets()) {
                store.insertSet(execution.id(), extraExerciseId, buildSetExecution(null, setNum++, s, resolvedUnits),
                        version++, at);
            }
        }

        WorkoutExecution locked = lockExecutionOrConflict(execution.id());
        WorkoutExecutionStatus target = locked.deriveCompletion();
        store.terminal(locked.id(), locked.status(), target, command.actorId(), locked.version(),
                command.overallRpe(), blankToNull(command.sessionNote()), at);
        var planned = occurrences.synchronizeTerminal(locked.plannedWorkoutId(), command.actorId(),
                occurrenceVersion, target, at);
        WorkoutExecution result = requiredExecution(locked.id());
        saveReceipt(command.actorId(), key, "QUICK_COMPLETE", payload, locked.plannedWorkoutId(),
                result, planned.status(), at);
        record(command.actorId(), "WORKOUT_EXECUTION_QUICK_" + target.name(), result.id(), at);
        return result;
    }

    private static ZoneId parseZone(String timezone) {
        String raw = timezone == null || timezone.isBlank() ? DEFAULT_TIMEZONE : timezone.trim();
        try {
            return ZoneId.of(raw);
        } catch (DateTimeException invalid) {
            throw invalid();
        }
    }

    private static void validateRpe(BigDecimal rpe) {
        if (rpe != null && (rpe.compareTo(BigDecimal.ONE) < 0 || rpe.compareTo(BigDecimal.TEN) > 0)) {
            throw invalid();
        }
    }

    private static void validateUnplannedExercises(List<UnplannedExerciseInput> list) {
        boolean anyCompleted = false;
        for (UnplannedExerciseInput ex : list) {
            if (ex == null || ex.variationId() == null || ex.sets() == null || ex.sets().isEmpty()
                    || ex.sets().size() > 30) throw invalid();
            for (ActualSetInput s : ex.sets()) {
                if (s == null || s.setNumber() < 1) throw invalid();
                String completion = s.completionStatus() == null || s.completionStatus().isBlank()
                        ? "COMPLETED" : s.completionStatus().trim();
                if ("COMPLETED".equals(completion)) {
                    if (s.repetitions() == null && s.durationSeconds() == null
                            && s.distanceValue() == null && s.loadValue() == null) {
                        throw invalid();
                    }
                    anyCompleted = true;
                }
            }
        }
        if (!anyCompleted) throw invalid();
    }

    private static void validateQuickExercises(List<QuickExerciseInput> list, boolean requireCompletedSet) {
        boolean anyCompleted = false;
        for (QuickExerciseInput ex : list) {
            if (ex == null || ex.sets() == null || ex.sets().size() > 30) throw invalid();
            if (ex.sourcePrescriptionId() == null && (ex.actualVariationId() == null || ex.sets().isEmpty())) {
                throw invalid();
            }
            for (ActualSetInput s : ex.sets()) {
                if (s == null || s.setNumber() < 1) throw invalid();
                String completion = s.completionStatus() == null || s.completionStatus().isBlank()
                        ? "COMPLETED" : s.completionStatus().trim();
                if ("COMPLETED".equals(completion)) anyCompleted = true;
            }
        }
        if (requireCompletedSet && !anyCompleted) throw invalid();
    }

    private void requireKnownVariations(Set<UUID> variationIds) {
        if (variationIds.isEmpty()) return;
        Set<UUID> known = new HashSet<>();
        for (var ref : exercises.lockAuthoringReferences(variationIds)) known.add(ref.variationId());
        if (!known.containsAll(variationIds)) throw invalid();
    }

    private Map<String, MeasurementUnitReferenceQuery.UnitDetails> resolveUnits(Set<String> codes) {
        if (codes.isEmpty()) return Map.of();
        Map<String, MeasurementUnitReferenceQuery.UnitDetails> map = units.resolveByCodes(codes);
        if (!map.keySet().containsAll(codes)) throw invalid();
        return map;
    }

    private static void collectUnitCode(ActualSetInput s, Set<String> codes) {
        if (s != null && s.loadValue() != null) {
            codes.add(s.loadUnitCode() == null || s.loadUnitCode().isBlank()
                    ? "KG" : s.loadUnitCode().trim().toUpperCase(Locale.ROOT));
        }
    }

    private static SetExecution buildSetExecution(Integer baselineSetNumber, int setNumber, ActualSetInput in,
                                                  Map<String, MeasurementUnitReferenceQuery.UnitDetails> unitMap) {
        String setType = in.setType() == null || in.setType().isBlank() ? "WORKING" : in.setType().trim();
        String completion = in.completionStatus() == null || in.completionStatus().isBlank()
                ? "COMPLETED" : in.completionStatus().trim();
        Short loadUnitId = null;
        if (in.loadValue() != null) {
            String code = in.loadUnitCode() == null || in.loadUnitCode().isBlank()
                    ? "KG" : in.loadUnitCode().trim().toUpperCase(Locale.ROOT);
            var unit = unitMap.get(code);
            if (unit == null) throw invalid();
            loadUnitId = unit.id();
        }
        return new SetExecution(null, UUID.randomUUID(), baselineSetNumber, setNumber, setType, completion,
                in.repetitions(), in.loadValue(), loadUnitId, in.durationSeconds(), in.distanceValue(),
                null, in.rpe(), null, null, null, blankToNull(in.note()));
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static String hashUnplannedExercises(List<UnplannedExerciseInput> list) {
        StringBuilder sb = new StringBuilder();
        for (var ex : list) {
            sb.append(ex.variationId()).append('|').append(ex.note()).append('[');
            appendSets(sb, ex.sets());
            sb.append("];");
        }
        return sb.toString();
    }

    private static String hashQuickExercises(List<QuickExerciseInput> list) {
        if (list == null || list.isEmpty()) return "[]";
        StringBuilder sb = new StringBuilder();
        for (var ex : list) {
            sb.append(ex.sourcePrescriptionId()).append('|').append(ex.actualVariationId()).append('|')
                    .append(ex.substitutionReason()).append('|').append(ex.note()).append('[');
            if (ex.sets() != null) appendSets(sb, ex.sets());
            sb.append("];");
        }
        return sb.toString();
    }

    private static void appendSets(StringBuilder sb, List<ActualSetInput> sets) {
        for (var s : sets) {
            sb.append(s.setNumber()).append(':').append(s.setType()).append(':').append(s.completionStatus())
                    .append(':').append(s.repetitions()).append(':').append(s.loadValue())
                    .append(':').append(s.loadUnitCode()).append(':').append(s.durationSeconds())
                    .append(':').append(s.distanceValue()).append(':').append(s.rpe()).append(':').append(s.note())
                    .append(',');
        }
    }

    private Receipt replay(String key, UUID actor, String name, String payload) {
        var receipt = store.lockReceipt(actor, key);
        if (receipt.isEmpty()) return null;
        Receipt value = receipt.get();
        if (!name.equals(value.commandName()) || !payload.equals(value.payloadHash()))
            throw failure(WorkoutExecutionError.WORKOUT_EXECUTION_IDEMPOTENCY_CONFLICT);
        return value;
    }

    private void saveReceipt(UUID actor, String key, String name, String payload, UUID occurrence,
                             WorkoutExecution execution, String plannedStatus, Instant at) {
        store.saveReceipt(new Receipt(actor, key, name, payload, occurrence, execution.id(),
                execution.status().name(), plannedStatus, execution.version(), at, "{}", at));
    }

    private WorkoutExecution lockExecutionOrConflict(UUID executionId) {
        try {
            return store.lockExecution(executionId);
        } catch (CannotAcquireLockException concurrentUpdate) {
            if (!isSerializationFailure(concurrentUpdate)) throw concurrentUpdate;
            throw failure(WorkoutExecutionError.WORKOUT_EXECUTION_VERSION_CONFLICT);
        }
    }

    private WorkoutExecution requiredExecution(UUID id) {
        return store.find(id).orElseThrow(() -> failure(WorkoutExecutionError.WORKOUT_EXECUTION_NOT_FOUND));
    }

    private static void requireVersion(WorkoutExecution execution, long expected) {
        if (execution.version() != expected)
            throw failure(WorkoutExecutionError.WORKOUT_EXECUTION_VERSION_CONFLICT);
    }

    private static boolean sameSet(SetExecution left, SetExecution right) {
        return Objects.equals(left.clientSetId(), right.clientSetId())
                && Objects.equals(left.baselineSetNumber(), right.baselineSetNumber())
                && left.setNumber() == right.setNumber()
                && Objects.equals(left.setType(), right.setType())
                && Objects.equals(left.completionStatus(), right.completionStatus())
                && Objects.equals(left.repetitions(), right.repetitions())
                && decimal(left.loadValue(), right.loadValue()) && Objects.equals(left.loadUnitId(), right.loadUnitId())
                && Objects.equals(left.durationSeconds(), right.durationSeconds())
                && decimal(left.distanceValue(), right.distanceValue())
                && Objects.equals(left.distanceUnitId(), right.distanceUnitId())
                && decimal(left.rpe(), right.rpe()) && decimal(left.rir(), right.rir())
                && Objects.equals(left.tempo(), right.tempo())
                && Objects.equals(left.restAfterSeconds(), right.restAfterSeconds())
                && Objects.equals(left.note(), right.note());
    }

    private static boolean decimal(BigDecimal left, BigDecimal right) {
        return left == null ? right == null : right != null && left.compareTo(right) == 0;
    }

    private void record(UUID actor, String action, UUID target, Instant at) {
        audit.recordAudit(AuditRecord.builder().actorUserId(actor).actorRole("STUDENT").action(action)
                .targetType("WORKOUT_EXECUTION").targetId(target).occurredAt(at).build());
    }

    private static String key(String value) {
        if (value == null || value.isBlank() || value.length() > 120) throw invalid();
        return value.trim();
    }

    private static String hash(Object... values) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            for (Object value : values) {
                String normalized = value instanceof BigDecimal decimal ? decimal.stripTrailingZeros().toPlainString()
                        : Objects.toString(value, "<null>");
                digest.update(normalized.getBytes(StandardCharsets.UTF_8));
                digest.update((byte) 0);
            }
            return HexFormat.of().formatHex(digest.digest());
        } catch (java.security.NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static boolean isSerializationFailure(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof SQLException sql && "40001".equals(sql.getSQLState())) return true;
        }
        return false;
    }

    private static WorkoutExecutionFailure invalid() {
        return new WorkoutExecutionFailure(WorkoutExecutionError.VALIDATION_FAILED, "Invalid workout execution command");
    }
    private static WorkoutExecutionFailure failure(WorkoutExecutionError error) {
        return new WorkoutExecutionFailure(error, error.name());
    }
}
