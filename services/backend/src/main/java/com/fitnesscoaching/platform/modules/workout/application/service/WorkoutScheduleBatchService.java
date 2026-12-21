package com.fitnesscoaching.platform.modules.workout.application.service;

import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseReferenceQuery;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort;
import com.fitnesscoaching.platform.modules.workout.domain.DecisionOwnerType;
import com.fitnesscoaching.platform.modules.workout.domain.ExercisePrescription;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutSessionTemplate;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.schedule.application.port.in.ConfirmedAppointmentLinkPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutPlanPersistencePort;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutScheduleBatchPersistencePort;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutPlanStatus;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

@Service
public class WorkoutScheduleBatchService implements WorkoutScheduleBatchUseCase {
    private final WorkoutPlanPersistencePort plans;
    private final WorkoutScheduleBatchPersistencePort batches;
    private final AuditService audit;
    private final ObjectMapper mapper;
    private final ConfirmedAppointmentLinkPort appointmentLinks;

    @org.springframework.beans.factory.annotation.Autowired
    private ProgramLibraryStore programs;
    private final MonthlyPlannerReadPort library;
    private final ExerciseReferenceQuery exercises;

    public WorkoutScheduleBatchService(WorkoutPlanPersistencePort plans, WorkoutScheduleBatchPersistencePort batches,
                                       AuditService audit, ObjectMapper mapper,
                                       ConfirmedAppointmentLinkPort appointmentLinks,
                                       MonthlyPlannerReadPort library, ExerciseReferenceQuery exercises) {
        this.library = library;
        this.exercises = exercises;
        this.plans = plans; this.batches = batches; this.audit = audit; this.mapper = mapper;
        this.appointmentLinks = appointmentLinks;
    }

    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public ConfirmedBatch confirmDirect(ConfirmBatch c) {
        validateBase(c);
        UUID student = plans.findPlanStudent(c.planId());
        if (!student.equals(c.actorId())) throw fail("WORKOUT_PLAN_NOT_FOUND", 404);
        plans.lockStudentAndActor(student, c.actorId());
        String hash = hash(c);
        var prior = batches.lockReceipt(c.actorId(), c.commandKey());
        if (prior.isPresent()) {
            if (!"CONFIRM_DIRECT".equals(prior.get().commandName()) || !hash.equals(prior.get().payloadHash()))
                throw fail("WORKOUT_SCHEDULE_IDEMPOTENCY_CONFLICT", 409);
            return fromJson(prior.get().responseJson()).asReplay();
        }
        ConfirmedBatch result = materialize(c, student, "STUDENT_DIRECT", null, null);
        batches.saveReceipt(c.actorId(), c.commandKey(), hash, result.batchId(), json(result), result.confirmedAt());
        return result;
    }

    @Override public UUID studentForPlan(UUID planId) {
        if (planId == null) throw fail("WORKOUT_PLAN_NOT_FOUND", 404);
        return plans.findPlanStudent(planId);
    }

    @Override public void lockStudentAndActor(UUID studentId, UUID actorId) {
        plans.lockStudentAndActor(studentId, actorId);
    }

    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public Source inspectProposalSource(ConfirmBatch c) {
        validateBase(c);
        UUID student = plans.findPlanStudent(c.planId());
        plans.lockStudentAndActor(student, c.actorId());
        var plan = plans.lockPlan(c.planId());
        var open = plans.lockOpenVersion(c.planId());
        Instant at = plans.databaseNow();
        checkedVersion(c, plan, open, at, c.actorId());
        List<ConfirmedItem> inspected = resolveItems(c, open.id(), at, false, true);
        validateInternalOverlap(inspected);
        Map<UUID, Item> byId = new HashMap<>();
        c.items().forEach(item -> byId.put(item.clientItemId(), item));
        Map<UUID, Long> observed = new HashMap<>();
        Set<UUID> appointmentIds = new HashSet<>();
        for (ConfirmedItem item : inspected.stream().filter(i -> byId.get(i.clientItemId()).appointmentId() != null)
                .sorted(Comparator.comparing(i -> byId.get(i.clientItemId()).appointmentId())).toList()) {
            Item proposed = byId.get(item.clientItemId());
            if (proposed.observedAppointmentVersion() != null || !appointmentIds.add(proposed.appointmentId()))
                throw fail("VALIDATION_FAILED", 400, item.clientItemId());
            Long version = appointmentLinks.observeProposalCandidate(proposed.appointmentId(), student,
                    c.actorId(), plan.coachingPeriodId(), item.plannedStartAt(), item.plannedEndAt());
            if (version == null)
                throw fail("WORKOUT_SCHEDULE_APPOINTMENT_NOT_QUALIFYING", 409, item.clientItemId());
            observed.put(item.clientItemId(), version);
        }
        return new Source(open.id(), open.versionNumber(), Map.copyOf(observed));
    }

    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public ConfirmedBatch confirmProposal(ConfirmBatch c, UUID proposalId, UUID trainerId) {
        validateBase(c);
        if (proposalId == null || trainerId == null) throw fail("VALIDATION_FAILED", 400);
        UUID student = plans.findPlanStudent(c.planId());
        if (!student.equals(c.actorId())) throw fail("WORKOUT_PLAN_NOT_FOUND", 404);
        plans.lockStudentAndActor(student, c.actorId());
        return materialize(c, student, "TRAINER_PROPOSAL", proposalId, trainerId);
    }

    @Override
    public List<ConfirmedItem> inspectAcceptance(ConfirmBatch c, UUID trainerId) {
        validateBase(c);
        var plan = plans.lockPlan(c.planId());
        var open = plans.lockOpenVersion(c.planId());
        Instant now = plans.databaseNow();
        checkedVersion(c, plan, open, now, trainerId);
        var rows = resolveItems(c, open.id(), now, true, true);
        validateInternalOverlap(rows);
        var items = new HashMap<UUID, Item>();
        c.items().forEach(i -> items.put(i.clientItemId(), i));
        for (var row : rows.stream().filter(r -> items.get(r.clientItemId()).appointmentId() != null)
                .sorted(Comparator.comparing(r -> items.get(r.clientItemId()).appointmentId())).toList()) {
            var item = items.get(row.clientItemId());
            if (item.observedAppointmentVersion() == null || !appointmentLinks.lockQualifyingProposal(
                    item.appointmentId(), item.observedAppointmentVersion(), c.actorId(), trainerId,
                    plan.coachingPeriodId(), row.plannedStartAt(), row.plannedEndAt()))
                throw fail("WORKOUT_SCHEDULE_APPOINTMENT_NOT_QUALIFYING", 409, item.clientItemId());
        }
        return rows;
    }

    private ConfirmedBatch materialize(ConfirmBatch c, UUID student, String source,
                                       UUID proposalId, UUID trainerId) {
        return materialize(c, student, source, proposalId, trainerId, false);
    }

    @Override public boolean isProgram(ConfirmBatch c, UUID trainer) {
        var plan = plans.lockPlan(c.planId());
        if (!plans.isProposalSource(c.sourcePlanVersionId(), trainer, plan.coachingPeriodId())) return false;
        if (!plans.findPlanStudent(c.planId()).equals(c.actorId())) throw fail("WORKOUT_PLAN_NOT_FOUND", 404);
        checkedVersion(c, plan, plans.lockOpenVersion(c.planId()), plans.databaseNow(), trainer);
        return true;
    }

    @Override public List<ConfirmedItem> inspectProgram(ConfirmBatch c, UUID trainer) {
        validateBase(c);
        if (!isProgram(c, trainer)) throw fail("WORKOUT_SCHEDULE_SOURCE_MISMATCH", 409);
        var rows = resolveItems(c, c.sourcePlanVersionId(), plans.databaseNow(), true, true, true);
        validateInternalOverlap(rows);
        return rows;
    }

    @Override public ConfirmedBatch applyProgram(ConfirmBatch c, UUID proposalId, UUID trainer) {
        if (!isProgram(c, trainer)) throw fail("WORKOUT_SCHEDULE_SOURCE_MISMATCH", 409);
        return materialize(c, c.actorId(), "TRAINER_PROPOSAL", proposalId, trainer, true);
    }

    private ConfirmedBatch materialize(ConfirmBatch c, UUID student, String source,
                                       UUID proposalId, UUID trainerId, boolean libraryApply) {
        var plan = plans.lockPlan(c.planId());
        var open = plans.lockOpenVersion(c.planId());
        Instant at = plans.databaseNow();
        checkedVersion(c, plan, open, at, trainerId);
        if (batches.hasScheduledUnknownEnd(student))
            throw fail("WORKOUT_SCHEDULE_EXISTING_END_UNKNOWN", 409);
        List<ConfirmedItem> created = resolveItems(c, open.id(), at, true, proposalId != null && trainerId != null, libraryApply);
        validateInternalOverlap(created);
        for (ConfirmedItem item : created) {
            if (proposalId != null && library.hasPersonalWorkoutStart(student, item.plannedStartAt(), item.plannedEndAt()))
                throw fail("WORKOUT_SCHEDULE_OVERLAP", 409, item.clientItemId());
            if (batches.hasSourceInstant(student, item.planSessionId(), item.plannedStartAt()))
                throw fail("WORKOUT_SCHEDULE_DUPLICATE", 409, item.clientItemId());
            if (batches.hasScheduledOverlap(student, item.plannedStartAt(), item.plannedEndAt()))
                throw fail("WORKOUT_SCHEDULE_OVERLAP", 409, item.clientItemId());
        }
        Map<UUID, Item> sourceItems = new HashMap<>();
        for (Item item : c.items()) sourceItems.put(item.clientItemId(), item);
        List<ConfirmedItem> coached = created.stream()
                .filter(item -> sourceItems.get(item.clientItemId()).appointmentId() != null)
                .sorted(Comparator.comparing(item -> sourceItems.get(item.clientItemId()).appointmentId()))
                .toList();
        Set<UUID> appointmentIds = new HashSet<>();
        for (ConfirmedItem item : coached) {
            UUID appointmentId = sourceItems.get(item.clientItemId()).appointmentId();
            Item proposed = sourceItems.get(item.clientItemId());
            boolean qualifies = "TRAINER_PROPOSAL".equals(source)
                    ? proposed.observedAppointmentVersion() != null
                        && appointmentLinks.lockQualifyingProposal(appointmentId,
                            proposed.observedAppointmentVersion(), student, trainerId,
                            plan.coachingPeriodId(), item.plannedStartAt(), item.plannedEndAt())
                    : appointmentLinks.lockQualifying(appointmentId, student,
                        plan.coachingPeriodId(), item.plannedStartAt(), item.plannedEndAt());
            if (!appointmentIds.add(appointmentId) || !qualifies)
                throw fail("WORKOUT_SCHEDULE_APPOINTMENT_NOT_QUALIFYING", 409, item.clientItemId());
        }
        ConfirmedBatch result = new ConfirmedBatch(UUID.randomUUID(), student, c.planId(), open.id(),
                open.versionNumber(), c.weekAnchorDate(), c.timezone(), source, proposalId, c.actorId(),
                at, List.copyOf(created), false);
        batches.saveBatch(result);
        for (ConfirmedItem item : created) {
            try { batches.saveOccurrence(result, item, plan.coachingPeriodId()); }
            catch (DataIntegrityViolationException race) {
                String detail = race.getMostSpecificCause().getMessage();
                if (detail != null && detail.contains("uq_workout_schedule_new_source_instant"))
                    throw fail("WORKOUT_SCHEDULE_DUPLICATE", 409, item.clientItemId());
                if (detail != null && detail.contains("ex_workout_schedule_new_occupied_range"))
                    throw fail("WORKOUT_SCHEDULE_OVERLAP", 409, item.clientItemId());
                throw race;
            }
            UUID appointmentId = sourceItems.get(item.clientItemId()).appointmentId();
            if (appointmentId == null && "COACH_REQUIRED".equals(item.supervisionRequirement())
                    && !appointmentLinks.reserveSupervision(student, trainerId, plan.coachingPeriodId(),
                            item.occurrenceId(), item.plannedStartAt(), item.plannedEndAt(), c.timezone(),
                            item.localStart(), item.localEnd(), item.startUtcOffset(), item.endUtcOffset()))
                throw fail("WORKOUT_SCHEDULE_OVERLAP", 409, item.clientItemId());
            if (appointmentId != null && !appointmentLinks.link(appointmentId, item.occurrenceId()))
                throw fail("WORKOUT_SCHEDULE_APPOINTMENT_NOT_QUALIFYING", 409, item.clientItemId());
        }
        audit.recordAudit(AuditRecord.builder().actorUserId(c.actorId()).actorRole("STUDENT")
                .action("WORKOUT_SCHEDULE_BATCH_CONFIRMED").targetType("WORKOUT_SCHEDULE_BATCH")
                .targetId(result.batchId()).beforeDataJson("{}")
                .afterDataJson(trainerId == null ? "{}" : json(Map.of("proposalId", proposalId, "trainerId", trainerId)))
                .occurredAt(at).build());
        return result;
    }

    private static void validateInternalOverlap(List<ConfirmedItem> created) {
        List<ConfirmedItem> ordered = created.stream().sorted(Comparator.comparing(ConfirmedItem::plannedStartAt)).toList();
        for (int i = 1; i < ordered.size(); i++)
            if (ordered.get(i).plannedStartAt().isBefore(ordered.get(i - 1).plannedEndAt()))
                throw fail("WORKOUT_SCHEDULE_OVERLAP", 409, ordered.get(i).clientItemId());
    }

    @Override
    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public ConfirmBatch snapshot(UUID actor, UUID student, UUID period, UUID templateId, long version,
                                 String timezone, List<TemplateSlot> slots, String key,
                                 LocalDate origin, LocalDate startDate, LocalDate endExclusive) {
        var template = library.findOwnedTemplate(actor, templateId)
                .orElseThrow(() -> fail("WORKOUT_PLAN_NOT_FOUND", 404));
        if (template.version() != version) throw fail("WORKOUT_SCHEDULE_PLAN_VERSION_STALE", 409);
        if (slots == null || slots.isEmpty() || slots.stream().anyMatch(slot -> slot == null ||
                slot.day() == null || slot.localStart() == null || slot.localEnd() == null) ||
                slots.stream().map(slot -> Arrays.asList(slot.day(), slot.sessionId())).distinct().count() != slots.size())
            throw fail("VALIDATION_FAILED", 400);
        if (origin != null || startDate != null || endExclusive != null) {
            if (origin == null || template.startDate() == null || template.endExclusive() == null
                    || !"DATED_RANGE".equals(template.templateKind()))
                throw fail("WORKOUT_SCHEDULE_INVALID_RANGE", 400);
            long length = ChronoUnit.DAYS.between(template.startDate(), template.endExclusive());
            LocalDate first = origin, end = origin.plusDays(length);
            for (TemplateSlot slot : slots) {
                LocalDate day = slot.localStart().toLocalDate();
                if (day.isBefore(first)) first = day;
                if (!day.isBefore(end)) end = day.plusDays(1);
            }
            if (!first.equals(startDate) || !end.equals(endExclusive))
                throw fail("WORKOUT_SCHEDULE_INVALID_RANGE", 400);
        }
        var anchor = slots.stream().map(slot -> slot.localStart().toLocalDate()).min(LocalDate::compareTo)
                .orElseThrow().with(java.time.temporal.TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        List<WorkoutSessionTemplate> sessions = new ArrayList<>();
        var frozen = new ArrayList<List<MonthlyPlannerReadPort.PlannerExerciseSnapshot>>();
        Set<UUID> variations = new LinkedHashSet<>();
        Map<UUID, UUID> defaults = new HashMap<>();
        for (var slot : slots) {
            var day = template.days().get(slot.day());
            if (day == null || day.exercises().isEmpty()) throw fail("VALIDATION_FAILED", 400);
            List<ExercisePrescription> targets = new ArrayList<>();
            var groups = day.workoutSessions() == null ? List.<String>of() :
                    day.workoutSessions().stream().map(group -> group.id()).toList();
            if (slot.sessionId() != null && !groups.contains(slot.sessionId())) throw fail("VALIDATION_FAILED", 400);
            var selected = day.exercises().stream().filter(ex -> slot.sessionId() == null
                    ? ex.sessionId() == null || !groups.contains(ex.sessionId())
                    : slot.sessionId().equals(ex.sessionId()))
                    .sorted(java.util.Comparator.comparingInt(ex -> ex.order() == null ? Integer.MAX_VALUE : ex.order())).toList();
            frozen.add(selected);
            if (selected.isEmpty()) throw fail("VALIDATION_FAILED", 400);
            for (var exercise : selected) {
                UUID variation;
                try {
                    if ("CUSTOM".equals(exercise.source())) throw fail("WORKOUT_PLAN_EXERCISE_UNAVAILABLE", 409);
                    variation = exercise.catalogVariationId() != null ? UUID.fromString(exercise.catalogVariationId())
                            : defaults.computeIfAbsent(UUID.fromString(Objects.toString(exercise.id(), "")),
                                id -> exercises.plannerVariation(id)
                                    .orElseThrow(() -> fail("WORKOUT_PLAN_EXERCISE_UNAVAILABLE", 409)));
                }
                catch (IllegalArgumentException e) { throw fail("WORKOUT_PLAN_EXERCISE_UNAVAILABLE", 409); }
                variations.add(variation);
                String instructions = java.util.stream.Stream.of(exercise.name(), exercise.variantLabel(),
                        exercise.sets() == null || exercise.sets().isBlank() ? null : exercise.sets() + " hiệp",
                        exercise.count(), exercise.time(), exercise.load(), exercise.loadUnit(),
                        exercise.loadGuidance(), exercise.notes()).filter(v -> v != null && !v.isBlank())
                        .collect(java.util.stream.Collectors.joining(" · "));
                boolean timed = "seconds".equals(exercise.kind());
                Integer reps = timed ? null : positiveInteger(exercise.count());
                targets.add(new ExercisePrescription(null, variation, targets.size() + 1,
                        positiveInteger(exercise.sets()), reps, reps, null, exercise.restSeconds(),
                        timed ? positiveInteger(exercise.count()) : null, instructions));
            }
            LocalDate date = slot.localStart().toLocalDate();
            String title = day.title() == null || day.title().isBlank() ? template.name() : day.title();
            sessions.add(new WorkoutSessionTemplate(null, 1 + Math.toIntExact(ChronoUnit.WEEKS.between(anchor, date)),
                    date.getDayOfWeek().getValue(), sessions.size() + 1, title, null, null, null, targets));
        }
        if (exercises.lockAuthoringReferences(List.copyOf(variations)).size() != variations.size())
            throw fail("WORKOUT_PLAN_EXERCISE_UNAVAILABLE", 409);
        Instant now = plans.databaseNow();
        var source = plans.createDraft(student, period, actor, DecisionOwnerType.TRAINER,
                template.name(), null, now, sessions);
        var ids = plans.sealProposalSource(source, actor, now);
        List<Item> items = new ArrayList<>();
        for (int i = 0; i < slots.size(); i++) {
            programs.freeze(ids.get(i), frozen.get(i));
            var slot = slots.get(i);
            var session = sessions.get(i);
            items.add(new Item(UUID.randomUUID(), ids.get(i), session.weekNumber(), session.dayNumber(),
                    session.sequenceNumber(), slot.localStart(), slot.localEnd(),
                    slot.startUtcOffset(), slot.endUtcOffset(), null));
        }
        return new ConfirmBatch(actor, source.planId(), source.versionId(), 1, anchor, timezone, items, key);
    }

    private static Integer positiveInteger(String value) {
        return value != null && value.matches("[1-9][0-9]{0,4}") ? Integer.valueOf(value) : null;
    }

    private void checkedVersion(ConfirmBatch c,
            com.fitnesscoaching.platform.modules.workout.domain.WorkoutPlan plan,
            WorkoutPlanPersistencePort.OpenVersion open, Instant at, UUID trainerId) {
        if (plan.status() != WorkoutPlanStatus.ACTIVE && (trainerId == null ||
                !plans.isProposalSource(open.id(), trainerId, plan.coachingPeriodId())))
            throw fail("WORKOUT_SCHEDULE_SOURCE_MISMATCH", 409);
        if (plan.version() != c.expectedPlanAggregateVersion())
            throw fail("WORKOUT_SCHEDULE_PLAN_VERSION_STALE", 409);
        if (!open.id().equals(c.sourcePlanVersionId())
                || !batches.isPublishedEffective(open.id(), c.planId(), at))
            throw fail("WORKOUT_SCHEDULE_PLAN_VERSION_STALE", 409);
    }

    private List<ConfirmedItem> resolveItems(ConfirmBatch c, UUID versionId, Instant at, boolean enforceFuture, boolean proposal) {
        return resolveItems(c, versionId, at, enforceFuture, proposal, false);
    }

    private List<ConfirmedItem> resolveItems(ConfirmBatch c, UUID versionId, Instant at, boolean enforceFuture,
                                             boolean proposal, boolean libraryApply) {
        ZoneId zone = zone(c.timezone());
        if (c.weekAnchorDate().getYear() < 1 || c.weekAnchorDate().getYear() > 9999
                || c.weekAnchorDate().getDayOfWeek() != DayOfWeek.MONDAY)
            throw fail("VALIDATION_FAILED", 400);
        Set<UUID> itemIds = new HashSet<>();
        Set<UUID> sessions = new HashSet<>();
        List<ConfirmedItem> created = new ArrayList<>();
        for (Item item : c.items()) {
            validateItem(item);
            if (!itemIds.add(item.clientItemId()) || !sessions.add(item.planSessionId()))
                throw fail("VALIDATION_FAILED", 400, item.clientItemId());
            var session = batches.findSession(versionId, item.planSessionId());
            if (session == null || session.weekNumber() != item.weekNumber()
                    || session.dayNumber() != item.dayNumber() || session.sequenceNumber() != item.sequenceNumber())
                throw fail("WORKOUT_SCHEDULE_SOURCE_MISMATCH", 409, item.clientItemId());
            if (!proposal && "COACH_REQUIRED".equals(session.supervision()) && item.appointmentId() == null)
                throw fail("WORKOUT_SCHEDULE_COACH_REQUIRED_UNSUPPORTED", 409, item.clientItemId());
            if (!"COACH_REQUIRED".equals(session.supervision()) && item.appointmentId() != null)
                throw fail("VALIDATION_FAILED", 400, item.clientItemId());
            LocalDate weekStart;
            try { weekStart = c.weekAnchorDate().plusWeeks(item.weekNumber() - 1L); }
            catch (DateTimeException overflow) { throw fail("VALIDATION_FAILED", 400, item.clientItemId()); }
            LocalDate date = item.localStart().toLocalDate();
            // A received program moves as one unit. Only server-rebased items may cross source weeks.
            if (libraryApply && (!"SELF_ALLOWED".equals(session.supervision()) || item.appointmentId() != null))
                throw fail("WORKOUT_SCHEDULE_SOURCE_MISMATCH", 409);
            if (!libraryApply && (date.isBefore(weekStart) || date.isAfter(weekStart.plusDays(6))))
                throw fail("VALIDATION_FAILED", 400, item.clientItemId());
            Instant start = resolveInstant(item.localStart(), item.startUtcOffset(), zone, item.clientItemId());
            Instant end = resolveInstant(item.localEnd(), item.endUtcOffset(), zone, item.clientItemId());
            if (!end.isAfter(start) || (enforceFuture && (!start.isAfter(at)
                    || start.isAfter(at.plus(90, ChronoUnit.DAYS)))))
                throw fail("VALIDATION_FAILED", 400, item.clientItemId());
            created.add(new ConfirmedItem(item.clientItemId(), UUID.randomUUID(), 0, item.planSessionId(),
                    item.weekNumber(), item.dayNumber(), item.sequenceNumber(), item.localStart(), item.localEnd(),
                    item.startUtcOffset(), item.endUtcOffset(), start, end, session.supervision()));
        }
        return created;
    }

    private static void validateBase(ConfirmBatch c) {
        if (c == null || c.actorId() == null || c.planId() == null || c.sourcePlanVersionId() == null
                || c.expectedPlanAggregateVersion() < 0 || c.weekAnchorDate() == null || c.timezone() == null
                || c.timezone().isBlank() || c.timezone().length() > 64 || c.items() == null || c.items().isEmpty()
                || c.commandKey() == null || c.commandKey().isBlank() || c.commandKey().length() > 120)
            throw fail("VALIDATION_FAILED", 400);
    }
    private static void validateItem(Item item) {
        if (item == null) throw fail("VALIDATION_FAILED", 400);
        if (item.clientItemId() == null || item.planSessionId() == null || item.weekNumber() < 1
                || item.dayNumber() < 1 || item.dayNumber() > 7 || item.sequenceNumber() < 1
                || item.localStart() == null || item.localEnd() == null
                || item.localStart().getYear() < 1 || item.localStart().getYear() > 9999
                || item.localEnd().getYear() < 1 || item.localEnd().getYear() > 9999
                || item.startUtcOffset() == null || item.endUtcOffset() == null)
            throw fail("VALIDATION_FAILED", 400, item.clientItemId());
    }
    private static ZoneId zone(String name) {
        try {
            if (!ZoneId.getAvailableZoneIds().contains(name)) throw fail("VALIDATION_FAILED", 400);
            return ZoneId.of(name);
        } catch (DateTimeException invalid) { throw fail("VALIDATION_FAILED", 400); }
    }
    static Instant resolveInstant(LocalDateTime local, String offsetText, ZoneId zone, UUID itemId) {
        try {
            if (!offsetText.matches("[+-](0\\d|1[0-4]):[0-5]\\d"))
                throw fail("VALIDATION_FAILED", 400, itemId);
            ZoneOffset offset = ZoneOffset.of(offsetText);
            if (!zone.getRules().getValidOffsets(local).contains(offset))
                throw fail("VALIDATION_FAILED", 400, itemId);
            return local.toInstant(offset).truncatedTo(ChronoUnit.MICROS);
        } catch (DateTimeException invalid) { throw fail("VALIDATION_FAILED", 400, itemId); }
    }
    private String hash(ConfirmBatch c) {
        String payload = json(List.of(c.planId(), c.sourcePlanVersionId(), c.expectedPlanAggregateVersion(),
                c.weekAnchorDate(), c.timezone(), c.items()));
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(payload.getBytes(StandardCharsets.UTF_8))); }
        catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }
    private String json(Object value) {
        try { return mapper.writeValueAsString(value); }
        catch (Exception failure) { throw new IllegalStateException("Cannot serialize schedule command", failure); }
    }
    private ConfirmedBatch fromJson(String value) {
        try { return mapper.readValue(value, ConfirmedBatch.class); }
        catch (Exception failure) { throw new IllegalStateException("Cannot read schedule receipt", failure); }
    }
    private static WorkoutScheduleFailure fail(String code, int status) {
        return new WorkoutScheduleFailure(code, status);
    }
    private static WorkoutScheduleFailure fail(String code, int status, UUID itemId) {
        return new WorkoutScheduleFailure(code, status, itemId);
    }
}
