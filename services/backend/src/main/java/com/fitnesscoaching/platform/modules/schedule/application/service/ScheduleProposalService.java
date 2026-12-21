package com.fitnesscoaching.platform.modules.schedule.application.service;

import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.notification.LifecycleNotificationWriter;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.schedule.application.port.in.ScheduleProposalUseCase;
import com.fitnesscoaching.platform.modules.schedule.application.port.out.ScheduleProposalStore;
import com.fitnesscoaching.platform.modules.student.application.port.in.StudentCapabilityQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.ConfirmBatch;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import com.fitnesscoaching.platform.modules.workout.application.port.in.PersonalScheduleReplacementUseCase;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

@Service
public class ScheduleProposalService implements ScheduleProposalUseCase {
    private final PersonalScheduleReplacementUseCase replacements;
    private final ScheduleProposalStore store;
    private final WorkoutScheduleBatchUseCase workout;
    private final CoachingAuthorityQuery coaching;
    private final StudentCapabilityQuery students;
    private final UserAccountStatusQuery accounts;
    private final AuditService audit;
    private final ObjectMapper mapper;
    private final LifecycleNotificationWriter notifications;

    public ScheduleProposalService(ScheduleProposalStore store, WorkoutScheduleBatchUseCase workout,
                                   CoachingAuthorityQuery coaching, StudentCapabilityQuery students,
                                   UserAccountStatusQuery accounts, AuditService audit, ObjectMapper mapper,
                                   LifecycleNotificationWriter notifications, PersonalScheduleReplacementUseCase replacements) {
        this.replacements = replacements;
        this.store = store; this.workout = workout; this.coaching = coaching; this.students = students;
        this.accounts = accounts; this.audit = audit; this.mapper = mapper; this.notifications = notifications;
    }

    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public CommandResult create(Create c) {
        return submit(c, null, -1, null);
    }

    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public CommandResult revise(UUID proposalId, long expectedVersion, Create c) {
        if (proposalId == null || expectedVersion < 0) throw fail("WORKOUT_SCHEDULE_VALIDATION_FAILED", 400);
        return submit(c, proposalId, expectedVersion, null);
    }

    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public CommandResult fromTemplate(FromTemplate input) {
        key(input.commandKey());
        workout.lockStudentAndActor(input.studentId(), input.trainerId());
        var authority = trainerAuthority(input.trainerId(), input.studentId(), DataAccessLevel.CONTRIBUTE, false);
        // Keep the exact pre-range receipt layout for retries from older apps.
        record Legacy(UUID trainerId, UUID studentId, UUID templateId, long templateVersion, String timezone,
                      List<WorkoutScheduleBatchUseCase.TemplateSlot> slots, String commandKey) {}
        String fingerprint = input.rangeOrigin() == null && input.startDate() == null && input.endExclusive() == null
                ? hash("TEMPLATE", new Legacy(input.trainerId(), input.studentId(), input.templateId(),
                    input.templateVersion(), input.timezone(), input.slots(), input.commandKey()))
                : hash("TEMPLATE", input);
        var prior = store.lockReceipt(input.trainerId(), input.commandKey());
        if (prior.isPresent()) return replay(prior.get(), "PROPOSE", fingerprint, CommandResult.class).asReplay();
        var source = workout.snapshot(input.trainerId(), input.studentId(), authority.periodId(), input.templateId(),
                input.templateVersion(), input.timezone(), input.slots(), input.commandKey(),
                input.rangeOrigin(), input.startDate(), input.endExclusive());
        return submit(new Create(input.trainerId(), input.studentId(), source.planId(), source.sourcePlanVersionId(),
                source.expectedPlanAggregateVersion(), source.weekAnchorDate(), input.timezone(), source.items(),
                input.commandKey(), input.startDate(), input.endExclusive()), null, -1, fingerprint);
    }

    private CommandResult submit(Create c, UUID previousId, long expectedVersion, String fingerprint) {
        if (c == null || c.trainerId() == null || c.studentId() == null || c.planId() == null
                || c.sourcePlanVersionId() == null) throw fail("WORKOUT_SCHEDULE_VALIDATION_FAILED", 400);
        key(c.commandKey());
        if (!c.studentId().equals(workout.studentForPlan(c.planId())))
            throw fail("WORKOUT_PLAN_NOT_FOUND", 404);
        // The Student boundary is always first; Coaching locks Trainer/period/permission next.
        workout.lockStudentAndActor(c.studentId(), c.trainerId());
        AuthorityDecision authority = trainerAuthority(c.trainerId(), c.studentId(), DataAccessLevel.CONTRIBUTE, false);
        String hash = fingerprint != null ? fingerprint : hash("PROPOSE", c.studentId(), c.planId(), c.sourcePlanVersionId(),
                c.expectedPlanAggregateVersion(), c.weekAnchorDate(), c.timezone(), c.items());
        if (fingerprint == null && (c.startDate() != null || c.endExclusive() != null))
            hash = hash("RANGE", hash, c.startDate(), c.endExclusive());
        if (previousId != null) hash = hash("REVISE", previousId, expectedVersion, hash);
        var prior = store.lockReceipt(c.trainerId(), c.commandKey());
        if (prior.isPresent()) return replay(prior.get(), "PROPOSE", hash, CommandResult.class).asReplay();
        Proposal previous = null;
        if (previousId != null) {
            previous = store.lock(previousId).orElseThrow(ScheduleProposalService::notFound);
            if (!previous.studentId().equals(c.studentId()) || !previous.trainerId().equals(c.trainerId())
                    || !previous.coachingPeriodId().equals(authority.periodId())) throw notFound();
            checkPendingVersion(previous, expectedVersion);
        }
        ConfirmBatch source = new ConfirmBatch(c.trainerId(), c.planId(), c.sourcePlanVersionId(),
                c.expectedPlanAggregateVersion(), c.weekAnchorDate(), c.timezone(), c.items(), c.commandKey());
        var inspected = workout.inspectProposalSource(source);
        LocalDate start = c.startDate(), end = c.endExclusive();
        if (previous != null && previous.startDate() != null) {
            LocalDate first = previous.startDate(), until = previous.endExclusive();
            for (var item : c.items()) {
                LocalDate day = item.localStart().toLocalDate();
                if (day.isBefore(first)) first = day;
                if (!day.isBefore(until)) until = day.plusDays(1);
            }
            if ((start != null || end != null) && (!first.equals(start) || !until.equals(end)))
                throw fail("WORKOUT_SCHEDULE_INVALID_RANGE", 400);
            start = first;
            end = until;
        } else if (fingerprint == null && (start != null || end != null)) {
            throw fail("WORKOUT_SCHEDULE_INVALID_RANGE", 400);
        }
        Instant at = store.databaseNow();
        if (start != null && (start.isBefore(at.atZone(java.time.ZoneId.of(c.timezone())).toLocalDate())
                || !start.isBefore(end) || end.isAfter(start.plusDays(90))))
            throw fail("WORKOUT_SCHEDULE_INVALID_RANGE", 400);
        Proposal proposal = new Proposal(UUID.randomUUID(), 0, "PENDING", c.studentId(), c.trainerId(),
                authority.periodId(), c.planId(), inspected.planVersionId(), inspected.planVersionNumber(),
                c.expectedPlanAggregateVersion(), c.weekAnchorDate(), c.timezone(),
                c.items().stream().map(item -> ProposalItem.fromWorkout(item,
                        inspected.observedAppointmentVersions().get(item.clientItemId()))).toList(), at,
                null, null, null, null, null, start, end);
        if (previous != null) {
            Proposal retired = transitioned(previous, "WITHDRAWN", null, null, null, at, c.trainerId());
            store.transition(retired, "PENDING", c.trainerId(), c.commandKey(), at, null);
            recordAudit(c.trainerId(), "TRAINER", "WORKOUT_SCHEDULE_PROPOSAL_WITHDRAWN", previousId, at);
        }
        store.save(proposal, c.commandKey());
        recordAudit(c.trainerId(), "TRAINER", "WORKOUT_SCHEDULE_PROPOSAL_CREATED", proposal.proposalId(), at);
        notice(proposal, "PENDING", c.trainerId(), c.studentId());
        CommandResult result = new CommandResult(proposal, false);
        store.saveReceipt(c.trainerId(), c.commandKey(), "PROPOSE", hash, proposal.proposalId(),
                null, json(result), at);
        return result;
    }

    @Override @Transactional(readOnly = true, isolation = Isolation.READ_COMMITTED)
    public Page listMine(UUID studentId, String status, int page, int size) {
        requireStudent(studentId);
        validateList(status, page, size);
        long count = store.countStudent(studentId, status);
        return new Page(store.listStudent(studentId, status, size, (long) page * size), page, size,
                count, (int) ((count + size - 1) / size));
    }

    // The authority check precedes both count and page queries so denied resources cannot leak through totals.
    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public Page listForTrainer(UUID trainerId, UUID studentId, String status, int page, int size) {
        if (trainerId == null || studentId == null) throw notFound();
        trainerAuthority(trainerId, studentId, DataAccessLevel.VIEW, true);
        validateList(status, page, size);
        long count = store.countTrainer(trainerId, studentId, status);
        return new Page(store.listTrainer(trainerId, studentId, status, size, (long) page * size),
                page, size, count, (int) ((count + size - 1) / size));
    }

    // Coaching's current-authority query locks the grant/period boundary even for reads.
    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public Proposal detail(UUID actorId, UUID proposalId) {
        if (actorId == null || proposalId == null) throw notFound();
        Proposal proposal = store.find(proposalId).orElseThrow(ScheduleProposalService::notFound);
        if (actorId.equals(proposal.studentId())) {
            requireStudent(actorId);
        } else if (actorId.equals(proposal.trainerId())) {
            trainerAuthority(actorId, proposal.studentId(), DataAccessLevel.VIEW, true);
        } else throw notFound();
        return proposal;
    }

    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public CommandResult withdraw(Withdraw c) {
        if (c == null || c.trainerId() == null || c.proposalId() == null || c.expectedProposalVersion() < 0)
            throw fail("WORKOUT_SCHEDULE_VALIDATION_FAILED", 400);
        key(c.commandKey());
        Proposal observed = store.find(c.proposalId()).orElseThrow(ScheduleProposalService::notFound);
        if (!c.trainerId().equals(observed.trainerId())) throw notFound();
        workout.lockStudentAndActor(observed.studentId(), c.trainerId());
        trainerAuthority(c.trainerId(), observed.studentId(), DataAccessLevel.CONTRIBUTE, true);
        String hash = hash("WITHDRAW", c.proposalId(), c.expectedProposalVersion());
        var prior = store.lockReceipt(c.trainerId(), c.commandKey());
        if (prior.isPresent()) return replay(prior.get(), "WITHDRAW", hash, CommandResult.class).asReplay();
        Proposal locked = store.lock(c.proposalId()).orElseThrow(ScheduleProposalService::notFound);
        if (!locked.trainerId().equals(c.trainerId())) throw notFound();
        checkPendingVersion(locked, c.expectedProposalVersion());
        Instant at = store.databaseNow();
        Proposal changed = transitioned(locked, "WITHDRAWN", null, null, null, at, c.trainerId());
        store.transition(changed, "PENDING", c.trainerId(), c.commandKey(), at, null);
        recordAudit(c.trainerId(), "TRAINER", "WORKOUT_SCHEDULE_PROPOSAL_WITHDRAWN", locked.proposalId(), at);
        notice(changed, "WITHDRAWN", c.trainerId(), changed.studentId());
        CommandResult result = new CommandResult(changed, false);
        store.saveReceipt(c.trainerId(), c.commandKey(), "WITHDRAW", hash, locked.proposalId(),
                null, json(result), at);
        return result;
    }

    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public PersonalScheduleReplacementUseCase.Preview preview(UUID studentId, UUID proposalId, long expectedVersion) {
        var observed = store.find(proposalId).orElseThrow(ScheduleProposalService::notFound);
        if (!observed.studentId().equals(studentId)) throw notFound();
        workout.lockStudentAndActor(studentId, studentId);
        requireStudent(studentId);
        var proposal = store.lock(proposalId).orElseThrow(ScheduleProposalService::notFound);
        if (!proposal.studentId().equals(studentId)) throw notFound();
        checkPendingVersion(proposal, expectedVersion);
        return replacements.preview(acceptance(proposal, "preview"));
    }

    private PersonalScheduleReplacementUseCase.Request acceptance(Proposal p, String key) {
        AuthorityDecision authority = coaching.evaluateCurrent(new AuthorityRequest(p.trainerId(),
                p.studentId(), DataScope.WORKOUT_PLAN, DataAccessLevel.CONTRIBUTE));
        if (!authority.allowed() || !p.coachingPeriodId().equals(authority.periodId()))
            throw fail("WORKOUT_SCHEDULE_PROPOSAL_INVALIDATED", 409);
        var source = new ConfirmBatch(p.studentId(), p.planId(), p.sourcePlanVersionId(),
                p.observedPlanAggregateVersion(), p.weekAnchorDate(), p.timezone(),
                p.items().stream().map(ProposalItem::asWorkoutItem).toList(), key);
        return new PersonalScheduleReplacementUseCase.Request(p.proposalId(), p.proposalVersion(), p.trainerId(),
                p.startDate(), p.endExclusive(), source);
    }

    @Override @Transactional(isolation = Isolation.READ_COMMITTED)
    public DecisionResult decide(Decide c) {
        if (c == null || c.studentId() == null || c.proposalId() == null || c.expectedProposalVersion() < 0
                || !List.of("ACCEPT", "REJECT").contains(c.decision())
                || (c.decisionNote() != null && c.decisionNote().length() > 1000))
            throw fail("WORKOUT_SCHEDULE_VALIDATION_FAILED", 400);
        key(c.commandKey());
        Proposal observed = store.find(c.proposalId()).orElseThrow(ScheduleProposalService::notFound);
        if (!c.studentId().equals(observed.studentId())) throw notFound();
        workout.lockStudentAndActor(c.studentId(), c.studentId());
        requireStudent(c.studentId());
        String hash = hash("DECIDE", c.proposalId(), c.expectedProposalVersion(), c.decision(), c.decisionNote());
        if (c.previewToken() != null || c.replacementMode() != null || c.savePersonalCopy() != null) {
            if (!"ACCEPT".equals(c.decision())) throw fail("WORKOUT_SCHEDULE_VALIDATION_FAILED", 400);
            hash = hash("ACCEPT", hash, c.previewToken(), c.replacementMode(), c.savePersonalCopy());
        }
        var prior = store.lockReceipt(c.studentId(), c.commandKey());
        if (prior.isPresent()) return replay(prior.get(), "DECIDE", hash, DecisionResult.class).asReplay();
        Proposal locked = store.lock(c.proposalId()).orElseThrow(ScheduleProposalService::notFound);
        if (!locked.studentId().equals(c.studentId())) throw notFound();
        checkPendingVersion(locked, c.expectedProposalVersion());
        WorkoutScheduleBatchUseCase.ConfirmedBatch batch = null;
        UUID savedTemplateId = null;
        if ("ACCEPT".equals(c.decision())) {
            var request = acceptance(locked, c.commandKey());
            savedTemplateId = replacements.receiveProgram(request);
            if (savedTemplateId == null) {
                // Legacy direct session / appointment proposals retain their appointment contract.
                savedTemplateId = replacements.replace(request, c.previewToken(), c.replacementMode(), c.savePersonalCopy());
                batch = workout.confirmProposal(request.batch(), locked.proposalId(), locked.trainerId());
            }
        }
        Instant at = batch == null ? store.databaseNow() : batch.confirmedAt();
        Proposal changed = transitioned(locked, "ACCEPT".equals(c.decision()) ? "ACCEPTED" : "REJECTED",
                at, c.studentId(), c.decisionNote(), null, null);
        store.transition(changed, "PENDING", c.studentId(), c.commandKey(), at,
                batch == null ? null : batch.batchId(), batch == null ? savedTemplateId : null);
        recordAudit(c.studentId(), "STUDENT", "WORKOUT_SCHEDULE_PROPOSAL_" + changed.status(),
                locked.proposalId(), at);
        notice(changed, changed.status(), c.studentId(), changed.trainerId());
        DecisionResult result = new DecisionResult(changed, batch, false, savedTemplateId);
        store.saveReceipt(c.studentId(), c.commandKey(), "DECIDE", hash, locked.proposalId(),
                batch == null ? null : batch.batchId(), json(result), at);
        return result;
    }

    private AuthorityDecision trainerAuthority(UUID trainerId, UUID studentId, DataAccessLevel level,
                                               boolean conceal) {
        AuthorityDecision decision = coaching.evaluateCurrent(new AuthorityRequest(
                trainerId, studentId, DataScope.WORKOUT_PLAN, level));
        if (decision.allowed() && decision.periodId() != null) return decision;
        if (conceal || decision.reason() == com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityReason.RELATIONSHIP_NOT_ACTIVE)
            throw notFound();
        throw fail("WORKOUT_SCHEDULE_ACCESS_DENIED", 403);
    }

    private void requireStudent(UUID studentId) {
        if (studentId == null || accounts.getAccountStatus(studentId).orElse(null) != AccountStatus.ACTIVE
                || !students.hasProfile(studentId)) throw fail("WORKOUT_SCHEDULE_ACCESS_DENIED", 403);
    }

    private static void validateList(String status, int page, int size) {
        if (page < 0 || size < 1 || size > 100 || (status != null && !List.of(
                "PENDING", "ACCEPTED", "REJECTED", "WITHDRAWN").contains(status)))
            throw fail("WORKOUT_SCHEDULE_VALIDATION_FAILED", 400);
    }

    private static void checkPendingVersion(Proposal p, long expected) {
        if (!"PENDING".equals(p.status())) throw fail("WORKOUT_SCHEDULE_PROPOSAL_STATE_CONFLICT", 409);
        if (p.proposalVersion() != expected) throw fail("WORKOUT_SCHEDULE_PROPOSAL_VERSION_CONFLICT", 409);
    }
    private static Proposal transitioned(Proposal p, String status, Instant decidedAt, UUID decidedBy,
                                         String note, Instant withdrawnAt, UUID withdrawnBy) {
        return new Proposal(p.proposalId(), p.proposalVersion() + 1, status, p.studentId(), p.trainerId(),
                p.coachingPeriodId(), p.planId(), p.sourcePlanVersionId(), p.sourcePlanVersionNumber(),
                p.observedPlanAggregateVersion(), p.weekAnchorDate(), p.timezone(), p.items(), p.proposedAt(),
                decidedAt, decidedBy, note, withdrawnAt, withdrawnBy, p.startDate(), p.endExclusive());
    }
    private void recordAudit(UUID actor, String role, String action, UUID target, Instant at) {
        audit.recordAudit(AuditRecord.builder().actorUserId(actor).actorRole(role).action(action)
                .targetType("WORKOUT_SCHEDULE_PROPOSAL").targetId(target)
                .beforeDataJson("{}").afterDataJson("{}").occurredAt(at).build());
    }
    private void notice(Proposal proposal, String transition, UUID actor, UUID recipient) {
        notifications.committed(LifecycleNotificationWriter.transitionId("WORKOUT_SCHEDULE_PROPOSAL",
                        proposal.proposalId(), proposal.proposalVersion(), transition),
                "WORKOUT_SCHEDULE_PROPOSAL_" + transition, "WORKOUT_SCHEDULE_PROPOSAL",
                proposal.proposalId(), proposal.studentId(), proposal.trainerId(),
                proposal.coachingPeriodId(), actor, recipient);
    }
    private static String key(String value) {
        if (value == null || value.isBlank() || value.length() > 120)
            throw fail("WORKOUT_SCHEDULE_VALIDATION_FAILED", 400);
        return value;
    }
    private String hash(Object... values) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(json(Arrays.asList(values)).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }
    private String json(Object value) {
        try { return mapper.writeValueAsString(value); }
        catch (Exception failure) { throw new IllegalStateException("Cannot serialize schedule proposal", failure); }
    }
    private <T> T replay(ScheduleProposalStore.Receipt receipt, String name, String hash, Class<T> type) {
        if (!name.equals(receipt.commandName()) || !hash.equals(receipt.payloadHash()))
            throw fail("WORKOUT_SCHEDULE_IDEMPOTENCY_CONFLICT", 409);
        try { return mapper.readValue(receipt.responseJson(), type); }
        catch (Exception failure) { throw new IllegalStateException("Cannot read schedule receipt", failure); }
    }
    private static WorkoutScheduleFailure fail(String code, int status) {
        return new WorkoutScheduleFailure(code, status);
    }
    private static WorkoutScheduleFailure notFound() {
        return fail("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", 404);
    }
}
