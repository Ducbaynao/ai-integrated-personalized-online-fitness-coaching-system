package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.AdminExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.measurement.adapter.in.web.dto.RecordMeasurementRequest;
import com.fitnesscoaching.platform.modules.measurement.application.service.MeasurementService;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionCommandUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleChangeUseCase;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.agent.enabled=true",
        "ai.service.mode=simulated",
        "ai.workflow.plan-range-generate-enabled=true",
        "ai.workflow.dated-planner-enabled=true",
        "ai.workflow.dated-planner-max-days=90"
})
class AiPlanRangeAcceptConcurrencyIntegrationTest {

    private static final UUID EX_DUMBBELL_ID = UUID.fromString("11111111-1111-1111-1111-111111111141");
    private static final UUID VAR_DUMBBELL_ID = UUID.fromString("22222222-2222-2222-2222-222222222241");

    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf24_concurrency_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static final HttpServer aiMockServer;

    static {
        postgres.start();
        try {
            aiMockServer = HttpServer.create(new InetSocketAddress(0), 0);
            aiMockServer.createContext("/internal/v1/workflows/plan-range/generate", ex -> {
                String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
                ObjectMapper mapper = new ObjectMapper();
                Map<?, ?> req = mapper.readValue(body, Map.class);
                Map<?, ?> period = (Map<?, ?>) req.get("requestedPeriod");
                LocalDate start = LocalDate.parse(String.valueOf(period.get("startDate")));
                LocalDate endExcl = LocalDate.parse(String.valueOf(period.get("endExclusive")));

                List<Map<String, Object>> days = new ArrayList<>();
                int idx = 0;
                for (LocalDate d = start; d.isBefore(endExcl); d = d.plusDays(1)) {
                    boolean rest = (idx % 7) >= 3;
                    List<Map<String, Object>> exs = rest ? List.of() : List.of(
                            Map.of("sequenceNumber", 1, "candidateKey", "cand-1",
                                    "sets", 3, "kind", "REPS", "count", 10, "restSeconds", 60,
                                    "time", "18:00")
                    );
                    Map<String, Object> dayObj = new LinkedHashMap<>();
                    dayObj.put("date", d.toString());
                    dayObj.put("isRestDay", rest);
                    dayObj.put("exercises", exs);
                    if (!rest) {
                        dayObj.put("estimatedDurationMinutes", 35);
                    }
                    days.add(dayObj);
                    idx++;
                }
                Map<String, Object> resp = Map.ofEntries(
                        Map.entry("status", "GENERATED"),
                        Map.entry("providerSource", "SIMULATED"),
                        Map.entry("model", "simulated-plan-range-v1"),
                        Map.entry("promptVersion", "wf21-plan-range-v1"),
                        Map.entry("days", days),
                        Map.entry("summary", "Generated 7-day plan draft"),
                        Map.entry("reasoning", List.of("Balanced split")),
                        Map.entry("usedData", List.of("equipment=DUMBBELL")),
                        Map.entry("missingData", List.of()),
                        Map.entry("assumptions", List.of("RPE 7")),
                        Map.entry("providerAttempts", 0),
                        Map.entry("modelCalls", 0),
                        Map.entry("tokensComplete", true)
                );
                byte[] bytes = mapper.writeValueAsBytes(resp);
                ex.getResponseHeaders().add("Content-Type", "application/json");
                ex.sendResponseHeaders(200, bytes.length);
                ex.getResponseBody().write(bytes);
                ex.close();
            });
            aiMockServer.start();
        } catch (IOException e) {
            throw new RuntimeException(e);
        }
    }

    @AfterAll
    static void stopMockServer() {
        aiMockServer.stop(0);
    }

    @DynamicPropertySource
    static void registerProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.datasource.hikari.connection-init-sql", () -> "SET search_path TO fitness, public;");
        registry.add("ai.service.base-url", () -> "http://127.0.0.1:" + aiMockServer.getAddress().getPort());
        registry.add("ai.service.internal-token", () -> "test-internal-token");
    }

    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private PlatformTransactionManager txManager;
    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowCommandService workflowCommandService;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private MeasurementService measurementService;
    @Autowired private WorkoutExecutionCommandUseCase workoutExecutionCommandUseCase;
    @Autowired private WorkoutScheduleChangeUseCase workoutScheduleChangeUseCase;
    @Autowired private AdminExerciseCatalogUseCase adminExerciseCatalogUseCase;

    @AfterEach
    void clearHooks() {
        workflowCommandService.planRangeAcceptPostPhase2Hook = null;
        workflowCommandService.planRangeAcceptPostVerifyHook = null;
    }

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF24 Conc Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf24-conc-" + id + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", id);
        jdbcTemplate.update("""
                INSERT INTO fitness.student_profiles
                  (user_id, training_experience_level, training_experience_months, available_days_per_week, preferred_session_minutes, onboarding_completed_at, created_at, updated_at)
                VALUES (?, 'INTERMEDIATE', 12.0, 3, 45, clock_timestamp(), clock_timestamp(), clock_timestamp())
                """, id);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                """, id, id);
        return id;
    }

    private record SeededExercise(UUID exerciseId, UUID variationId) {}

    private SeededExercise seedDumbbellCatalogExercise() {
        jdbcTemplate.update("""
                INSERT INTO fitness.equipment (code, name, is_active)
                VALUES ('DUMBBELL', 'Dumbbell', true) ON CONFLICT (code) DO NOTHING
                """);
        UUID exId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.exercises (id, code, name, difficulty, admin_status, created_at, updated_at)
                VALUES (?, ?, 'Goblet Squat', 'BEGINNER', 'ACTIVE', now(), now())
                """, exId, "wf24-conc-goblet-" + exId);
        jdbcTemplate.update("""
                INSERT INTO fitness.exercise_variations (id, exercise_id, code, name, difficulty, is_default, is_active, created_at)
                VALUES (?, ?, ?, 'DB Goblet Squat', 'BEGINNER', true, true, now())
                """, varId, exId, "wf24-conc-db-goblet-" + varId);
        jdbcTemplate.update("""
                INSERT INTO fitness.exercise_equipment (exercise_variation_id, equipment_id, requirement)
                SELECT ?, id, 'REQUIRED' FROM fitness.equipment WHERE code = 'DUMBBELL'
                """, varId);
        return new SeededExercise(exId, varId);
    }

    private UUID seedAdminUser() {
        UUID adminId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF24 Conc Admin', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, adminId, "wf24-admin-" + adminId + "@fit.local");
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'ADMIN'
                """, adminId, adminId);
        return adminId;
    }

    private record DraftSetup(UUID studentId, UUID draftId, int validRevision, LocalDate startDate, UUID exerciseId, UUID variationId) {}

    @SuppressWarnings("unchecked")
    private DraftSetup createValidatedDraft(String prefix) {
        return createValidatedDraft(prefix, seedDumbbellCatalogExercise(), seedStudent());
    }

    private DraftSetup createValidatedDraft(String prefix, SeededExercise ex, UUID student) {
        var conv = conversationService.createConversation(student, "STUDENT", student, "WF24 Concurrency " + prefix);
        var turn = conversationService.sendTurn(student, conv.conversationId(),
                "Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút", null, prefix + "-turn-1");
        UUID draftId = turn.workflowDraftSummary().draftId();

        var genResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, prefix + "-gen-1", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        assertThat(genResp.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        Map<String, Object> days = (Map<String, Object>) genResp.payload().get("days");
        int currentRev = genResp.revision();
        int idx = 0;
        for (Map.Entry<String, Object> entry : days.entrySet()) {
            Map<String, Object> dayObj = (Map<String, Object>) entry.getValue();
            if (Boolean.TRUE.equals(dayObj.get("isRestDay"))) continue;
            List<Map<String, Object>> exs = (List<Map<String, Object>>) dayObj.get("exercises");
            String itemId = String.valueOf(exs.getFirst().get("itemId"));
            var patchResp = workflowCommandService.patchDraft(student, draftId,
                    new PatchWorkflowDraftRequest(currentRev, prefix + "-patch-" + (++idx), "EDIT_PLAN_RANGE_DAY",
                            Map.of("rangeDayUpdates", Map.of(
                                    "date", entry.getKey(),
                                    "exerciseOps", List.of(Map.of("op", "UPDATE_ITEM", "itemId", itemId, "time", "18:00"))
                            ))));
            currentRev = patchResp.revision();
        }
        var revalResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(currentRev, prefix + "-reval", "REVALIDATE_PLAN_RANGE", Map.of()));
        assertThat(revalResp.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        LocalDate startDate = revalResp.resolvedPeriod().startDate();
        UUID actualCatalogExerciseId = ex.exerciseId();
        @SuppressWarnings("unchecked")
        Map<String, Object> revalDays = (Map<String, Object>) revalResp.payload().get("days");
        for (Object dObj : revalDays.values()) {
            @SuppressWarnings("unchecked")
            Map<String, Object> dMap = (Map<String, Object>) dObj;
            if (!Boolean.TRUE.equals(dMap.get("isRestDay")) && dMap.get("exercises") instanceof List<?> exList && !exList.isEmpty()) {
                @SuppressWarnings("unchecked")
                Map<String, Object> firstEx = (Map<String, Object>) exList.getFirst();
                if (firstEx.get("catalogExerciseId") != null) {
                    actualCatalogExerciseId = UUID.fromString(String.valueOf(firstEx.get("catalogExerciseId")));
                }
                break;
            }
        }
        return new DraftSetup(student, draftId, revalResp.revision(), startDate, actualCatalogExerciseId, ex.variationId());
    }

    private boolean awaitAdvisoryLockBlockedInPostgres(String lockKey, int holderPid, long timeoutMillis)
            throws InterruptedException {
        long deadline = System.currentTimeMillis() + timeoutMillis;
        while (System.currentTimeMillis() < deadline) {
            Integer blockedCount = jdbcTemplate.queryForObject("""
                    SELECT count(*)
                    FROM pg_locks waiter
                    JOIN pg_locks holder
                      ON holder.locktype = 'advisory'
                     AND holder.granted
                     AND holder.pid = ?
                     AND holder.classid = waiter.classid
                     AND holder.objid = waiter.objid
                     AND holder.objsubid = waiter.objsubid
                    JOIN pg_stat_activity a ON a.pid = waiter.pid
                    WHERE waiter.locktype = 'advisory'
                      AND NOT waiter.granted
                      AND waiter.objsubid = 1
                      AND ((waiter.classid::bigint << 32) | (waiter.objid::bigint & 4294967295::bigint))
                          = hashtextextended(?::text, 0)
                      AND a.wait_event_type = 'Lock'
                      AND a.wait_event = 'advisory'
                      AND holder.pid = ANY(pg_blocking_pids(waiter.pid))
                    """, Integer.class, holderPid, lockKey);
            if (blockedCount != null && blockedCount > 0) {
                return true;
            }
            Thread.sleep(20);
        }
        return false;
    }

    private void runInNewTx(Runnable work) {
        TransactionTemplate tt = new TransactionTemplate(txManager);
        tt.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        tt.executeWithoutResult(status -> work.run());
    }

    @Test
    void caseA_measurementChangedBetweenPhase2AndPhase3_blocksAcceptAndRecoversViaRevalidate() throws Exception {
        DraftSetup setup = createValidatedDraft("case-a-meas");
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            workflowCommandService.planRangeAcceptPostPhase2Hook = () -> {
                Future<?> f = pool.submit(() -> measurementService.recordMeasurement(
                        setup.studentId(),
                        new RecordMeasurementRequest(setup.studentId(), "WEIGHT", new BigDecimal("71.5"),
                                null, null, null, Instant.now().minusSeconds(60), null, "conc-meas")
                ));
                try {
                    f.get(10, TimeUnit.SECONDS);
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            };

            assertThatThrownBy(() -> workflowCommandService.decideDraft(setup.studentId(), setup.draftId(),
                    new WorkflowDecisionRequest(setup.validRevision(), "case-a-accept-1", DecisionAction.ACCEPT, null, "Plan A")))
                    .isInstanceOf(AiWorkflowException.class)
                    .hasMessageContaining("Chỉ số đo");

            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, setup.studentId())).isZero();
            assertThat(draftService.getDraft(setup.studentId(), setup.draftId(), null).status())
                    .isEqualTo(WorkflowDraftStatus.DRAFT_READY);

            // Recover cleanly via REVALIDATE_PLAN_RANGE -> ACCEPT
            workflowCommandService.planRangeAcceptPostPhase2Hook = null;
            var reval = workflowCommandService.clarifyDraft(setup.studentId(), setup.draftId(),
                    new ClarifyWorkflowDraftRequest(setup.validRevision(), "case-a-reval", "REVALIDATE_PLAN_RANGE", Map.of()));
            var accepted = workflowCommandService.decideDraft(setup.studentId(), setup.draftId(),
                    new WorkflowDecisionRequest(reval.revision(), "case-a-accept-2", DecisionAction.ACCEPT, null, "Plan A Recovered"));
            assertThat(accepted.status()).isEqualTo(WorkflowDraftStatus.SAVED_TO_LIBRARY);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, setup.studentId())).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void caseB_continuityChangedBetweenPhase2AndPhase3_blocksAccept() {
        DraftSetup setup = createValidatedDraft("case-b-cont");
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            workflowCommandService.planRangeAcceptPostPhase2Hook = () -> {
                Future<?> f = pool.submit(() -> runInNewTx(() -> jdbcTemplate.update("""
                        INSERT INTO fitness.workout_session_logs
                            (id, student_id, performed_start_at, performed_end_at, status, logged_by, version, snapshot_mode, snapshot_contract_version, created_at, updated_at)
                        VALUES (?, ?, ?, ?, 'COMPLETED'::fitness.actual_workout_status, ?, 1, 'UNPLANNED', 0, clock_timestamp(), clock_timestamp())
                        """, UUID.randomUUID(), setup.studentId(),
                        Timestamp.from(Instant.now().minus(2, ChronoUnit.HOURS)),
                        Timestamp.from(Instant.now().minus(1, ChronoUnit.HOURS)),
                        setup.studentId())));
                try {
                    f.get(10, TimeUnit.SECONDS);
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            };

            assertThatThrownBy(() -> workflowCommandService.decideDraft(setup.studentId(), setup.draftId(),
                    new WorkflowDecisionRequest(setup.validRevision(), "case-b-accept", DecisionAction.ACCEPT, null, "Plan B")))
                    .isInstanceOf(AiWorkflowException.class)
                    .hasMessageContaining("continuity");

            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, setup.studentId())).isZero();
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void caseC_scheduleChangedBetweenPhase2AndPhase3_blocksAccept() {
        DraftSetup setup = createValidatedDraft("case-c-sched");
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            Instant plannedStart = setup.startDate().atTime(10, 0)
                    .atZone(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).toInstant();
            workflowCommandService.planRangeAcceptPostPhase2Hook = () -> {
                Future<?> f = pool.submit(() -> runInNewTx(() -> jdbcTemplate.update("""
                        INSERT INTO fitness.planned_workouts
                            (id, student_id, planned_start_at, planned_end_at, original_planned_start_at,
                             status, version, schedule_timezone, created_by, created_at, updated_at)
                        VALUES (?, ?, ?, ?, ?, 'SCHEDULED', 1, 'Asia/Ho_Chi_Minh', ?, clock_timestamp(), clock_timestamp())
                        """, UUID.randomUUID(), setup.studentId(),
                        Timestamp.from(plannedStart),
                        Timestamp.from(plannedStart.plus(45, ChronoUnit.MINUTES)),
                        Timestamp.from(plannedStart),
                        setup.studentId())));
                try {
                    f.get(10, TimeUnit.SECONDS);
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            };

            assertThatThrownBy(() -> workflowCommandService.decideDraft(setup.studentId(), setup.draftId(),
                    new WorkflowDecisionRequest(setup.validRevision(), "case-c-accept", DecisionAction.ACCEPT, null, "Plan C")))
                    .isInstanceOf(AiWorkflowException.class)
                    .hasMessageContaining("Lịch tập");

            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, setup.studentId())).isZero();
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void caseD_concurrentWriterAfterFinalVerificationBlocksInPostgresUntilAcceptCommitsAndSerializesCleanly() throws Exception {
        DraftSetup setup = createValidatedDraft("case-d-serial");
        CountDownLatch acceptEnteredPostVerify = new CountDownLatch(1);
        CountDownLatch allowAcceptCommit = new CountDownLatch(1);
        CountDownLatch writerStarted = new CountDownLatch(1);
        CountDownLatch writerFinished = new CountDownLatch(1);
        AtomicReference<Throwable> writerErr = new AtomicReference<>();

        AtomicReference<Integer> acceptPid = new AtomicReference<>();
        workflowCommandService.planRangeAcceptPostVerifyHook = () -> {
            acceptPid.set(jdbcTemplate.queryForObject("SELECT pg_backend_pid()", Integer.class));
            acceptEnteredPostVerify.countDown();
            try {
                if (!allowAcceptCommit.await(10, TimeUnit.SECONDS)) {
                    throw new IllegalStateException("Timed out waiting to release ACCEPT");
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new RuntimeException(e);
            }
        };

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<?> acceptFuture = pool.submit(() -> workflowCommandService.decideDraft(
                    setup.studentId(), setup.draftId(),
                    new WorkflowDecisionRequest(setup.validRevision(), "case-d-accept", DecisionAction.ACCEPT, null, "Plan D")));

            assertThat(acceptEnteredPostVerify.await(10, TimeUnit.SECONDS)).isTrue();

            Future<?> writerFuture = pool.submit(() -> {
                writerStarted.countDown();
                try {
                    measurementService.recordMeasurement(
                            setup.studentId(),
                            new RecordMeasurementRequest(setup.studentId(), "WEIGHT", new BigDecimal("72.0"),
                                    null, null, null, Instant.now().minusSeconds(30), null, "case-d-writer"));
                } catch (Throwable t) {
                    writerErr.set(t);
                } finally {
                    writerFinished.countDown();
                }
            });

            assertThat(writerStarted.await(10, TimeUnit.SECONDS)).isTrue();
            // Confirm via PostgreSQL pg_locks/pg_stat_activity that writer is genuinely blocked on this student's wf-src advisory lock held by acceptPid
            assertThat(acceptPid.get()).isNotNull();
            assertThat(awaitAdvisoryLockBlockedInPostgres("wf-src:" + setup.studentId(), acceptPid.get(), 5_000)).isTrue();
            assertThat(writerFinished.getCount()).isEqualTo(1);

            // Release ACCEPT commit -> ACCEPT saves template & commits, then writer unblocks and commits
            allowAcceptCommit.countDown();
            acceptFuture.get(10, TimeUnit.SECONDS);
            writerFuture.get(10, TimeUnit.SECONDS);

            assertThat(writerErr.get()).isNull();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, setup.studentId())).isEqualTo(1);
            assertThat(draftService.getDraft(setup.studentId(), setup.draftId(), null).status())
                    .isEqualTo(WorkflowDraftStatus.SAVED_TO_LIBRARY);

            // Replay same commandKey after writer committed -> returns cached receipt, no duplicate template
            workflowCommandService.planRangeAcceptPostVerifyHook = null;
            var replay = workflowCommandService.decideDraft(
                    setup.studentId(), setup.draftId(),
                    new WorkflowDecisionRequest(setup.validRevision(), "case-d-accept", DecisionAction.ACCEPT, null, "Plan D"));
            assertThat(replay.status()).isEqualTo(WorkflowDraftStatus.SAVED_TO_LIBRARY);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, setup.studentId())).isEqualTo(1);
        } finally {
            allowAcceptCommit.countDown();
            pool.shutdownNow();
            pool.awaitTermination(5, TimeUnit.SECONDS);
        }
    }

    // A real scheduled session replaces the retired manual diary writer in both races.
    private UUID scheduleToday(UUID student, UUID variation) {
        UUID plan = UUID.randomUUID(), version = UUID.randomUUID(), session = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.workout_plans
                (id,student_id,name,source,status,created_by,decision_owner_type,decision_owner_id)
                VALUES (?,?,'Continuity','STUDENT','DRAFT',?,'STUDENT',?)
                """, plan, student, student, student);
        jdbcTemplate.update("""
                INSERT INTO fitness.workout_plan_versions
                (id,workout_plan_id,version_number,change_level,created_by) VALUES (?,?,1,'INITIAL',?)
                """, version, plan, student);
        jdbcTemplate.update("""
                INSERT INTO fitness.workout_plan_sessions
                (id,workout_plan_version_id,week_number,day_number,sequence_number,name,supervision_requirement)
                VALUES (?,?,1,1,1,'Today','SELF_ALLOWED')
                """, session, version);
        jdbcTemplate.update("""
                INSERT INTO fitness.workout_plan_session_exercises
                (id,workout_plan_session_id,exercise_variation_id,sequence_number,target_sets,target_reps_min,target_reps_max)
                VALUES (?,?,?,1,1,8,12)
                """, UUID.randomUUID(), session, variation);
        jdbcTemplate.update("""
                UPDATE fitness.workout_plan_versions SET effective_from=clock_timestamp()-interval '1 day',
                  locked_at=clock_timestamp(),locked_by=?,lock_reason='ACTIVATED' WHERE id=?
                """, student, version);
        jdbcTemplate.update("UPDATE fitness.workout_plans SET status='ACTIVE',version=version+1 WHERE id=?", plan);
        UUID occurrence = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.planned_workouts
                (id,student_id,workout_plan_session_id,planned_start_at,original_planned_start_at,supervision_requirement,created_by)
                VALUES (?,?,?,now(),now(),'SELF_ALLOWED',?)
                """, occurrence, student, session, student);
        return occurrence;
    }

    private UUID performSession(UUID student, UUID occurrence) {
        var execution = workoutExecutionCommandUseCase.start(new WorkoutExecutionCommandUseCase.StartCommand(
                occurrence, student, 0, "start-" + occurrence));
        var set = new com.fitnesscoaching.platform.modules.workout.domain.SetExecution(null, UUID.randomUUID(),
                1, 1, "WORKING", "COMPLETED", 10, null, null, null, null, null, null, null, null, null, null);
        var updated = workoutExecutionCommandUseCase.upsertSet(new WorkoutExecutionCommandUseCase.UpsertSetCommand(
                execution.id(), execution.exercises().getFirst().id(), student, execution.version(), set));
        return workoutExecutionCommandUseCase.complete(new WorkoutExecutionCommandUseCase.TerminalCommand(
                execution.id(), student, updated.version(), "done-" + occurrence, null, null)).id();
    }

    @Test
    void planAndExecutionWritersConcurrentOnSameStudent_completeWithoutDeadlock() throws Exception {
        SeededExercise ex = seedDumbbellCatalogExercise();
        UUID student = seedStudent();
        UUID today = scheduleToday(student, ex.variationId());
        UUID occId = UUID.randomUUID();
        Instant plannedStart = Instant.now().plus(2, ChronoUnit.DAYS);
        jdbcTemplate.update("""
                INSERT INTO fitness.planned_workouts
                    (id, student_id, planned_start_at, planned_end_at, original_planned_start_at,
                     status, version, schedule_timezone, created_by, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 'SCHEDULED', 1, 'Asia/Ho_Chi_Minh', ?, clock_timestamp(), clock_timestamp())
                """, occId, student, Timestamp.from(plannedStart),
                Timestamp.from(plannedStart.plus(45, ChronoUnit.MINUTES)), Timestamp.from(plannedStart), student);

        CyclicBarrier barrier = new CyclicBarrier(2);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<?> planScheduleFuture = pool.submit(() -> {
                barrier.await(10, TimeUnit.SECONDS);
                return workoutScheduleChangeUseCase.cancel(new WorkoutScheduleChangeUseCase.Cancel(
                        occId, student, 1L, "Concurrent cancel", "conc-cancel-" + UUID.randomUUID()));
            });
            Future<?> executionFuture = pool.submit(() -> {
                barrier.await(10, TimeUnit.SECONDS);
                return performSession(student, today);
            });

            assertThat(planScheduleFuture.get(10, TimeUnit.SECONDS)).isNotNull();
            assertThat(executionFuture.get(10, TimeUnit.SECONDS)).isNotNull();
        } finally {
            pool.shutdownNow();
            pool.awaitTermination(5, TimeUnit.SECONDS);
        }
    }

    @Test
    void caseB_productionContinuityWriterBetweenPhase2AndPhase3_blocksAccept() throws Exception {
        SeededExercise ex = seedDumbbellCatalogExercise();
        UUID student = seedStudent();
        UUID today = scheduleToday(student, ex.variationId());
        DraftSetup setup = createValidatedDraft("case-b-prod-cont", ex, student);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            workflowCommandService.planRangeAcceptPostPhase2Hook = () -> {
                Future<?> f = pool.submit(() -> performSession(student, today));
                try {
                    f.get(10, TimeUnit.SECONDS);
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            };

            assertThatThrownBy(() -> workflowCommandService.decideDraft(setup.studentId(), setup.draftId(),
                    new WorkflowDecisionRequest(setup.validRevision(), "case-b-prod-accept", DecisionAction.ACCEPT, null, "Plan B Prod")))
                    .isInstanceOf(AiWorkflowException.class)
                    .hasMessageContaining("continuity");

            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, setup.studentId())).isZero();
        } finally {
            pool.shutdownNow();
            pool.awaitTermination(5, TimeUnit.SECONDS);
        }
    }

    @Test
    void caseC_productionScheduleWriterBetweenPhase2AndPhase3_blocksAccept() throws Exception {
        SeededExercise ex = seedDumbbellCatalogExercise();
        UUID student = seedStudent();
        UUID planId = UUID.randomUUID();
        UUID planVerId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.workout_plans
                    (id, student_id, name, source, status, created_by, decision_owner_type, decision_owner_id, created_at, updated_at)
                VALUES (?, ?, 'Conc Sched Plan', 'STUDENT'::fitness.plan_source, 'DRAFT'::fitness.plan_status, ?, 'STUDENT'::fitness.workout_plan_decision_owner, ?, clock_timestamp(), clock_timestamp())
                """, planId, student, student, student);
        jdbcTemplate.update("""
                INSERT INTO fitness.workout_plan_versions
                    (id, workout_plan_id, version_number, effective_from, change_level, change_reason, created_by, created_at)
                VALUES (?, ?, 1, CURRENT_TIMESTAMP - interval '5 days', 'INITIAL', 'DRAFT_CREATED', ?, clock_timestamp())
                """, planVerId, planId, student);
        jdbcTemplate.update("""
                INSERT INTO fitness.workout_plan_sessions
                    (id, workout_plan_version_id, week_number, day_number, sequence_number, name, estimated_duration_minutes, supervision_requirement)
                VALUES (?, ?, 1, 1, 1, 'Session 1', 45, 'SELF_ALLOWED'::fitness.supervision_requirement)
                """, sessionId, planVerId);
        jdbcTemplate.update("""
                UPDATE fitness.workout_plan_versions
                SET locked_at = clock_timestamp(), locked_by = ?, lock_reason = 'APPROVED'
                WHERE id = ?
                """, student, planVerId);
        jdbcTemplate.update("""
                UPDATE fitness.workout_plans SET status = 'ACTIVE'::fitness.plan_status, version = version + 1 WHERE id = ?
                """, planId);

        UUID occId = UUID.randomUUID();
        // Day index 4 from tomorrow (plusDays(5)) is a rest day in aiMockServer, so draft starts DRAFT_READY
        LocalDate restDayInRange = LocalDate.now().plusDays(5);
        LocalDate targetRescheduleDay = LocalDate.now().plusDays(6);
        Instant plannedStart = restDayInRange.atTime(10, 0).atZone(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).toInstant();
        jdbcTemplate.update("""
                INSERT INTO fitness.planned_workouts
                    (id, student_id, workout_plan_session_id, planned_start_at, planned_end_at, original_planned_start_at,
                     status, version, schedule_timezone, schedule_local_start, schedule_local_end,
                     schedule_start_utc_offset, schedule_end_utc_offset, created_by, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 'SCHEDULED', 1, 'Asia/Ho_Chi_Minh', ?, ?, '+07:00', '+07:00', ?, clock_timestamp(), clock_timestamp())
                """, occId, student, sessionId, Timestamp.from(plannedStart),
                Timestamp.from(plannedStart.plus(45, ChronoUnit.MINUTES)), Timestamp.from(plannedStart),
                restDayInRange.atTime(10, 0).toString(), restDayInRange.atTime(10, 45).toString(), student);

        var conv = conversationService.createConversation(student, "STUDENT", student, "WF24 Prod Sched");
        var turn = conversationService.sendTurn(student, conv.conversationId(),
                "Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút", null, "case-c-prod-turn-1");
        UUID draftId = turn.workflowDraftSummary().draftId();
        var genResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "case-c-prod-gen-1", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        @SuppressWarnings("unchecked")
        Map<String, Object> days = (Map<String, Object>) genResp.payload().get("days");
        int currentRev = genResp.revision();
        int idx = 0;
        for (Map.Entry<String, Object> entry : days.entrySet()) {
            @SuppressWarnings("unchecked")
            Map<String, Object> dayObj = (Map<String, Object>) entry.getValue();
            if (Boolean.TRUE.equals(dayObj.get("isRestDay"))) continue;
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> exs = (List<Map<String, Object>>) dayObj.get("exercises");
            String itemId = String.valueOf(exs.getFirst().get("itemId"));
            var patchResp = workflowCommandService.patchDraft(student, draftId,
                    new PatchWorkflowDraftRequest(currentRev, "case-c-prod-patch-" + (++idx), "EDIT_PLAN_RANGE_DAY",
                            Map.of("rangeDayUpdates", Map.of(
                                    "date", entry.getKey(),
                                    "exerciseOps", List.of(Map.of("op", "UPDATE_ITEM", "itemId", itemId, "time", "18:00"))
                            ))));
            currentRev = patchResp.revision();
        }
        var revalResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(currentRev, "case-c-prod-reval", "REVALIDATE_PLAN_RANGE", Map.of()));
        assertThat(revalResp.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        int validRev = revalResp.revision();

        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            workflowCommandService.planRangeAcceptPostPhase2Hook = () -> {
                Future<?> f = pool.submit(() -> workoutScheduleChangeUseCase.reschedule(
                        new WorkoutScheduleChangeUseCase.Reschedule(
                                occId, student, 1L,
                                new WorkoutScheduleChangeUseCase.Destination(
                                        targetRescheduleDay.atTime(10, 0),
                                        targetRescheduleDay.atTime(10, 45),
                                        "Asia/Ho_Chi_Minh", "+07:00", "+07:00"),
                                "Prod reschedule", "prod-sched-resched-" + UUID.randomUUID())));
                try {
                    f.get(10, TimeUnit.SECONDS);
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            };

            assertThatThrownBy(() -> workflowCommandService.decideDraft(student, draftId,
                    new WorkflowDecisionRequest(validRev, "case-c-prod-accept", DecisionAction.ACCEPT, null, "Plan C Prod")))
                    .isInstanceOf(AiWorkflowException.class)
                    .hasMessageContaining("Lịch tập");

            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, student)).isZero();
        } finally {
            pool.shutdownNow();
            pool.awaitTermination(5, TimeUnit.SECONDS);
        }
    }

    @Test
    void caseF_adminCatalogArchiveDuringAcceptBlocksUntilCommit_andArchiveBetweenPhasesBlocksAccept() throws Exception {
        DraftSetup setup = createValidatedDraft("case-f-cat-block");
        UUID adminId = seedAdminUser();
        long exVersion = jdbcTemplate.queryForObject(
                "SELECT version FROM fitness.exercises WHERE id = ?", Long.class, setup.exerciseId());
        CountDownLatch acceptEnteredPostVerify = new CountDownLatch(1);
        CountDownLatch allowAcceptCommit = new CountDownLatch(1);
        CountDownLatch adminStarted = new CountDownLatch(1);
        CountDownLatch adminFinished = new CountDownLatch(1);
        AtomicReference<Throwable> adminErr = new AtomicReference<>();

        AtomicReference<Integer> acceptPid = new AtomicReference<>();
        workflowCommandService.planRangeAcceptPostVerifyHook = () -> {
            acceptPid.set(jdbcTemplate.queryForObject("SELECT pg_backend_pid()", Integer.class));
            acceptEnteredPostVerify.countDown();
            try {
                if (!allowAcceptCommit.await(10, TimeUnit.SECONDS)) {
                    throw new IllegalStateException("Timed out waiting to release ACCEPT");
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new RuntimeException(e);
            }
        };

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<?> acceptFuture = pool.submit(() -> workflowCommandService.decideDraft(
                    setup.studentId(), setup.draftId(),
                    new WorkflowDecisionRequest(setup.validRevision(), "case-f-accept", DecisionAction.ACCEPT, null, "Plan F")));

            assertThat(acceptEnteredPostVerify.await(10, TimeUnit.SECONDS)).isTrue();

            Future<?> adminFuture = pool.submit(() -> {
                adminStarted.countDown();
                try {
                    adminExerciseCatalogUseCase.archive(adminId, setup.exerciseId(), exVersion, "Deactivate during concurrent test");
                } catch (Throwable t) {
                    adminErr.set(t);
                } finally {
                    adminFinished.countDown();
                }
            });

            assertThat(adminStarted.await(10, TimeUnit.SECONDS)).isTrue();
            assertThat(acceptPid.get()).isNotNull();
            boolean blocked = awaitAdvisoryLockBlockedInPostgres("ex-cat:" + setup.exerciseId(), acceptPid.get(), 5_000);
            assertThat(adminErr.get()).isNull();
            assertThat(blocked).isTrue();
            assertThat(adminFinished.getCount()).isEqualTo(1);

            allowAcceptCommit.countDown();
            acceptFuture.get(10, TimeUnit.SECONDS);
            adminFuture.get(10, TimeUnit.SECONDS);
            assertThat(adminErr.get()).isNull();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, setup.studentId())).isEqualTo(1);
        } finally {
            allowAcceptCommit.countDown();
            pool.shutdownNow();
            pool.awaitTermination(5, TimeUnit.SECONDS);
        }

        // Second scenario: Admin archives exercise BEFORE Phase 3 (between Phase 2 and Phase 3) -> ACCEPT rejects
        DraftSetup setup2 = createValidatedDraft("case-f-cat-drift");
        long exVersion2 = jdbcTemplate.queryForObject(
                "SELECT version FROM fitness.exercises WHERE id = ?", Long.class, setup2.exerciseId());
        ExecutorService pool2 = Executors.newSingleThreadExecutor();
        try {
            workflowCommandService.planRangeAcceptPostPhase2Hook = () -> {
                Future<?> f = pool2.submit(() -> adminExerciseCatalogUseCase.archive(
                        adminId, setup2.exerciseId(), exVersion2, "Archived before Phase 3"));
                try {
                    f.get(10, TimeUnit.SECONDS);
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            };
            assertThatThrownBy(() -> workflowCommandService.decideDraft(setup2.studentId(), setup2.draftId(),
                    new WorkflowDecisionRequest(setup2.validRevision(), "case-f-accept-2", DecisionAction.ACCEPT, null, "Plan F2")))
                    .isInstanceOf(AiWorkflowException.class)
                    .hasMessageContaining("ngừng kích hoạt");
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, setup2.studentId())).isZero();
        } finally {
            pool2.shutdownNow();
            pool2.awaitTermination(5, TimeUnit.SECONDS);
        }
    }

    @Test
    void caseE_andControl_appendOnlyInbodyInsertBetweenPhasesBlocksAccept_andWrongRevisionOrOtherActorRejected() {
        DraftSetup setup = createValidatedDraft("case-e-inbody");
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            workflowCommandService.planRangeAcceptPostPhase2Hook = () -> {
                Future<?> f = pool.submit(() -> runInNewTx(() -> jdbcTemplate.update("""
                        INSERT INTO fitness.inbody_reports
                            (id, owner_id, version, fields, history, saved_at)
                        VALUES (?, ?, 1, '{"measuredAt":"2026-12-08T10:00","weightKg":"70.0"}'::jsonb, '[]'::jsonb, now())
                        """, UUID.randomUUID(), setup.studentId())));
                try {
                    f.get(10, TimeUnit.SECONDS);
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            };

            assertThatThrownBy(() -> workflowCommandService.decideDraft(setup.studentId(), setup.draftId(),
                    new WorkflowDecisionRequest(setup.validRevision(), "case-e-accept", DecisionAction.ACCEPT, null, "Plan E")))
                    .isInstanceOf(AiWorkflowException.class)
                    .hasMessageContaining("InBody");

            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                    Integer.class, setup.studentId())).isZero();

            // Control: wrong revision & cross-student access remain blocked
            workflowCommandService.planRangeAcceptPostPhase2Hook = null;
            assertThatThrownBy(() -> workflowCommandService.decideDraft(setup.studentId(), setup.draftId(),
                    new WorkflowDecisionRequest(setup.validRevision() + 99, "ctrl-bad-rev", DecisionAction.ACCEPT, null, "Bad Rev")))
                    .isInstanceOf(AiWorkflowException.class);

            UUID otherUser = seedStudent();
            assertThatThrownBy(() -> workflowCommandService.decideDraft(otherUser, setup.draftId(),
                    new WorkflowDecisionRequest(setup.validRevision(), "ctrl-cross-user", DecisionAction.ACCEPT, null, "Cross")))
                    .isInstanceOf(AiWorkflowException.class);
        } finally {
            pool.shutdownNow();
        }
    }
}
