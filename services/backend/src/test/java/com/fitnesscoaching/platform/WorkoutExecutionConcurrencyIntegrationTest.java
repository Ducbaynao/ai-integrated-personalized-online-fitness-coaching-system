package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionCommandUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionCommandUseCase.StartCommand;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionCommandUseCase.TerminalCommand;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionCommandUseCase.UpsertSetCommand;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutPlanCommandUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutPlanCommandUseCase.AdjustOccurrenceCommand;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutPlanPersistencePort;
import com.fitnesscoaching.platform.modules.workout.domain.SetExecution;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecution;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionFailure;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutPlanError;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutPlanFailure;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutSessionAdjustment;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.RepeatedTest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
class WorkoutExecutionConcurrencyIntegrationTest {
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("workout_execution_concurrency").withUsername("fitness_app").withPassword("testpass123");
    static { postgres.start(); }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
    }

    @Autowired WorkoutExecutionCommandUseCase executions;
    @Autowired WorkoutPlanCommandUseCase plans;
    @Autowired WorkoutPlanPersistencePort planStore;
    @Autowired JdbcTemplate jdbc;
    @Autowired PlatformTransactionManager transactionManager;

    @Test
    void doubleStartSameOccurrenceCreatesExactlyOneExecutionAndSnapshot() throws Exception {
        Fixture fixture = fixture();
        CountDownLatch firstEffectReady = new CountDownLatch(1);
        CountDownLatch releaseFirstCommit = new CountDownLatch(1);
        AtomicInteger firstPid = new AtomicInteger();
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<WorkoutExecution> first = pool.submit(() -> heldTransaction(
                    () -> executions.start(new StartCommand(fixture.occurrenceId(), fixture.studentId(), 0,
                            "concurrent-start-a-" + fixture.occurrenceId())),
                    firstEffectReady, releaseFirstCommit, firstPid));
            assertThat(firstEffectReady.await(10, TimeUnit.SECONDS)).isTrue();
            Future<String> second = pool.submit(() -> directOutcome(() ->
                    executions.start(new StartCommand(fixture.occurrenceId(), fixture.studentId(), 0,
                            "concurrent-start-b-" + fixture.occurrenceId()))));
            try {
                awaitBlockedBy(firstPid.get(), second);
            } finally {
                releaseFirstCommit.countDown();
            }

            WorkoutExecution winner = first.get(10, TimeUnit.SECONDS);
            assertThat(second.get(10, TimeUnit.SECONDS)).isEqualTo("ACTIVE_WORKOUT_EXECUTION_EXISTS");
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_session_logs WHERE planned_workout_id=?",
                    Integer.class, fixture.occurrenceId())).isOne();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.exercise_logs WHERE workout_session_log_id=?",
                    Integer.class, winner.id())).isOne();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_execution_status_history WHERE workout_execution_id=?",
                    Integer.class, winner.id())).isOne();
            assertThat(jdbc.queryForObject("SELECT version FROM fitness.planned_workouts WHERE id=?",
                    Long.class, fixture.occurrenceId())).isOne();
        }
    }

    @Test
    void startWinningAgainstAdjustmentSealsBeforeAdjustmentCanCommit() throws Exception {
        Fixture fixture = fixture();
        CountDownLatch startReady = new CountDownLatch(1);
        CountDownLatch releaseStart = new CountDownLatch(1);
        CountDownLatch adjustmentInvoked = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<WorkoutExecution> start = pool.submit(() -> heldTransaction(() -> executions.start(new StartCommand(
                    fixture.occurrenceId(), fixture.studentId(), 0, "start-adjustment-" + fixture.occurrenceId())),
                    startReady, releaseStart));
            assertThat(startReady.await(10, TimeUnit.SECONDS)).isTrue();
            Future<String> adjustment = pool.submit(() -> transactionOutcome(adjustmentInvoked, () ->
                    plans.adjustOccurrence(new AdjustOccurrenceCommand(fixture.occurrenceId(), fixture.studentId(), 0,
                            "late-adjustment-" + fixture.occurrenceId(), WorkoutSessionAdjustment.Type.NOTE,
                            fixture.prescriptionId(), null, null, "{\"note\":\"Late\"}", "Late change"))));
            assertThat(adjustmentInvoked.await(10, TimeUnit.SECONDS)).isTrue();
            releaseStart.countDown();

            WorkoutExecution winner = start.get(10, TimeUnit.SECONDS);
            assertThat(adjustment.get(10, TimeUnit.SECONDS)).isEqualTo("PLANNED_WORKOUT_ADJUSTMENTS_SEALED");
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_session_adjustments WHERE planned_workout_id=?",
                    Integer.class, fixture.occurrenceId())).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_execution_applied_adjustments WHERE workout_execution_id=?",
                    Integer.class, winner.id())).isZero();
        }
    }

    @RepeatedTest(10)
    void startWinningAgainstSchedulingBoundaryRejectsLateScheduleMutation() throws Exception {
        Fixture fixture = fixture();
        CountDownLatch startReady = new CountDownLatch(1);
        CountDownLatch releaseStart = new CountDownLatch(1);
        CountDownLatch scheduleSnapshotReady = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<WorkoutExecution> start = pool.submit(() -> heldTransaction(() -> executions.start(new StartCommand(
                    fixture.occurrenceId(), fixture.studentId(), 0, "start-schedule-" + fixture.occurrenceId())),
                    startReady, releaseStart));
            assertThat(startReady.await(10, TimeUnit.SECONDS)).isTrue();
            Future<String> schedule = pool.submit(() -> transactionOutcomeWithSnapshot(scheduleSnapshotReady,
                    () -> { rescheduleThroughSharedBoundary(fixture); return null; }));
            assertThat(scheduleSnapshotReady.await(10, TimeUnit.SECONDS)).isTrue();
            releaseStart.countDown();

            start.get(10, TimeUnit.SECONDS);
            assertThat(schedule.get(10, TimeUnit.SECONDS)).isEqualTo("PLANNED_WORKOUT_SCHEDULE_LOCKED");
            assertThat(jdbc.queryForObject("SELECT planned_start_at=original_planned_start_at FROM fitness.planned_workouts WHERE id=?",
                    Boolean.class, fixture.occurrenceId())).isTrue();
        }
    }

    @RepeatedTest(10)
    void schedulingWinningAgainstStartKeepsOccurrenceUnsealed() throws Exception {
        Fixture fixture = fixture();
        CountDownLatch scheduleReady = new CountDownLatch(1);
        CountDownLatch releaseSchedule = new CountDownLatch(1);
        CountDownLatch startSnapshotReady = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<?> schedule = pool.submit(() -> heldTransaction(() -> {
                rescheduleThroughSharedBoundary(fixture);
                return null;
            }, scheduleReady, releaseSchedule));
            assertThat(scheduleReady.await(10, TimeUnit.SECONDS)).isTrue();
            Future<String> start = pool.submit(() -> transactionOutcomeWithSnapshot(startSnapshotReady, () ->
                    executions.start(new StartCommand(fixture.occurrenceId(), fixture.studentId(), 0,
                            "start-after-schedule-" + fixture.occurrenceId()))));
            assertThat(startSnapshotReady.await(10, TimeUnit.SECONDS)).isTrue();
            releaseSchedule.countDown();

            schedule.get(10, TimeUnit.SECONDS);
            assertThat(start.get(10, TimeUnit.SECONDS)).isEqualTo("WORKOUT_EXECUTION_VERSION_CONFLICT");
            assertThat(jdbc.queryForObject("SELECT version FROM fitness.planned_workouts WHERE id=?",
                    Long.class, fixture.occurrenceId())).isOne();
            assertThat(jdbc.queryForObject("SELECT execution_started_at IS NULL FROM fitness.planned_workouts WHERE id=?",
                    Boolean.class, fixture.occurrenceId())).isTrue();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_session_logs WHERE planned_workout_id=?",
                    Integer.class, fixture.occurrenceId())).isZero();
        }
    }

    @Test
    void unsealedVersionChangeStillReportsRealVersionConflict() {
        Fixture fixture = fixture();
        rescheduleThroughSharedBoundary(fixture);

        String outcome = transactionOutcome(new CountDownLatch(1), () -> plans.adjustOccurrence(
                new AdjustOccurrenceCommand(fixture.occurrenceId(), fixture.studentId(), 0,
                        "stale-adjustment-" + fixture.occurrenceId(), WorkoutSessionAdjustment.Type.NOTE,
                        fixture.prescriptionId(), null, null, "{\"note\":\"Stale\"}", "Stale change")));
        assertThat(outcome).isEqualTo("PLANNED_WORKOUT_VERSION_CONFLICT");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_session_adjustments WHERE planned_workout_id=?",
                Integer.class, fixture.occurrenceId())).isZero();
    }

    @Test
    void setCommitBeforeCompleteIsVisibleToTerminalDerivation() throws Exception {
        Fixture fixture = fixture();
        WorkoutExecution started = executions.start(new StartCommand(fixture.occurrenceId(), fixture.studentId(), 0,
                "start-set-complete-" + fixture.occurrenceId()));
        assertThat(runSetCommitBeforeComplete(fixture, started, 1)).isEqualTo("SUCCESS");
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.workout_session_logs WHERE id=?",
                String.class, started.id())).isEqualTo("COMPLETED");
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.planned_workouts WHERE id=?",
                String.class, fixture.occurrenceId())).isEqualTo("COMPLETED");
    }

    @Test
    void setCommitBeforeCompleteWithStaleVersionReportsVersionConflict() throws Exception {
        Fixture fixture = fixture();
        WorkoutExecution started = executions.start(new StartCommand(fixture.occurrenceId(), fixture.studentId(), 0,
                "start-set-stale-complete-" + fixture.occurrenceId()));
        assertThat(runSetCommitBeforeComplete(fixture, started, 0)).isEqualTo("WORKOUT_EXECUTION_VERSION_CONFLICT");
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.workout_session_logs WHERE id=?",
                String.class, started.id())).isEqualTo("IN_PROGRESS");
        assertThat(jdbc.queryForObject("SELECT version FROM fitness.workout_session_logs WHERE id=?",
                Long.class, started.id())).isOne();
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.planned_workouts WHERE id=?",
                String.class, fixture.occurrenceId())).isEqualTo("SCHEDULED");
    }

    private String runSetCommitBeforeComplete(Fixture fixture, WorkoutExecution started,
                                              long expectedCompleteVersion) throws Exception {
        SetExecution set = completedSet(UUID.randomUUID());
        CountDownLatch setReady = new CountDownLatch(1);
        CountDownLatch releaseSet = new CountDownLatch(1);
        AtomicInteger setPid = new AtomicInteger();
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<WorkoutExecution> setWrite = pool.submit(() -> heldTransaction(() -> executions.upsertSet(
                    new UpsertSetCommand(started.id(), started.exercises().getFirst().id(), fixture.studentId(), 0, set)),
                    setReady, releaseSet, setPid));
            assertThat(setReady.await(10, TimeUnit.SECONDS)).isTrue();
            Future<String> complete = pool.submit(() -> directOutcome(() -> executions.complete(
                    new TerminalCommand(started.id(), fixture.studentId(), expectedCompleteVersion,
                            "complete-after-set-" + started.id(), null, "Done"))));
            try {
                awaitBlockedBy(setPid.get(), complete);
            } finally {
                releaseSet.countDown();
            }
            assertThat(setWrite.get(10, TimeUnit.SECONDS).version()).isOne();
            return complete.get(10, TimeUnit.SECONDS);
        }
    }

    @Test
    void completeAndAbortRaceProducesOneTerminalTransitionAndOneStableLoser() throws Exception {
        Fixture fixture = fixture();
        WorkoutExecution started = executions.start(new StartCommand(fixture.occurrenceId(), fixture.studentId(), 0,
                "start-terminal-race-" + fixture.occurrenceId()));
        WorkoutExecution withSet = executions.upsertSet(new UpsertSetCommand(started.id(),
                started.exercises().getFirst().id(), fixture.studentId(), 0, completedSet(UUID.randomUUID())));
        CountDownLatch completeReady = new CountDownLatch(1);
        CountDownLatch releaseComplete = new CountDownLatch(1);
        CountDownLatch abortSnapshotReady = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<WorkoutExecution> complete = pool.submit(() -> heldTransaction(() -> executions.complete(
                    new TerminalCommand(started.id(), fixture.studentId(), withSet.version(),
                            "race-complete-" + started.id(), null, "Complete wins")), completeReady, releaseComplete));
            assertThat(completeReady.await(10, TimeUnit.SECONDS)).isTrue();
            Future<String> abort = pool.submit(() -> transactionOutcomeWithSnapshot(abortSnapshotReady, () -> executions.abort(
                    new TerminalCommand(started.id(), fixture.studentId(), withSet.version(),
                            "race-abort-" + started.id(), null, "Abort loses"))));
            assertThat(abortSnapshotReady.await(10, TimeUnit.SECONDS)).isTrue();
            releaseComplete.countDown();

            assertThat(complete.get(10, TimeUnit.SECONDS).status().name()).isEqualTo("COMPLETED");
            assertThat(abort.get(10, TimeUnit.SECONDS)).isEqualTo("WORKOUT_EXECUTION_VERSION_CONFLICT");
            assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.workout_session_logs WHERE id=?",
                    String.class, started.id())).isEqualTo("COMPLETED");
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_execution_status_history WHERE workout_execution_id=? AND from_status IS NOT NULL",
                    Integer.class, started.id())).isOne();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_execution_command_receipts WHERE workout_execution_id=? AND command_name IN ('COMPLETE','ABORT')",
                    Integer.class, started.id())).isOne();
            assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.planned_workouts WHERE id=?",
                    String.class, fixture.occurrenceId())).isEqualTo("COMPLETED");
        }
    }

    @Test
    void abortWinningAgainstCompleteReportsExecutionConflictAndKeepsAttemptedOccurrence() throws Exception {
        Fixture fixture = fixture();
        WorkoutExecution started = executions.start(new StartCommand(fixture.occurrenceId(), fixture.studentId(), 0,
                "start-abort-race-" + fixture.occurrenceId()));
        CountDownLatch abortReady = new CountDownLatch(1);
        CountDownLatch releaseAbort = new CountDownLatch(1);
        CountDownLatch completeSnapshotReady = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            Future<WorkoutExecution> abort = pool.submit(() -> heldTransaction(() -> executions.abort(
                    new TerminalCommand(started.id(), fixture.studentId(), started.version(),
                            "abort-race-" + started.id(), null, "Abort wins")), abortReady, releaseAbort));
            assertThat(abortReady.await(10, TimeUnit.SECONDS)).isTrue();
            Future<String> complete = pool.submit(() -> transactionOutcomeWithSnapshot(completeSnapshotReady,
                    () -> executions.complete(new TerminalCommand(started.id(), fixture.studentId(),
                            started.version(), "complete-after-abort-" + started.id(), null, "Complete loses"))));
            assertThat(completeSnapshotReady.await(10, TimeUnit.SECONDS)).isTrue();
            releaseAbort.countDown();

            assertThat(abort.get(10, TimeUnit.SECONDS).status().name()).isEqualTo("ABORTED");
            assertThat(complete.get(10, TimeUnit.SECONDS)).isEqualTo("WORKOUT_EXECUTION_VERSION_CONFLICT");
            assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.workout_session_logs WHERE id=?",
                    String.class, started.id())).isEqualTo("ABORTED");
            assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.planned_workouts WHERE id=?",
                    String.class, fixture.occurrenceId())).isEqualTo("ATTEMPTED");
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_execution_status_history "
                            + "WHERE workout_execution_id=? AND from_status IS NOT NULL",
                    Integer.class, started.id())).isOne();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_execution_command_receipts "
                            + "WHERE workout_execution_id=? AND command_name IN ('COMPLETE','ABORT')",
                    Integer.class, started.id())).isOne();
        }
    }

    private <T> T heldTransaction(Callable<T> action, CountDownLatch effectReady,
                                  CountDownLatch releaseCommit) {
        return heldTransaction(action, effectReady, releaseCommit, null);
    }

    private <T> T heldTransaction(Callable<T> action, CountDownLatch effectReady,
                                  CountDownLatch releaseCommit, AtomicInteger backendPid) {
        return transactionTemplate().execute(status -> {
            try {
                T result = action.call();
                if (backendPid != null) {
                    Integer pid = jdbc.queryForObject("SELECT pg_backend_pid()", Integer.class);
                    backendPid.set(pid == null ? 0 : pid);
                }
                effectReady.countDown();
                if (!releaseCommit.await(10, TimeUnit.SECONDS)) throw new AssertionError("Commit release timed out");
                return result;
            } catch (RuntimeException | Error failure) {
                throw failure;
            } catch (Exception failure) {
                throw new IllegalStateException(failure);
            }
        });
    }

    private String directOutcome(Callable<?> action) {
        try {
            action.call();
            return "SUCCESS";
        } catch (WorkoutExecutionFailure failure) {
            return failure.error().name();
        } catch (WorkoutPlanFailure failure) {
            return failure.error().name();
        } catch (RuntimeException failure) {
            return "RAW:" + failure.getClass().getSimpleName();
        } catch (Exception failure) {
            throw new IllegalStateException(failure);
        }
    }

    private void awaitBlockedBy(int blockerPid, Future<String> waiting) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (System.nanoTime() < deadline) {
            if (waiting.isDone()) {
                throw new AssertionError("Command finished before waiting on lock: " + waiting.get(1, TimeUnit.SECONDS));
            }
            Boolean blocked = jdbc.queryForObject("""
                    SELECT EXISTS(SELECT 1 FROM pg_stat_activity a
                    WHERE a.wait_event_type='Lock' AND ?=ANY(pg_blocking_pids(a.pid)))
                    """, Boolean.class, blockerPid);
            if (Boolean.TRUE.equals(blocked)) return;
            Thread.onSpinWait();
        }
        throw new AssertionError("Timed out waiting for concurrent command to block on blocker pid " + blockerPid);
    }

    private String transactionOutcome(CountDownLatch invoked, Callable<?> action) {
        invoked.countDown();
        return directOutcome(action);
    }

    private String transactionOutcomeWithSnapshot(CountDownLatch snapshotReady, Callable<?> action) {
        return directOutcome(() -> transactionTemplate().execute(status -> {
            try {
                // Establish the REPEATABLE READ snapshot before the competing commit.
                jdbc.queryForObject("SELECT count(*) FROM fitness.planned_workouts", Integer.class);
                snapshotReady.countDown();
                action.call();
                return null;
            } catch (RuntimeException failure) {
                throw failure;
            } catch (Exception failure) {
                throw new IllegalStateException(failure);
            }
        }));
    }

    private TransactionTemplate transactionTemplate() {
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
        template.setTimeout(10);
        return template;
    }

    private void rescheduleThroughSharedBoundary(Fixture fixture) {
        transactionTemplate().executeWithoutResult(status -> {
            planStore.lockStudentAndActor(fixture.studentId(), fixture.studentId());
            var occurrence = planStore.lockOccurrence(fixture.occurrenceId());
            if (occurrence.executionStartedAt() != null) {
                throw new WorkoutPlanFailure(WorkoutPlanError.PLANNED_WORKOUT_SCHEDULE_LOCKED,
                        "Started occurrence schedule is locked");
            }
            Instant moved = Instant.now().plusSeconds(172800);
            int changed = jdbc.update("""
                    UPDATE fitness.planned_workouts SET planned_start_at=?,version=version+1,updated_at=clock_timestamp()
                    WHERE id=? AND version=? AND execution_started_at IS NULL
                    """, java.sql.Timestamp.from(moved), fixture.occurrenceId(), occurrence.version());
            if (changed != 1) throw new WorkoutPlanFailure(WorkoutPlanError.PLANNED_WORKOUT_VERSION_CONFLICT,
                    "Concurrent schedule update");
        });
    }

    private SetExecution completedSet(UUID clientSetId) {
        return new SetExecution(null, clientSetId, 1, 1, "WORKING", "COMPLETED",
                10, null, null, null, null, null, null, null, null, null, "Completed");
    }

    private Fixture fixture() {
        UUID student = person();
        UUID period = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.coaching_periods(id,student_id,mode,started_at,created_by) VALUES (?,?,'SELF_DIRECTED',clock_timestamp()-interval '1 day',?)",
                period, student, student);
        UUID plan = UUID.randomUUID(), version = UUID.randomUUID(), session = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.workout_plans
                (id,student_id,coaching_period_id,name,source,status,created_by,decision_owner_type,decision_owner_id)
                VALUES (?,?,?,'B05 concurrency','STUDENT','DRAFT',?,'STUDENT',?)
                """, plan, student, period, student, student);
        jdbc.update("INSERT INTO fitness.workout_plan_versions(id,workout_plan_id,version_number,change_level,created_by) VALUES (?,?,1,'INITIAL',?)",
                version, plan, student);
        jdbc.update("INSERT INTO fitness.workout_plan_sessions(id,workout_plan_version_id,week_number,day_number,sequence_number,name) VALUES (?,?,1,1,1,'Session')",
                session, version);
        UUID variation = variation(student);
        UUID prescription = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.workout_plan_session_exercises
                (id,workout_plan_session_id,exercise_variation_id,sequence_number,target_sets,target_reps_min,target_reps_max)
                VALUES (?,?,?,1,1,8,12)
                """, prescription, session, variation);
        jdbc.update("""
                UPDATE fitness.workout_plan_versions SET effective_from=clock_timestamp()-interval '1 day',
                    locked_at=clock_timestamp(),locked_by=?,lock_reason='ACTIVATED' WHERE id=?
                """, student, version);
        jdbc.update("UPDATE fitness.workout_plans SET status='ACTIVE',version=version+1 WHERE id=?", plan);
        UUID occurrence = UUID.randomUUID();
        jdbc.update("""
                WITH boundary AS MATERIALIZED (SELECT clock_timestamp() + interval '1 day' AS planned_at)
                INSERT INTO fitness.planned_workouts
                (id,student_id,workout_plan_session_id,coaching_period_id,planned_start_at,
                 original_planned_start_at,created_by)
                SELECT ?,?,?,?,planned_at,planned_at,? FROM boundary
                """, occurrence, student, session, period, student);
        return new Fixture(student, occurrence, prescription);
    }

    private UUID person() {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.users(id,email,password_hash,display_name,status,preferred_locale,timezone) VALUES (?,?,'hash','Student','ACTIVE','vi-VN','Asia/Ho_Chi_Minh')",
                id, id + "@example.com");
        jdbc.update("INSERT INTO fitness.user_roles(user_id,role_id,assigned_by,assigned_at) SELECT ?,id,?,clock_timestamp() FROM fitness.roles WHERE code='STUDENT'",
                id, id);
        jdbc.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)", id);
        return id;
    }

    private UUID variation(UUID creator) {
        UUID exercise = UUID.randomUUID(), variation = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.exercises(id,code,name,admin_status,created_by) VALUES (?,?,?,'ACTIVE',?)",
                exercise, "exercise-" + exercise, "Exercise", creator);
        jdbc.update("INSERT INTO fitness.exercise_variations(id,exercise_id,code,name,is_active) VALUES (?,?,?,?,true)",
                variation, exercise, "variation-" + variation, "Variation");
        return variation;
    }

    private record Fixture(UUID studentId, UUID occurrenceId, UUID prescriptionId) {}
}
