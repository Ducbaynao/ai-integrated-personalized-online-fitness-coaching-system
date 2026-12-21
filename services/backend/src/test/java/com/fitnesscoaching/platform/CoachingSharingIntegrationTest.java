package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.TrainerCapabilityUnavailableException;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingMobileReadUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionQueryUseCase;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionFailure;
import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.coaching.application.CoachingFailure;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingLifecycleUseCase;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingSharingUseCase;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityReason;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.HistoricalAuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.Permission;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingState.Outcome;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.coaching.domain.SharingDecision;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;

@SpringBootTest
@ActiveProfiles("test")
class CoachingSharingIntegrationTest {
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("coaching_sharing").withUsername("fitness_app").withPassword("testpass123");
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

    @Autowired CoachingLifecycleUseCase lifecycle;
    @Autowired CoachingSharingUseCase sharing;
    @Autowired CoachingAuthorityQuery authority;
    @Autowired WorkoutExecutionQueryUseCase executions;
    @Autowired CoachingMobileReadUseCase directory;
    @Autowired JdbcTemplate jdbc;
    @Autowired PlatformTransactionManager transactions;
    @MockitoSpyBean AuditService audit;

    @BeforeEach
    void resetAudit() {
        reset(audit);
    }

    @Test
    void historicalScopeAloneNeverEnablesDefaultMetricsAccess() {
        UUID student = person("STUDENT"), trainer = person("TRAINER");
        UUID relationship = accepted(student, trainer).relationship().id();
        UUID retiredId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.data_sharing_permissions
                (id,relationship_id,student_id,trainer_id,data_scope,decision,access_level,
                 valid_from,granted_by,version,created_at,updated_at)
                VALUES (?,?,?,?,'PROGRESS_PHOTOS','ALLOW','VIEW',now(),?,0,now(),now())
                """, retiredId, relationship, student, trainer, student);
        assertThatThrownBy(() -> sharing.revoke(student, relationship, retiredId, 0, null, UUID.randomUUID()))
                .isInstanceOf(CoachingFailure.class).extracting("code")
                .isEqualTo("DATA_SHARING_PERMISSION_NOT_FOUND");
        assertThat(sharing.list(student, relationship, 0, 10)).isEmpty();
        assertThat(sharing.summary(trainer, relationship).items())
                .filteredOn(row -> row.dataScope() == DataScope.BODY_METRICS)
                .singleElement().satisfies(row -> assertThat(row.state().name()).isEqualTo("NOT_CONFIGURED"));
        assertThat(authority.evaluateCurrent(new AuthorityRequest(trainer, student,
                DataScope.BODY_METRICS, DataAccessLevel.VIEW)).allowed()).isFalse();
    }

    @Test
    void defaultPlanContributionIsLimitedToCurrentCoachingAndHonoursStudentChoices() {
        UUID student = person("STUDENT"), trainer = person("TRAINER");
        var active = accepted(student, trainer);
        UUID relationship = active.relationship().id();
        for (var level : DataAccessLevel.values()) {
            assertThat(authority.evaluateCurrent(new AuthorityRequest(trainer, student,
                    DataScope.BODY_METRICS, level)).allowed()).isFalse();
            assertThatThrownBy(() -> sharing.grantOrReplace(student, relationship, DataScope.BODY_METRICS,
                    SharingDecision.ALLOW, level, null, null, null, null, UUID.randomUUID()))
                    .isInstanceOf(CoachingFailure.class).extracting("code").isEqualTo("VALIDATION_FAILED");
        }
        var propose = new AuthorityRequest(trainer, student, DataScope.WORKOUT_PLAN, DataAccessLevel.CONTRIBUTE);
        assertThat(authority.evaluateCurrent(propose).allowed()).isTrue();
        assertThat(authority.evaluateCurrent(new AuthorityRequest(trainer, student,
                DataScope.WORKOUT_PLAN, DataAccessLevel.MANAGE)).allowed()).isFalse();
        assertThat(authority.evaluateCurrent(new AuthorityRequest(trainer, student,
                DataScope.NUTRITION_GOAL, DataAccessLevel.CONTRIBUTE)).allowed()).isFalse();
        assertThat(sharing.summary(trainer, relationship).items())
                .filteredOn(row -> row.dataScope() == DataScope.WORKOUT_PLAN)
                .singleElement().satisfies(row -> assertThat(row.accessLevel()).isEqualTo(DataAccessLevel.CONTRIBUTE));
        assertThat(sharing.list(student, relationship, 0, 20)).isEmpty();
        var view = sharing.grantOrReplace(student, relationship, DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, null, null, null, null, UUID.randomUUID());
        assertThat(authority.evaluateCurrent(propose).allowed()).isFalse();
        sharing.revoke(student, relationship, view.id(), view.version(), null, UUID.randomUUID());
        assertThat(authority.evaluateCurrent(propose).allowed()).isFalse();
        assertThat(authority.evaluateCurrent(new AuthorityRequest(trainer, student,
                DataScope.WORKOUT_PLAN, DataAccessLevel.VIEW)).allowed()).isFalse();
    }

    @Test
    void activeCoachReadsCurrentPeriodWithoutManagement() {
        UUID student = person("STUDENT"), trainer = person("TRAINER");
        Outcome active = accepted(student, trainer);
        assertThat(current(trainer, student, DataAccessLevel.VIEW).allowed()).isTrue();
        assertThat(current(trainer, student, DataAccessLevel.CONTRIBUTE).allowed()).isFalse();
        assertThat(historical(trainer, student, Instant.now().minusSeconds(86400)).allowed()).isFalse();

        Instant databaseTime = Instant.now().truncatedTo(ChronoUnit.MICROS);
        Instant from = databaseTime.minus(10, ChronoUnit.DAYS);
        Instant until = databaseTime.minus(1, ChronoUnit.DAYS);
        sharing.grantOrReplace(student, active.relationship().id(), DataScope.WORKOUT_HISTORY,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, from, until, null,
                null, UUID.randomUUID());

        assertThat(current(trainer, student, DataAccessLevel.VIEW).allowed()).isTrue();
        assertThat(current(trainer, student, DataAccessLevel.CONTRIBUTE).reason())
                .isEqualTo(AuthorityReason.ACCESS_LEVEL_INSUFFICIENT);
        assertThat(historical(trainer, student, from.plus(1, ChronoUnit.DAYS)).allowed()).isTrue();
        assertThat(historical(trainer, student, until).reason())
                .isEqualTo(AuthorityReason.RESOURCE_OUTSIDE_HISTORY_WINDOW);

        jdbc.update("""
                UPDATE fitness.coaching_periods SET ended_at=clock_timestamp()+interval '1 day'
                WHERE id=?
                """, active.currentPeriod().id());
        assertThat(current(trainer, student, DataAccessLevel.VIEW).allowed()).isTrue();
        lifecycle.relationshipAction(student, active.relationship().id(), "PAUSE", 1,
                null, UUID.randomUUID());
        assertThat(authority.evaluateCurrent(new AuthorityRequest(trainer, student,
                DataScope.WORKOUT_PLAN, DataAccessLevel.CONTRIBUTE)).allowed()).isFalse();
        assertThat(current(trainer, student, DataAccessLevel.VIEW).reason())
                .isEqualTo(AuthorityReason.RELATIONSHIP_NOT_ACTIVE);
        assertThat(historical(trainer, student, from.plus(1, ChronoUnit.DAYS)).allowed()).isFalse();
    }

    @Test
    void disabledStudentConcealsEveryGrantedScopeWithoutDeletingHistory() {
        UUID student = person("STUDENT"), trainer = person("TRAINER");
        Outcome active = accepted(student, trainer);
        Instant from = Instant.now().minus(1, ChronoUnit.DAYS);
        for (DataScope scope : new DataScope[]{DataScope.WORKOUT_PLAN, DataScope.WORKOUT_HISTORY,
                DataScope.NUTRITION_LOGS, DataScope.WORKOUT_PLAN_HISTORY}) {
            sharing.grantOrReplace(student, active.relationship().id(), scope,
                    SharingDecision.ALLOW, DataAccessLevel.VIEW, from, null, null,
                    null, UUID.randomUUID());
            assertThat(authority.evaluateCurrent(new AuthorityRequest(trainer, student, scope,
                    DataAccessLevel.VIEW)).allowed()).isTrue();
        }
        jdbc.update("UPDATE fitness.users SET status='DISABLED' WHERE id=?", student);
        for (DataScope scope : new DataScope[]{DataScope.WORKOUT_PLAN, DataScope.WORKOUT_HISTORY,
                DataScope.NUTRITION_LOGS, DataScope.WORKOUT_PLAN_HISTORY}) {
            assertThat(authority.evaluateCurrent(new AuthorityRequest(trainer, student, scope,
                    DataAccessLevel.VIEW)).reason()).isEqualTo(AuthorityReason.ACCOUNT_UNAVAILABLE);
            assertThat(authority.evaluateHistorical(new HistoricalAuthorityRequest(trainer, student, scope,
                    DataAccessLevel.VIEW, Instant.now())).reason()).isEqualTo(AuthorityReason.ACCOUNT_UNAVAILABLE);
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.coaching_periods WHERE id=?",
                Integer.class, active.currentPeriod().id())).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.data_sharing_permissions WHERE relationship_id=?",
                Integer.class, active.relationship().id())).isEqualTo(4);
    }

    @Test
    void replaceRevokeAndReplayPreserveHistoryAuditAndMonotonicVersion() {
        UUID student = person("STUDENT"), trainer = person("TRAINER");
        Outcome active = accepted(student, trainer);
        UUID grantKey = UUID.randomUUID();
        Permission first = sharing.grantOrReplace(student, active.relationship().id(), DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, null, null, null,
                null, grantKey);
        assertThat(sharing.grantOrReplace(student, active.relationship().id(), DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, null, null, null,
                null, grantKey)).isEqualTo(first);

        Permission replacement = sharing.grantOrReplace(student, active.relationship().id(), DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.MANAGE, null, null, null,
                0L, UUID.randomUUID());
        assertThat(replacement.version()).isEqualTo(1);
        Permission revoked = sharing.revoke(student, active.relationship().id(), replacement.id(),
                1, "student revoked", UUID.randomUUID());
        assertThat(revoked.version()).isEqualTo(2);
        assertThat(authority.evaluateCurrent(new AuthorityRequest(trainer, student,
                DataScope.WORKOUT_PLAN, DataAccessLevel.VIEW)).allowed()).isFalse();
        assertThat(current(trainer, student, DataAccessLevel.VIEW).allowed()).isFalse();
        assertThat(sharing.list(student, active.relationship().id(), 0, 20)).hasSize(2);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.audit_logs
                WHERE actor_user_id=? AND target_type='DATA_SHARING_PERMISSION'
                """, Integer.class, student)).isEqualTo(3);
    }

    @Test
    void concurrentReplaceHasExactlyOneWinner() throws Exception {
        UUID student = person("STUDENT"), trainer = person("TRAINER");
        Outcome active = accepted(student, trainer);
        sharing.grantOrReplace(student, active.relationship().id(), DataScope.WORKOUT_PLAN,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, null, null, null,
                null, UUID.randomUUID());
        var ready = new CountDownLatch(2);
        var start = new CountDownLatch(1);
        var successes = new AtomicInteger();
        var conflicts = new AtomicInteger();
        try (var pool = Executors.newFixedThreadPool(2)) {
            for (DataAccessLevel level : new DataAccessLevel[]{DataAccessLevel.CONTRIBUTE, DataAccessLevel.MANAGE}) {
                pool.submit(() -> {
                    ready.countDown();
                    start.await();
                    try {
                        sharing.grantOrReplace(student, active.relationship().id(), DataScope.WORKOUT_PLAN,
                                SharingDecision.ALLOW, level, null, null, null, 0L, UUID.randomUUID());
                        successes.incrementAndGet();
                    } catch (CoachingFailure failure) {
                        if (failure.code().equals("DATA_SHARING_PERMISSION_CONFLICT")) {
                            conflicts.incrementAndGet();
                        }
                    }
                    return null;
                });
            }
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            pool.shutdown();
            assertThat(pool.awaitTermination(10, TimeUnit.SECONDS)).isTrue();
        }
        assertThat(successes.get()).isOne();
        assertThat(conflicts.get()).isOne();
    }

    @Test
    void authorityLocksKeepPauseFromCommittingBetweenCheckAndConsumerAction() throws Exception {
        UUID student = person("STUDENT"), trainer = person("TRAINER");
        Outcome active = accepted(student, trainer);
        sharing.grantOrReplace(student, active.relationship().id(), DataScope.WORKOUT_HISTORY,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, null, null, null,
                null, UUID.randomUUID());
        var authorityChecked = new CountDownLatch(1);
        var releaseConsumer = new CountDownLatch(1);
        var pauseStarted = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var consumer = pool.submit(() -> new TransactionTemplate(transactions).execute(status -> {
                assertThat(current(trainer, student, DataAccessLevel.VIEW).allowed()).isTrue();
                authorityChecked.countDown();
                try {
                    assertThat(releaseConsumer.await(5, TimeUnit.SECONDS)).isTrue();
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(interrupted);
                }
                return null;
            }));
            assertThat(authorityChecked.await(5, TimeUnit.SECONDS)).isTrue();
            var pause = pool.submit(() -> {
                pauseStarted.countDown();
                return lifecycle.relationshipAction(student, active.relationship().id(), "PAUSE",
                        1, null, UUID.randomUUID());
            });
            assertThat(pauseStarted.await(5, TimeUnit.SECONDS)).isTrue();
            assertThatThrownBy(() -> pause.get(500, TimeUnit.MILLISECONDS))
                    .isInstanceOf(TimeoutException.class);
            releaseConsumer.countDown();
            consumer.get(5, TimeUnit.SECONDS);
            assertThat(pause.get(5, TimeUnit.SECONDS).relationship().status()).isEqualTo("PAUSED");
        }
    }

    @Test
    void auditFailureRollsBackGrantAndEndedTrainerCannotListHistory() {
        UUID student = person("STUDENT"), trainer = person("TRAINER");
        Outcome active = accepted(student, trainer);
        doThrow(new IllegalStateException("audit unavailable")).when(audit).recordAudit(any(AuditRecord.class));
        assertThatThrownBy(() -> sharing.grantOrReplace(student, active.relationship().id(),
                DataScope.NUTRITION_LOGS, SharingDecision.ALLOW, DataAccessLevel.VIEW,
                null, null, null, null, UUID.randomUUID()))
                .isInstanceOf(IllegalStateException.class);
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.data_sharing_permissions
                WHERE relationship_id=? AND data_scope='NUTRITION_LOGS'
                """, Integer.class, active.relationship().id())).isZero();
        reset(audit);
        lifecycle.relationshipAction(student, active.relationship().id(), "END", 1,
                "finished", UUID.randomUUID());
        assertThatThrownBy(() -> sharing.list(trainer, active.relationship().id(), 0, 20))
                .isInstanceOf(CoachingFailure.class).extracting("code")
                .isEqualTo("COACHING_RELATIONSHIP_NOT_FOUND");
    }

    private com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision current(
            UUID trainer, UUID student, DataAccessLevel level) {
        return authority.evaluateCurrent(new AuthorityRequest(
                trainer, student, DataScope.WORKOUT_HISTORY, level));
    }

    private com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision historical(
            UUID trainer, UUID student, Instant occurredAt) {
        return authority.evaluateHistorical(new HistoricalAuthorityRequest(
                trainer, student, DataScope.WORKOUT_HISTORY, DataAccessLevel.VIEW, occurredAt));
    }

    @Test
    void studentNameIsLiteralAndAppliedBeforePagingWithoutOtherTrainers() {
        UUID trainer = person("TRAINER"), other = person("TRAINER");
        UUID target = person("STUDENT");
        accepted(target, trainer);
        UUID foreign = person("STUDENT");
        accepted(foreign, other);
        jdbc.update("UPDATE fitness.users SET display_name='An %_ QA' WHERE id IN (?,?)", target, foreign);
        for (int i = 0; i < 21; i++) accepted(person("STUDENT"), trainer);
        assertThat(directory.relationships(trainer, 0, 20, null)).hasSize(20)
                .noneMatch(row -> row.studentId().equals(target));
        assertThat(directory.relationships(trainer, 0, 20, "  an %_  ")).singleElement()
                .satisfies(row -> assertThat(row.studentId()).isEqualTo(target));
        assertThat(directory.relationships(trainer, 1, 20, "test")).hasSize(1);
        assertThatThrownBy(() -> directory.relationships(target, 0, 20, "test"))
                .isInstanceOf(TrainerCapabilityUnavailableException.class);
    }

    @Test
    void authorizedExecutionQueriesHoldLocksAndRecheckAfterRevocation() throws Exception {
        UUID student = person("STUDENT"), trainer = person("TRAINER");
        UUID relationship = accepted(student, trainer).relationship().id();
        UUID execution = UUID.randomUUID();
        Instant start = Instant.now().minus(3, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MICROS);
        jdbc.update("""
                INSERT INTO fitness.workout_session_logs
                (id, student_id, performed_start_at, performed_end_at, status, logged_by, snapshot_mode)
                VALUES (?, ?, ?, ?, 'COMPLETED', ?, 'LEGACY_REFERENCE_ONLY')
                """, execution, student, java.sql.Timestamp.from(start), java.sql.Timestamp.from(start.plusSeconds(120)), student);
        assertThat(executions.history(student, student, 0, 30).totalItems()).isOne();
        assertThat(executions.history(trainer, student, 0, 30).items()).isEmpty();
        var grant = sharing.grantOrReplace(student, relationship, DataScope.WORKOUT_HISTORY,
                SharingDecision.ALLOW, DataAccessLevel.VIEW, start, start.plusSeconds(600), null, null, UUID.randomUUID());
        assertThat(executions.history(trainer, student, 0, 30).totalItems()).isOne();
        assertThat(executions.detail(trainer, execution).studentId()).isEqualTo(student);

        // Hold the writer's lock until a separate reader is waiting. Its next statement must see the revoke.
        try (var pool = Executors.newSingleThreadExecutor()) {
            var waiting = new TransactionTemplate(transactions).execute(status -> {
                sharing.revoke(student, relationship, grant.id(), grant.version(), "revoked", UUID.randomUUID());
                var reader = pool.submit(() -> executions.history(trainer, student, 0, 30));
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
                while (!Boolean.TRUE.equals(jdbc.queryForObject("""
                        SELECT EXISTS(SELECT 1 FROM pg_locks
                        WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid)))
                        """, Boolean.class))) {
                    if (System.nanoTime() >= deadline) throw new AssertionError("Reader did not wait for revoke");
                    java.util.concurrent.locks.LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(20));
                }
                return reader;
            });
            assertThat(waiting.get(5, TimeUnit.SECONDS).items()).isEmpty();
        }
        assertThatThrownBy(() -> executions.detail(trainer, execution))
                .isInstanceOf(WorkoutExecutionFailure.class);
    }

    @Test
    void friendsRequireCurrentConsentInBothDirectionsAndPreserveB03() {
        UUID student = person("STUDENT"), trainer = person("TRAINER"), other = person("STUDENT");
        assertThatThrownBy(() -> lifecycle.friendOptions(student, trainer, false)).isInstanceOf(CoachingFailure.class);
        UUID pair = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.social_connections(id,user_low,user_high,requested_by,status)
                VALUES (?,least(?,?),greatest(?,?),?,'ACCEPTED')
                """, pair, student, trainer, student, trainer, student);
        assertThatThrownBy(() -> lifecycle.friendOptions(other, student, false)).isInstanceOf(CoachingFailure.class);
        assertThat(lifecycle.friendOptions(student, trainer, false).state()).isEqualTo("READY");
        assertThat(lifecycle.friendOptions(trainer, student, true).state()).isEqualTo("READY");
        UUID key = UUID.randomUUID();
        var first = lifecycle.initiate(student, student, trainer, key, true).relationship();
        assertThat(lifecycle.initiate(student, student, trainer, key, true).relationship().id()).isEqualTo(first.id());
        assertThat(lifecycle.friendOptions(trainer, student, true).direction()).isEqualTo("INCOMING");
        assertThatThrownBy(() -> lifecycle.initiate(trainer, student, trainer, UUID.randomUUID(), true))
                .isInstanceOf(CoachingFailure.class);
        lifecycle.relationshipAction(trainer, first.id(), "REJECT", first.version(), null, UUID.randomUUID());
        var invitation = lifecycle.initiate(trainer, student, trainer, UUID.randomUUID(), true).relationship();
        assertThat(lifecycle.friendOptions(student, trainer, false).relationshipId()).isEqualTo(invitation.id());
        lifecycle.relationshipAction(trainer, invitation.id(), "CANCEL", invitation.version(), null, UUID.randomUUID());
        jdbc.update("UPDATE fitness.social_connections SET status='BLOCKED', blocked_by=? WHERE id=?", trainer, pair);
        assertThatThrownBy(() -> lifecycle.initiate(student, student, trainer, UUID.randomUUID(), true))
                .isInstanceOf(CoachingFailure.class);
        assertThatThrownBy(() -> lifecycle.friendOptions(trainer, student, true)).isInstanceOf(CoachingFailure.class);
    }

    private Outcome accepted(UUID student, UUID trainer) {
        Outcome pending = lifecycle.initiate(student, student, trainer, UUID.randomUUID());
        return lifecycle.relationshipAction(trainer, pending.relationship().id(), "ACCEPT",
                0, null, UUID.randomUUID());
    }

    private UUID person(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status,preferred_locale,timezone)
                VALUES (?,?,'test-hash','Test Person','ACTIVE','vi-VN','Asia/Ho_Chi_Minh')
                """, id, id + "@example.com");
        jdbc.update("""
                INSERT INTO fitness.user_roles(user_id,role_id,assigned_by,assigned_at)
                SELECT ?,id,?,clock_timestamp() FROM fitness.roles WHERE code=?
                """, id, id, role);
        if (role.equals("STUDENT")) {
            jdbc.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)", id);
        } else {
            jdbc.update("""
                    INSERT INTO fitness.trainer_profiles
                    (user_id,verification_status,verified_at,is_accepting_students,is_active)
                    VALUES (?,'VERIFIED',clock_timestamp(),true,true)
                    """, id);
        }
        return id;
    }
}
