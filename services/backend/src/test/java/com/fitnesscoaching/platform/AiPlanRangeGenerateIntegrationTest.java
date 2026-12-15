package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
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
import tools.jackson.databind.ObjectMapper;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.agent.enabled=true",
        "ai.service.mode=simulated",
        "ai.workflow.plan-range-generate-enabled=true",
        "account.erasure.worker-enabled=false",
        "ai.workflow.nutrition-meal-plan-enabled=true",
        "app.scheduling.enabled=false"
})
class AiPlanRangeGenerateIntegrationTest {

    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf21_plan_range_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static final HttpServer aiMockServer;
    static final AtomicInteger generatorCalls = new AtomicInteger();
    static final AtomicReference<String> mockMode = new AtomicReference<>("VALID");

    static {
        postgres.start();
        try {
            aiMockServer = HttpServer.create(new InetSocketAddress(0), 0);
            aiMockServer.createContext("/internal/v1/workflows/plan-range/generate", ex -> {
                generatorCalls.incrementAndGet();
                String body = new String(ex.getRequestBody().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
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
                                    "sets", 3, "kind", "REPS",
                                    "count", "BLOCKED_REPS".equals(mockMode.get()) ? 500 : 10,
                                    "restSeconds", 60)
                    );
                    Map<String, Object> dayObj = new LinkedHashMap<>();
                    dayObj.put("date", d.toString());
                    dayObj.put("isRestDay", rest);
                    dayObj.put("exercises", exs);
                    if (!rest && !"MISSING_DURATION".equals(mockMode.get())) {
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
                        Map.entry("reasoning", List.of("Balanced 3-day split")),
                        Map.entry("usedData", List.of("equipment=DUMBBELL")),
                        Map.entry("missingData", List.of()),
                        Map.entry("assumptions", List.of("RPE 7")),
                        Map.entry("limitations", List.of("WF-22 pending")),
                        Map.entry("usage", Map.of("modelCalls", 0, "providerAttempts", 0, "retryCount", 0, "tokensComplete", true))
                );
                byte[] bytes = mapper.writeValueAsBytes(resp);
                ex.getResponseHeaders().add("Content-Type", "application/json");
                ex.sendResponseHeaders(200, bytes.length);
                try (OutputStream os = ex.getResponseBody()) {
                    os.write(bytes);
                }
            });
            aiMockServer.start();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    @AfterAll
    static void stopMockServer() {
        aiMockServer.stop(0);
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
        registry.add("ai.service.base-url", () -> "http://127.0.0.1:" + aiMockServer.getAddress().getPort());
    }

    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowCommandService workflowCommandService;
    @Autowired private AiWorkflowDraftService draftService;

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF21 Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf21-" + id + "@fit.local");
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
        UUID goalId = UUID.randomUUID();
        UUID verId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.fitness_goals (id, student_id, title, status, created_by, created_at, updated_at)
                VALUES (?, ?, 'Tăng cơ', 'DRAFT'::fitness.lifecycle_status, ?, clock_timestamp(), clock_timestamp())
                """, goalId, id, id);
        jdbcTemplate.update("""
                INSERT INTO fitness.fitness_goal_versions
                  (id, fitness_goal_id, version_number, title, start_date, effective_from, created_by, created_at, locked_at, locked_by, lock_reason)
                VALUES (?, ?, 1, 'Tăng cơ', CURRENT_DATE - 5, CURRENT_DATE - 5, ?, clock_timestamp(), clock_timestamp(), ?, 'APPROVED')
                """, verId, goalId, id, id);
        jdbcTemplate.update("UPDATE fitness.fitness_goals SET status = 'ACTIVE'::fitness.lifecycle_status, activated_at = clock_timestamp() WHERE id = ?", goalId);
        return id;
    }

    private void seedDumbbellCatalogExercise() {
        jdbcTemplate.update("""
                INSERT INTO fitness.equipment (code, name, is_active)
                VALUES ('DUMBBELL', 'Dumbbell', true) ON CONFLICT (code) DO NOTHING
                """);
        UUID exId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.exercises (id, code, name, difficulty, admin_status, created_at, updated_at)
                VALUES (?, ?, 'Goblet Squat', 'BEGINNER', 'ACTIVE', now(), now())
                """, exId, "wf21-goblet-" + exId);
        jdbcTemplate.update("""
                INSERT INTO fitness.exercise_variations (id, exercise_id, code, name, difficulty, is_default, is_active, created_at)
                VALUES (?, ?, ?, 'DB Goblet Squat', 'BEGINNER', true, true, now())
                """, varId, exId, "wf21-db-goblet-" + varId);
        jdbcTemplate.update("""
                INSERT INTO fitness.exercise_equipment (exercise_variation_id, equipment_id, requirement)
                SELECT ?, id, 'REQUIRED' FROM fitness.equipment WHERE code = 'DUMBBELL'
                """, varId);
    }

    @Test
    void combinedNeedsMealsAfterWorkoutClarification() {
        mockMode.set("VALID");
        generatorCalls.set(0);
        seedDumbbellCatalogExercise();
        UUID student = seedStudent();
        UUID otherStudent = seedStudent();

        // 1. sendTurn missing equipment -> NEEDS_INPUT draft, 0 generator calls
        var conv = conversationService.createConversation(student, "STUDENT", student, "WF21 Range");
        var turn = conversationService.sendTurn(student, conv.conversationId(),
                "Tạo giáo án tập và ăn 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút", null, "combined-turn");
        assertThat(turn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
        assertThat(turn.workflowDraftSummary()).isNotNull();
        assertThat(turn.workflowDraftSummary().status()).isEqualTo("NEEDS_INPUT");
        assertThat(generatorCalls.get()).isZero();
        UUID draftId = turn.workflowDraftSummary().draftId();

        // 2. Clarify with equipment + noLimitations -> calls generator once, runs WF-22 validator -> pending nutrition
        var genResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "combined-gen", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        assertThat(genResp.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        assertThat(genResp.draftId()).isEqualTo(draftId);
        assertThat(genResp.payload().get("combinedRequested")).isEqualTo(true);
        assertThat((Map<?, ?>) genResp.payload().get("days")).hasSize(7);
        assertThat(genResp.clarification().get("clarificationType")).isEqualTo("PROVIDE_DIETARY_PREFERENCES");
    }

    @Test
    void generatesValidatedRangeDraftViaClarifyReplayAndBlocksAcceptUntilWf24() {
        mockMode.set("VALID");
        generatorCalls.set(0);
        seedDumbbellCatalogExercise();
        UUID student = seedStudent();
        UUID otherStudent = seedStudent();

        // 1. sendTurn missing equipment -> NEEDS_INPUT draft, 0 generator calls
        var conv = conversationService.createConversation(student, "STUDENT", student, "WF21 Range");
        var turn = conversationService.sendTurn(student, conv.conversationId(),
                "Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút", null, "wf21-turn-1");
        assertThat(turn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
        assertThat(turn.workflowDraftSummary()).isNotNull();
        assertThat(turn.workflowDraftSummary().status()).isEqualTo("NEEDS_INPUT");
        assertThat(generatorCalls.get()).isZero();
        UUID draftId = turn.workflowDraftSummary().draftId();

        // 2. Clarify with equipment + noLimitations -> calls generator once, runs WF-22 validator -> DRAFT_READY
        var genResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "wf21-gen-1", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        assertThat(genResp.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(genResp.revision()).isEqualTo(2);
        assertThat(genResp.operationStatus()).isEqualTo("GENERATED_DRAFT_VALIDATED");
        assertThat(generatorCalls.get()).isEqualTo(1);
        assertThat(genResp.payload().get("validationLevel")).isEqualTo("WF22_DOMAIN_VALIDATED");
        assertThat(genResp.payload().get("wf22ValidationPending")).isEqualTo(false);
        assertThat(genResp.payload().get("validationStatus")).isEqualTo("PASSED");
        assertThat(genResp.payload().get("validationReport")).isNotNull();
        assertThat((Map<?, ?>) genResp.payload().get("days")).hasSize(7);

        // 3. Idempotent replay with same commandKey -> 0 extra generator calls, same revision 2
        var replay = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "wf21-gen-1", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        assertThat(replay.revision()).isEqualTo(2);
        assertThat(generatorCalls.get()).isEqualTo(1);

        // 4. Blocked regeneration preserves previous valid DRAFT_READY revision 2
        mockMode.set("BLOCKED_REPS");
        assertThatThrownBy(() -> workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(2, "wf22-blocked-regen", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true))))
                .isInstanceOf(AiWorkflowException.class);
        var preserved = draftService.getDraft(student, draftId, null);
        assertThat(preserved.revision()).isEqualTo(2);
        assertThat(preserved.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);

        // 5. PATCH invalidates prior WF-22 validation and moves back to NEEDS_INPUT
        var patched = workflowCommandService.patchDraft(student, draftId,
                new PatchWorkflowDraftRequest(2, "wf22-patch-1", "EDIT_PLAN_EXERCISE",
                        Map.of("targetDayKey", "2026-12-10")));
        assertThat(patched.revision()).isEqualTo(3);
        assertThat(patched.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        assertThat(patched.payload().get("validationLevel")).isEqualTo("WF22_INVALIDATED_BY_EDIT");
        assertThat(patched.payload().get("wf22ValidationPending")).isEqualTo(true);

        // 6. ACCEPT is gated (501 WF_DOMAIN_HANDLER_NOT_IMPLEMENTED) and writes 0 templates/schedules
        mockMode.set("VALID");
        var revalidated = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(3, "wf22-revalidate", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        assertThat(revalidated.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(revalidated.revision()).isEqualTo(4);

        assertThatThrownBy(() -> workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(4, "wf21-accept-1", DecisionAction.ACCEPT, "My Plan", null)))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("hiện đang tắt");
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class))
                .isZero();

        // 7. Cross-account clarify denied
        assertThatThrownBy(() -> workflowCommandService.clarifyDraft(otherStudent, draftId,
                new ClarifyWorkflowDraftRequest(4, "wf21-cross", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("bodyweightOnly", true))))
                .isInstanceOf(AiWorkflowException.class);
    }

    @Test
    void missingDurationEvidenceKeepsDraftInNeedsInput() {
        mockMode.set("MISSING_DURATION");
        generatorCalls.set(0);
        seedDumbbellCatalogExercise();
        UUID student = seedStudent();

        var conv = conversationService.createConversation(student, "STUDENT", student, "WF22 NeedsInput");
        var turn = conversationService.sendTurn(student, conv.conversationId(),
                "Tạo lịch tập 7 ngày từ ngày mai, 3 buổi/tuần, 45 phút", null, "wf22-turn-missing-dur");
        UUID draftId = turn.workflowDraftSummary().draftId();

        var resp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "wf22-gen-missing-dur", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        assertThat(resp.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        assertThat(resp.operationStatus()).isEqualTo("GENERATED_DRAFT_NEEDS_INPUT");
        assertThat(resp.payload().get("wf22ValidationPending")).isEqualTo(true);
        assertThat(resp.payload().get("validationStatus")).isEqualTo("NEEDS_INPUT");
        assertThat(resp.missingData()).contains("WF22_MISSING_DURATION_EVIDENCE");
        mockMode.set("VALID");
    }
}
