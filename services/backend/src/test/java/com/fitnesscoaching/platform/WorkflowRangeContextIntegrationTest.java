package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentResolvedPeriod;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentTimeContext;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CreateWorkflowDraftCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRangeContextBuilder;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.BuildRangeContextRequest;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.EquipmentStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.WorkflowRangeContextEnvelope;
import com.fitnesscoaching.platform.modules.measurement.InbodyReportService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.agent.enabled=true",
        "ai.service.mode=simulated",
        "account.erasure.worker-enabled=false",
        "ai.workflow.plan-range-generate-enabled=true",
        "app.scheduling.enabled=false"
})
class WorkflowRangeContextIntegrationTest {
    // WF-20 exercises preparation only, without a provider.
    @org.springframework.test.context.bean.override.mockito.MockitoBean
    private com.fitnesscoaching.platform.modules.ai.application.service.PlanRangeGenerationService generator;
    private static final LocalDate AS_OF = LocalDate.of(2026, 12, 8);

    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf20_range_context_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static {
        postgres.start();
    }

    @DynamicPropertySource
    static void registerProps(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.datasource.hikari.connection-init-sql", () -> "SET search_path TO fitness, public;");
    }

    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private WorkflowRangeContextBuilder rangeContextBuilder;
    @Autowired private InbodyReportService reportService;
    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private AiWorkflowCommandService workflowCommandService;

    private UUID seedUser(String role, Integer daysPerWeek, Integer sessionMinutes) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF20 User', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf20-" + id + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", id);
        if ("STUDENT".equals(role)) {
            jdbcTemplate.update("""
                    INSERT INTO fitness.student_profiles
                      (user_id, training_experience_level, training_experience_months, available_days_per_week, preferred_session_minutes, onboarding_completed_at, created_at, updated_at)
                    VALUES (?, 'INTERMEDIATE', 14.0, ?, ?, clock_timestamp(), clock_timestamp(), clock_timestamp())
                    """, id, daysPerWeek, sessionMinutes);
        } else {
            jdbcTemplate.update("""
                    INSERT INTO fitness.trainer_profiles (user_id, verification_status, created_at, updated_at)
                    VALUES (?, 'VERIFIED', clock_timestamp(), clock_timestamp())
                    """, id);
        }
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = ?
                """, id, id, role);
        return id;
    }

    private UUID seedActiveFitnessGoal(UUID studentId, String title) {
        UUID goalId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.fitness_goals (id, student_id, title, status, created_by, created_at, updated_at)
                VALUES (?, ?, ?, 'DRAFT'::fitness.lifecycle_status, ?, clock_timestamp(), clock_timestamp())
                """, goalId, studentId, title, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.fitness_goal_versions
                  (id, fitness_goal_id, version_number, title, start_date, effective_from, created_by, created_at, locked_at, locked_by, lock_reason)
                VALUES (?, ?, 1, ?, DATE '2026-12-08' - 10, DATE '2026-12-08' - 10, ?, clock_timestamp(), clock_timestamp(), ?, 'APPROVED')
                """, versionId, goalId, title, studentId, studentId);
        jdbcTemplate.update("""
                UPDATE fitness.fitness_goals SET status = 'ACTIVE'::fitness.lifecycle_status, activated_at = clock_timestamp()
                WHERE id = ?
                """, goalId);
        return goalId;
    }

    // Eligibility is evaluated at the fixed AgentTimeContext, independent of the CI runner date.
    private void seedActiveNutritionGoal(UUID studentId, BigDecimal kcalTarget) {
        UUID goalId = UUID.randomUUID();
        UUID versionId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goal_types(code, name)
                VALUES ('GENERAL_HEALTH', 'General Health') ON CONFLICT(code) DO NOTHING
                """);
        Integer goalTypeId = jdbcTemplate.queryForObject(
                "SELECT id FROM fitness.nutrition_goal_types WHERE code = 'GENERAL_HEALTH'", Integer.class);
        Integer kcalNutrientId = jdbcTemplate.queryForObject(
                "SELECT id FROM fitness.nutrients WHERE code = 'B07_ENERGY_KCAL'", Integer.class);
        Integer kcalUnitId = jdbcTemplate.queryForObject(
                "SELECT default_unit_id FROM fitness.nutrients WHERE id = ?", Integer.class, kcalNutrientId);

        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goals (id, student_id, title, status, calendar_timezone, strategy_managed, created_by)
                VALUES (?, ?, 'Fat Loss Target', 'DRAFT'::fitness.lifecycle_status, 'Asia/Ho_Chi_Minh', true, ?)
                """, goalId, studentId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goal_versions
                  (id, nutrition_goal_id, version_number, nutrition_goal_type_id, effective_from, calendar_timezone, created_by)
                VALUES (?, ?, 1, ?, ?, 'Asia/Ho_Chi_Minh', ?)
                """, versionId, goalId, goalTypeId, AS_OF.minusDays(5), studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount)
                VALUES (?, ?, ?, 'DEFAULT', ?)
                """, versionId, kcalNutrientId, kcalUnitId, kcalTarget);
        jdbcTemplate.update("""
                UPDATE fitness.nutrition_goal_versions
                SET locked_at = clock_timestamp(), locked_by = ?, lock_reason = 'APPROVED'
                WHERE id = ?
                """, studentId, versionId);
        jdbcTemplate.update("""
                UPDATE fitness.nutrition_goals SET status = 'ACTIVE'::fitness.lifecycle_status WHERE id = ?
                """, goalId);
    }

    @Test
    void buildsMultiSourceContextRespectingAuthorityInbodyQualityNutritionScopeAndCallerWithoutDeadlock() throws Exception {
        UUID student = seedUser("STUDENT", 4, 60);
        UUID otherStudent = seedUser("STUDENT", 3, 45);
        UUID trainer = seedUser("TRAINER", null, null);
        UUID goalId = seedActiveFitnessGoal(student, "Tăng cơ giảm mỡ");
        seedActiveNutritionGoal(student, new BigDecimal("2150.00"));

        // Save newer InBody report first, then older report later -> newer measuredAt must win
        reportService.save(student, new InbodyReportService.Save(
                0L, "wf20-newer",
                Map.of("measuredAt", "2026-12-06T08:00", "weightKg", "71.2", "bodyFatPercent", "18.5", "skeletalMuscleKg", "33.1"),
                List.of()));
        reportService.save(student, new InbodyReportService.Save(
                1L, "wf20-older-entered-late",
                Map.of("measuredAt", "2026-11-20T08:00", "weightKg", "75.0"),
                List.of()));

        // Seed unconfirmed INBODY_EXTRACT draft -> MUST NEVER appear in context
        var draftConv = conversationService.createConversation(student, "STUDENT", student, "Draft conv");
        draftService.createDraft(student, new CreateWorkflowDraftCommand(
                draftConv.conversationId(), WorkflowType.INBODY_EXTRACT, WorkflowDraftStatus.DRAFT_READY,
                "wf20-unconfirmed", null, null, null, null, Map.of(),
                Map.of("mergedFields", Map.of("measuredAt", "2026-12-08T09:00", "weightKg", "99.9")),
                "Unconfirmed", List.of(), null, List.of(), Map.of(), null));

        Instant now = Instant.parse("2026-12-08T10:00:00Z");
        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", AS_OF, "MONDAY", now);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                LocalDate.of(2026, 12, 9), LocalDate.of(2026, 12, 16), tc, "7 ngày từ ngày mai", "EXPLICIT_DAYS");

        // 1. Self-directed student with explicit equipment + nutrition -> READY
        WorkflowRangeContextEnvelope selfEnv = rangeContextBuilder.build(new BuildRangeContextRequest(
                student, "STUDENT", student, "PLAN_RANGE_CREATE", tc, period,
                Map.of("equipment", List.of("DUMBBELL", "BARBELL")),
                true
        ));
        assertThat(selfEnv.readiness()).isEqualTo(ReadinessStatus.READY);
        assertThat(selfEnv.goal().goalId()).isEqualTo(goalId);
        assertThat(selfEnv.goal().versionNumber()).isEqualTo(1);
        assertThat(selfEnv.preferences().equipmentStatus()).isEqualTo(EquipmentStatus.EXPLICIT);
        assertThat(selfEnv.bodyMetrics().availability()).isEqualTo(SectionAvailability.AVAILABLE);
        assertThat(selfEnv.bodyMetrics().usableMetrics()).anySatisfy(m -> {
            assertThat(m.metricCode()).isEqualTo("WEIGHT");
            assertThat(m.value()).isEqualByComparingTo("71.2");
        });
        assertThat(selfEnv.bodyMetrics().freshnessState()).isEqualTo("UNCLASSIFIED");
        assertThat(selfEnv.nutrition().availability()).isEqualTo(SectionAvailability.AVAILABLE);
        assertThat(selfEnv.nutrition().targets()).anySatisfy(t ->
                assertThat(t.targetAmount()).isEqualByComparingTo("2150.00"));
        assertThat(selfEnv.sourceVersions()).containsKeys("goalId", "goalVersion", "inbodyReportId", "nutritionGoalId");

        Instant earlier = now.minusSeconds(10L * 86400);
        var beforeEffective = new AgentTimeContext(earlier,"Asia/Ho_Chi_Minh",AS_OF.minusDays(10),"MONDAY",earlier);
        var earlierPeriod = AgentResolvedPeriod.resolved(AS_OF.minusDays(10), AS_OF.minusDays(6), beforeEffective,
                "4 ngày", "EXPLICIT_DAYS");
        var prior = rangeContextBuilder.build(new BuildRangeContextRequest(
                student,"STUDENT",student,"PLAN_RANGE_CREATE",beforeEffective,earlierPeriod,
                Map.of("equipment",List.of("DUMBBELL")),true));
        assertThat(prior.nutrition().targets()).isEmpty();

        // 2. Cross-student -> RESTRICTED
        WorkflowRangeContextEnvelope crossEnv = rangeContextBuilder.build(new BuildRangeContextRequest(
                otherStudent, "STUDENT", student, "PLAN_RANGE_CREATE", tc, period,
                Map.of("bodyweightOnly", true), true));
        assertThat(crossEnv.readiness()).isEqualTo(ReadinessStatus.RESTRICTED);

        // 3. Trainer with WORKOUT_PLAN + FITNESS_GOAL + BODY_METRICS, WITHOUT NUTRITION_GOAL -> nutrition RESTRICTED
        UUID relId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_relationships
                  (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at)
                VALUES (?, ?, ?, 'ACTIVE', ?, clock_timestamp() - interval '10 days',
                        clock_timestamp() - interval '10 days', clock_timestamp() - interval '10 days')
                """, relId, student, trainer, student);
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_periods
                  (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, created_by)
                VALUES (?, ?, 'HUMAN_COACH', ?, ?, clock_timestamp() - interval '10 days', ?)
                """, UUID.randomUUID(), student, relId, trainer, student);
        for (String scope : List.of("WORKOUT_PLAN", "FITNESS_GOAL", "BODY_METRICS")) {
            jdbcTemplate.update("""
                    INSERT INTO fitness.data_sharing_permissions
                      (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, history_from, valid_from, granted_by)
                    VALUES (?, ?, ?, ?, ?::fitness.data_scope_code, 'ALLOW', 'VIEW'::fitness.data_access_level, clock_timestamp() - interval '30 days', clock_timestamp() - interval '10 days', ?)
                    """, UUID.randomUUID(), relId, student, trainer, scope, student);
        }

        WorkflowRangeContextEnvelope trainerEnv = rangeContextBuilder.build(new BuildRangeContextRequest(
                trainer, "TRAINER", student, "PLAN_RANGE_CREATE", tc, period,
                Map.of("bodyweightOnly", true), true));
        assertThat(trainerEnv.readiness()).isEqualTo(ReadinessStatus.READY);
        assertThat(trainerEnv.coachingMode()).isEqualTo("HUMAN_COACH");
        assertThat(trainerEnv.goal().availability()).isEqualTo(SectionAvailability.AVAILABLE);
        assertThat(trainerEnv.bodyMetrics().availability()).isEqualTo(SectionAvailability.AVAILABLE);
        assertThat(trainerEnv.nutrition().availability()).isEqualTo(SectionAvailability.RESTRICTED);
        assertThat(trainerEnv.nutrition().targets()).isEmpty();

        // 4. Real caller: AiAgentConversationService.sendTurn for PLAN_RANGE_CREATE -> creates persistent NEEDS_INPUT draft + 0 LLM calls
        var conv = conversationService.createConversation(student, "STUDENT", student, "WF20 Prep");
        var turn = conversationService.sendTurn(student, conv.conversationId(),
                "Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút", null, "wf20-prep-1");
        assertThat(turn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
        assertThat(turn.reasonCode()).isEqualTo("WF_CONTEXT_NEEDS_INPUT");
        assertThat(turn.clarificationQuestion()).contains("thiết bị");
        assertThat(turn.workflowDraftSummary()).isNotNull();
        assertThat(turn.workflowDraftSummary().draftType()).isEqualTo("PLAN_RANGE_CREATE");
        assertThat(turn.workflowDraftSummary().status()).isEqualTo("NEEDS_INPUT");
        UUID draftId = turn.workflowDraftSummary().draftId();

        // 4b. Stale revision & contradictory equipment & forbidden key rejected
        assertThatThrownBy(() -> workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(99, "cmd-stale", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("bodyweightOnly", true))))
                .isInstanceOf(AiWorkflowException.class);
        assertThatThrownBy(() -> workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "cmd-conflict", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "bodyweightOnly", true))))
                .isInstanceOf(AiWorkflowException.class);
        assertThatThrownBy(() -> workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "cmd-spoof", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("studentId", otherStudent.toString()))))
                .isInstanceOf(AiWorkflowException.class);

        // 4c. allowBodyweight=true alone keeps readiness=NEEDS_INPUT (not BODYWEIGHT_ONLY)
        var bwResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "cmd-bw-allow", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("allowBodyweight", true)));
        assertThat(bwResp.operationStatus()).isEqualTo("CONTEXT_NEEDS_INPUT");
        assertThat(bwResp.revision()).isEqualTo(2);
        assertThat(bwResp.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);

        // 4d. Supplying explicit equipment -> builder re-runs -> CONTEXT_READY_GENERATOR_PENDING, still NEEDS_INPUT (no fake plan!)
        var readyResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(2, "cmd-eq-ready", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL", "BARBELL"))));
        assertThat(readyResp.operationStatus()).isEqualTo("CONTEXT_READY_GENERATOR_PENDING");
        assertThat(readyResp.revision()).isEqualTo(3);
        assertThat(readyResp.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);

        // 4e. Idempotent retry with same commandKey does NOT create revision 4
        var retryResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(2, "cmd-eq-ready", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL", "BARBELL"))));
        assertThat(retryResp.revision()).isEqualTo(3);
        var persistedView = draftService.getDraft(student, draftId, null);
        assertThat(persistedView.revision()).isEqualTo(3);
        assertThat(persistedView.payload().get("contextReadiness")).isEqualTo("READY");
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class))
                .isZero();

        // 4f. Seed Measurement-only (no InBody) for otherStudent and verify bodyMetrics AVAILABLE
        UUID measBatchId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.measurement_batches (id, student_id, measured_at, entered_by, source_id, method_id, created_at)
                SELECT ?, ?, TIMESTAMP '2026-12-07 07:00:00+07', ?, s.id, m.id, now()
                FROM fitness.measurement_sources s, fitness.measurement_methods m
                WHERE s.code = 'MANUAL_STUDENT' AND m.code = 'USER_SCALE'
                """, measBatchId, otherStudent, otherStudent);
        jdbcTemplate.update("""
                INSERT INTO fitness.measurements
                  (id, student_id, metric_definition_id, measured_at, numeric_value, unit_id,
                   measurement_batch_id, source_id, method_id, entered_by, validation_status, created_at)
                SELECT ?, ?, md.id, TIMESTAMP '2026-12-07 07:00:00+07', 64.5, md.default_unit_id,
                       ?, s.id, m.id, ?, 'VALID', TIMESTAMP '2026-12-07 07:05:00+07'
                FROM fitness.metric_definitions md, fitness.measurement_sources s, fitness.measurement_methods m
                WHERE md.code = 'WEIGHT' AND s.code = 'MANUAL_STUDENT' AND m.code = 'USER_SCALE'
                """, UUID.randomUUID(), otherStudent, measBatchId, otherStudent);
        seedActiveFitnessGoal(otherStudent, "Duy trì thể lực");
        var measOnlyEnv = rangeContextBuilder.build(new BuildRangeContextRequest(
                otherStudent, "STUDENT", otherStudent, "PLAN_RANGE_CREATE", tc, period,
                Map.of("bodyweightOnly", true), false));
        assertThat(measOnlyEnv.readiness()).isEqualTo(ReadinessStatus.READY);
        assertThat(measOnlyEnv.bodyMetrics().availability()).isEqualTo(SectionAvailability.AVAILABLE);
        assertThat(measOnlyEnv.bodyMetrics().usableMetrics()).anySatisfy(m -> {
            assertThat(m.metricCode()).isEqualTo("WEIGHT");
            assertThat(m.value()).isEqualByComparingTo("64.5");
        });

        // 5. Concurrent revocation vs context build -> zero deadlock
        CountDownLatch startLatch = new CountDownLatch(1);
        var pool = Executors.newFixedThreadPool(2);
        try {
            Future<WorkflowRangeContextEnvelope> readFuture = pool.submit(() -> {
                startLatch.await(3, TimeUnit.SECONDS);
                return rangeContextBuilder.build(new BuildRangeContextRequest(
                        trainer, "TRAINER", student, "PLAN_RANGE_CREATE", tc, period,
                        Map.of("bodyweightOnly", true), false));
            });
            Future<?> revokeFuture = pool.submit(() -> {
                startLatch.await(3, TimeUnit.SECONDS);
                jdbcTemplate.update("""
                        UPDATE fitness.data_sharing_permissions
                        SET revoked_at = clock_timestamp(), version = version + 1
                        WHERE student_id = ? AND trainer_id = ? AND data_scope = 'WORKOUT_PLAN'
                        """, student, trainer);
                return null;
            });
            startLatch.countDown();
            WorkflowRangeContextEnvelope concurrentEnv = readFuture.get(10, TimeUnit.SECONDS);
            revokeFuture.get(10, TimeUnit.SECONDS);
            assertThat(concurrentEnv.readiness()).isIn(ReadinessStatus.READY, ReadinessStatus.RESTRICTED);
        } finally {
            pool.shutdownNow();
        }
    }
}
