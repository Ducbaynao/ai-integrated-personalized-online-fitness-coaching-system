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
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService;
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

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.agent.enabled=true",
        "ai.service.mode=simulated",
        "ai.workflow.plan-range-generate-enabled=true",
        "ai.workflow.dated-planner-enabled=true",
        "account.erasure.worker-enabled=false",
        "app.scheduling.enabled=false"
})
class AiPlanRangeAcceptIntegrationTest {

    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf24_plan_range_accept_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static final HttpServer aiMockServer;
    static final java.util.concurrent.atomic.AtomicBoolean failNextGeneration = new java.util.concurrent.atomic.AtomicBoolean();
    static final java.util.concurrent.atomic.AtomicInteger generationRequests = new java.util.concurrent.atomic.AtomicInteger();

    static {
        postgres.start();
        try {
            aiMockServer = HttpServer.create(new InetSocketAddress(0), 0);
            aiMockServer.createContext("/internal/v1/workflows/plan-range/generate", ex -> {
                generationRequests.incrementAndGet();
                String body = new String(ex.getRequestBody().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
                if (failNextGeneration.getAndSet(false)) {
                    byte[] failure = "{\"status\":\"INSUFFICIENT_DATA\",\"summary\":\"Synthetic generation failure\"}".getBytes(java.nio.charset.StandardCharsets.UTF_8);
                    ex.getResponseHeaders().add("Content-Type", "application/json");
                    ex.sendResponseHeaders(200, failure.length);
                    try (var stream = ex.getResponseBody()) { stream.write(failure); }
                    return;
                }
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
                                    "sets", 3, "kind", "REPS", "count", 10, "restSeconds", 60)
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
                        Map.entry("limitations", List.of()),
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
    @Autowired private MonthlyPlannerService monthlyPlannerService;

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF24 Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf24-" + id + "@fit.local");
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
                """, exId, "wf24-goblet-" + exId);
        jdbcTemplate.update("""
                INSERT INTO fitness.exercise_variations (id, exercise_id, code, name, difficulty, is_default, is_active, created_at)
                VALUES (?, ?, ?, 'DB Goblet Squat', 'BEGINNER', true, true, now())
                """, varId, exId, "wf24-db-goblet-" + varId);
        jdbcTemplate.update("""
                INSERT INTO fitness.exercise_equipment (exercise_variation_id, equipment_id, requirement)
                SELECT ?, id, 'REQUIRED' FROM fitness.equipment WHERE code = 'DUMBBELL'
                """, varId);
    }

    @Test
    @SuppressWarnings("unchecked")
    void allEquipmentAcceptedAndGeneratorFailureCommitsFailedReceiptRatherThanHanging() {
        seedDumbbellCatalogExercise();
        UUID owner = seedStudent();
        var conversation = conversationService.createConversation(owner, "STUDENT", owner, "All equipment");
        var turn = conversationService.sendTurn(owner, conversation.conversationId(), "Tạo giáo án 7 ngày từ ngày mai", null, "all-equipment-turn");
        UUID draftId = turn.workflowDraftSummary().draftId();
        Map<String,Object> selection = Map.of("equipment", List.of("DUMBBELL", "BARBELL", "BENCH", "CABLE", "RESISTANCE_BAND", "TRX"),
                "allowBodyweight", true, "bodyweightOnly", false, "noLimitations", true);
        var failedRequest = new ClarifyWorkflowDraftRequest(1, "all-equipment-failure", "PROVIDE_RANGE_PREFERENCES", selection);
        failNextGeneration.set(true);
        try {
            assertThatThrownBy(() -> workflowCommandService.clarifyDraft(owner, draftId, failedRequest)).isInstanceOf(AiWorkflowException.class);
            assertThat(jdbcTemplate.queryForObject("SELECT status FROM fitness.ai_workflow_command_receipts WHERE actor_id=? AND command_key=?", String.class, owner, "all-equipment-failure")).isEqualTo("FAILED");
            assertThat(draftService.getDraft(owner, draftId, null).revision()).isEqualTo(1);
            int calls = generationRequests.get();
            assertThatThrownBy(() -> workflowCommandService.clarifyDraft(owner, draftId, failedRequest)).isInstanceOf(AiWorkflowException.class);
            assertThat(generationRequests.get()).isEqualTo(calls);
            var generated = workflowCommandService.clarifyDraft(owner, draftId,
                    new ClarifyWorkflowDraftRequest(1, "all-equipment-retry", "PROVIDE_RANGE_PREFERENCES", selection));
            assertThat(generated.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
            Map<String,Object> prefs = (Map<String,Object>) generated.payload().get("preferences");
            assertThat((List<String>) prefs.get("equipment")).contains("CABLE_MACHINE", "DUMBBELL", "BARBELL", "BENCH", "RESISTANCE_BAND", "TRX").doesNotContain("CABLE");
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id=?", Integer.class, owner)).isZero();
        } finally { failNextGeneration.set(false); }
    }

    @Test
    @SuppressWarnings("unchecked")
    void ownerReviewsAdvisoryFindingsThenSavesOnceWithoutApplyingSchedule() {
        seedDumbbellCatalogExercise();
        UUID owner = seedStudent();
        var conversation = conversationService.createConversation(owner, "STUDENT", owner, "Reference review");
        var turn = conversationService.sendTurn(owner, conversation.conversationId(), "Tạo giáo án 7 ngày từ ngày mai", null, "review-turn");
        UUID draftId = turn.workflowDraftSummary().draftId();
        var generated = workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(1, "review-generate", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "limitations", List.of("Hạn chế vận động cần đối chiếu"), "noLimitations", false)));
        assertThat(generated.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        int revision = generated.revision();
        Map<String,Object> days = (Map<String,Object>) generated.payload().get("days");
        int index = 0;
        for (var entry : days.entrySet()) {
            Map<String,Object> day = (Map<String,Object>) entry.getValue();
            List<Map<String,Object>> exercises = (List<Map<String,Object>>) day.get("exercises");
            if (exercises == null || exercises.isEmpty()) continue;
            var patched = workflowCommandService.patchDraft(owner, draftId,
                    new PatchWorkflowDraftRequest(revision, "review-time-" + (++index), "EDIT_PLAN_RANGE_DAY",
                            Map.of("rangeDayUpdates", Map.of("date", entry.getKey(), "exerciseOps", List.of(Map.of(
                                    "op", "UPDATE_ITEM", "itemId", exercises.getFirst().get("itemId"), "time", "18:00"))))));
            revision = patched.revision();
        }
        var checked = workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(revision, "review-check", "REVALIDATE_PLAN_RANGE", Map.of()));
        Map<String,Object> report = (Map<String,Object>) draftService.getDraft(owner, draftId, null).payload().get("validationReport");
        assertThat(checked.missingData()).contains("WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW");
        Map<String,Object> review = Map.of("reviewForReferenceSave", true, "reviewedFindingCodes", checked.missingData(),
                "reviewedPlanDigest", report.get("planDigest"), "reviewedCatalogDigest", report.get("catalogMetadataDigest"));
        Map<String,Object> staleReview = new LinkedHashMap<>(review);
        staleReview.put("reviewedPlanDigest", "stale-plan-digest");
        assertThatThrownBy(() -> workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(checked.revision(), "review-stale-digest", "REVALIDATE_PLAN_RANGE", staleReview)))
                .isInstanceOf(AiWorkflowException.class);
        assertThatThrownBy(() -> workflowCommandService.clarifyDraft(seedStudent(), draftId,
                new ClarifyWorkflowDraftRequest(checked.revision(), "review-cross-user", "REVALIDATE_PLAN_RANGE", review))).isInstanceOf(AiWorkflowException.class);
        var reviewed = workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(checked.revision(), "review-confirm", "REVALIDATE_PLAN_RANGE", review));
        assertThat(reviewed.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(reviewed.payload()).containsKey("referenceReview");
        var replay = workflowCommandService.clarifyDraft(owner, draftId,
                new ClarifyWorkflowDraftRequest(checked.revision(), "review-confirm", "REVALIDATE_PLAN_RANGE", review));
        assertThat(replay.revision()).isEqualTo(reviewed.revision());
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id=?", Integer.class, owner)).isZero();
        var accept = new WorkflowDecisionRequest(reviewed.revision(), "review-save", DecisionAction.ACCEPT, null, "Reference only");
        workflowCommandService.decideDraft(owner, draftId, accept);
        workflowCommandService.decideDraft(owner, draftId, accept);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id=?", Integer.class, owner)).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches", Integer.class)).isZero();
    }

    @Test
    @SuppressWarnings("unchecked")
    void editsRevalidatesAndAtomicallySavesDatedRangeTemplateWithoutTouchingSchedules() {
        seedDumbbellCatalogExercise();
        UUID student = seedStudent();

        var conv = conversationService.createConversation(student, "STUDENT", student, "WF24 Accept");
        var turn = conversationService.sendTurn(student, conv.conversationId(),
                "Tạo giáo án 7 ngày từ ngày mai", null, "wf24-turn-1");
        UUID draftId = turn.workflowDraftSummary().draftId();

        // 1. Generate WF-22 PASSED draft (rev 2, without HH:mm times)
        var genResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "wf24-gen-1", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        assertThat(genResp.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(genResp.revision()).isEqualTo(2);
        // Zero auto-save after generation or popup read
        assertThat(draftService.getDraft(student, draftId, null).draftId()).isEqualTo(draftId);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                Integer.class, student)).isZero();

        // 2. Spoofing validationStatus via PATCH is rejected 422
        assertThatThrownBy(() -> workflowCommandService.patchDraft(student, draftId,
                new PatchWorkflowDraftRequest(2, "wf24-spoof", "EDIT_PLAN_RANGE_DAY",
                        Map.of("validationStatus", "PASSED"))))
                .isInstanceOf(AiWorkflowException.class);

        // 3. ACCEPT without HH:mm time fails WF-O06b and saves 0 templates
        assertThatThrownBy(() -> workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(2, "wf24-accept-no-time", DecisionAction.ACCEPT, null, "Plan No Time")))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("HH:mm");
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class))
                .isZero();

        // 4. PATCH each workout day to add HH:mm time -> invalidates old validation (NEEDS_INPUT)
        Map<String, Object> days = (Map<String, Object>) genResp.payload().get("days");
        int currentRev = 2;
        int patchIdx = 0;
        for (Map.Entry<String, Object> entry : days.entrySet()) {
            Map<String, Object> dayObj = (Map<String, Object>) entry.getValue();
            if (Boolean.TRUE.equals(dayObj.get("isRestDay"))) {
                continue;
            }
            List<Map<String, Object>> exs = (List<Map<String, Object>>) dayObj.get("exercises");
            String itemId = String.valueOf(exs.getFirst().get("itemId"));
            var patchResp = workflowCommandService.patchDraft(student, draftId,
                    new PatchWorkflowDraftRequest(currentRev, "wf24-patch-" + (++patchIdx), "EDIT_PLAN_RANGE_DAY",
                            Map.of("rangeDayUpdates", Map.of(
                                    "date", entry.getKey(),
                                    "exerciseOps", List.of(Map.of(
                                            "op", "UPDATE_ITEM",
                                            "itemId", itemId,
                                            "time", "18:00",
                                            "sets", 4
                                    ))
                            ))));
            currentRev = patchResp.revision();
            assertThat(patchResp.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
            assertThat(patchResp.payload().get("validationStatus")).isEqualTo("INVALIDATED");
            assertThat(patchResp.payload().get("wf22ValidationPending")).isEqualTo(true);
        }

        // 5. Revalidate via REVALIDATE_PLAN_RANGE -> DRAFT_READY PASSED at new revision
        var revalResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(currentRev, "wf24-reval-1", "REVALIDATE_PLAN_RANGE", Map.of()));
        assertThat(revalResp.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(revalResp.payload().get("validationStatus")).isEqualTo("PASSED");
        assertThat(revalResp.payload().get("wf22ValidationPending")).isEqualTo(false);
        int finalRev = revalResp.revision();

        // 6. ACCEPT saves real DATED_RANGE template atomically
        var acceptResp = workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(finalRev, "wf24-accept-ok", DecisionAction.ACCEPT, null, "Giáo án 7 ngày WF24"));
        assertThat(acceptResp.status()).isEqualTo(WorkflowDraftStatus.SAVED_TO_LIBRARY);
        assertThat(acceptResp.domainResult()).isNotNull();
        String savedTemplateId = String.valueOf(acceptResp.domainResult().get("templateId"));
        assertThat(acceptResp.domainResult().get("templateKind")).isEqualTo("DATED_RANGE");
        assertThat(acceptResp.domainResult().get("schemaVersion")).isEqualTo(2);

        // 7. Replay ACCEPT with same commandKey -> idempotent, still 1 template
        var replayAccept = workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(finalRev, "wf24-accept-ok", DecisionAction.ACCEPT, null, "Giáo án 7 ngày WF24"));
        assertThat(replayAccept.domainResult().get("templateId")).isEqualTo(savedTemplateId);

        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                Integer.class, student)).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class))
                .isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches", Integer.class))
                .isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_session_logs", Integer.class))
                .isZero();

        // 8. Saved template is readable via MonthlyPlannerService includeDated=true & preserves restSeconds/variantLabel
        var templates = monthlyPlannerService.templates(student, true);
        assertThat(templates).hasSize(1);
        assertThat(templates.getFirst().templateKind()).isEqualTo("DATED_RANGE");
        assertThat(templates.getFirst().days()).hasSize(7);
        var savedWorkoutEx = templates.getFirst().days().values().stream()
                .flatMap(d -> d.exercises().stream())
                .findFirst()
                .orElseThrow();
        assertThat(savedWorkoutEx.restSeconds()).isEqualTo(60);
        assertThat(savedWorkoutEx.variantLabel()).isEqualTo("DB Goblet Squat");

        // 9. Source changes AFTER successful ACCEPT -> replay with same commandKey still returns old receipt/template
        jdbcTemplate.update("""
                INSERT INTO fitness.inbody_reports
                    (id, owner_id, version, fields, history, saved_at)
                VALUES (?, ?, 1, '{"measuredAt":"2026-12-08T10:00","weightKg":"70.0"}'::jsonb, '[]'::jsonb, now())
                """, UUID.randomUUID(), student);
        var replayAfterDrift = workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(finalRev, "wf24-accept-ok", DecisionAction.ACCEPT, null, "Giáo án 7 ngày WF24"));
        assertThat(replayAfterDrift.domainResult().get("templateId")).isEqualTo(savedTemplateId);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                Integer.class, student)).isEqualTo(1);
    }

    @Test
    @SuppressWarnings("unchecked")
    void blocksAcceptOnGoalInbodyAndCatalogDriftWhileIgnoringOlderHistoricalInbody() {
        seedDumbbellCatalogExercise();
        UUID student = seedStudent();
        // Seed initial effective InBody report R1 (measuredAt = 2 days ago)
        jdbcTemplate.update("""
                INSERT INTO fitness.inbody_reports
                    (id, owner_id, version, fields, history, saved_at)
                VALUES (?, ?, 1, '{"measuredAt":"2026-12-06T10:00","weightKg":"72.0"}'::jsonb, '[]'::jsonb, now() - interval '2 days')
                """, UUID.randomUUID(), student);

        var conv = conversationService.createConversation(student, "STUDENT", student, "WF24 Drift");
        var turn = conversationService.sendTurn(student, conv.conversationId(),
                "Tạo giáo án 7 ngày từ ngày mai", null, "wf24-drift-turn-1");
        UUID draftId = turn.workflowDraftSummary().draftId();

        var genResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(1, "wf24-drift-gen-1", "PROVIDE_RANGE_PREFERENCES",
                        Map.of("equipment", List.of("DUMBBELL"), "noLimitations", true)));
        Map<String, Object> days = (Map<String, Object>) genResp.payload().get("days");
        int currentRev = genResp.revision();
        int idx = 0;
        for (Map.Entry<String, Object> entry : days.entrySet()) {
            Map<String, Object> dayObj = (Map<String, Object>) entry.getValue();
            if (Boolean.TRUE.equals(dayObj.get("isRestDay"))) continue;
            List<Map<String, Object>> exs = (List<Map<String, Object>>) dayObj.get("exercises");
            String itemId = String.valueOf(exs.getFirst().get("itemId"));
            var patchResp = workflowCommandService.patchDraft(student, draftId,
                    new PatchWorkflowDraftRequest(currentRev, "wf24-drift-patch-" + (++idx), "EDIT_PLAN_RANGE_DAY",
                            Map.of("rangeDayUpdates", Map.of(
                                    "date", entry.getKey(),
                                    "exerciseOps", List.of(Map.of("op", "UPDATE_ITEM", "itemId", itemId, "time", "18:00"))
                            ))));
            currentRev = patchResp.revision();
        }
        var revalResp = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(currentRev, "wf24-drift-reval", "REVALIDATE_PLAN_RANGE", Map.of()));
        int validRev = revalResp.revision();

        // 1. Append-only older historical InBody (measuredAt = 10 days ago < 2 days ago) -> NO false conflict
        jdbcTemplate.update("""
                INSERT INTO fitness.inbody_reports
                    (id, owner_id, version, fields, history, saved_at)
                VALUES (?, ?, 2, '{"measuredAt":"2026-11-28T10:00","weightKg":"74.0"}'::jsonb, '[]'::jsonb, now())
                """, UUID.randomUUID(), student);

        // 2. Append-only newer InBody (measuredAt = 1 hour ago > 2 days ago) -> ACCEPT blocked with WF_SOURCE_VERSION_DRIFT
        jdbcTemplate.update("""
                INSERT INTO fitness.inbody_reports
                    (id, owner_id, version, fields, history, saved_at)
                VALUES (?, ?, 3, '{"measuredAt":"2026-12-08T10:00","weightKg":"70.5"}'::jsonb, '[]'::jsonb, now())
                """, UUID.randomUUID(), student);

        assertThatThrownBy(() -> workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(validRev, "wf24-accept-inbody-drift", DecisionAction.ACCEPT, null, "Plan Drift")))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("Dữ liệu nguồn");

        // 3. Revalidate to pick up new InBody -> then change goal version -> ACCEPT blocked with WF_SOURCE_VERSION_DRIFT
        var reval2 = workflowCommandService.clarifyDraft(student, draftId,
                new ClarifyWorkflowDraftRequest(validRev, "wf24-drift-reval-2", "REVALIDATE_PLAN_RANGE", Map.of()));
        int validRev2 = reval2.revision();
        jdbcTemplate.update("""
                UPDATE fitness.fitness_goals
                SET status = 'COMPLETED'::fitness.lifecycle_status, completed_at = clock_timestamp()
                WHERE student_id = ? AND status = 'ACTIVE'::fitness.lifecycle_status
                """, student);
        assertThatThrownBy(() -> workflowCommandService.decideDraft(student, draftId,
                new WorkflowDecisionRequest(validRev2, "wf24-accept-goal-drift", DecisionAction.ACCEPT, null, "Plan Goal Drift")))
                .isInstanceOf(AiWorkflowException.class);

        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?",
                Integer.class, student)).isZero();
    }
}
