package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingLifecycleUseCase;
import com.fitnesscoaching.platform.modules.notification.InAppNotificationService;
import com.fitnesscoaching.platform.modules.schedule.application.service.AppointmentService;
import com.fitnesscoaching.platform.modules.schedule.application.port.in.QualifyingWorkoutAppointmentQuery;
import com.fitnesscoaching.platform.modules.schedule.application.port.in.ScheduleChangeProposalUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleChangeUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleCalendarQuery;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionCommandUseCase;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingSharingUseCase;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingState.Outcome;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.coaching.domain.SharingDecision;
import com.fitnesscoaching.platform.modules.schedule.application.port.in.ScheduleProposalUseCase;
import com.fitnesscoaching.platform.modules.schedule.application.port.in.ScheduleProposalUseCase.*;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.Item;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.sql.Timestamp;
import java.time.*;
import java.time.temporal.TemporalAdjusters;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.*;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.TemplateSlot;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "ai.workflow.dated-planner-apply-enabled=true")
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ScheduleProposalIntegrationTest {
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("schedule_proposals_b06").withUsername("fitness_app").withPassword("testpass123");
    static { postgres.start(); }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
    }

    @Autowired ScheduleProposalUseCase proposals;
    @Autowired com.fitnesscoaching.platform.modules.schedule.application.service.ScheduleProposalPresentationService presentation;
    @Autowired CoachingLifecycleUseCase lifecycle;
    @Autowired CoachingSharingUseCase sharing;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired InAppNotificationService notifications;
    @Autowired AppointmentService appointments;
    @Autowired WorkoutScheduleChangeUseCase changes;
    @Autowired WorkoutExecutionCommandUseCase execution;
    @Autowired WorkoutScheduleCalendarQuery calendar;
    @Autowired ScheduleChangeProposalUseCase changeProposals;

    @Test void linkedTrainerChangeProposalsPinAppointmentAndStudentDecidesBothTransitions() {
        LinkedFixture linked = linkedPendingProposal("linked-change-proposal");
        UUID old = proposals.decide(new Decide(linked.fixture.student(), linked.proposalId, 0,
                "ACCEPT", null, "linked-change-proposal-batch-accept"))
                .confirmedBatch().items().getFirst().occurrenceId();
        var movedProposal = changeProposals.create(new ScheduleChangeProposalUseCase.Create(
                linked.fixture.trainer(), linked.fixture.student(), old, 0, "RESCHEDULE",
                new WorkoutScheduleChangeUseCase.Destination(at(11), at(12), "Etc/UTC", "+00:00", "+00:00"),
                "Different time", "linked-change-proposal-move")).proposal();
        assertThat(movedProposal.appointmentId()).isEqualTo(linked.appointmentId);
        assertThat(movedProposal.observedAppointmentVersion()).isEqualTo(linked.appointmentVersion + 1);
        var moved = changeProposals.decide(new ScheduleChangeProposalUseCase.Decide(linked.fixture.student(),
                movedProposal.proposalId(), 0, "ACCEPT", null, "linked-change-proposal-move-accept"));
        UUID successor = moved.appliedChange().replacementOccurrenceId();
        assertThat(jdbc.queryForObject("SELECT planned_workout_id FROM fitness.appointments WHERE id=?",
                UUID.class, linked.appointmentId)).isEqualTo(successor);
        var cancelProposal = changeProposals.create(new ScheduleChangeProposalUseCase.Create(
                linked.fixture.trainer(), linked.fixture.student(), successor, 0, "CANCEL", null,
                "No workout", "linked-change-proposal-cancel")).proposal();
        assertThat(cancelProposal.appointmentId()).isEqualTo(linked.appointmentId);
        var cancelled = changeProposals.decide(new ScheduleChangeProposalUseCase.Decide(linked.fixture.student(),
                cancelProposal.proposalId(), 0, "ACCEPT", null, "linked-change-proposal-cancel-accept"));
        assertThat(cancelled.appliedChange().previousStatus()).isEqualTo("CANCELLED");
        assertThat(jdbc.queryForObject("SELECT planned_workout_id FROM fitness.appointments WHERE id=?",
                UUID.class, linked.appointmentId)).isNull();
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.appointments WHERE id=?",
                String.class, linked.appointmentId)).isEqualTo("CONFIRMED");
        assertThat(changeProposals.decide(new ScheduleChangeProposalUseCase.Decide(linked.fixture.student(),
                cancelProposal.proposalId(), 0, "ACCEPT", null, "linked-change-proposal-cancel-accept"))
                .replayed()).isTrue();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.notifications WHERE related_entity_id=? "
                + "AND event_type='LINKED_WORKOUT_CANCELLED' AND recipient_user_id=?", Integer.class,
                successor, linked.fixture.trainer())).isOne();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.appointment_events_v2 "
                + "WHERE appointment_id=? AND event_type='WORKOUT_LINK_RELEASED'", Integer.class,
                linked.appointmentId)).isOne();
        sharing.revoke(linked.fixture.student(), linked.fixture.relationship(), linked.fixture.permission(), 0,
                "Revoke schedule access", UUID.randomUUID());
        assertThat(notifications.list(linked.fixture.trainer(), 0, 20).items())
                .noneMatch(item -> item.eventType().equals("LINKED_WORKOUT_CANCELLED"));
    }
    @Autowired QualifyingWorkoutAppointmentQuery qualifying;
    @Autowired PlatformTransactionManager transactionManager;
    @Autowired tools.jackson.databind.ObjectMapper json;

    @Test void linkedStartWinsAgainstReschedule() throws Exception { linkedStartRace(true, false); }
    @Test void linkedRescheduleWinsAgainstStart() throws Exception { linkedStartRace(false, false); }
    @Test void linkedStartWinsAgainstCancel() throws Exception { linkedStartRace(true, true); }
    @Test void linkedCancelWinsAgainstStart() throws Exception { linkedStartRace(false, true); }

    private void linkedStartRace(boolean startWins, boolean cancel) throws Exception {
        String name = "linked-start-race-" + startWins + "-" + cancel;
        LinkedFixture linked = linkedPendingProposal(name, true);
        UUID old = proposals.decide(new Decide(linked.fixture.student(), linked.proposalId, 0,
                "ACCEPT", null, name + "-accept")).confirmedBatch().items().getFirst().occurrenceId();
        // Model a confirmed Appointment whose start has passed while the workout
        // remains well in the future. Both commands are then genuinely eligible;
        // no fixture is placed close to a clock boundary.
        jdbc.update("""
                UPDATE fitness.appointments
                SET start_at=clock_timestamp()-interval '2 hours',
                    local_start=(clock_timestamp()-interval '2 hours') AT TIME ZONE 'UTC',
                    version=version+1 WHERE id=?
                """, linked.appointmentId);
        assertThat(qualifying.existsForOccurrence(old)).isTrue();
        String startKey = name + "-start", changeKey = name + "-change";
        CountDownLatch firstFinished = new CountDownLatch(1), releaseFirst = new CountDownLatch(1);
        CountDownLatch secondEntered = new CountDownLatch(1);
        AtomicInteger firstPid = new AtomicInteger(), secondPid = new AtomicInteger();
        HttpOutcome first, second;
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<HttpOutcome> leading = pool.submit(() -> inHttpTransaction(startWins, () -> {
                firstPid.set(jdbc.queryForObject("SELECT pg_backend_pid()", Integer.class));
                HttpOutcome outcome;
                try {
                    outcome = workoutDirect(linked.fixture.student(), old, startWins ? "START" :
                            cancel ? "CANCEL" : "RESCHEDULE", startWins ? startKey : changeKey);
                    assertThat(outcome.status()).isEqualTo(startWins ? 201 : cancel ? 200 : 201);
                } finally { firstFinished.countDown(); }
                await(releaseFirst);
                return outcome;
            }));
            assertThat(firstFinished.await(15, TimeUnit.SECONDS)).isTrue();
            if (leading.isDone()) leading.get(1, TimeUnit.SECONDS);
            assertThat(jdbc.queryForObject("SELECT state FROM pg_stat_activity WHERE pid=?",
                    String.class, firstPid.get())).isEqualTo("idle in transaction");
            Future<HttpOutcome> waiting = pool.submit(() -> inHttpTransaction(!startWins, () -> {
                secondPid.set(jdbc.queryForObject("SELECT pg_backend_pid()", Integer.class));
                secondEntered.countDown();
                return workoutHttp(linked.fixture.student(), old, startWins ?
                        cancel ? "CANCEL" : "RESCHEDULE" : "START", startWins ? changeKey : startKey);
            }));
            try {
                assertThat(secondEntered.await(15, TimeUnit.SECONDS)).isTrue();
                awaitBlockedBy(secondPid.get(), firstPid.get(), waiting);
            } finally { releaseFirst.countDown(); }
            first = leading.get(20, TimeUnit.SECONDS);
            second = waiting.get(20, TimeUnit.SECONDS);
        }
        assertThat(first.status()).isEqualTo(startWins ? 201 : cancel ? 200 : 201);
        assertThat(second.status()).isEqualTo(409);
        assertThat(second.code()).isEqualTo(startWins
                ? "WORKOUT_SCHEDULE_OCCURRENCE_VERSION_CONFLICT"
                : "WORKOUT_EXECUTION_VERSION_CONFLICT");
        String finalStatus = jdbc.queryForObject("SELECT status::text FROM fitness.planned_workouts WHERE id=?",
                String.class, old);
        assertThat(finalStatus).isEqualTo(startWins ? "SCHEDULED" : cancel ? "CANCELLED" : "RESCHEDULED");
        UUID successor = jdbc.query("SELECT id FROM fitness.planned_workouts WHERE rescheduled_from_id=?",
                (rs, row) -> rs.getObject(1, UUID.class), old).stream().findFirst().orElse(null);
        if (startWins || cancel) assertThat(successor).isNull();
        else assertThat(successor).isEqualTo(first.replacement());
        assertThat(jdbc.queryForObject("SELECT planned_workout_id FROM fitness.appointments WHERE id=?",
                UUID.class, linked.appointmentId)).isEqualTo(startWins ? old : cancel ? null : successor);
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.appointments WHERE id=?",
                String.class, linked.appointmentId)).isEqualTo("CONFIRMED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_session_logs WHERE planned_workout_id=?",
                Integer.class, old)).isEqualTo(startWins ? 1 : 0);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_execution_command_receipts "
                + "WHERE actor_id=? AND command_key=?", Integer.class, linked.fixture.student(), startKey))
                .isEqualTo(startWins ? 1 : 0);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_schedule_change_receipts "
                + "WHERE actor_id=? AND command_key=?", Integer.class, linked.fixture.student(), changeKey))
                .isEqualTo(startWins ? 0 : 1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.appointment_events_v2 WHERE appointment_id=? "
                + "AND event_type=?", Integer.class, linked.appointmentId,
                cancel ? "WORKOUT_LINK_RELEASED" : "WORKOUT_LINK_TRANSFERRED"))
                .isEqualTo(startWins ? 0 : 1);
        UUID auditTarget = startWins ? jdbc.queryForObject("SELECT id FROM fitness.workout_session_logs "
                + "WHERE planned_workout_id=?", UUID.class, old) : old;
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.audit_logs WHERE actor_user_id=? "
                + "AND target_id=? AND action=?", Integer.class, linked.fixture.student(), auditTarget,
                startWins ? "WORKOUT_EXECUTION_STARTED" : cancel ? "PLANNED_WORKOUT_CANCELLED"
                        : "PLANNED_WORKOUT_RESCHEDULED")).isOne();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.notifications WHERE related_entity_id=? "
                + "AND event_type='LINKED_WORKOUT_CANCELLED'", Integer.class, old))
                .isEqualTo(!startWins && cancel ? 1 : 0);
    }

    private HttpOutcome inHttpTransaction(boolean start, java.util.function.Supplier<HttpOutcome> command) {
        TransactionTemplate transaction = new TransactionTemplate(transactionManager);
        transaction.setIsolationLevel(start
                ? org.springframework.transaction.TransactionDefinition.ISOLATION_REPEATABLE_READ
                : org.springframework.transaction.TransactionDefinition.ISOLATION_READ_COMMITTED);
        transaction.setTimeout(15);
        return transaction.execute(status -> {
            HttpOutcome outcome = command.get();
            // MockMvc catches the domain exception to serialize its HTTP 409,
            // while the joined command transaction is rollback-only. Complete
            // the losing outer transaction as an explicit rollback.
            if (outcome.status() >= 400) status.setRollbackOnly();
            return outcome;
        });
    }

    private HttpOutcome workoutDirect(UUID student, UUID occurrence, String action, String key) {
        return switch (action) {
            case "START" -> {
                execution.start(new WorkoutExecutionCommandUseCase.StartCommand(occurrence, student, 0, key));
                yield new HttpOutcome(201, null, null);
            }
            case "CANCEL" -> {
                changes.cancel(new WorkoutScheduleChangeUseCase.Cancel(occurrence, student, 0,
                        "Cancel linked workout", key));
                yield new HttpOutcome(200, null, null);
            }
            case "RESCHEDULE" -> {
                var result = changes.reschedule(new WorkoutScheduleChangeUseCase.Reschedule(occurrence,
                        student, 0, new WorkoutScheduleChangeUseCase.Destination(at(11), at(12),
                        "Etc/UTC", "+00:00", "+00:00"), null, key));
                yield new HttpOutcome(201, null, result.replacementOccurrenceId());
            }
            default -> throw new IllegalArgumentException(action);
        };
    }

    private HttpOutcome workoutHttp(UUID student, UUID occurrence, String action, String key) {
        String url, body;
        switch (action) {
            case "START" -> {
                url = "/api/v1/planned-workouts/{id}/executions";
                body = "{\"expectedOccurrenceVersion\":0,\"commandKey\":\"" + key + "\"}";
            }
            case "CANCEL" -> {
                url = "/api/v1/planned-workouts/{id}/cancel";
                body = "{\"expectedOccurrenceVersion\":0,\"reason\":\"Cancel linked workout\","
                        + "\"commandKey\":\"" + key + "\"}";
            }
            case "RESCHEDULE" -> {
                url = "/api/v1/planned-workouts/{id}/reschedule";
                body = """
                        {"expectedOccurrenceVersion":0,"commandKey":"%s",
                         "destination":{"localStart":"%s","localEnd":"%s","timezone":"Etc/UTC",
                         "startUtcOffset":"+00:00","endUtcOffset":"+00:00"}}
                        """.formatted(key, at(11), at(12));
            }
            default -> throw new IllegalArgumentException(action);
        }
        try {
            var response = mvc.perform(post(url, occurrence).contentType(MediaType.APPLICATION_JSON)
                    .content(body).with(jwt().jwt(token -> token.subject(student.toString()))))
                    .andReturn().getResponse();
            var tree = json.readTree(response.getContentAsString());
            return new HttpOutcome(response.getStatus(), tree.has("errorCode")
                    ? tree.get("errorCode").asText() : null,
                    tree.has("replacementOccurrenceId")
                            ? UUID.fromString(tree.get("replacementOccurrenceId").asText()) : null);
        } catch (Exception failure) { throw new IllegalStateException(action + " HTTP command failed", failure); }
    }

    private void addStartablePrescription(UUID session) {
        UUID exercise = UUID.randomUUID(), variation = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.exercises(id,code,name,admin_status,created_by) "
                + "SELECT ?,?,'Race exercise','ACTIVE',student_id FROM fitness.workout_plans WHERE id="
                + "(SELECT workout_plan_id FROM fitness.workout_plan_versions WHERE id="
                + "(SELECT workout_plan_version_id FROM fitness.workout_plan_sessions WHERE id=?))",
                exercise, "linked-race-exercise-" + exercise, session);
        jdbc.update("INSERT INTO fitness.exercise_variations(id,exercise_id,code,name,is_active) "
                + "VALUES (?,?,?,'Race variation',true)", variation, exercise, "linked-race-variation-" + variation);
        jdbc.update("INSERT INTO fitness.workout_plan_session_exercises "
                + "(id,workout_plan_session_id,exercise_variation_id,sequence_number,target_sets,target_reps_min,target_reps_max) "
                + "VALUES (?,?,?,1,1,8,12)", UUID.randomUUID(), session, variation);
    }

    private void awaitBlockedBy(int waiter, int blocker, Future<HttpOutcome> waiting) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (System.nanoTime() < deadline) {
            if (waiting.isDone()) throw new AssertionError("Command finished before lock wait: "
                    + waiting.get(1, TimeUnit.SECONDS));
            Boolean blocked = jdbc.queryForObject("""
                    SELECT EXISTS(SELECT 1 FROM pg_stat_activity a WHERE a.pid=?
                    AND a.wait_event_type='Lock' AND ?=ANY(pg_blocking_pids(a.pid)))
                    """, Boolean.class, waiter, blocker);
            if (Boolean.TRUE.equals(blocked)) return;
            Thread.onSpinWait();
        }
        String observed = jdbc.queryForObject("SELECT state || '/' || coalesce(wait_event_type,'none') "
                + "|| '/' || coalesce(wait_event,'none') FROM pg_stat_activity WHERE pid=?", String.class, waiter);
        throw new AssertionError("Expected PostgreSQL waiter " + waiter + " blocked by " + blocker
                + "; observed " + observed);
    }

    private record HttpOutcome(int status, String code, UUID replacement) {}

    @Test void guardedConfirmedAppointmentCannotDoubleLinkSameOccurrenceEvenWithoutTimeOverlap() {
        LinkedFixture linked = linkedPendingProposal("unique-guarded-link");
        UUID occurrence = proposals.decide(new Decide(linked.fixture.student(), linked.proposalId, 0,
                "ACCEPT", null, "unique-guarded-link-accept"))
                .confirmedBatch().items().getFirst().occurrenceId();
        // A second interval does not overlap the first one, so V45's time exclusion
        // alone cannot protect the one-active-link identity.
        assertThatThrownBy(() -> jdbc.update("""
                INSERT INTO fitness.appointments
                (id,student_id,trainer_id,coaching_period_id,planned_workout_id,start_at,end_at,
                 display_timezone,local_start,local_end,start_utc_offset,end_utc_offset,
                 guarded_v2,status,created_by)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,true,'CONFIRMED',?)
                """, UUID.randomUUID(), linked.fixture.student(), linked.fixture.trainer(),
                linked.fixture.period(), occurrence,
                Timestamp.from(at(13).toInstant(ZoneOffset.UTC)),
                Timestamp.from(at(14).toInstant(ZoneOffset.UTC)),
                "Etc/UTC", at(13), at(14), "+00:00", "+00:00", linked.fixture.student()))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasRootCauseInstanceOf(org.postgresql.util.PSQLException.class);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.appointments WHERE planned_workout_id=? "
                + "AND status='CONFIRMED'", Integer.class, occurrence)).isOne();
    }

    @Test void acceptedProposalCommitsBeforeAppointmentCancelAndPreventsDoubleSuccess() throws Exception {
        LinkedFixture linked = linkedPendingProposal("accept-first");
        CountDownLatch acceptedInsideTransaction = new CountDownLatch(1), releaseCommit = new CountDownLatch(1);
        CountDownLatch writerInvoked = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<?> accept = pool.submit(() -> new TransactionTemplate(transactionManager).execute(status -> {
                proposals.decide(new Decide(linked.fixture.student(), linked.proposalId, 0, "ACCEPT", null,
                        "accept-first-decision"));
                acceptedInsideTransaction.countDown();
                await(releaseCommit);
                return null;
            }));
            assertThat(acceptedInsideTransaction.await(15, TimeUnit.SECONDS)).isTrue();
            Future<String> writer = pool.submit(() -> {
                writerInvoked.countDown();
                try {
                    appointments.cancel(new AppointmentService.CancelCommand(linked.fixture.student(),
                            linked.appointmentId, linked.appointmentVersion, "Cancel", UUID.randomUUID()));
                    return "COMMITTED";
                } catch (com.fitnesscoaching.platform.modules.schedule.application.service.AppointmentFailure failure) {
                    return failure.code();
                }
            });
            assertThat(writerInvoked.await(15, TimeUnit.SECONDS)).isTrue();
            releaseCommit.countDown();
            accept.get(20, TimeUnit.SECONDS);
            assertThat(writer.get(20, TimeUnit.SECONDS)).isIn("APPOINTMENT_VERSION_STALE", "APPOINTMENT_COACH_REQUIRED_DEPENDENCY");
        }
        assertThat(proposals.detail(linked.fixture.student(), linked.proposalId).status()).isEqualTo("ACCEPTED");
        assertThat(countOccurrences(linked.fixture)).isOne();
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.appointments WHERE id=?", String.class,
                linked.appointmentId)).isEqualTo("CONFIRMED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.appointments a JOIN fitness.planned_workouts p "
                + "ON p.id=a.planned_workout_id WHERE a.id=? AND p.status='SCHEDULED'", Integer.class,
                linked.appointmentId)).isOne();
    }

    @Test void cancelledAppointmentCommitsBeforeProposalAcceptAndLeavesNoPartialMaterialization() throws Exception {
        LinkedFixture linked = linkedPendingProposal("writer-first");
        CountDownLatch cancelledInsideTransaction = new CountDownLatch(1), releaseCommit = new CountDownLatch(1);
        CountDownLatch acceptInvoked = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<?> writer = pool.submit(() -> new TransactionTemplate(transactionManager).execute(status -> {
                appointments.cancel(new AppointmentService.CancelCommand(linked.fixture.student(),
                        linked.appointmentId, linked.appointmentVersion, "Cancel", UUID.randomUUID()));
                cancelledInsideTransaction.countDown();
                await(releaseCommit);
                return null;
            }));
            assertThat(cancelledInsideTransaction.await(15, TimeUnit.SECONDS)).isTrue();
            Future<String> accept = pool.submit(() -> {
                acceptInvoked.countDown();
                try {
                    proposals.decide(new Decide(linked.fixture.student(), linked.proposalId, 0,
                            "ACCEPT", null, "writer-first-decision"));
                    return "COMMITTED";
                } catch (WorkoutScheduleFailure failure) {
                    return failure.code();
                }
            });
            assertThat(acceptInvoked.await(15, TimeUnit.SECONDS)).isTrue();
            releaseCommit.countDown();
            writer.get(20, TimeUnit.SECONDS);
            assertThat(accept.get(20, TimeUnit.SECONDS)).isEqualTo("WORKOUT_SCHEDULE_APPOINTMENT_NOT_QUALIFYING");
        }
        assertThat(proposals.detail(linked.fixture.student(), linked.proposalId).status()).isEqualTo("PENDING");
        assertThat(countOccurrences(linked.fixture)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_schedule_command_receipts "
                + "WHERE actor_id=? AND command_key='writer-first-decision'", Integer.class,
                linked.fixture.student())).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches "
                + "WHERE source_proposal_id=?", Integer.class, linked.proposalId)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.notifications WHERE related_entity_id=? "
                + "AND event_type='WORKOUT_SCHEDULE_PROPOSAL_ACCEPTED'", Integer.class,
                linked.proposalId)).isZero();
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.appointments WHERE id=?", String.class,
                linked.appointmentId)).isEqualTo("CANCELLED");
    }

    @Test void appointmentRescheduleAndLinkedWorkoutRescheduleSerializeInBothCommitOrders() throws Exception {
        for (boolean workoutWins : List.of(true, false)) {
            LinkedFixture linked = linkedPendingProposal("linked-reschedule-race-" + workoutWins);
            UUID old = proposals.decide(new Decide(linked.fixture.student(), linked.proposalId, 0,
                    "ACCEPT", null, "linked-reschedule-race-batch-" + workoutWins))
                    .confirmedBatch().items().getFirst().occurrenceId();
            long appointmentVersion = linked.appointmentVersion + 1;
            var request = appointments.requestReschedule(new AppointmentService.RescheduleCommand(
                    linked.fixture.student(), linked.appointmentId, appointmentVersion,
                    new AppointmentService.LocalInterval(at(9), at(11), "Etc/UTC", "+00:00", "+00:00"),
                    "Shorter appointment", UUID.randomUUID()));
            var destination = new WorkoutScheduleChangeUseCase.Destination(at(11), at(12),
                    "Etc/UTC", "+00:00", "+00:00");
            CountDownLatch firstChanged = new CountDownLatch(1), releaseFirst = new CountDownLatch(1);
            CountDownLatch secondInvoked = new CountDownLatch(1);
            try (var pool = Executors.newFixedThreadPool(2)) {
                Future<?> first = pool.submit(() -> new TransactionTemplate(transactionManager).execute(status -> {
                    if (workoutWins) changes.reschedule(new WorkoutScheduleChangeUseCase.Reschedule(old,
                            linked.fixture.student(), 0, destination, null,
                            "linked-reschedule-race-workout-" + workoutWins));
                    else appointments.decideReschedule(new AppointmentService.RescheduleDecisionCommand(
                            linked.fixture.trainer(), request.request().requestId(), "ACCEPT", 0,
                            appointmentVersion, UUID.randomUUID()));
                    firstChanged.countDown();
                    await(releaseFirst);
                    return null;
                }));
                assertThat(firstChanged.await(15, TimeUnit.SECONDS)).isTrue();
                Future<String> second = pool.submit(() -> {
                    secondInvoked.countDown();
                    try {
                        if (workoutWins) appointments.decideReschedule(
                                new AppointmentService.RescheduleDecisionCommand(linked.fixture.trainer(),
                                        request.request().requestId(), "ACCEPT", 0, appointmentVersion,
                                        UUID.randomUUID()));
                        else changes.reschedule(new WorkoutScheduleChangeUseCase.Reschedule(old,
                                linked.fixture.student(), 0, destination, null,
                                "linked-reschedule-race-workout-" + workoutWins));
                        return "COMMITTED";
                    } catch (com.fitnesscoaching.platform.modules.schedule.application.service.AppointmentFailure failure) {
                        return failure.code();
                    } catch (WorkoutScheduleFailure failure) {
                        return failure.code();
                    }
                });
                assertThat(secondInvoked.await(15, TimeUnit.SECONDS)).isTrue();
                releaseFirst.countDown();
                first.get(20, TimeUnit.SECONDS);
                String loser = second.get(20, TimeUnit.SECONDS);
                assertThat(loser).isNotEqualTo("COMMITTED");
                if (workoutWins) assertThat(loser).isIn("APPOINTMENT_VERSION_STALE",
                        "APPOINTMENT_COACH_REQUIRED_DEPENDENCY");
                else assertThat(loser).isEqualTo("WORKOUT_SCHEDULE_APPOINTMENT_LINKED");
            }
            UUID active = jdbc.queryForObject("SELECT planned_workout_id FROM fitness.appointments WHERE id=?",
                    UUID.class, linked.appointmentId);
            assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.appointments WHERE id=?",
                    String.class, linked.appointmentId)).isEqualTo("CONFIRMED");
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.planned_workouts WHERE rescheduled_from_id=?",
                    Integer.class, old)).isEqualTo(workoutWins ? 1 : 0);
            assertThat(active).isEqualTo(workoutWins ? jdbc.queryForObject(
                    "SELECT id FROM fitness.planned_workouts WHERE rescheduled_from_id=?", UUID.class, old) : old);
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_schedule_change_receipts "
                    + "WHERE actor_id=? AND command_key=?", Integer.class, linked.fixture.student(),
                    "linked-reschedule-race-workout-" + workoutWins)).isEqualTo(workoutWins ? 1 : 0);
        }
    }

    private LinkedFixture linkedPendingProposal(String key) {
        return linkedPendingProposal(key, false);
    }

    private LinkedFixture linkedPendingProposal(String key, boolean startable) {
        Fixture f = fixture("COACH_REQUIRED", startable);
        var request = appointments.request(new AppointmentService.RequestCommand(f.student(), f.student(), null,
                new AppointmentService.LocalInterval(at(9), at(12), "Etc/UTC", "+00:00", "+00:00"),
                UUID.randomUUID()));
        var app = appointments.decide(new AppointmentService.DecisionCommand(f.trainer(),
                request.request().requestId(), "ACCEPT", 0, UUID.randomUUID())).appointment();
        Item item = new Item(UUID.randomUUID(), f.session(), 1, 1, 1, at(10), at(11),
                "+00:00", "+00:00", app.appointmentId());
        UUID proposal = proposals.create(new Create(f.trainer(), f.student(), f.plan(), f.version(), 1,
                anchor(), "Etc/UTC", List.of(item), key + "-proposal")).proposal().proposalId();
        return new LinkedFixture(f, app.appointmentId(), app.version(), proposal);
    }

    private static void await(CountDownLatch latch) {
        try { if (!latch.await(15, TimeUnit.SECONDS)) throw new AssertionError("transaction gate timed out"); }
        catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); throw new AssertionError(interrupted); }
    }
    private record LinkedFixture(Fixture fixture, UUID appointmentId, long appointmentVersion, UUID proposalId) {}

    @Test void twoSessionsOnTheSameTemplateDayHaveIndependentKeysAndReplay() throws Exception {
        var f = fixture();
        UUID template = UUID.randomUUID(), variation = UUID.randomUUID(), exercise = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.exercises(id,code,name,admin_status,created_by) VALUES (?,?,?,'ACTIVE',?)",
                exercise, "ex-" + exercise, "Press", f.trainer());
        jdbc.update("INSERT INTO fitness.exercise_variations(id,exercise_id,code,name,is_active) VALUES (?,?,?,?,true)",
                variation, exercise, "var-" + variation, "Press");
        jdbc.update("INSERT INTO fitness.monthly_planner_templates(id,owner_id,name,version,days) VALUES (?,?,'Grouped',1,?::jsonb)",
                template, f.trainer(), """
                {"days":{"1":{"workoutSessions":[{"id":"a","start":"10:00","durationMinutes":45},{"id":"b","start":"12:00","durationMinutes":30}],
                "exercises":[{"sessionId":"a","name":"A","sets":"3","count":"8","catalogVariationId":"%s"},
                {"sessionId":"b","name":"B","sets":"2","count":"12","catalogVariationId":"%s"}]}}}
                """.formatted(variation, variation));
        var one = new TemplateSlot("1",at(10),at(10).plusMinutes(45),"+00:00","+00:00","a");
        var two = new TemplateSlot("1",at(12),at(12).plusMinutes(30),"+00:00","+00:00","b");
        for (var bad : List.of(List.of(one,one), List.of(new TemplateSlot("1",at(10),at(11),"+00:00","+00:00")),
                List.of(new TemplateSlot("1",at(10),at(11),"+00:00","+00:00","other")))) {
            assertThatThrownBy(() -> proposals.fromTemplate(new ScheduleProposalUseCase.FromTemplate(
                    f.trainer(),f.student(),template,1,"Etc/UTC",bad,"invalid-groups"))).isInstanceOf(RuntimeException.class);
        }
        var cmd = new ScheduleProposalUseCase.FromTemplate(f.trainer(),f.student(),template,1,"Etc/UTC",List.of(one,two),"groups");
        var proposal = proposals.fromTemplate(cmd).proposal();
        assertThat(proposals.fromTemplate(cmd).replayed()).isTrue();
        var received = proposals.decide(new Decide(f.student(),proposal.proposalId(),0,"ACCEPT",null,"groups-accept"));
        assertThat(received.confirmedBatch()).isNull();
        assertThat(countOccurrences(f)).isZero();
        var grouped = planner.findOwnedTemplate(f.student(),received.savedTemplateId()).orElseThrow();
        assertThat(grouped.days().values().iterator().next().workoutSessions()).hasSize(2);
    }

    @Test void templateSnapshotSurvivesEditsAndLeavesCurrentPlanUntouched() throws Exception {
        templateProposalRequiresStudentAcceptance(fixture());
    }

    @Test void coachCanProposeFromLibraryWithoutExplicitGrantButCannotApplyUntilAccepted() throws Exception {
        templateProposalRequiresStudentAcceptance(fixture("SELF_ALLOWED", false, false));
    }

    private void templateProposalRequiresStudentAcceptance(Fixture f) throws Exception {
        UUID template = UUID.randomUUID(), variation = UUID.randomUUID(), exercise = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.exercises(id,code,name,admin_status,created_by) VALUES (?,?,?,'ACTIVE',?)",
                exercise, "ex-" + exercise, "Press", f.trainer());
        jdbc.update("INSERT INTO fitness.exercise_variations(id,exercise_id,code,name,is_active) VALUES (?,?,?,?,true)",
                variation, exercise, "var-" + variation, "Press");
        jdbc.update("""
                INSERT INTO fitness.monthly_planner_templates(id,owner_id,name,version,days)
                VALUES (?,?,'Coach template',1,?::jsonb)
                """, template, f.trainer(), """
                {"days":{"1":{"title":"Press","workoutTime":"10:00","meals":[],"exercises":[
                {"id":"1","name":"Press","source":"CATALOG","sets":"3","count":"8","catalogVariationId":"%s"},
                {"id":"%s","name":"Press","source":"CATALOG","sets":"2","kind":"seconds","count":"30"}]}}}
                """.formatted(variation, exercise));
        var slot = new com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleBatchUseCase.TemplateSlot(
                "1", at(10), at(11), "+00:00", "+00:00");
        var input = new ScheduleProposalUseCase.FromTemplate(f.trainer(), f.student(), template, 1, "Etc/UTC", List.of(slot), "template-1");
        var proposal = proposals.fromTemplate(input).proposal();
        assertThat(proposal.status()).isEqualTo("PENDING");
        assertThat(proposal.planId()).isNotEqualTo(f.plan());
        assertThat(countOccurrences(f)).isZero();
        jdbc.update("UPDATE fitness.monthly_planner_templates SET days=jsonb_build_object('days','{}'::jsonb), version=2 WHERE id=?", template);
        assertThat(proposals.fromTemplate(input).replayed()).isTrue();
        var decision = new Decide(f.student(), proposal.proposalId(), 0, "ACCEPT", null, "template-decision");
        var accepted = proposals.decide(decision);
        assertThat(accepted.confirmedBatch()).isNull();
        assertThat(planner.findOwnedTemplate(f.student(),accepted.savedTemplateId()).orElseThrow().days().values()
                .iterator().next().exercises()).hasSize(2);
        assertThat(countOccurrences(f)).isZero();
        assertThat(proposals.decide(decision).replayed()).isTrue();
        assertThat(jdbc.queryForObject("SELECT id FROM fitness.workout_plans WHERE student_id=? AND status='ACTIVE'",
                UUID.class, f.student())).isEqualTo(f.plan());
    }

    @Test void coachRequiredReservesSupervisionOnlyAtAcceptance() throws Exception {
        Fixture f = fixture("COACH_REQUIRED");
        var proposal = proposals.create(command(f, "reserve-supervision", at(10))).proposal();
        assertThat(countOccurrences(f)).isZero();
        var decision = new Decide(f.student(), proposal.proposalId(), 0, "ACCEPT", null, "reserve-accept");
        var accepted = proposals.decide(decision);
        var item = accepted.confirmedBatch().items().getFirst();
        assertThat(item.supervisionRequirement()).isEqualTo("COACH_REQUIRED");
        assertThat(calendar.detail(f.student(), item.occurrenceId()).linkedAppointmentId()).isNotNull();
        assertThat(proposals.decide(decision).replayed()).isTrue();
        assertThat(countOccurrences(f)).isOne();
    }

    @Test void coachRequiredProposalPinsConfirmedAppointmentAndAcceptsAtomically() throws Exception {
        Fixture f = fixture("COACH_REQUIRED");
        var requested = appointments.request(new AppointmentService.RequestCommand(f.student(), f.student(), null,
                new AppointmentService.LocalInterval(at(9), at(12), "Etc/UTC", "+00:00", "+00:00"),
                UUID.randomUUID()));
        var appointment = appointments.decide(new AppointmentService.DecisionCommand(f.trainer(),
                requested.request().requestId(), "ACCEPT", 0, UUID.randomUUID())).appointment();
        Item item = new Item(UUID.randomUUID(), f.session(), 1, 1, 1, at(10), at(11),
                "+00:00", "+00:00", appointment.appointmentId());
        Create command = new Create(f.trainer(), f.student(), f.plan(), f.version(), 1, anchor(),
                "Etc/UTC", List.of(item), "coached-propose");
        var proposal = proposals.create(command).proposal();
        assertThat(proposal.items().getFirst().appointmentId()).isEqualTo(appointment.appointmentId());
        assertThat(proposal.items().getFirst().observedAppointmentVersion()).isEqualTo(appointment.version());
        assertThat(countOccurrences(f)).isZero();
        mvc.perform(get("/api/v1/planned-workout-schedule-proposals/{id}", proposal.proposalId())
                .with(jwt().jwt(token -> token.subject(f.student().toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].appointmentId").value(appointment.appointmentId().toString()))
                .andExpect(jsonPath("$.items[0].observedAppointmentVersion").value((int) appointment.version()));
        var accepted = proposals.decide(new Decide(f.student(), proposal.proposalId(), 0,
                "ACCEPT", null, "coached-accept"));
        UUID occurrence = accepted.confirmedBatch().items().getFirst().occurrenceId();
        assertThat(jdbc.queryForObject("SELECT planned_workout_id FROM fitness.appointments WHERE id=?",
                UUID.class, appointment.appointmentId())).isEqualTo(occurrence);
        var scheduled = calendar.detail(f.student(), occurrence);
        assertThat(scheduled.linkedAppointmentId()).isEqualTo(appointment.appointmentId());
        assertThat(scheduled.linkedAppointmentVersion()).isEqualTo(appointment.version() + 1);
        assertThat(scheduled.availableActions()).contains("RESCHEDULE", "CANCEL");
        assertThat(proposals.decide(new Decide(f.student(), proposal.proposalId(), 0,
                "ACCEPT", null, "coached-accept")).replayed()).isTrue();
        assertThat(countOccurrences(f)).isOne();
    }

    @Test void changedAppointmentKeepsCoachRequiredProposalPending() {
        Fixture f = fixture("COACH_REQUIRED");
        var request = appointments.request(new AppointmentService.RequestCommand(f.student(), f.student(), null,
                new AppointmentService.LocalInterval(at(9), at(12), "Etc/UTC", "+00:00", "+00:00"),
                UUID.randomUUID()));
        var appointment = appointments.decide(new AppointmentService.DecisionCommand(f.trainer(),
                request.request().requestId(), "ACCEPT", 0, UUID.randomUUID())).appointment();
        Item item = new Item(UUID.randomUUID(), f.session(), 1, 1, 1, at(10), at(11),
                "+00:00", "+00:00", appointment.appointmentId());
        UUID proposalId = proposals.create(new Create(f.trainer(), f.student(), f.plan(), f.version(), 1,
                anchor(), "Etc/UTC", List.of(item), "appointment-stale-propose")).proposal().proposalId();
        var reschedule = appointments.requestReschedule(new AppointmentService.RescheduleCommand(f.student(),
                appointment.appointmentId(), appointment.version(),
                new AppointmentService.LocalInterval(at(8), at(12), "Etc/UTC", "+00:00", "+00:00"),
                "Move earlier", UUID.randomUUID()));
        appointments.decideReschedule(new AppointmentService.RescheduleDecisionCommand(f.trainer(),
                reschedule.request().requestId(), "ACCEPT", 0, appointment.version(), UUID.randomUUID()));
        assertFailure("WORKOUT_SCHEDULE_APPOINTMENT_NOT_QUALIFYING", () ->
                proposals.decide(new Decide(f.student(), proposalId, 0, "ACCEPT", null, "stale-app-accept")));
        assertThat(proposals.detail(f.student(), proposalId).status()).isEqualTo("PENDING");
        assertThat(countOccurrences(f)).isZero();
        assertThat(proposals.decide(new Decide(f.student(), proposalId, 0,
                "REJECT", null, "stale-app-reject")).proposal().status()).isEqualTo("REJECTED");
    }

    @Test void linkedRescheduleTransfersActiveLinkAndCancelKeepsAppointment() {
        Fixture f = fixture("COACH_REQUIRED");
        var request = appointments.request(new AppointmentService.RequestCommand(f.student(), f.student(), null,
                new AppointmentService.LocalInterval(at(9), at(13), "Etc/UTC", "+00:00", "+00:00"),
                UUID.randomUUID()));
        var appointment = appointments.decide(new AppointmentService.DecisionCommand(f.trainer(),
                request.request().requestId(), "ACCEPT", 0, UUID.randomUUID())).appointment();
        Item item = new Item(UUID.randomUUID(), f.session(), 1, 1, 1, at(10), at(11),
                "+00:00", "+00:00", appointment.appointmentId());
        UUID proposal = proposals.create(new Create(f.trainer(), f.student(), f.plan(), f.version(), 1,
                anchor(), "Etc/UTC", List.of(item), "linked-change-source")).proposal().proposalId();
        UUID old = proposals.decide(new Decide(f.student(), proposal, 0, "ACCEPT", null,
                "linked-change-accept")).confirmedBatch().items().getFirst().occurrenceId();
        assertFailure("WORKOUT_SCHEDULE_APPOINTMENT_LINKED", () -> changes.reschedule(
                new WorkoutScheduleChangeUseCase.Reschedule(old, f.student(), 0,
                        new WorkoutScheduleChangeUseCase.Destination(at(12), at(14), "Etc/UTC", "+00:00", "+00:00"),
                        null, "outside-linked-appointment")));
        var moved = changes.reschedule(new WorkoutScheduleChangeUseCase.Reschedule(old, f.student(), 0,
                new WorkoutScheduleChangeUseCase.Destination(at(11), at(12), "Etc/UTC", "+00:00", "+00:00"),
                null, "inside-linked-appointment"));
        UUID successor = moved.replacementOccurrenceId();
        assertThat(jdbc.queryForObject("SELECT planned_workout_id FROM fitness.appointments WHERE id=?",
                UUID.class, appointment.appointmentId())).isEqualTo(successor);
        assertThat(calendar.detail(f.student(), old).linkedAppointmentId()).isNull();
        assertThat(calendar.detail(f.student(), successor).linkedAppointmentId()).isEqualTo(appointment.appointmentId());
        assertThat(qualifying.existsForOccurrence(old)).isFalse();
        // Execution qualification additionally requires DB time inside the future appointment.
        assertThat(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM fitness.appointments a
                  JOIN fitness.planned_workouts p ON p.id=a.planned_workout_id
                  WHERE a.id=? AND p.id=? AND a.status='CONFIRMED'
                    AND a.start_at<=p.planned_start_at AND a.end_at>=p.planned_end_at)
                """, Boolean.class, appointment.appointmentId(), successor)).isTrue();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.appointment_events_v2 WHERE appointment_id=? AND event_type='WORKOUT_LINK_TRANSFERRED'",
                Integer.class, appointment.appointmentId())).isOne();
        var cancelled = changes.cancel(new WorkoutScheduleChangeUseCase.Cancel(successor, f.student(), 0,
                "Không tập", "linked-successor-cancel"));
        assertThat(cancelled.previousStatus()).isEqualTo("CANCELLED");
        assertThat(jdbc.queryForObject("SELECT planned_workout_id FROM fitness.appointments WHERE id=?",
                UUID.class, appointment.appointmentId())).isNull();
        assertThat(calendar.detail(f.student(), successor).linkedAppointmentId()).isNull();
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.appointments WHERE id=?",
                String.class, appointment.appointmentId())).isEqualTo("CONFIRMED");
        assertThat(notifications.list(f.trainer(), 0, 20).items())
                .anySatisfy(notice -> assertThat(notice.eventType()).isEqualTo("LINKED_WORKOUT_CANCELLED"));
        long version = jdbc.queryForObject("SELECT version FROM fitness.appointments WHERE id=?",
                Long.class, appointment.appointmentId());
        assertThat(appointments.cancel(new AppointmentService.CancelCommand(f.student(),
                appointment.appointmentId(), version, "Không còn buổi tập", UUID.randomUUID()))
                .appointment().status()).isEqualTo("CANCELLED");
    }

    @Test void revisionRetiresOnlyPendingVersionAndReplaysWithoutDuplicating() throws Exception {
        Fixture f = fixture();
        UUID old = proposals.create(command(f, "revision-original", at(10))).proposal().proposalId();
        var update = command(f, "revision-update", at(12));
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_VERSION_CONFLICT", () -> proposals.revise(old, 1, update));
        org.junit.jupiter.api.Assertions.assertEquals("PENDING", proposals.detail(f.trainer(), old).status());
        var revised = proposals.revise(old, 0, update);
        org.junit.jupiter.api.Assertions.assertEquals("WITHDRAWN", proposals.detail(f.trainer(), old).status());
        org.junit.jupiter.api.Assertions.assertEquals("PENDING", revised.proposal().status());
        var first = presentation.present(proposals.detail(f.student(), old));
        assertThat(first.supersededByProposalId()).isEqualTo(revised.proposal().proposalId());
        assertThat(first.latestProposalStatus()).isEqualTo("PENDING");
        var replay = proposals.revise(old, 0, update);
        org.junit.jupiter.api.Assertions.assertTrue(replay.replayed());
        org.junit.jupiter.api.Assertions.assertEquals(revised.proposal().proposalId(), replay.proposal().proposalId());
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_STATE_CONFLICT", () ->
                proposals.revise(old, 0, command(f, "revision-stale", at(13))));
        var latest = proposals.revise(revised.proposal().proposalId(), 0, command(f, "revision-third", at(13))).proposal();
        assertThat(presentation.present(proposals.detail(f.student(), old)).supersededByProposalId())
                .isEqualTo(latest.proposalId());
        assertThat(presentation.present(latest).supersededByProposalId()).isNull();
        proposals.withdraw(new Withdraw(f.trainer(), latest.proposalId(), 0, "last-withdraw"));
        assertThat(presentation.present(proposals.detail(f.student(), old)).latestProposalStatus()).isEqualTo("WITHDRAWN");
        assertThat(presentation.present(proposals.detail(f.student(), latest.proposalId())).supersededByProposalId()).isNull();
    }

    @Test void revisionAndAcceptanceCannotBothCommit() throws Exception {
        Fixture f = fixture();
        UUID old = proposals.create(command(f, "race-original", at(10))).proposal().proposalId();
        var update = command(f, "race-update", at(12));
        var gate = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var edit = pool.submit(() -> { await(gate); return proposals.revise(old, 0, update); });
            var accept = pool.submit(() -> { await(gate); return proposals.decide(
                    new Decide(f.student(), old, 0, "ACCEPT", null, "race-accept")); });
            gate.countDown();
            int success = 0;
            for (Future<?> task : java.util.List.of(edit, accept)) {
                try { task.get(20, TimeUnit.SECONDS); success++; }
                catch (java.util.concurrent.ExecutionException failure) {
                    assertThat(failure.getCause()).isInstanceOf(WorkoutScheduleFailure.class);
                }
            }
            assertThat(success).isOne();
            var view = presentation.present(proposals.detail(f.student(), old));
            assertThat(view.status()).isIn("WITHDRAWN", "ACCEPTED");
            assertThat(view.supersededByProposalId() != null).isEqualTo("WITHDRAWN".equals(view.status()));
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches WHERE source_proposal_id=?",
                    Integer.class, old)).isEqualTo("ACCEPTED".equals(view.status()) ? 1 : 0);
        }
    }

    @Test void trainerProposalListRequiresCurrentViewAndScopesOwnStudentAndStatus() throws Exception {
        Fixture f = fixture(), other = fixture();
        UUID first = proposals.create(command(f, "read-own-first", at(10))).proposal().proposalId();
        UUID second = proposals.create(command(f, "read-own-second", at(12))).proposal().proposalId();
        UUID otherProposal = proposals.create(command(other, "read-other", at(10))).proposal().proposalId();
        proposals.decide(new Decide(f.student(), first, 0, "REJECT", null, "read-reject"));
        assertThat(notifications.list(f.student(), 0, 20).items())
                .anySatisfy(item -> assertThat(item.eventType()).isEqualTo("WORKOUT_SCHEDULE_PROPOSAL_PENDING"));
        assertThat(notifications.list(f.trainer(), 0, 20).items())
                .anySatisfy(item -> assertThat(item.eventType()).isEqualTo("WORKOUT_SCHEDULE_PROPOSAL_REJECTED"));
        sharing.grantOrReplace(f.student(), f.relationship(), DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, null, null, null, 0L, UUID.randomUUID());

        mvc.perform(trainerProposals(f.trainer(), f.student()).param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(2))
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.items[0].proposalId").value(second.toString()))
                .andExpect(jsonPath("$.items[0].trainerDisplayName").value("Person"))
                .andExpect(jsonPath("$.items[0].sourcePlanName").value("Trainer plan"))
                .andExpect(jsonPath("$.items[0].items[0].sourceSessionName").value("Session"))
                .andExpect(jsonPath("$.items[0].items[0].sourceSessionFocus").value(nullValue()));
        mvc.perform(trainerProposals(f.trainer(), f.student()).param("page", "1").param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].proposalId").value(first.toString()));
        mvc.perform(trainerProposals(f.trainer(), f.student()).param("status", "PENDING"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalItems").value(1))
                .andExpect(jsonPath("$.items[0].proposalId").value(second.toString()));
        mvc.perform(trainerProposals(f.trainer(), f.student()).param("status", "REJECTED"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].proposalId").value(first.toString()));
        mvc.perform(trainerProposals(f.trainer(), other.student()))
                .andExpect(status().isNotFound())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content()
                        .string(not(containsString(otherProposal.toString()))));
        mvc.perform(get("/api/v1/planned-workout-schedule-proposals/{id}", second)
                .with(jwt().jwt(token -> token.subject(f.trainer().toString()))))
                .andExpect(status().isOk());
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", () ->
                proposals.withdraw(new Withdraw(f.trainer(), second, 0, "view-cannot-withdraw")));
    }

    @Test void trainerListConcealsRevokedPausedEndedAndRejectsInvalidPaging() throws Exception {
        Fixture revoked = fixture(), paused = fixture(), ended = fixture();
        UUID secret = proposals.create(command(revoked, "secret-proposal", at(10))).proposal().proposalId();
        proposals.create(command(paused, "paused-proposal", at(10)));
        proposals.create(command(ended, "ended-proposal", at(10)));
        mvc.perform(trainerProposals(revoked.trainer(), revoked.student()).param("status", "INVALID"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("WORKOUT_SCHEDULE_VALIDATION_FAILED"));
        mvc.perform(trainerProposals(revoked.trainer(), revoked.student()).param("page", "-1"))
                .andExpect(status().isBadRequest());
        mvc.perform(trainerProposals(revoked.trainer(), revoked.student()).param("size", "101"))
                .andExpect(status().isBadRequest());
        mvc.perform(trainerProposals(revoked.trainer(), revoked.student()).param("page", "bad"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("WORKOUT_SCHEDULE_VALIDATION_FAILED"));

        sharing.revoke(revoked.student(), revoked.relationship(), revoked.permission(), 0,
                "Revoked schedule access", UUID.randomUUID());
        assertThat(notifications.list(revoked.trainer(), 0, 20).items())
                .noneMatch(item -> item.eventType().startsWith("WORKOUT_SCHEDULE_PROPOSAL_"));
        lifecycle.relationshipAction(paused.student(), paused.relationship(), "PAUSE", 1,
                null, UUID.randomUUID());
        lifecycle.relationshipAction(ended.student(), ended.relationship(), "END", 1,
                "Coaching ended", UUID.randomUUID());
        for (Fixture f : List.of(revoked, paused, ended)) {
            mvc.perform(trainerProposals(f.trainer(), f.student()))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.errorCode").value("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND"))
                    .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content()
                            .string(not(containsString(secret.toString()))));
        }
        mvc.perform(trainerProposals(ended.student(), ended.student()))
                .andExpect(status().isNotFound());
    }

    @Test void studentKeepsProposalAndSeesCurrentTrainerNameWithExactSourceAfterEnd() throws Exception {
        Fixture f = fixture();
        UUID id = proposals.create(command(f, "old-version-proposal", at(10))).proposal().proposalId();
        jdbc.update("UPDATE fitness.users SET display_name='Updated Trainer' WHERE id=?", f.trainer());
        Timestamp boundary = jdbc.queryForObject("SELECT clock_timestamp() + interval '1 second'", Timestamp.class);
        jdbc.update("UPDATE fitness.workout_plan_versions SET effective_until=? WHERE id=?", boundary, f.version());
        UUID nextVersion = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.workout_plan_versions
                (id,workout_plan_id,version_number,effective_from,effective_until,change_level,created_by)
                VALUES (?,?,2,?,?,'MAJOR',?)
                """, nextVersion, f.plan(), boundary,
                Timestamp.from(boundary.toInstant().plusSeconds(1)), f.trainer());
        jdbc.update("""
                INSERT INTO fitness.workout_plan_sessions
                (id,workout_plan_version_id,week_number,day_number,sequence_number,name,session_focus,supervision_requirement)
                VALUES (?,?,1,1,1,'New version session','New focus','SELF_ALLOWED')
                """, UUID.randomUUID(), nextVersion);
        jdbc.update("""
                UPDATE fitness.workout_plan_versions
                SET effective_until=NULL,locked_at=?,locked_by=?,lock_reason='ACTIVATED'
                WHERE id=?
                """, boundary, f.trainer(), nextVersion);
        lifecycle.relationshipAction(f.student(), f.relationship(), "END", 1,
                "Coaching ended", UUID.randomUUID());
        mvc.perform(get("/api/v1/planned-workout-schedule-proposals/me")
                .with(jwt().jwt(token -> token.subject(f.student().toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].proposalId").value(id.toString()))
                .andExpect(jsonPath("$.items[0].trainerDisplayName").value("Updated Trainer"))
                .andExpect(jsonPath("$.items[0].sourcePlanName").value("Trainer plan"))
                .andExpect(jsonPath("$.items[0].sourcePlanVersionId").value(f.version().toString()))
                .andExpect(jsonPath("$.items[0].items[0].sourceSessionName").value("Session"));
        mvc.perform(get("/api/v1/planned-workout-schedule-proposals/{id}", id)
                .with(jwt().jwt(token -> token.subject(f.student().toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.trainerDisplayName").value("Updated Trainer"));
        mvc.perform(trainerProposals(f.trainer(), f.student())).andExpect(status().isNotFound());
    }

    private org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder trainerProposals(
            UUID trainer, UUID student) {
        return get("/api/v1/students/{studentId}/planned-workout-schedule-proposals", student)
                .with(jwt().jwt(token -> token.subject(trainer.toString())));
    }

    @Test void newTrainerCannotListFormerTrainersProposalForSameStudent() throws Exception {
        Fixture former = fixture();
        proposals.create(command(former, "former-proposal", at(10)));
        lifecycle.relationshipAction(former.student(), former.relationship(), "END", 1,
                "Coaching ended", UUID.randomUUID());
        UUID nextTrainer = person("TRAINER");
        Outcome pending = lifecycle.initiate(former.student(), former.student(), nextTrainer, UUID.randomUUID());
        Outcome active = lifecycle.relationshipAction(nextTrainer, pending.relationship().id(), "ACCEPT",
                0, null, UUID.randomUUID());
        sharing.grantOrReplace(former.student(), active.relationship().id(), DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, null, null, null, null, UUID.randomUUID());

        mvc.perform(trainerProposals(nextTrainer, former.student()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(0))
                .andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(trainerProposals(former.trainer(), former.student()))
                .andExpect(status().isNotFound());
    }

    @Test void createListWithdrawAndReplayExposeOneTerminalProposal() throws Exception {
        Fixture f = fixture();
        UUID id = proposals.create(command(f, "list-withdraw-create", at(10))).proposal().proposalId();
        mvc.perform(trainerProposals(f.trainer(), f.student()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].proposalId").value(id.toString()))
                .andExpect(jsonPath("$.items[0].status").value("PENDING"));
        String body = "{\"expectedProposalVersion\":0,\"commandKey\":\"list-withdraw-key\"}";
        for (boolean replayed : List.of(false, true)) {
            mvc.perform(post("/api/v1/planned-workout-schedule-proposals/{id}/withdraw", id)
                    .with(jwt().jwt(token -> token.subject(f.trainer().toString())))
                    .contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.proposal.status").value("WITHDRAWN"))
                    .andExpect(jsonPath("$.proposal.proposalVersion").value(1))
                    .andExpect(jsonPath("$.proposal.trainerDisplayName").value("Person"))
                    .andExpect(jsonPath("$.replayed").value(replayed));
        }
        mvc.perform(trainerProposals(f.trainer(), f.student()).param("status", "WITHDRAWN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(1))
                .andExpect(jsonPath("$.items[0].proposalId").value(id.toString()));
    }

    @Test void trainerCalendarPresentsConfirmedBatchIntentButNeverStudentActions() throws Exception {
        Fixture f = fixture();
        var pending = proposals.create(command(f, "trainer-calendar-source", at(10))).proposal();
        var accepted = proposals.decide(new Decide(f.student(), pending.proposalId(), 0,
                "ACCEPT", null, "trainer-calendar-accept"));
        UUID occurrence = accepted.confirmedBatch().items().getFirst().occurrenceId();
        sharing.grantOrReplace(f.student(), f.relationship(), DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, null, null, null, 0L, UUID.randomUUID());
        Instant at = at(10).toInstant(ZoneOffset.UTC);
        mvc.perform(trainerCalendar(f.trainer(), f.student(), at.minusSeconds(1).toString(),
                        at.plusSeconds(1).toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].occurrenceId").value(occurrence.toString()))
                .andExpect(jsonPath("$.items[0].occurrenceVersion").value(0))
                .andExpect(jsonPath("$.items[0].timezone").value("Etc/UTC"))
                .andExpect(jsonPath("$.items[0].localStart").value(at(10).toString()))
                .andExpect(jsonPath("$.items[0].sessionSummary.planSessionId").value(f.session().toString()))
                .andExpect(jsonPath("$.items[0].availableActions").isEmpty());
    }

    @Test void trainerCalendarUsesCurrentViewGrantAndStudentProjectionWithoutExecutionActions() throws Exception {
        Fixture f = fixture();
        sharing.grantOrReplace(f.student(), f.relationship(), DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, null, null, null, 0L, UUID.randomUUID());
        Instant at = at(10).toInstant(ZoneOffset.UTC);
        UUID first = legacyCalendarRow(f.student(), f.session(), at);
        UUID second = legacyCalendarRow(f.student(), f.session(), at);
        UUID before = first.toString().compareTo(second.toString()) < 0 ? first : second;
        UUID after = before.equals(first) ? second : first;
        UUID orphan = legacyCalendarRow(f.student(), null, at.plusSeconds(3600));
        String from = at.minusSeconds(1).atOffset(ZoneOffset.ofHours(7)).toString();
        String until = at.plusSeconds(3601).atOffset(ZoneOffset.ofHours(7)).toString();

        mvc.perform(trainerCalendar(f.trainer(), f.student(), from, until).param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(3))
                .andExpect(jsonPath("$.totalPages").value(3))
                .andExpect(jsonPath("$.items[0].occurrenceId").value(before.toString()))
                .andExpect(jsonPath("$.items[0].occurrenceVersion").value(0))
                .andExpect(jsonPath("$.items[0].planSummary.planId").value(f.plan().toString()))
                .andExpect(jsonPath("$.items[0].sessionSummary.planSessionId").value(f.session().toString()))
                .andExpect(jsonPath("$.items[0].availableActions").isEmpty())
                .andExpect(jsonPath("$.items[0].plannedEndAt").value(nullValue()))
                .andExpect(jsonPath("$.items[0].timezone").value(nullValue()))
                .andExpect(jsonPath("$.items[0].localStart").value(nullValue()))
                .andExpect(jsonPath("$.items[0].localEnd").value(nullValue()))
                .andExpect(jsonPath("$.items[0].startUtcOffset").value(nullValue()))
                .andExpect(jsonPath("$.items[0].endUtcOffset").value(nullValue()));
        mvc.perform(trainerCalendar(f.trainer(), f.student(), from, until)
                        .param("page", "1").param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].occurrenceId").value(after.toString()));
        mvc.perform(trainerCalendar(f.trainer(), f.student(), from, until)
                        .param("page", "2").param("size", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].occurrenceId").value(orphan.toString()))
                .andExpect(jsonPath("$.items[0].planSummary").value(nullValue()))
                .andExpect(jsonPath("$.items[0].sessionSummary").value(nullValue()))
                .andExpect(jsonPath("$.items[0].availableActions").isEmpty());
        mvc.perform(trainerCalendar(f.trainer(), f.student(), at.toString(),
                        at.plus(93, java.time.temporal.ChronoUnit.DAYS).toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalItems").value(3));
        mvc.perform(trainerCalendar(f.trainer(), f.student(), at.toString(),
                        at.plus(93, java.time.temporal.ChronoUnit.DAYS).plusNanos(1).toString()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("WORKOUT_SCHEDULE_WINDOW_INVALID"));
    }

    @Test void trainerCalendarConcealsUnrelatedRevokedAndFormerTrainer() throws Exception {
        Fixture f = fixture(), other = fixture(), revoked = fixture(), former = fixture(), expired = fixture();
        Instant at = at(10).toInstant(ZoneOffset.UTC);
        UUID secret = legacyCalendarRow(f.student(), f.session(), at);
        String from = at.minusSeconds(1).toString(), until = at.plusSeconds(1).toString();
        mvc.perform(trainerCalendar(other.trainer(), f.student(), from, until))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.errorCode").value("PLANNED_WORKOUT_NOT_FOUND"))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.content()
                        .string(not(containsString(secret.toString()))));
        mvc.perform(trainerCalendar(f.trainer(), other.student(), from, until))
                .andExpect(status().isNotFound());
        sharing.revoke(revoked.student(), revoked.relationship(), revoked.permission(), 0,
                "Student revoked calendar access", UUID.randomUUID());
        mvc.perform(trainerCalendar(revoked.trainer(), revoked.student(), from, until))
                .andExpect(status().isNotFound());
        lifecycle.relationshipAction(former.student(), former.relationship(), "PAUSE", 1,
                null, UUID.randomUUID());
        mvc.perform(trainerCalendar(former.trainer(), former.student(), from, until))
                .andExpect(status().isNotFound());
        lifecycle.relationshipAction(expired.student(), expired.relationship(), "END", 1,
                "Coaching ended", UUID.randomUUID());
        mvc.perform(trainerCalendar(expired.trainer(), expired.student(), from, until))
                .andExpect(status().isNotFound());
        mvc.perform(trainerCalendar(f.student(), f.student(), from, until))
                .andExpect(status().isNotFound());
    }

    private org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder trainerCalendar(
            UUID trainer, UUID student, String from, String until) {
        return get("/api/v1/students/{studentId}/planned-workouts", student)
                .param("from", from).param("until", until)
                .with(jwt().jwt(token -> token.subject(trainer.toString())));
    }

    private UUID legacyCalendarRow(UUID student, UUID session, Instant at) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.planned_workouts
                (id,student_id,workout_plan_session_id,planned_start_at,original_planned_start_at,created_by)
                VALUES (?,?,?,?,?,?)
                """, id, student, session, Timestamp.from(at), Timestamp.from(at), student);
        return id;
    }

    @Test void httpCreateListDetailAndDecisionUseContractShapes() throws Exception {
        Fixture f = fixture();
        LocalDateTime start = at(10);
        String body = """
                {"planId":"%s","sourcePlanVersionId":"%s","expectedPlanAggregateVersion":1,
                 "weekAnchorDate":"%s","timezone":"Etc/UTC","commandKey":"http-create",
                 "items":[{"clientItemId":"%s","planSessionId":"%s","weekNumber":1,
                  "dayNumber":1,"sequenceNumber":1,"localStart":"%s","localEnd":"%s",
                  "startUtcOffset":"+00:00","endUtcOffset":"+00:00"}]}
                """.formatted(f.plan(), f.version(), anchor(), UUID.randomUUID(), f.session(),
                start, start.plusHours(1));
        String created = mvc.perform(post("/api/v1/students/{student}/planned-workout-schedule-proposals", f.student())
                .with(jwt().jwt(jwt -> jwt.subject(f.trainer().toString())))
                .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.proposal.status").value("PENDING"))
                .andExpect(jsonPath("$.proposal.proposalVersion").value(0))
                .andReturn().getResponse().getContentAsString();
        assertThat(countOccurrences(f)).isZero();
        String proposalId = new tools.jackson.databind.ObjectMapper().readTree(created)
                .get("proposal").get("proposalId").asText();
        mvc.perform(get("/api/v1/planned-workout-schedule-proposals/me")
                .with(jwt().jwt(jwt -> jwt.subject(f.student().toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].proposalId").value(proposalId));
        mvc.perform(get("/api/v1/planned-workout-schedule-proposals/{id}", proposalId)
                .with(jwt().jwt(jwt -> jwt.subject(f.trainer().toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sourcePlanVersionId").value(f.version().toString()));
        mvc.perform(post("/api/v1/planned-workout-schedule-proposals/{id}/decisions", proposalId)
                .with(jwt().jwt(jwt -> jwt.subject(f.student().toString())))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"expectedProposalVersion\":0,\"decision\":\"ACCEPT\",\"commandKey\":\"http-accept\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.proposal.status").value("ACCEPTED"))
                .andExpect(jsonPath("$.confirmedBatch.items[0].occurrenceVersion").value(0));
        assertThat(countOccurrences(f)).isOne();
    }

    @Test void trainerProposalCreatesNoOccurrenceAndStudentAcceptsWholeBatchWithReplay() {
        Fixture f = fixture();
        Create command = command(f, "proposal-create", at(10));
        CommandResult created = proposals.create(command);
        assertThat(created.proposal().status()).isEqualTo("PENDING");
        assertThat(created.proposal().proposalVersion()).isZero();
        assertThat(created.proposal().coachingPeriodId()).isEqualTo(f.period());
        assertThat(proposals.create(command)).isEqualTo(new CommandResult(created.proposal(), true));
        assertThat(proposals.listMine(f.student(), "PENDING", 0, 20).items()).hasSize(1);
        assertThat(proposals.detail(f.trainer(), created.proposal().proposalId())).isEqualTo(created.proposal());
        assertThat(countOccurrences(f)).isZero();

        Decide decide = new Decide(f.student(), created.proposal().proposalId(), 0, "ACCEPT", null, "accept-key");
        DecisionResult accepted = proposals.decide(decide);
        assertThat(accepted.proposal().status()).isEqualTo("ACCEPTED");
        assertThat(accepted.proposal().proposalVersion()).isOne();
        assertThat(accepted.confirmedBatch().sourceProposalId()).isEqualTo(created.proposal().proposalId());
        assertThat(accepted.confirmedBatch().items().getFirst().occurrenceVersion()).isZero();
        assertThat(countOccurrences(f)).isOne();
        assertThat(proposals.decide(decide).replayed()).isTrue();
        assertThat(countOccurrences(f)).isOne();
        assertThatThrownBy(() -> proposals.decide(new Decide(f.student(), created.proposal().proposalId(),
                0, "REJECT", null, "accept-key"))).isInstanceOf(WorkoutScheduleFailure.class)
                .extracting("code").isEqualTo("WORKOUT_SCHEDULE_IDEMPOTENCY_CONFLICT");
    }

    @Test void rejectDoesNotRunUnknownEndGuardAndWithdrawNeedsCurrentAuthority() {
        Fixture f = fixture();
        UUID proposal = proposals.create(command(f, "reject-propose", at(10))).proposal().proposalId();
        insertUnknownEnd(f);
        DecisionResult rejected = proposals.decide(new Decide(f.student(), proposal, 0, "REJECT", "Không tập", "reject"));
        assertThat(rejected.confirmedBatch()).isNull();
        assertThat(rejected.proposal().status()).isEqualTo("REJECTED");
        assertThat(countOccurrences(f)).isOne(); // the legacy fixture only
        UUID another = proposals.create(command(f, "withdraw-propose", at(12))).proposal().proposalId();
        assertThat(proposals.withdraw(new Withdraw(f.trainer(), another, 0, "withdraw")).proposal().status())
                .isEqualTo("WITHDRAWN");
        assertThat(proposals.withdraw(new Withdraw(f.trainer(), another, 0, "withdraw")).replayed()).isTrue();
    }

    @Test void acceptUnknownEndDuplicateAndOverlapRollBackProposalTransition() {
        Fixture unknown = fixture();
        UUID proposal = proposals.create(command(unknown, "unknown-propose", at(10))).proposal().proposalId();
        insertUnknownEnd(unknown);
        assertFailure("WORKOUT_SCHEDULE_EXISTING_END_UNKNOWN", () ->
                proposals.decide(new Decide(unknown.student(), proposal, 0, "ACCEPT", null, "unknown-accept")));
        assertThat(proposals.detail(unknown.student(), proposal).status()).isEqualTo("PENDING");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches WHERE student_id=?",
                Integer.class, unknown.student())).isZero();

        Fixture f = fixture();
        UUID first = proposals.create(command(f, "first-propose", at(10))).proposal().proposalId();
        proposals.decide(new Decide(f.student(), first, 0, "ACCEPT", null, "first-accept"));
        UUID duplicate = proposals.create(command(f, "duplicate-propose", at(10))).proposal().proposalId();
        assertFailure("WORKOUT_SCHEDULE_DUPLICATE", () ->
                proposals.decide(new Decide(f.student(), duplicate, 0, "ACCEPT", null, "duplicate-accept")));
        UUID overlap = proposals.create(command(f, "overlap-propose", at(10).plusMinutes(30))).proposal().proposalId();
        assertFailure("WORKOUT_SCHEDULE_OVERLAP", () ->
                proposals.decide(new Decide(f.student(), overlap, 0, "ACCEPT", null, "overlap-accept")));
        assertThat(countOccurrences(f)).isOne();
    }

    @Test void revokedGrantInvalidatesAcceptAndFormerTrainerCannotReadOrWithdraw() throws Exception {
        Fixture f = fixture();
        UUID proposal = proposals.create(command(f, "revoke-propose", at(10))).proposal().proposalId();
        sharing.revoke(f.student(), f.relationship(), f.permission(), 0,
                "No schedule sharing", UUID.randomUUID());
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_INVALIDATED", () ->
                proposals.decide(new Decide(f.student(), proposal, 0, "ACCEPT", null, "revoke-accept")));
        assertThat(countOccurrences(f)).isZero();
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", () -> proposals.detail(f.trainer(), proposal));
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", () ->
                proposals.withdraw(new Withdraw(f.trainer(), proposal, 0, "revoke-withdraw")));
        mvc.perform(get("/api/v1/planned-workout-schedule-proposals/{id}", proposal)
                .with(jwt().jwt(jwt -> jwt.subject(f.trainer().toString()))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.errorCode").value("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND"));
    }

    @Test void stalePlanAndProposalVersionCannotAcceptOrRemap() {
        Fixture f = fixture();
        UUID proposal = proposals.create(command(f, "stale-propose", at(10))).proposal().proposalId();
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_VERSION_CONFLICT", () ->
                proposals.decide(new Decide(f.student(), proposal, 3, "ACCEPT", null, "stale-proposal")));
        jdbc.update("UPDATE fitness.workout_plans SET version=version+1 WHERE id=?", f.plan());
        assertFailure("WORKOUT_SCHEDULE_PLAN_VERSION_STALE", () ->
                proposals.decide(new Decide(f.student(), proposal, 0, "ACCEPT", null, "stale-plan")));
        assertThat(countOccurrences(f)).isZero();
        assertThat(proposals.detail(f.student(), proposal).status()).isEqualTo("PENDING");
    }

    @Test void changedEffectiveVersionIsNotRemappedAndOldReceiptStillReplaysForStudent() {
        Fixture f = fixture();
        UUID accepted = proposals.create(command(f, "accepted-before-change", at(10))).proposal().proposalId();
        Decide acceptedCommand = new Decide(f.student(), accepted, 0, "ACCEPT", null, "accepted-replay");
        proposals.decide(acceptedCommand);
        UUID stale = proposals.create(command(f, "version-before-change", at(13))).proposal().proposalId();
        jdbc.update("UPDATE fitness.workout_plan_versions SET effective_until=clock_timestamp() WHERE id=?", f.version());
        UUID next = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.workout_plan_versions
                (id,workout_plan_id,version_number,change_level,created_by,effective_from,locked_at,locked_by,lock_reason)
                VALUES (?,?,2,'MAJOR',?,clock_timestamp(),clock_timestamp(),?,'ACTIVATED')
                """, next, f.plan(), f.trainer(), f.trainer());
        assertFailure("WORKOUT_SCHEDULE_PLAN_VERSION_STALE", () ->
                proposals.decide(new Decide(f.student(), stale, 0, "ACCEPT", null, "stale-source")));
        assertThat(proposals.decide(acceptedCommand).replayed()).isTrue();
        assertThat(countOccurrences(f)).isOne();
    }

    @Test void proposalValidationRejectsDstGapAndAcceptRechecksNinetyDayBoundary() {
        Fixture f = fixture();
        LocalDate week = LocalDate.of(2027, 3, 8);
        LocalDateTime gap = LocalDateTime.of(2027, 3, 14, 2, 30);
        Create invalid = new Create(f.trainer(), f.student(), f.plan(), f.version(), 1, week,
                "America/New_York", List.of(new Item(UUID.randomUUID(), f.session(), 1, 1, 1,
                gap, gap.plusHours(1), "-05:00", "-04:00")), "gap-key");
        assertFailure("VALIDATION_FAILED", () -> proposals.create(invalid));
        LocalDate distant = LocalDate.now(ZoneOffset.UTC).plusWeeks(15)
                .with(TemporalAdjusters.nextOrSame(DayOfWeek.MONDAY));
        LocalDateTime start = distant.atTime(10, 0);
        Create future = new Create(f.trainer(), f.student(), f.plan(), f.version(), 1, distant,
                "Etc/UTC", List.of(new Item(UUID.randomUUID(), f.session(), 1, 1, 1,
                start, start.plusHours(1), "+00:00", "+00:00")), "future-propose");
        UUID proposal = proposals.create(future).proposal().proposalId();
        assertFailure("VALIDATION_FAILED", () ->
                proposals.decide(new Decide(f.student(), proposal, 0, "ACCEPT", null, "future-accept")));
        assertThat(countOccurrences(f)).isZero();
    }

    @Autowired MonthlyPlannerService planner;

    @Test void coachReadsCheckinsThroughPostgresAuthorityLocksAndLosesAccessOnRevocation() throws Exception {
        var f = fixture();
        var permission = sharing.grantOrReplace(f.student(), f.relationship(), DataScope.WORKOUT_HISTORY,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, java.time.Instant.now().minusSeconds(3600),
                null, null, null, UUID.randomUUID());
        seedPersonal(f, anchor(), personal("Squat", "08:00"));
        String path = "/api/v1/planner/daily-checkins?from=" + anchor() + "&studentId=" + f.student();
        mvc.perform(get(path).with(jwt().jwt(j -> j.subject(f.trainer().toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].sessions[0].name").value("Squat"))
                .andExpect(jsonPath("$[0].editable").value(false));
        sharing.revoke(f.student(), f.relationship(), permission.id(), permission.version(), null, UUID.randomUUID());
        mvc.perform(get(path).with(jwt().jwt(j -> j.subject(f.trainer().toString()))))
                .andExpect(status().isForbidden());
    }

    private Day personal(String name, String time) {
        return new Day(name, time, List.of(new Exercise("", name, "3", "reps", "10", "25", time,
                "CUSTOM", "row-" + name, 1)), List.of(new Meal("Snack", "Apple", "12:00", "", "apple", 1)));
    }

    private void seedPersonal(Fixture f, LocalDate date, Day day) {
        String key = date.toString().substring(0, 7);
        var month = planner.month(f.student(), key);
        var days = new java.util.TreeMap<>(month.days());
        days.put(String.valueOf(date.getDayOfMonth()), day);
        planner.saveMonth(f.student(), key, new SaveMonth(month.version(), days, UUID.randomUUID().toString()));
    }

    private UUID rangeProposal(Fixture f) {
        UUID template = UUID.randomUUID(), variation = UUID.randomUUID(), exercise = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.exercises(id,code,name,admin_status,created_by) VALUES (?,?,?,'ACTIVE',?)",
                exercise, "ex-" + exercise, "Press", f.trainer());
        jdbc.update("INSERT INTO fitness.exercise_variations(id,exercise_id,code,name,is_active) VALUES (?,?,?,?,true)",
                variation, exercise, "var-" + variation, "Press");
        var days = new java.util.TreeMap<String, Day>();
        var slots = new java.util.ArrayList<TemplateSlot>();
        for (int i : List.of(0, 2, 4)) {
            String key = anchor().plusDays(i).toString();
            days.put(key, new Day("Session " + i, "18:00", List.of(new Exercise(exercise.toString(),
                    "Press", "3", "reps", "10", "", "18:00", "CATALOG", "item-" + i, 1)), List.of()));
            slots.add(new TemplateSlot(key, at(18).plusDays(i), at(19).plusDays(i), "+00:00", "+00:00"));
        }
        planner.saveTemplate(f.trainer(), template, new SaveTemplate("Coach template", 0, days,
                "range-template-"+template, 2, "DATED_RANGE", anchor(), anchor().plusDays(7), "Etc/UTC", null));
        return proposals.fromTemplate(new ScheduleProposalUseCase.FromTemplate(f.trainer(), f.student(), template,
                1, "Etc/UTC", slots, "send-range-"+template, anchor(), anchor(), anchor().plusDays(7))).proposal().proposalId();
    }

    private Apply applyProgram(Fixture f, UUID id, LocalDate start, String key, boolean backup) {
        var preview = planner.previewProgram(f.student(),id,start);
        var months = new java.util.TreeMap<String,Long>();
        start.datesUntil(preview.endExclusive()).forEach(date -> {
            String month = YearMonth.from(date).toString();
            months.computeIfAbsent(month,m->planner.month(f.student(),m).version());
        });
        var selection = planner.activeSelection(f.student());
        return new Apply(months.firstEntry().getValue(),1,months.firstKey(),preview.timezone(),key,
                selection.active()?selection.selectionVersion():0L,months,"REPLACE_ALL",start,true,null,
                preview.previewToken(),preview.replacedDays()>0 ? backup : null);
    }

    private UUID programWithOpenTargets(Fixture f, String key) {
        UUID template = UUID.randomUUID(), exercise = UUID.randomUUID();
        jdbc.update("insert into fitness.exercises(id,code,name,admin_status,created_by) values (?,?,?,'ACTIVE',?)",
                exercise, "ex-" + exercise, "Backward arm circles", f.trainer());
        jdbc.update("insert into fitness.exercise_variations(id,exercise_id,code,name,is_active) values (?,?,?,?,true)",
                UUID.randomUUID(), exercise, "var-" + exercise, "Arm circles");
        var days = new java.util.TreeMap<String, Day>();
        var slots = new java.util.ArrayList<TemplateSlot>();
        for (int i : List.of(0, 1, 2, 4)) {
            String date = anchor().plusDays(i).toString();
            var rows = new java.util.ArrayList<Exercise>();
            rows.add(new Exercise(exercise.toString(), "Backward arm circles", i == 0 ? "5" : i == 4 ? "3" : "",
                    "reps", i == 0 ? "5" : i == 4 ? "3" : "", "", "07:00", "CATALOG", "one", 0));
            if (i == 0) rows.add(new Exercise(exercise.toString(), "Arm circles", "5", "reps", "5",
                    "", "07:01", "CATALOG", "two", 1));
            days.put(date, new Day("Session " + i, "07:00", rows, List.of()));
            slots.add(new TemplateSlot(date, at(7).plusDays(i), at(8).plusDays(i), "+00:00", "+00:00"));
        }
        planner.saveTemplate(f.trainer(), template, new SaveTemplate("Gehihi", 0, days,
                key+"-source", 2, "DATED_RANGE", anchor(), anchor().plusDays(5), "Etc/UTC", null));
        return proposals.fromTemplate(new ScheduleProposalUseCase.FromTemplate(f.trainer(), f.student(), template,
                1, "Etc/UTC", slots, key+"-send", anchor(), anchor(), anchor().plusDays(5))).proposal().proposalId();
    }

    @Test void malformedSealedProgramRejectsReceiptWithoutReturningAServerError() throws Exception {
        var f = fixture();
        var id = programWithOpenTargets(f,"broken");
        jdbc.update("""
                update fitness.sealed_program_sessions set exercises=jsonb_set(exercises,'{0,name}',to_jsonb(''::text))
                where session_id in (select plan_session_id from fitness.workout_schedule_proposal_items where proposal_id=?)
                """,id);
        mvc.perform(post("/api/v1/planned-workout-schedule-proposals/{id}/decisions",id)
                .with(jwt().jwt(jwt->jwt.subject(f.student().toString())))
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"expectedProposalVersion":0,"decision":"ACCEPT","commandKey":"invalid-snapshot"}
                        """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.errorCode").value("WORKOUT_SCHEDULE_SOURCE_MISMATCH"));
        assertThat(proposals.detail(f.student(), id).status()).isEqualTo("PENDING");
        assertThat(planner.templates(f.student(),true)).isEmpty();
        assertThat(countOccurrences(f)).isZero();
    }

    @Test void missingTargetsSurviveReceiptReplacementBackupAndExecution() throws Exception {
        var f = fixture();
        var old = programWithOpenTargets(f,"old");
        jdbc.update("delete from fitness.sealed_program_sessions where session_id in " +
                "(select plan_session_id from fitness.workout_schedule_proposal_items where proposal_id=?)", old);
        var original = proposals.decide(new Decide(f.student(),old,0,"ACCEPT",null,"receive-old")).savedTemplateId();
        planner.applyRange(f.student(), original, applyProgram(f,original,anchor(),"apply-old",false));
        var id = programWithOpenTargets(f,"new");
        for (int i = 0; i < 2; i++) {
            mvc.perform(post("/api/v1/planned-workout-schedule-proposals/{id}/decisions",id)
                    .with(jwt().jwt(jwt->jwt.subject(f.student().toString())))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("""
                            {"expectedProposalVersion":0,"decision":"ACCEPT","commandKey":"open-targets"}
                            """))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.proposal.applied").value(false))
                    .andExpect(jsonPath("$.savedTemplateId").isNotEmpty()).andExpect(jsonPath("$.replayed").value(i==1));
        }
        assertThat(countOccurrences(f)).isEqualTo(4);
        assertThat(planner.templates(f.student(),true)).hasSize(2);
        var next = planner.templates(f.student(),true).stream().filter(t -> !t.id().equals(original)).findFirst().orElseThrow();
        var first = next.days().get(anchor().toString());
        assertThat(first.exercises()).hasSize(2).allMatch(row -> row.time().equals("07:00") && row.sets().equals("5"));
        String day = anchor().plusDays(1).toString();
        var open = next.days().get(day);
        assertThat(open.workoutSessions()).hasSize(1);
        assertThat(open.exercises()).hasSize(1).allMatch(row -> row.sets().isEmpty() && row.count().isEmpty());
        // A client cannot submit an incomplete grouped workout as a newly authored template.
        assertThatThrownBy(() -> planner.saveTemplate(f.student(), UUID.randomUUID(),
                new SaveTemplate("Manual",0,next.days(),"manual",2,"DATED_RANGE",anchor(),
                        anchor().plusDays(5),"Etc/UTC",null)))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
        var preview = planner.previewProgram(f.student(),next.id(),anchor());
        assertThat(preview.replacedDays()).isEqualTo(4);
        assertThat(preview.canSaveCopy()).isTrue();
        var command = applyProgram(f,next.id(),anchor(),"apply-new",true);
        planner.applyRange(f.student(),next.id(),command);
        planner.applyRange(f.student(),next.id(),command);
        assertThat(planner.templates(f.student(),true)).hasSize(3);
        var copy = planner.templates(f.student(),true).stream().filter(t -> !t.id().equals(original) && !t.id().equals(next.id()))
                .findFirst().orElseThrow();
        assertThat(copy.days().get(day).exercises()).hasSize(1).allMatch(row -> row.sets().isEmpty() && row.count().isEmpty());
        assertThat(jdbc.queryForObject("select count(*) from fitness.planned_workouts where student_id=? and status='SCHEDULED'",
                Integer.class,f.student())).isEqualTo(4);
        UUID occurrence = jdbc.queryForObject("select id from fitness.planned_workouts where student_id=? and status='SCHEDULED' and planned_start_at=?",
                UUID.class, f.student(), Timestamp.from(at(7).plusDays(1).toInstant(ZoneOffset.UTC)));
        var started = execution.start(new WorkoutExecutionCommandUseCase.StartCommand(occurrence,f.student(),0,"start-open"));
        var row = started.exercises().getFirst();
        assertThat(row.baselineSetCount()).isEqualTo(1);
        assertThat(row.targetRepsMin()).isNull();
        var set = new com.fitnesscoaching.platform.modules.workout.domain.SetExecution(null,UUID.randomUUID(),1,1,
                "WORKING","COMPLETED",8,null,null,null,null,null,null,null,null,null,null);
        var logged = execution.upsertSet(new WorkoutExecutionCommandUseCase.UpsertSetCommand(
                started.id(),row.id(),f.student(),started.version(),set));
        var completed = execution.complete(new WorkoutExecutionCommandUseCase.TerminalCommand(
                logged.id(),f.student(),logged.version(),"finish-open",null,null));
        assertThat(completed.status().name()).isEqualTo("COMPLETED");
    }

    @Test void olderPendingProgramIsReceivedWithoutCalendarAndCanOnlyBePreviewedByItsOwner() throws Exception {
        var f = fixture();
        var id = rangeProposal(f);
        // Pre-migration proposals have the sealed prescription but no extra planner fields.
        jdbc.update("DELETE FROM fitness.sealed_program_sessions WHERE session_id IN " +
                "(SELECT plan_session_id FROM fitness.workout_schedule_proposal_items WHERE proposal_id=?)", id);
        String path="/api/v1/planned-workout-schedule-proposals/{id}";
        mvc.perform(post(path+"/decisions",id).with(jwt().jwt(jwt->jwt.subject(f.student().toString())))
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"expectedProposalVersion":0,"decision":"ACCEPT","commandKey":"old-pending"}
                    """))
                .andExpect(status().isOk()).andExpect(jsonPath("$.proposal.libraryProgram").value(true))
                .andExpect(jsonPath("$.savedTemplateId").isNotEmpty()).andExpect(jsonPath("$.confirmedBatch").doesNotExist())
                .andExpect(jsonPath("$.proposal.applied").value(false));
        assertThat(countOccurrences(f)).isZero();
        var template=planner.templates(f.student(),true).getFirst();
        assertThat(template.sourceMetadata().get("receivedProposalId")).isEqualTo(id.toString());
        assertThat(template.days()).hasSize(3);
        var url="/api/v1/planner/templates/{id}/apply-preview?startDate="+anchor().plusDays(3);
        mvc.perform(get(url,template.id()).with(jwt().jwt(jwt->jwt.subject(f.student().toString()))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.sessionCount").value(3))
            .andExpect(jsonPath("$.startDate").value(anchor().plusDays(3).toString()))
            .andExpect(jsonPath("$.previewToken").isNotEmpty());
        mvc.perform(get(url,template.id()).with(jwt().jwt(jwt->jwt.subject(person("STUDENT").toString()))))
            .andExpect(status().is4xxClientError());
        var reject=rangeProposal(f);
        proposals.decide(new Decide(f.student(),reject,0,"REJECT",null,"no-program"));
        assertThat(planner.listOwnedTemplates(f.student())).hasSize(1);
        assertThat(countOccurrences(f)).isZero();
    }

    @Test void startedOccurrenceBlocksReplacementUntilCutoverMovesPastIt() {
        var f=fixture();
        var first=proposals.decide(new Decide(f.student(),rangeProposal(f),0,"ACCEPT",null,"receive-original")).savedTemplateId();
        planner.applyRange(f.student(),first,applyProgram(f,first,anchor(),"original",false));
        var next=proposals.decide(new Decide(f.student(),rangeProposal(f),0,"ACCEPT",null,"receive-next")).savedTemplateId();
        var stale=applyProgram(f,next,anchor(),"replacement",false);
        var occurrence=jdbc.queryForObject("select id from fitness.planned_workouts where student_id=? order by planned_start_at limit 1",UUID.class,f.student());
        workoutDirect(f.student(),occurrence,"START","start-delivery");
        assertFailure("WORKOUT_SCHEDULE_PREVIEW_STALE",()->planner.applyRange(f.student(),next,stale));
        assertThat(planner.previewProgram(f.student(),next,anchor()).blocker().code()).isEqualTo("DAY_LOCKED");
        assertThat(countOccurrences(f)).isEqualTo(3);
        assertFailure("WORKOUT_SCHEDULE_DAY_LOCKED",
                () -> planner.applyRange(f.student(),next,applyProgram(f,next,anchor(),"replace-running",false)));
        var window = calendar.listMine(f.student(),at(0).toInstant(ZoneOffset.UTC),at(0).plusDays(7).toInstant(ZoneOffset.UTC),0,100);
        assertThat(window.totalItems()).isEqualTo(3);
        assertThat(window.items()).anyMatch(row -> row.occurrenceId().equals(occurrence));
        assertThat(jdbc.queryForObject("select status::text from fitness.workout_session_logs where planned_workout_id=?",String.class,occurrence)).isEqualTo("IN_PROGRESS");
        assertThat(planner.activeSelection(f.student()).templateId()).isEqualTo(first);
        planner.applyRange(f.student(),next,applyProgram(f,next,anchor().plusDays(1),"apply-next-day",false));
        assertThat(planner.activeSelection(f.student()).templateId()).isEqualTo(next);
        var moved=calendar.listMine(f.student(),at(0).toInstant(ZoneOffset.UTC),at(0).plusDays(7).toInstant(ZoneOffset.UTC),0,100);
        assertThat(moved.totalItems()).isEqualTo(4);
        assertThat(moved.items()).anyMatch(row -> row.occurrenceId().equals(occurrence));
    }

    @Test void reapplySameStartRestoresRestDaysAndReplaysWithoutDuplicateWorkoutsOrBackup() {
        var f=fixture();
        var id=proposals.decide(new Decide(f.student(),rangeProposal(f),0,"ACCEPT",null,"receive-same")).savedTemplateId();
        var start=anchor();
        planner.applyRange(f.student(),id,applyProgram(f,id,start,"first-same",false));
        var rest=start.plusDays(1);
        seedPersonal(f,rest,personal("Extra","07:00"));
        var command=applyProgram(f,id,start,"again-same",true);
        var result=planner.applyRange(f.student(),id,command);
        assertThat(planner.applyRange(f.student(),id,command).selectionId()).isEqualTo(result.selectionId());
        assertThat(planner.month(f.student(),YearMonth.from(rest).toString()).days()).doesNotContainKey(""+rest.getDayOfMonth());
        var window=calendar.listMine(f.student(),at(0).toInstant(ZoneOffset.UTC),at(0).plusDays(7).toInstant(ZoneOffset.UTC),0,100);
        assertThat(window.items()).extracting(o -> o.plannedStartAt()).containsExactly(
                at(18).toInstant(ZoneOffset.UTC),at(18).plusDays(2).toInstant(ZoneOffset.UTC),at(18).plusDays(4).toInstant(ZoneOffset.UTC));
        assertThat(planner.listOwnedTemplates(f.student())).hasSize(2);
        assertThat(planner.activeSelection(f.student()).selectionVersion()).isEqualTo(2);
    }

    @Test void reapplyingTheSameProgramAcrossMonthsRetainsOnlyDatesBeforeEachCutover() {
        var f=fixture();
        var id=proposals.decide(new Decide(f.student(),rangeProposal(f),0,"ACCEPT",null,"receive-again")).savedTemplateId();
        seedPersonal(f,anchor().plusDays(10),personal("Keep","07:00"));
        for (int offset : List.of(0, 1, 40)) {
            var start=anchor().plusDays(offset);
            var apply=applyProgram(f,id,start,"apply-again-"+offset,false);
            planner.applyRange(f.student(),id,apply);
            planner.applyRange(f.student(),id,apply);
            var window=calendar.listMine(f.student(),at(0).toInstant(ZoneOffset.UTC),at(0).plusDays(60).toInstant(ZoneOffset.UTC),0,100);
            var expected = switch(offset) {
                case 0 -> List.of(0,2,4);
                case 1 -> List.of(0,1,3,5);
                default -> List.of(0,1,3,5,40,42,44);
            };
            assertThat(window.items()).extracting(o -> o.plannedStartAt())
                    .containsExactlyElementsOf(expected.stream().map(d -> at(18).plusDays(d).toInstant(ZoneOffset.UTC)).toList());
        }
        var keep=anchor().plusDays(10);
        assertThat(planner.month(f.student(),YearMonth.from(keep).toString()).days().get(""+keep.getDayOfMonth()).title()).isEqualTo("Keep");
    }

    @Test void cancelFutureReceivedProgramKeepsEarlierDeliveryAndPrivateTemplate() {
        var f=fixture();
        var id=proposals.decide(new Decide(f.student(),rangeProposal(f),0,"ACCEPT",null,"receive-cancel")).savedTemplateId();
        planner.applyRange(f.student(),id,applyProgram(f,id,anchor(),"begin",false));
        var later=planner.applyRange(f.student(),id,applyProgram(f,id,anchor().plusDays(40),"next",false));
        var command=new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.CancelSelection(
                later.selectionId(),later.activeSelection().selectionVersion(),"cancel-future");
        planner.cancelSelection(f.student(),command);
        planner.cancelSelection(f.student(),command);
        var window=calendar.listMine(f.student(),at(0).toInstant(ZoneOffset.UTC),at(0).plusDays(60).toInstant(ZoneOffset.UTC),0,100);
        assertThat(window.items()).extracting(o -> o.plannedStartAt()).containsExactly(
                at(18).toInstant(ZoneOffset.UTC),at(18).plusDays(2).toInstant(ZoneOffset.UTC),at(18).plusDays(4).toInstant(ZoneOffset.UTC));
        assertThat(planner.listOwnedTemplates(f.student())).hasSize(1);
    }

    @Test void receiveWhileOverlappingAndReplaceOnlyOnExplicitApplication() throws Exception {
        var f=fixture();
        var proposal=rangeProposal(f);
        var first=proposals.decide(new Decide(f.student(),proposal,0,"ACCEPT",null,"receive-first"));
        var apply=applyProgram(f,first.savedTemplateId(),anchor(),"apply-first",false);
        planner.applyRange(f.student(),first.savedTemplateId(),apply);
        assertThat(countOccurrences(f)).isEqualTo(3);
        String path="/api/v1/planned-workout-schedule-proposals/{id}";
        mvc.perform(get(path,proposal).with(jwt().jwt(jwt->jwt.subject(f.trainer().toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.libraryProgram").value(true))
                .andExpect(jsonPath("$.applied").value(true)).andExpect(jsonPath("$.savedTemplateId").doesNotExist());
        var next=rangeProposal(f);
        var second=proposals.decide(new Decide(f.student(),next,0,"ACCEPT",null,"receive-second"));
        assertThat(countOccurrences(f)).isEqualTo(3);
        assertThat(planner.activeSelection(f.student()).templateId()).isEqualTo(first.savedTemplateId());
        var replace=applyProgram(f,second.savedTemplateId(),anchor(),"apply-second",true);
        planner.applyRange(f.student(),second.savedTemplateId(),replace);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.planned_workouts WHERE student_id=? AND status='CANCELLED'",Integer.class,f.student())).isEqualTo(3);
        assertThat(countOccurrences(f)).isEqualTo(6);
        assertThat(planner.listOwnedTemplates(f.student())).hasSize(3);
    }

    @Test void replacementIsStudentOnlyAndReplaysExactlyOnePrivateDatedCopy() {
        var f = fixture();
        for (int i : List.of(-1, 0, 1, 4, 6, 7))
            seedPersonal(f, anchor().plusDays(i), personal("Old" + i, i == 4 ? "18:30" : "07:00"));
        UUID id = rangeProposal(f);
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", () -> proposals.preview(f.trainer(), id, 0));
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", () -> proposals.preview(person("STUDENT"), id, 0));
        var preview = proposals.preview(f.student(), id, 0);
        assertThat(preview.replacedDays()).isEqualTo(4);
        assertThat(preview.restDays()).isEqualTo(2);
        assertThat(preview.endExclusive()).isEqualTo(anchor().plusDays(7));
        assertThat(preview.previewToken()).isEqualTo(proposals.preview(f.student(), id, 0).previewToken());
        assertThat(planner.listOwnedTemplates(f.student())).isEmpty();
        var accept = new Decide(f.student(), id, 0, "ACCEPT", null, "receive");
        var result = proposals.decide(accept);
        assertThat(result.confirmedBatch()).isNull();
        assertThat(countOccurrences(f)).isZero();
        assertThat(proposals.decide(accept).savedTemplateId()).isEqualTo(result.savedTemplateId());
        assertThat(planner.listOwnedTemplates(f.student())).hasSize(1);
        var program = result.savedTemplateId();
        assertThat(planner.findOwnedTemplate(f.trainer(),program)).isEmpty();
        seedPersonal(f,anchor().plusDays(3),new Day("","",List.of(),List.of(new Meal("Lunch","Rice","12:00",""))));
        assertThat(planner.previewProgram(f.student(),program,anchor()).replacedDays()).isEqualTo(5);
        var apply = applyProgram(f,program,anchor(),"apply-new",true);
        var applied = planner.applyRange(f.student(),program,apply);
        assertThat(planner.applyRange(f.student(),program,apply).version()).isEqualTo(applied.version());
        assertThat(countOccurrences(f)).isEqualTo(3);
        assertThat(planner.listOwnedTemplates(f.student())).hasSize(2);
        var copy = planner.templates(f.student(),true).stream().filter(t->!t.id().equals(program)).findFirst().orElseThrow();
        assertThat(copy.days()).hasSize(5);
        assertThat(copy.days().values()).allMatch(day -> day.meals().size() == 1);
        assertThat(copy.days().get(anchor().plusDays(3).toString()).meals().getFirst().food()).isEqualTo("Rice");
        assertThat(copy.days().get(anchor().toString()).exercises().getFirst().load()).isEqualTo("25");
        assertThat(planner.findOwnedTemplate(f.trainer(), result.savedTemplateId())).isEmpty();
        for (int i : List.of(-1, 0, 1, 4, 6, 7)) {
            var day = anchor().plusDays(i);
            var saved = planner.month(f.student(), day.toString().substring(0, 7)).days().get(String.valueOf(day.getDayOfMonth()));
            if (i < 0 || i > 6) {
                assertThat(saved.meals()).hasSize(1);
                assertThat(saved.exercises()).hasSize(1);
            } else assertThat(saved).isNull();
        }
    }

    @Test void emptyPreviewCannotTurnIntoReplacementAndExplicitOptOutSavesNothing() {
        var f = fixture();
        var id = proposals.create(command(f, "legacy", at(18))).proposal().proposalId();
        var initial = proposals.preview(f.student(), id, 0);
        assertThat(initial.replacedDays()).isZero();
        assertThat(initial.endExclusive()).isEqualTo(anchor().plusDays(1));
        seedPersonal(f, anchor(), personal("Run", "07:00"));
        assertFailure("WORKOUT_SCHEDULE_PREVIEW_STALE", () -> proposals.decide(new Decide(
                f.student(), id, 0, "ACCEPT", null, "stale", initial.previewToken(), null, null)));
        assertThat(countOccurrences(f)).isZero();
        assertThat(proposals.detail(f.student(), id).status()).isEqualTo("PENDING");
        var current = proposals.preview(f.student(), id, 0);
        assertThat(proposals.decide(new Decide(f.student(), id, 0, "ACCEPT", null, "fresh",
                current.previewToken(), "REPLACE_PERSONAL_RANGE", false)).savedTemplateId()).isNull();
        assertThat(planner.listOwnedTemplates(f.student())).isEmpty();
        assertThat(countOccurrences(f)).isOne();
    }

    private void logPersonalWorkout(Fixture f, Instant start, String status) {
        jdbc.update("""
                INSERT INTO fitness.workout_session_logs
                (student_id, performed_start_at, performed_end_at, status, logged_by, snapshot_mode)
                VALUES (?, ?, ?, ?::fitness.actual_workout_status, ?, 'UNPLANNED')
                """, f.student(), Timestamp.from(start),
                "IN_PROGRESS".equals(status) ? null : Timestamp.from(start.plusSeconds(1800)), status, f.student());
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"COMPLETED", "PARTIALLY_COMPLETED", "IN_PROGRESS"})
    void morningWorkoutAllowsEveningProposalWithoutChangingThePreview(String status) {
        var f = fixture();
        jdbc.update("UPDATE fitness.users SET timezone='Asia/Ho_Chi_Minh' WHERE id=?", f.student());
        var day = anchor();
        var id = proposals.create(command(f, "evening", day.atTime(11, 0))).proposal().proposalId();
        var before = proposals.preview(f.student(), id, 0);
        assertThat(before.blocker()).isNull();
        logPersonalWorkout(f, day.atTime(7, 0).atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toInstant(), status);

        var preview = proposals.preview(f.student(), id, 0);
        assertThat(preview.replacedDays()).isZero();
        assertThat(preview.blocker()).isNull();
        assertThat(preview.previewToken()).isEqualTo(before.previewToken());
        proposals.decide(new Decide(f.student(), id, 0, "ACCEPT", null, "evening-allowed", before.previewToken(), null, null));
        assertThat(proposals.detail(f.student(), id).status()).isEqualTo("ACCEPTED");
        assertThat(countOccurrences(f)).isOne();
        assertThat(jdbc.queryForObject("select status::text from fitness.workout_session_logs where student_id=?", String.class, f.student())).isEqualTo(status);
        assertThat(planner.listOwnedTemplates(f.student())).isEmpty();
    }

    @Test void earlierWorkoutDoesNotBlockEveningReplacementAndPrivateBackup() throws Exception {
        var f = fixture();
        var id = rangeProposal(f);
        var original = personal("Yoga", "06:00");
        seedPersonal(f, anchor(), original);
        logPersonalWorkout(f, at(7).plusDays(4).toInstant(ZoneOffset.UTC), "COMPLETED");
        logPersonalWorkout(f, at(5).toInstant(ZoneOffset.UTC), "COMPLETED");
        String path = "/api/v1/planned-workout-schedule-proposals/{id}";
        mvc.perform(get(path + "/acceptance-preview?expectedProposalVersion=0", id)
                .with(jwt().jwt(jwt -> jwt.subject(f.student().toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.blocker").doesNotExist());
        var preview = proposals.preview(f.student(), id, 0);
        mvc.perform(post(path + "/decisions", id).with(jwt().jwt(jwt -> jwt.subject(f.student().toString())))
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"expectedProposalVersion":0,"decision":"ACCEPT","commandKey":"same-day-batch",
                         "previewToken":"%s","replacementMode":"REPLACE_PERSONAL_RANGE","savePersonalCopy":true}
                        """.formatted(preview.previewToken())))
                .andExpect(status().isOk());
        assertThat(proposals.detail(f.student(), id).status()).isEqualTo("ACCEPTED");
        assertThat(countOccurrences(f)).isZero();
        var program = planner.templates(f.student(),true).getFirst().id();
        planner.applyRange(f.student(),program,applyProgram(f,program,anchor(),"apply-after-history",true));
        assertThat(countOccurrences(f)).isEqualTo(3);
        assertThat(planner.listOwnedTemplates(f.student())).hasSize(2);
        assertThat(jdbc.queryForObject("select count(*) from fitness.workout_session_logs where student_id=? and status='COMPLETED'",
                Integer.class, f.student())).isEqualTo(2);
    }

    @Test void unchangedRestDayAndAbortedWorkoutDoNotBlockAcceptance() {
        var f = fixture();
        var id = rangeProposal(f);
        logPersonalWorkout(f, at(7).toInstant(ZoneOffset.UTC), "ABORTED");
        logPersonalWorkout(f, at(7).plusDays(1).toInstant(ZoneOffset.UTC), "COMPLETED");
        var preview = proposals.preview(f.student(), id, 0);
        assertThat(preview.blocker()).isNull();
        var program = proposals.decide(new Decide(f.student(), id, 0, "ACCEPT", null, "unchanged-rest")).savedTemplateId();
        assertThat(countOccurrences(f)).isZero();
        var shifted = anchor().plusDays(5);
        planner.applyRange(f.student(),program,applyProgram(f,program,shifted,"apply-shifted",false));
        assertThat(jdbc.queryForObject("select min(planned_start_at) from fitness.planned_workouts where student_id=?",
                Timestamp.class,f.student()).toInstant()).isEqualTo(shifted.atTime(18,0).toInstant(ZoneOffset.UTC));
        assertThat(countOccurrences(f)).isEqualTo(3);
    }

    @Test void overnightPreviewProtectsTheFollowingDayAndKeepsTheProposalPending() {
        var f = fixture();
        var start = at(23).plusMinutes(30);
        var id = proposals.create(command(f, "overnight", start)).proposal().proposalId();
        var before = proposals.preview(f.student(), id, 0);
        seedPersonal(f, anchor().plusDays(1), personal("Outside", "00:15"));
        var preview = proposals.preview(f.student(), id, 0);
        assertThat(preview.endExclusive()).isEqualTo(anchor().plusDays(1));
        assertThat(preview.replacedDays()).isZero();
        assertThat(preview.blocker().date()).isEqualTo(anchor().plusDays(1));
        assertThat(preview.blocker().time()).isEqualTo("00:15");
        assertFailure("WORKOUT_SCHEDULE_PREVIEW_STALE", () -> proposals.decide(new Decide(
                f.student(), id, 0, "ACCEPT", null, "old-view", before.previewToken(), null, null)));
        assertFailure("WORKOUT_SCHEDULE_OVERLAP", () -> proposals.decide(new Decide(
                f.student(), id, 0, "ACCEPT", null, "blocked", preview.previewToken(), null, null)));
        assertThat(proposals.detail(f.student(), id).status()).isEqualTo("PENDING");
        assertThat(planner.listOwnedTemplates(f.student())).isEmpty();
        assertThat(countOccurrences(f)).isZero();
    }

    @Test void studentZoneDefinesLegacyBoundsAndDoesNotUseMondayPadding() {
        var f = fixture();
        jdbc.update("UPDATE fitness.users SET timezone='America/Los_Angeles' WHERE id=?", f.student());
        var id = proposals.create(command(f, "zone", at(2))).proposal().proposalId();
        var preview = proposals.preview(f.student(), id, 0);
        assertThat(preview.startDate()).isEqualTo(anchor().minusDays(1));
        assertThat(preview.endExclusive()).isEqualTo(anchor());
        assertThat(preview.days()).hasSize(1);
        var local = at(2).atOffset(ZoneOffset.UTC).atZoneSameInstant(java.time.ZoneId.of("America/Los_Angeles"));
        assertThat(preview.days().getFirst().incoming().getFirst().start()).isEqualTo(local.toLocalTime().toString());
    }

    @Test void nonOverlappingCoachSessionStaysVisibleWhenAnotherProposalAddsToTheSameDay() {
        var f = fixture();
        var earlier = proposals.create(command(f, "early", at(9))).proposal().proposalId();
        proposals.decide(new Decide(f.student(), earlier, 0, "ACCEPT", null, "keep"));
        var id = proposals.create(command(f, "next", at(15))).proposal().proposalId();
        var preview = proposals.preview(f.student(), id, 0);
        assertThat(preview.replacedDays()).isZero();
        assertThat(preview.days().getFirst().retained()).hasSize(1);
        assertThat(preview.blocker()).isNull();
        proposals.decide(new Decide(f.student(), id, 0, "ACCEPT", null, "coexist", preview.previewToken(), null, null));
        assertThat(countOccurrences(f)).isEqualTo(2);
    }

    @Test void failedCopyAndLateFailureLeaveNoReceiptOrPartialDecision() {
        var f = fixture();
        var id = proposals.create(command(f, "copy", at(10))).proposal().proposalId();
        seedPersonal(f, anchor(), personal("Run", "06:00"));
        var current = proposals.preview(f.student(), id, 0);
        var accept = new Decide(f.student(), id, 0, "ACCEPT", null, "accept-copy",
                current.previewToken(), "REPLACE_PERSONAL_RANGE", true);
        var tx = new org.springframework.transaction.support.TransactionTemplate(transactionManager);
        tx.executeWithoutResult(status -> {
            var tentative = proposals.decide(accept);
            assertThat(tentative.savedTemplateId()).isNotNull();
            assertThat(countOccurrences(f)).isOne();
            status.setRollbackOnly();
        });
        assertThat(planner.listOwnedTemplates(f.student())).isEmpty();
        assertThat(countOccurrences(f)).isZero();
        assertThat(proposals.preview(f.student(), id, 0).previewToken()).isEqualTo(current.previewToken());

        // A conflicting planner receipt forces the actual save command to fail.
        planner.saveTemplate(f.student(), UUID.randomUUID(), new SaveTemplate("Existing", 0,
                java.util.Map.of("1", personal("Old", "09:00")), "proposal-copy-" + id));
        assertFailure("WORKOUT_SCHEDULE_COPY_FAILED", () -> proposals.decide(accept));
        assertThat(countOccurrences(f)).isZero();
        assertThat(proposals.preview(f.student(), id, 0).previewToken()).isEqualTo(current.previewToken());
        assertThat(planner.listOwnedTemplates(f.student())).hasSize(1);
        var result = proposals.decide(new Decide(f.student(), id, 0, "ACCEPT", null, "opt-out",
                current.previewToken(), "REPLACE_PERSONAL_RANGE", false));
        assertThat(result.savedTemplateId()).isNull();
    }

    @Test void twoDevicesCannotDuplicateCopyAndSavedTemplateCanBeAppliedAgain() throws Exception {
        var f = fixture();
        seedPersonal(f, anchor(), personal("Yoga", "07:00"));
        var id = proposals.create(command(f, "same", at(18))).proposal().proposalId();
        var preview = proposals.preview(f.student(), id, 0);
        var accept = new Decide(f.student(), id, 0, "ACCEPT", null, "devices",
                preview.previewToken(), "REPLACE_PERSONAL_RANGE", true);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(() -> proposals.decide(accept));
            var b = pool.submit(() -> proposals.decide(accept));
            var first = a.get(15, TimeUnit.SECONDS);
            var other = b.get(15, TimeUnit.SECONDS);
            assertThat(first.replayed()).isNotEqualTo(other.replayed());
            assertThat(first.savedTemplateId()).isEqualTo(other.savedTemplateId());
            assertThat(first.confirmedBatch().batchId()).isEqualTo(other.confirmedBatch().batchId());
            assertThat(planner.listOwnedTemplates(f.student())).hasSize(1);
            assertThat(countOccurrences(f)).isOne();
            var month = anchor().toString().substring(0, 7);
            var result = planner.apply(f.student(), first.savedTemplateId(), new Apply(2, 1, month,
                    "Etc/UTC", "use-copy", 0L, java.util.Map.of(month, 2L), "REPLACE_ALL", anchor(), true));
            assertThat(result.days().get(String.valueOf(anchor().getDayOfMonth())).exercises().getFirst().name()).isEqualTo("Yoga");
            assertThat(countOccurrences(f)).isOne();
        }
    }

    @Test void previewIsPrivateAcrossHttpAndRejectionDoesNotWriteTheCalendar() throws Exception {
        var f = fixture();
        var id = proposals.create(command(f, "private", at(15))).proposal().proposalId();
        seedPersonal(f, anchor(), personal("Private", "08:00"));
        String path = "/api/v1/planned-workout-schedule-proposals/{id}/acceptance-preview?expectedProposalVersion=0";
        mvc.perform(get(path, id).with(jwt().jwt(jwt -> jwt.subject(f.student().toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.replacedDays").value(1))
                .andExpect(jsonPath("$.days[0].current[0].name").value("Private"));
        mvc.perform(get(path, id).with(jwt().jwt(jwt -> jwt.subject(f.trainer().toString()))))
                .andExpect(status().isNotFound());
        var result = proposals.decide(new Decide(f.student(), id, 0, "REJECT", null, "no"));
        assertThat(result.savedTemplateId()).isNull();
        assertThat(planner.listOwnedTemplates(f.student())).isEmpty();
        assertThat(planner.month(f.student(), anchor().toString().substring(0, 7)).version()).isOne();
        assertThat(countOccurrences(f)).isZero();
    }

    @Test void revisionPreservesRestDaysAndCalendarImpactHasOneEntryPerDay() {
        var f = fixture();
        var id = rangeProposal(f);
        var p = proposals.detail(f.student(), id);
        var item = p.items().stream().filter(i -> i.localStart().equals(at(18).plusDays(2))).findFirst().orElseThrow();
        var revision = proposals.revise(id, 0, new Create(f.trainer(), f.student(), p.planId(), p.sourcePlanVersionId(),
                p.observedPlanAggregateVersion(), anchor(), "Etc/UTC", List.of(item.asWorkoutItem()),
                "only-middle", anchor(), anchor().plusDays(7))).proposal();
        var day = new Day("One day", "", List.of(personal("Run", "07:00").exercises().getFirst(),
                personal("Gym", "16:00").exercises().getFirst()), List.of());
        seedPersonal(f, anchor(), day);
        var view = proposals.preview(f.student(), revision.proposalId(), 0);
        assertThat(view.days()).hasSize(7);
        assertThat(view.days().getFirst().current()).hasSize(2);
        assertThat(view.replacedDays()).isOne();
        assertThat(view.restDays()).isOne();
        assertThat(view.sessionCount()).isOne();
        assertThat(view.endExclusive()).isEqualTo(anchor().plusDays(7));
        assertThat(proposals.detail(f.student(), id).status()).isEqualTo("WITHDRAWN");
    }

    @Test void acceptingMultiItemProposalRollsBackEveryNewItemOnOverlap() {
        Fixture f = fixture();
        UUID first = proposals.create(command(f, "occupy-first", at(10))).proposal().proposalId();
        proposals.decide(new Decide(f.student(), first, 0, "ACCEPT", null, "occupy-accept"));
        Create multi = new Create(f.trainer(), f.student(), f.plan(), f.version(), 1, anchor(), "Etc/UTC",
                List.of(new Item(UUID.randomUUID(), f.session(), 1, 1, 1, at(12), at(13), "+00:00", "+00:00"),
                        new Item(UUID.randomUUID(), f.secondSession(), 1, 2, 1, at(10).plusMinutes(30),
                                at(11).plusMinutes(30), "+00:00", "+00:00")), "multi-propose");
        UUID proposal = proposals.create(multi).proposal().proposalId();
        assertFailure("WORKOUT_SCHEDULE_OVERLAP", () ->
                proposals.decide(new Decide(f.student(), proposal, 0, "ACCEPT", null, "multi-accept")));
        assertThat(countOccurrences(f)).isOne();
        assertThat(proposals.detail(f.student(), proposal).status()).isEqualTo("PENDING");
    }

    @Test void viewGrantAllowsDetailButNotMutationAndUnrelatedStudentsAreConcealed() {
        Fixture f = fixture();
        UUID proposal = proposals.create(command(f, "view-propose", at(10))).proposal().proposalId();
        sharing.grantOrReplace(f.student(), f.relationship(), DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, null, null, null, 0L, UUID.randomUUID());
        assertThat(proposals.detail(f.trainer(), proposal).proposalId()).isEqualTo(proposal);
        assertFailure("WORKOUT_SCHEDULE_ACCESS_DENIED", () ->
                proposals.create(command(f, "view-create", at(12))));
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", () ->
                proposals.withdraw(new Withdraw(f.trainer(), proposal, 0, "view-withdraw")));
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_INVALIDATED", () ->
                proposals.decide(new Decide(f.student(), proposal, 0, "ACCEPT", null, "view-accept")));
        UUID unrelated = person("STUDENT");
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", () -> proposals.detail(unrelated, proposal));
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", () ->
                proposals.decide(new Decide(unrelated, proposal, 0, "REJECT", null, "unrelated")));
        assertThat(proposals.listMine(unrelated, null, 0, 20).items()).isEmpty();
    }

    @Test void crossStudentPlanAndUnknownProposalAreConcealed() {
        Fixture owner = fixture(), other = fixture();
        Create c = command(owner, "cross-plan", at(10));
        assertFailure("WORKOUT_PLAN_NOT_FOUND", () -> proposals.create(new Create(other.trainer(),
                other.student(), c.planId(), c.sourcePlanVersionId(), c.expectedPlanAggregateVersion(),
                c.weekAnchorDate(), c.timezone(), c.items(), c.commandKey())));
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", () ->
                proposals.detail(owner.trainer(), UUID.randomUUID()));
    }

    @Test void endedRelationshipConcealsFormerTrainerButStudentMayRejectPendingProposal() {
        Fixture f = fixture();
        UUID proposal = proposals.create(command(f, "end-propose", at(10))).proposal().proposalId();
        lifecycle.relationshipAction(f.student(), f.relationship(), "END", 1,
                "Coaching ended", UUID.randomUUID());
        assertFailure("WORKOUT_SCHEDULE_PROPOSAL_NOT_FOUND", () -> proposals.detail(f.trainer(), proposal));
        assertThat(proposals.decide(new Decide(f.student(), proposal, 0, "REJECT", null, "end-reject"))
                .proposal().status()).isEqualTo("REJECTED");
        assertThat(countOccurrences(f)).isZero();
    }

    @Test void differentKeysConcurrentAcceptanceCreatesExactlyOneOccurrence() throws Exception {
        Fixture f = fixture();
        UUID first = proposals.create(command(f, "concurrent-a", at(10))).proposal().proposalId();
        UUID second = proposals.create(command(f, "concurrent-b", at(10))).proposal().proposalId();
        try (var pool = Executors.newFixedThreadPool(2)) {
            var a = pool.submit(() -> decideOutcome(f.student(), first, "concurrent-accept-a"));
            var b = pool.submit(() -> decideOutcome(f.student(), second, "concurrent-accept-b"));
            assertThat(List.of(a.get(), b.get())).containsExactlyInAnyOrder("ACCEPTED", "WORKOUT_SCHEDULE_DUPLICATE");
        }
        assertThat(countOccurrences(f)).isOne();
    }

    private String decideOutcome(UUID student, UUID proposal, String key) {
        try { proposals.decide(new Decide(student, proposal, 0, "ACCEPT", null, key)); return "ACCEPTED"; }
        catch (WorkoutScheduleFailure failure) { return failure.code(); }
    }
    private void assertFailure(String code, Runnable action) {
        assertThatThrownBy(action::run).isInstanceOf(WorkoutScheduleFailure.class)
                .extracting("code").isEqualTo(code);
    }
    private int countOccurrences(Fixture f) {
        return jdbc.queryForObject("SELECT count(*) FROM fitness.planned_workouts WHERE student_id=?",
                Integer.class, f.student());
    }
    private void insertUnknownEnd(Fixture f) {
        jdbc.update("""
                INSERT INTO fitness.planned_workouts
                (id,student_id,workout_plan_session_id,planned_start_at,original_planned_start_at,created_by)
                VALUES (?,?,?,clock_timestamp()+interval '2 days',clock_timestamp()+interval '2 days',?)
                """, UUID.randomUUID(), f.student(), f.session(), f.student());
    }
    private Create command(Fixture f, String key, LocalDateTime start) {
        Item item = new Item(UUID.randomUUID(), f.session(), 1, 1, 1,
                start, start.plusHours(1), "+00:00", "+00:00");
        return new Create(f.trainer(), f.student(), f.plan(), f.version(), 1, anchor(), "Etc/UTC",
                List.of(item), key);
    }
    private static LocalDate anchor() {
        return LocalDate.now(ZoneOffset.UTC).plusWeeks(1).with(TemporalAdjusters.nextOrSame(DayOfWeek.MONDAY));
    }
    private static LocalDateTime at(int hour) { return anchor().atTime(hour, 0); }

    private Fixture fixture() {
        return fixture("SELF_ALLOWED");
    }
    private Fixture fixture(String supervision) {
        return fixture(supervision, false);
    }

    private Fixture fixture(String supervision, boolean startable) {
        return fixture(supervision, startable, true);
    }

    private Fixture fixture(String supervision, boolean startable, boolean explicitGrant) {
        UUID student = person("STUDENT"), trainer = person("TRAINER");
        Outcome pending = lifecycle.initiate(student, student, trainer, UUID.randomUUID());
        Outcome active = lifecycle.relationshipAction(trainer, pending.relationship().id(), "ACCEPT",
                0, null, UUID.randomUUID());
        var permission = explicitGrant ? sharing.grantOrReplace(student, active.relationship().id(), DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.CONTRIBUTE, null, null, null, null, UUID.randomUUID()) : null;
        UUID plan = UUID.randomUUID(), version = UUID.randomUUID();
        UUID session = UUID.randomUUID(), secondSession = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.workout_plans
                (id,student_id,name,source,status,created_by,decision_owner_type,decision_owner_id,coaching_period_id)
                VALUES (?,?,'Trainer plan','TRAINER','DRAFT',?,'TRAINER',?,?)
                """, plan, student, trainer, trainer, active.currentPeriod().id());
        jdbc.update("""
                INSERT INTO fitness.workout_plan_versions
                (id,workout_plan_id,version_number,change_level,created_by)
                VALUES (?,?,1,'INITIAL',?)
                """, version, plan, trainer);
        jdbc.update("""
                INSERT INTO fitness.workout_plan_sessions
                (id,workout_plan_version_id,week_number,day_number,sequence_number,name,supervision_requirement)
                 VALUES (?,?,1,1,1,'Session',?::fitness.supervision_requirement)
                 """, session, version, supervision);
        jdbc.update("""
                INSERT INTO fitness.workout_plan_sessions
                (id,workout_plan_version_id,week_number,day_number,sequence_number,name,supervision_requirement)
                VALUES (?,?,1,2,1,'Second','SELF_ALLOWED')
                """, secondSession, version);
        if (startable) addStartablePrescription(session);
        jdbc.update("""
                UPDATE fitness.workout_plan_versions
                SET effective_from=clock_timestamp(),locked_at=clock_timestamp(),locked_by=?,lock_reason='ACTIVATED'
                WHERE id=?
                """, trainer, version);
        jdbc.update("""
                UPDATE fitness.workout_plans SET status='ACTIVE',version=version+1,
                    assigned_by=?,assigned_at=clock_timestamp() WHERE id=?
                """, trainer, plan);
        return new Fixture(student, trainer, active.relationship().id(), active.currentPeriod().id(),
                permission == null ? null : permission.id(), plan, version, session, secondSession);
    }
    private UUID person(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status,preferred_locale,timezone)
                VALUES (?,?,'hash','Person','ACTIVE','vi-VN','Etc/UTC')
                """, id, id + "@example.com");
        jdbc.update("""
                INSERT INTO fitness.user_roles(user_id,role_id,assigned_by,assigned_at)
                SELECT ?,id,?,clock_timestamp() FROM fitness.roles WHERE code=?
                """, id, id, role);
        if ("STUDENT".equals(role)) jdbc.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)", id);
        else jdbc.update("""
                INSERT INTO fitness.trainer_profiles
                (user_id,verification_status,verified_at,is_accepting_students,is_active)
                VALUES (?,'VERIFIED',clock_timestamp(),true,true)
                """, id);
        return id;
    }
    private record Fixture(UUID student, UUID trainer, UUID relationship, UUID period, UUID permission,
                           UUID plan, UUID version, UUID session, UUID secondSession) {}
}
