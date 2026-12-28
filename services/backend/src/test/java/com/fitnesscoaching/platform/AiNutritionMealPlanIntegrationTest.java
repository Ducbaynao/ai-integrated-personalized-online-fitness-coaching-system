package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentResolvedPeriod;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentTimeContext;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CreateWorkflowDraftCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanService;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowNutritionContextBuilder;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.BuildNutritionContextRequest;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = {
        "ai.agent.enabled=true",
        "ai.service.mode=simulated",
        "ai.service.internal-service-key=wf26-it-key",
        "ai.workflow.nutrition-meal-plan-enabled=true",
        "ai.workflow.nutrition-meal-plan-save-enabled=true",
        "account.erasure.worker-enabled=false",
        "app.scheduling.enabled=false"
})
@ActiveProfiles("test")
class AiNutritionMealPlanIntegrationTest {

    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf26_meal_plan_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static final HttpServer mockFastApiServer;
    static volatile Map<?,?> lastMealContext;
    static final java.util.concurrent.atomic.AtomicInteger mealProviderCalls = new java.util.concurrent.atomic.AtomicInteger();

    static {
        postgres.start();
        try {
            mockFastApiServer = HttpServer.create(new InetSocketAddress(0), 0);
            ObjectMapper mapper = new ObjectMapper();
            mockFastApiServer.createContext("/internal/v1/workflows/nutrition-meal-plan/propose", ex -> {
                @SuppressWarnings("unchecked")
                Map<String, Object> req = mapper.readValue(ex.getRequestBody(), Map.class);
                lastMealContext = (Map<?, ?>)req.get("modelContext");
                mealProviderCalls.incrementAndGet();
                @SuppressWarnings("unchecked")
                Map<String, Object> period = (Map<String, Object>) req.get("requestedPeriod");
                LocalDate start = LocalDate.parse(String.valueOf(period.get("startDate")));
                LocalDate endExcl = LocalDate.parse(String.valueOf(period.get("endExclusive")));

                List<Map<String, Object>> days = new ArrayList<>();
                LocalDate cur = start;
                int idx = 0;
                while (cur.isBefore(endExcl)) {
                    // Intentionally emit TRAINING_DAY on day index 1 (which is an explicit REST_DAY in DB!)
                    // to verify Spring overrides LLM dayType from authoritative domain state.
                    String llmDayType = (idx == 1) ? "TRAINING_DAY" : "DEFAULT";
                    Map<String, Object> proposedItem = new LinkedHashMap<>();
                    proposedItem.put("sequenceNumber", 1);
                    // The built-in Vietnamese references remain available even with no published USDA data.
                    // Never pair the chicken description with an unrelated first candidate.
                    Object chickenKey = req.get("foodCandidates") instanceof List<?> candidates
                            ? candidates.stream().filter(Map.class::isInstance).map(candidate -> (Map<?,?>) candidate)
                                    .filter(candidate -> "Chicken breast, raw".equals(candidate.get("name")))
                                    .map(candidate -> candidate.get("catalogKey")).findFirst().orElse(null)
                            : null;
                    proposedItem.put("catalogKey", chickenKey);
                    proposedItem.put("foodNameQuery", "Chicken breast, raw");
                    proposedItem.put("quantity", 500);
                    proposedItem.put("basis", "GRAM");
                    proposedItem.put("preparationState", "RAW");
                    days.add(Map.of(
                            "date", cur.toString(),
                            "dayType", llmDayType,
                            "meals", List.of(Map.of(
                                    "mealSlot", "LUNCH",
                                    "title", "Bữa trưa",
                                    "items", List.of(proposedItem)
                            ))
                    ));
                    cur = cur.plusDays(1);
                    idx++;
                }

                Map<String, Object> resp = Map.ofEntries(
                        Map.entry("status", "PROPOSED"),
                        Map.entry("providerSource", "SIMULATED"),
                        Map.entry("model", "simulated-meal-plan-v1"),
                        Map.entry("summary", "Thực đơn thử nghiệm " + days.size() + " ngày"),
                        Map.entry("days", days),
                        Map.entry("suggestions", List.of("Uống đủ nước")),
                        Map.entry("usedData", List.of("effectiveTargets")),
                        Map.entry("missingData", List.of()),
                        Map.entry("assumptions", List.of()),
                        Map.entry("limitations", List.of("Food DB chưa có bảng thành phần dị ứng.")),
                        Map.entry("usage", Map.of(
                                "modelCalls", 0,
                                "providerAttempts", 0,
                                "retryCount", 0,
                                "tokensComplete", false
                        ))
                );
                byte[] bytes = mapper.writeValueAsBytes(resp);
                ex.getResponseHeaders().add("Content-Type", "application/json");
                ex.sendResponseHeaders(200, bytes.length);
                try (OutputStream os = ex.getResponseBody()) {
                    os.write(bytes);
                }
            });
            mockFastApiServer.start();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @AfterAll
    static void stopMockServer() {
        if (mockFastApiServer != null) {
            mockFastApiServer.stop(0);
        }
    }

    @DynamicPropertySource
    static void dbProps(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.datasource.hikari.connection-init-sql", () -> "SET search_path TO fitness, public;");
        registry.add("ai.service.base-url", () -> "http://127.0.0.1:" + mockFastApiServer.getAddress().getPort());
    }

    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private AiWorkflowCommandService workflowCommandService;
    @Autowired private WorkflowNutritionContextBuilder nutritionContextBuilder;
    @Autowired private NutritionMealPlanService mealPlanService;
    @Autowired private JdbcTemplate jdbcTemplate;

    @Test
    void askGoalThenAllergiesInTheSameChatWithoutWritingStrategicTargetsOrIntake() {
        UUID student = seedStudent();
        ensurePublishedChickenFood(student);
        var chat = conversationService.createConversation(student, "STUDENT", student, "Meal goal in chat");
        int before = mealProviderCalls.get();
        var start = conversationService.sendTurn(student, chat.conversationId(),
                "Đề xuất thực đơn 3 ngày từ hôm nay", null, "ask-goal");
        assertThat(start.clarificationQuestion()).contains("mục tiêu").doesNotContain("thiết lập");
        var id = start.workflowDraftSummary().draftId();
        var goal = conversationService.sendTurn(student, chat.conversationId(), "Giảm mỡ", null, "reply-goal");
        assertThat(goal.clarificationQuestion()).as("%s / %s",goal.assistantMessage(),goal.reasonCode()).contains("dị ứng");
        assertThat(goal.workflowDraftSummary().draftId()).isEqualTo(id);
        assertThat(mealProviderCalls.get()).isEqualTo(before);
        var answer = conversationService.sendTurn(student, chat.conversationId(), "Không", null, "reply-allergy");
        assertThat(answer.workflowDraftSummary()).as("%s / %s",answer.assistantMessage(),answer.reasonCode()).isNotNull();
        assertThat(answer.workflowDraftSummary().draftId()).isEqualTo(id);
        var checked = draftService.getDraft(student, id, null);
        assertThat(lastMealContext.get("mealGoal")).isEqualTo("Giảm mỡ");
        assertThat(lastMealContext.containsKey("nutritionHistory")).isFalse();
        assertThat(checked.payload()).containsEntry("calculationAuthority", "NONE")
                .doesNotContainKeys("effectiveTargets", "calculationRounding");
        assertThat(lastMealContext.get("nutritionTarget")).isNull();
        assertThat(checked.payload()).containsEntry("mealGoal","Giảm mỡ").containsEntry("fullyValidated",false);
        assertThat((Map<?, ?>) checked.payload().get("days")).hasSize(3);
        assertThat(String.valueOf(checked.payload().get("days"))).contains("CHAT_GOAL_ONLY");
        var rechecked = workflowCommandService.clarifyDraft(student,id,
                new ClarifyWorkflowDraftRequest(checked.revision(),"meal-recheck","REVALIDATE_NUTRITION_MEAL_PLAN",Map.of()));
        assertThat(rechecked.payload()).containsEntry("mealGoal","Giảm mỡ").containsEntry("validationStatus","UNVERIFIED");
        var saved = workflowCommandService.decideDraft(student,id,
                new WorkflowDecisionRequest(rechecked.revision(),"meal-save",DecisionAction.ACCEPT,"Giảm mỡ",null));
        assertThat(saved.status()).isEqualTo(WorkflowDraftStatus.MEAL_PLAN_SAVED);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.nutrition_goals WHERE student_id=?", Long.class, student)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.meals WHERE student_id=?", Long.class, student)).isZero();
    }

    @Test
    void emptyCatalogStillGeneratesRevalidatesAndSavesCustomReferenceOnlyOnAccept() {
        UUID studentId = seedStudent();
        seedActiveNutritionTarget(studentId, new BigDecimal("2100.00"));
        List<UUID> published = jdbcTemplate.query("SELECT id FROM fitness.nutrition_catalog_foods WHERE status='PUBLISHED'",
                (rs, n) -> (UUID) rs.getObject(1));
        // Isolated Testcontainers database only; restore fixtures for the other methods.
        jdbcTemplate.update("UPDATE fitness.nutrition_catalog_foods SET status='RETIRED' WHERE status='PUBLISHED'");
        try {
            var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "Empty catalog UAT");
            var turn = conversationService.sendTurn(studentId, conv.conversationId(),
                    "Đề xuất thực đơn giữ cân 3 ngày từ hôm nay. Ăn trưa 12:45. Tôi không có dị ứng.", null, "custom-meal-turn");
            assertThat(turn.workflowDraftSummary()).isNotNull();
            UUID draftId = turn.workflowDraftSummary().draftId();
            var draft = draftService.getDraft(studentId, draftId, null);
            assertThat(draft.payload().get("validationStatus")).isEqualTo("UNVERIFIED");
            assertThat(draft.payload().get("totalsComplete")).isEqualTo(false);
            assertThat(String.valueOf(draft.payload().get("days"))).contains("CUSTOM_REFERENCE", "suggestedTime=12:45", "timeStatus=SUGGESTED");
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.nutrition_meal_plans WHERE owner_id=?", Long.class, studentId)).isZero();
            var checked = workflowCommandService.clarifyDraft(studentId, draftId,
                    new ClarifyWorkflowDraftRequest(draft.revision(), "custom-meal-revalidate", "REVALIDATE_NUTRITION_MEAL_PLAN", Map.of()));
            assertThat(checked.payload().get("validationStatus")).isEqualTo("UNVERIFIED");
            var saved = workflowCommandService.decideDraft(studentId, draftId,
                    new WorkflowDecisionRequest(checked.revision(), "custom-meal-save", DecisionAction.ACCEPT, "Thực đơn ngoài danh mục", null));
            assertThat(saved.status()).isEqualTo(WorkflowDraftStatus.MEAL_PLAN_SAVED);
            var row = jdbcTemplate.queryForMap("SELECT totals_complete, fully_validated, validation_status, days_json::text AS days FROM fitness.nutrition_meal_plans WHERE owner_id=?", studentId);
            assertThat(row.get("totals_complete")).isEqualTo(false);
            assertThat(row.get("fully_validated")).isEqualTo(false);
            assertThat(row.get("validation_status")).isEqualTo("UNVERIFIED");
            assertThat(String.valueOf(row.get("days"))).contains("12:45", "SUGGESTED", "CUSTOM_REFERENCE", "computedNutrients\": null");
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items f JOIN fitness.meals m ON m.id=f.meal_id WHERE m.student_id=?", Long.class, studentId)).isZero();
        } finally {
            for (UUID id : published) jdbcTemplate.update("UPDATE fitness.nutrition_catalog_foods SET status='PUBLISHED' WHERE id=?", id);
        }
    }

    @Test
    void routesMealPlanCreatesNeedsInputDraftOnUnknownAllergiesBlocksAcceptAndLeavesDomainUntouched() {
        UUID studentId = seedStudent();
        seedActiveNutritionTarget(studentId, new BigDecimal("2100.00"));
        ensurePublishedChickenFood(studentId);

        // 1. sendTurn -> unknown allergies creates NEEDS_INPUT NUTRITION_MEAL_PLAN draft (0 LLM calls, V89 CHECK passes)
        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF26 Meal Plan");
        var turn = conversationService.sendTurn(
                studentId, conv.conversationId(),
                "Đề xuất thực đơn 3 ngày từ hôm nay để tăng cơ", null, "wf26-turn-1");
        assertThat(turn.workflowDraftSummary()).isNotNull();
        assertThat(turn.workflowDraftSummary().draftType()).isEqualTo("NUTRITION_MEAL_PLAN");
        assertThat(turn.workflowDraftSummary().status()).isEqualTo("NEEDS_INPUT");
        assertThat(turn.clarificationQuestion()).isEqualTo("Bạn có dị ứng thực phẩm nào không?");

        // 2. ACCEPT is gated (501 WF_DOMAIN_HANDLER_NOT_IMPLEMENTED) until WF-27 / standalone meal-plan domain contract
        UUID draftId = turn.workflowDraftSummary().draftId();
        assertThatThrownBy(() -> workflowCommandService.decideDraft(studentId, draftId,
                new WorkflowDecisionRequest(1, "wf26-accept-1", DecisionAction.ACCEPT, "Menu", null)))
                .isInstanceOf(AiWorkflowException.class);

        // 3. Direct context + meal plan readiness check with explicit noAllergiesReported=true
        Instant now = Instant.now();
        LocalDate contextToday = now.atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toLocalDate();
        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", contextToday, "MONDAY", now);
        var env = nutritionContextBuilder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, tc,
                AgentResolvedPeriod.resolved(
                        contextToday.plusDays(1), contextToday.plusDays(8), tc, "7 ngày", "EXPLICIT_DAYS"),
                true, Map.of("noAllergiesReported", true)));
        assertThat(env.scopeCapabilities().wfO02DecisionStatus()).isEqualTo("DECIDED_L2");
        assertThat(env.scopeCapabilities().targetBasedSuggestionsEnabled()).isTrue();
        assertThat(env.scopeCapabilities().dailyMealPlanEnabled()).isTrue();
        assertThat(env.scopeCapabilities().newTargetProposalEnabled()).isFalse();
        assertThat(draftService.getDraft(studentId, draftId, null).workflowType()).isEqualTo(WorkflowType.NUTRITION_MEAL_PLAN);

        // 4. Zero domain writes to food logs, planned meals, or planner templates
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class)).isZero();

        // Conversational answer continues this draft; no form, no second draft or stale revision.
        var answer = conversationService.sendTurn(studentId, conv.conversationId(),
                "Tôi không có dị ứng. Không ăn thịt heo. Ưu tiên món dễ nấu", null, "wf26-chat-allergies");
        assertThat(answer.reasonCode()).as("chat continuation: %s / %s", answer.assistantMessage(), answer.clarificationQuestion()).isEqualTo("NONE");
        assertThat(answer.workflowDraftSummary()).isNotNull();
        assertThat(answer.workflowDraftSummary().draftId()).isEqualTo(draftId);
        var generated = draftService.getDraft(studentId, draftId, null);
        assertThat((Map<?, ?>) generated.payload().get("days")).hasSize(3);
        assertThat(generated.payload().get("validatedRevision")).isEqualTo(generated.revision());
        assertThat(String.valueOf(generated.payload().get("dietaryProfile"))).contains("pork");
        int beforeChange = mealProviderCalls.get();
        var changed = conversationService.sendTurn(studentId, conv.conversationId(),
                "Đổi thực đơn, ưu tiên cá và ít dầu hơn", null, "wf26-chat-change");
        assertThat(changed.workflowDraftSummary().draftId()).isEqualTo(draftId);
        assertThat(changed.workflowDraftSummary().revision()).isGreaterThan(generated.revision());
        assertThat(mealProviderCalls.get()).isEqualTo(beforeChange + 1);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.nutrition_meal_plans WHERE owner_id = ?", Integer.class, studentId)).isZero();
    }

    @Test
    @SuppressWarnings("unchecked")
    void postgresTargetResolutionScheduleDayTypesZeroVsMissingTargetUnverifiedAllergyAndValidDraftLeaveDomainUntouched() {
        UUID studentId = seedStudent();
        ensurePublishedChickenFood(studentId);

        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        Instant now = Instant.now();
        LocalDate today = now.atZone(zone).toLocalDate();
        LocalDate d1 = today.plusDays(1); // Scheduled workout -> TRAINING_DAY on v1
        LocalDate d2 = today.plusDays(2); // Explicit REST_DAY choice on v1 (mock LLM claims TRAINING_DAY!)
        LocalDate d3 = today.plusDays(3); // No workout -> DEFAULT on v2 (HALF_OPEN transition at d3)

        seedMultiVersionTargetsWithWorkoutAndRestChoice(studentId, today, d1, d2, d3, zone);

        long targetsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.daily_nutrition_targets", Long.class);
        long proposalsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.nutrition_proposals", Long.class);
        long foodLogsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items", Long.class);
        long plannedMealsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.planned_meals", Long.class);
        long templatesBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Long.class);

        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", today, "WEDNESDAY", now);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(d1, d3.plusDays(1), tc, "3 ngày", "EXPLICIT_DAYS");

        // A. Valid flow (noAllergiesReported=true) -> VALIDATED_READY, accurate per-day target/dayType, persisted DRAFT_READY
        var validEnv = nutritionContextBuilder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, tc, period, true, Map.of("noAllergiesReported", true)));
        var validOutcome = mealPlanService.proposeAndCompute(
                validEnv, new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));

        assertThat(validOutcome.status()).isEqualTo("VALIDATED_READY");
        assertThat(validOutcome.validationStatus()).isEqualTo("VALIDATED");
        assertThat(validOutcome.totalsComplete()).isTrue();
        assertThat(validOutcome.fullyValidated()).isTrue();
        assertThat(validOutcome.daysByIsoDate()).containsOnlyKeys(d1.toString(), d2.toString(), d3.toString());

        // 500g Chicken breast, raw (120 kcal, 22.5g P, 0g C, 2.6g F per 100g) -> 600.00 kcal, 112.50g P, 0.00g C, 13.00g F
        Map<String, Object> day1 = (Map<String, Object>) validOutcome.daysByIsoDate().get(d1.toString());
        assertThat(day1.get("dayType")).isEqualTo("TRAINING_DAY");
        assertThat(day1.get("dayTypeSource")).isEqualTo("WORKOUT_SCHEDULE_SIGNAL");
        Map<String, Object> comp1 = (Map<String, Object>) day1.get("targetComparison");
        assertThat(comp1.get("targetVersionNumber")).isEqualTo(1);
        assertThat((BigDecimal) comp1.get("energyKcalDelta")).isEqualByComparingTo("-2000.00"); // 600 - 2600 TRAINING_DAY
        assertThat((BigDecimal) comp1.get("proteinGDelta")).isEqualByComparingTo("-67.50");     // 112.50 - 180
        assertThat(comp1.get("carbohydrateGDelta")).isNull();                                   // Carb target MISSING
        assertThat((BigDecimal) comp1.get("fatGDelta")).isEqualByComparingTo("13.00");          // 13.00 - 0.00 explicit zero target!
        assertThat(comp1.get("targetMet")).isNull();

        Map<String, Object> day2 = (Map<String, Object>) validOutcome.daysByIsoDate().get(d2.toString());
        assertThat(day2.get("llmDeclaredDayType")).isEqualTo("TRAINING_DAY");
        assertThat(day2.get("dayType")).isEqualTo("REST_DAY");
        assertThat(day2.get("dayTypeVerificationStatus")).isEqualTo("OVERRIDDEN_BY_DOMAIN_CONTEXT");
        Map<String, Object> comp2 = (Map<String, Object>) day2.get("targetComparison");
        assertThat((BigDecimal) comp2.get("energyKcalDelta")).isEqualByComparingTo("-1300.00"); // 600 - 1900 REST_DAY

        Map<String, Object> day3 = (Map<String, Object>) validOutcome.daysByIsoDate().get(d3.toString());
        assertThat(day3.get("dayType")).isEqualTo("DEFAULT");
        Map<String, Object> comp3 = (Map<String, Object>) day3.get("targetComparison");
        assertThat(comp3.get("targetVersionNumber")).isEqualTo(2);
        assertThat((BigDecimal) comp3.get("energyKcalDelta")).isEqualByComparingTo("-1400.00"); // 600 - 2000 v2 DEFAULT

        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF26 Valid & Unverified");
        var createdValidDraft = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(),
                WorkflowType.NUTRITION_MEAL_PLAN,
                WorkflowDraftStatus.DRAFT_READY,
                "wf26-valid-draft-1",
                null,
                null,
                tc,
                period,
                validEnv.sourceVersions(),
                Map.of("days", validOutcome.daysByIsoDate(), "validationStatus", validOutcome.validationStatus(),
                        "fullyValidated", validOutcome.fullyValidated(), "totalsComplete", validOutcome.totalsComplete()),
                validOutcome.summary(),
                List.of(),
                Map.of(),
                List.of(),
                Map.of(),
                null
        ));
        assertThat(createdValidDraft.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);

        // B. Declared allergy ("Shellfish") with same Food DB ("Chicken breast, raw") -> totalsComplete=true, status=UNVERIFIED (not fully validated!)
        var allergyEnv = nutritionContextBuilder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, tc, period, true, Map.of("allergies", List.of("Shellfish"))));
        var unverifiedOutcome = mealPlanService.proposeAndCompute(
                allergyEnv, new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));

        assertThat(unverifiedOutcome.totalsComplete()).isTrue();
        assertThat(unverifiedOutcome.status()).isEqualTo("UNVERIFIED");
        assertThat(unverifiedOutcome.validationStatus()).isEqualTo("UNVERIFIED");
        assertThat(unverifiedOutcome.fullyValidated()).isFalse();

        var unverifiedDraft = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(),
                WorkflowType.NUTRITION_MEAL_PLAN,
                WorkflowDraftStatus.NEEDS_INPUT,
                "wf26-unverified-draft-1",
                null,
                null,
                tc,
                period,
                allergyEnv.sourceVersions(),
                Map.of("days", unverifiedOutcome.daysByIsoDate(), "validationStatus", "UNVERIFIED",
                        "fullyValidated", false, "totalsComplete", true),
                unverifiedOutcome.summary(),
                List.of(),
                Map.of("clarificationType", "INSUFFICIENT_VERIFICATION_EVIDENCE", "genericUserConfirmationAllowed", false),
                List.of(),
                Map.of(),
                null
        ));

        // Blanket PATCH trying to spoof fullyValidated / validationStatus is rejected fail-closed (422 WF_VALIDATION_FAILED)
        assertThatThrownBy(() -> workflowCommandService.patchDraft(studentId, unverifiedDraft.draftId(),
                new PatchWorkflowDraftRequest(1, "wf26-spoof-patch-1", "CONFIRM_ALL",
                        Map.of("fullyValidated", true, "validationStatus", "VALIDATED"))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_VALIDATION_FAILED"));

        // C. Verify zero domain writes across all nutrition & planner tables
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.daily_nutrition_targets", Long.class)).isEqualTo(targetsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.nutrition_proposals", Long.class)).isEqualTo(proposalsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items", Long.class)).isEqualTo(foodLogsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.planned_meals", Long.class)).isEqualTo(plannedMealsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Long.class)).isEqualTo(templatesBefore);
    }

    @Test
    @SuppressWarnings("unchecked")
    void wf27EditMealItemInvalidatesAndRevalidatesWithZeroLlmCallsAndEnforcesConflictsAndAuthority() {
        UUID studentId = seedStudent();
        UUID otherStudentId = seedStudent();
        seedActiveNutritionTarget(studentId, new BigDecimal("2100.00"));
        ensurePublishedChickenFood(studentId);

        LocalDate today = LocalDate.of(2026, 12, 30);
        LocalDate d1 = today;
        LocalDate d2 = today.plusDays(2); // cross-month/year: 2027-01-01

        long targetsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.daily_nutrition_targets", Long.class);
        long proposalsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.nutrition_proposals", Long.class);
        long foodLogsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items", Long.class);
        long plannedMealsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.planned_meals", Long.class);
        long templatesBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Long.class);

        AgentTimeContext tc = new AgentTimeContext(
                Instant.parse("2026-12-30T03:00:00Z"),
                "Asia/Ho_Chi_Minh",
                today,
                "MONDAY",
                Instant.parse("2026-12-30T03:00:00Z")
        );
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                d1, d2.plusDays(1), tc, "3 ngày qua năm", "EXPLICIT_RANGE"
        );

        var env = nutritionContextBuilder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, tc, period, true, Map.of("noAllergiesReported", true)));
        var outcome = mealPlanService.proposeAndCompute(
                env, new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
        assertThat(outcome.status()).isEqualTo("VALIDATED_READY");

        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF27 Editor Test");
        var draft = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(),
                WorkflowType.NUTRITION_MEAL_PLAN,
                WorkflowDraftStatus.DRAFT_READY,
                "wf27-draft-1",
                null,
                null,
                tc,
                period,
                env.sourceVersions(),
                Map.of(
                        "days", outcome.daysByIsoDate(),
                        "dietaryProfile", Map.of("noAllergiesReported", true, "allergies", List.of(), "foodRestrictions", List.of()),
                        "validationStatus", "VALIDATED",
                        "fullyValidated", true,
                        "totalsComplete", true
                ),
                outcome.summary(),
                List.of(),
                Map.of(),
                List.of(),
                Map.of(),
                null
        ));

        Map<String, Object> day1 = (Map<String, Object>) outcome.daysByIsoDate().get(d1.toString());
        List<Map<String, Object>> meals1 = (List<Map<String, Object>>) day1.get("meals");
        List<Map<String, Object>> items1 = (List<Map<String, Object>>) meals1.getFirst().get("items");
        String itemId1 = String.valueOf(items1.getFirst().get("itemId"));

        // 1. PATCH day 1 quantity 500 -> 250 invalidates prior calculation/validation and preserves day 2/3
        var patched = workflowCommandService.patchDraft(studentId, draft.draftId(), new PatchWorkflowDraftRequest(
                1,
                "wf27-patch-1",
                "EDIT_NUTRITION_MEAL_DAY",
                Map.of("mealDayUpdates", Map.of(
                        "date", d1.toString(),
                        "notes", "Giảm khẩu phần bữa trưa",
                        "itemOps", List.of(Map.of("op", "UPDATE", "itemId", itemId1, "quantity", 250))
                ))
        ));
        assertThat(patched.revision()).isEqualTo(2);
        assertThat(patched.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        assertThat(patched.payload().get("totalsComplete")).isEqualTo(false);
        assertThat(patched.payload().get("fullyValidated")).isEqualTo(false);
        assertThat(patched.payload().get("validationStatus")).isEqualTo("NOT_VALIDATED");
        assertThat(patched.payload().get("mealPlanValidationPending")).isEqualTo(true);

        Map<String, Object> patchedDays = (Map<String, Object>) patched.payload().get("days");
        Map<String, Object> untouchedDay3 = (Map<String, Object>) patchedDays.get(d2.toString());
        assertThat(untouchedDay3.get("totalsComplete")).isEqualTo(true);

        // 2. Stale expectedRevision=1 returns 409 WF_REVISION_CONFLICT
        assertThatThrownBy(() -> workflowCommandService.patchDraft(studentId, draft.draftId(), new PatchWorkflowDraftRequest(
                1, "wf27-stale-patch", "EDIT_NUTRITION_MEAL_DAY",
                Map.of("summary", "Stale edit")
        ))).isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_REVISION_CONFLICT"));

        // 3. Client cannot spoof effectiveTargets or totalsComplete
        assertThatThrownBy(() -> workflowCommandService.patchDraft(studentId, draft.draftId(), new PatchWorkflowDraftRequest(
                2, "wf27-spoof-patch", "EDIT_NUTRITION_MEAL_DAY",
                Map.of("effectiveTargets", List.of(), "totalsComplete", true)
        ))).isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_VALIDATION_FAILED"));

        // 4. Revalidate via clarifyDraft (0 LLM calls) recalculates day 1 = 300.00 kcal while preserving day 3 = 600.00 kcal
        var revalidated = workflowCommandService.clarifyDraft(studentId, draft.draftId(), new ClarifyWorkflowDraftRequest(
                2, "wf27-reval-1", "REVALIDATE_NUTRITION_MEAL_PLAN", Map.of()
        ));
        assertThat(revalidated.revision()).isEqualTo(3);
        assertThat(revalidated.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(revalidated.usage().modelCalls()).isEqualTo(0);
        assertThat(revalidated.payload().get("totalsComplete")).isEqualTo(true);
        assertThat(revalidated.payload().get("fullyValidated")).isEqualTo(true);
        assertThat(revalidated.payload().get("mealPlanValidationPending")).isEqualTo(false);
        assertThat(revalidated.payload().get("validatedRevision")).isEqualTo(3);

        Map<String, Object> revalDays = (Map<String, Object>) revalidated.payload().get("days");
        Map<String, Object> revalDay1 = (Map<String, Object>) revalDays.get(d1.toString());
        Map<String, Object> revalTotals1 = (Map<String, Object>) revalDay1.get("totals");
        assertThat(new BigDecimal(String.valueOf(revalTotals1.get("energyKcal")))).isEqualByComparingTo("300.00");
        Map<String, Object> revalDay3 = (Map<String, Object>) revalDays.get(d2.toString());
        Map<String, Object> revalTotals3 = (Map<String, Object>) revalDay3.get("totals");
        assertThat(new BigDecimal(String.valueOf(revalTotals3.get("energyKcal")))).isEqualByComparingTo("600.00");

        // 5. The disabled save handler rejects before domain writes; this context enables save for the custom-reference test.
        assertThatThrownBy(() -> new com.fitnesscoaching.platform.modules.ai.application.service.NutritionMealPlanAcceptHandler(
                null, null, true, false).accept(null)).isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_FEATURE_DISABLED"));

        // 6. Clarify PROVIDE_DIETARY_PREFERENCES adding allergen "Chicken" -> CONFLICT_DETECTED, 0 LLM calls
        var clarifiedAllergy = workflowCommandService.clarifyDraft(studentId, draft.draftId(), new ClarifyWorkflowDraftRequest(
                3, "wf27-allergy-1", "PROVIDE_DIETARY_PREFERENCES",
                Map.of("allergies", List.of("Chicken"), "noAllergiesReported", false)
        ));
        assertThat(clarifiedAllergy.revision()).isEqualTo(4);
        assertThat(clarifiedAllergy.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        assertThat(clarifiedAllergy.usage().modelCalls()).isEqualTo(0);
        assertThat(clarifiedAllergy.payload().get("validationStatus")).isEqualTo("CONFLICT_DETECTED");
        assertThat(clarifiedAllergy.payload().get("fullyValidated")).isEqualTo(false);

        // 7. Cross-account access is denied (403)
        assertThatThrownBy(() -> workflowCommandService.patchDraft(otherStudentId, draft.draftId(), new PatchWorkflowDraftRequest(
                4, "wf27-other-user", "EDIT_NUTRITION_MEAL_DAY", Map.of("summary", "Unauthorized")
        ))).isInstanceOf(Exception.class);

        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.daily_nutrition_targets", Long.class)).isEqualTo(targetsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.nutrition_proposals", Long.class)).isEqualTo(proposalsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items", Long.class)).isEqualTo(foodLogsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.planned_meals", Long.class)).isEqualTo(plannedMealsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Long.class)).isEqualTo(templatesBefore);
    }

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF26 Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf26-" + id + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", id);
        jdbcTemplate.update("""
                INSERT INTO fitness.student_profiles
                  (user_id, training_experience_level, training_experience_months, available_days_per_week, preferred_session_minutes, onboarding_completed_at, created_at, updated_at)
                VALUES (?, 'INTERMEDIATE', 12.0, 4, 60, clock_timestamp(), clock_timestamp(), clock_timestamp())
                """, id);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                """, id, id);
        return id;
    }

    private void seedActiveNutritionTarget(UUID studentId, BigDecimal kcalTarget) {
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
                VALUES (?, ?, 'Target', 'DRAFT'::fitness.lifecycle_status, 'Asia/Ho_Chi_Minh', true, ?)
                """, goalId, studentId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goal_versions
                  (id, nutrition_goal_id, version_number, nutrition_goal_type_id, effective_from, calendar_timezone, created_by)
                VALUES (?, ?, 1, ?, CURRENT_DATE - 5, 'Asia/Ho_Chi_Minh', ?)
                """, versionId, goalId, goalTypeId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount)
                VALUES (?, ?, ?, 'DEFAULT', ?)
                """, versionId, kcalNutrientId, kcalUnitId, kcalTarget);
        jdbcTemplate.update("""
                UPDATE fitness.nutrition_goal_versions SET locked_at = clock_timestamp(), locked_by = ?, lock_reason = 'APPROVED' WHERE id = ?
                """, studentId, versionId);
        jdbcTemplate.update("UPDATE fitness.nutrition_goals SET status = 'ACTIVE'::fitness.lifecycle_status WHERE id = ?", goalId);
    }

    private void seedMultiVersionTargetsWithWorkoutAndRestChoice(
            UUID studentId,
            LocalDate today,
            LocalDate d1,
            LocalDate d2,
            LocalDate d3,
            ZoneId zone
    ) {
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goal_types(code, name)
                VALUES ('GENERAL_HEALTH', 'General Health') ON CONFLICT(code) DO NOTHING
                """);
        Integer goalTypeId = jdbcTemplate.queryForObject(
                "SELECT id FROM fitness.nutrition_goal_types WHERE code = 'GENERAL_HEALTH'", Integer.class);
        Integer kcalId = jdbcTemplate.queryForObject("SELECT id FROM fitness.nutrients WHERE code = 'B07_ENERGY_KCAL'", Integer.class);
        Integer kcalUnit = jdbcTemplate.queryForObject("SELECT default_unit_id FROM fitness.nutrients WHERE id = ?", Integer.class, kcalId);
        Integer protId = jdbcTemplate.queryForObject("SELECT id FROM fitness.nutrients WHERE code = 'B07_PROTEIN_G'", Integer.class);
        Integer protUnit = jdbcTemplate.queryForObject("SELECT default_unit_id FROM fitness.nutrients WHERE id = ?", Integer.class, protId);
        Integer fatId = jdbcTemplate.queryForObject("SELECT id FROM fitness.nutrients WHERE code = 'B07_FAT_G'", Integer.class);
        Integer fatUnit = jdbcTemplate.queryForObject("SELECT default_unit_id FROM fitness.nutrients WHERE id = ?", Integer.class, fatId);

        UUID goalId = UUID.randomUUID();
        UUID v1Id = UUID.randomUUID();
        UUID v2Id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goals (id, student_id, title, status, calendar_timezone, strategy_managed, created_by)
                VALUES (?, ?, 'Multi-version Target', 'DRAFT'::fitness.lifecycle_status, 'Asia/Ho_Chi_Minh', true, ?)
                """, goalId, studentId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goal_versions
                  (id, nutrition_goal_id, version_number, nutrition_goal_type_id, effective_from, effective_until, date_semantics, calendar_timezone, created_by)
                VALUES (?, ?, 1, ?, ?, ?, 'HALF_OPEN', 'Asia/Ho_Chi_Minh', ?)
                """, v1Id, goalId, goalTypeId, today.minusDays(2), d3, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goal_versions
                  (id, nutrition_goal_id, version_number, nutrition_goal_type_id, effective_from, effective_until, date_semantics, calendar_timezone, created_by)
                VALUES (?, ?, 2, ?, ?, NULL, 'HALF_OPEN', 'Asia/Ho_Chi_Minh', ?)
                """, v2Id, goalId, goalTypeId, d3, studentId);

        // v1 targets: TRAINING_DAY=2600 kcal/180g P, REST_DAY=1900 kcal/160g P, DEFAULT=2200 kcal/160g P, FAT=0g, CARB missing
        jdbcTemplate.update("INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount) VALUES (?, ?, ?, 'DEFAULT', 2200.00)", v1Id, kcalId, kcalUnit);
        jdbcTemplate.update("INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount) VALUES (?, ?, ?, 'TRAINING_DAY', 2600.00)", v1Id, kcalId, kcalUnit);
        jdbcTemplate.update("INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount) VALUES (?, ?, ?, 'REST_DAY', 1900.00)", v1Id, kcalId, kcalUnit);
        jdbcTemplate.update("INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount) VALUES (?, ?, ?, 'DEFAULT', 160.00)", v1Id, protId, protUnit);
        jdbcTemplate.update("INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount) VALUES (?, ?, ?, 'TRAINING_DAY', 180.00)", v1Id, protId, protUnit);
        jdbcTemplate.update("INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount) VALUES (?, ?, ?, 'DEFAULT', 0.00)", v1Id, fatId, fatUnit);

        // v2 targets: DEFAULT=2000 kcal, 150g P
        jdbcTemplate.update("INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount) VALUES (?, ?, ?, 'DEFAULT', 2000.00)", v2Id, kcalId, kcalUnit);
        jdbcTemplate.update("INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount) VALUES (?, ?, ?, 'DEFAULT', 150.00)", v2Id, protId, protUnit);

        jdbcTemplate.update("UPDATE fitness.nutrition_goal_versions SET locked_at = clock_timestamp(), locked_by = ?, lock_reason = 'APPROVED' WHERE id IN (?, ?)", studentId, v1Id, v2Id);
        jdbcTemplate.update("UPDATE fitness.nutrition_goals SET status = 'ACTIVE'::fitness.lifecycle_status WHERE id = ?", goalId);

        // Scheduled workout on d1 -> TRAINING_DAY
        Instant d1Start = d1.atTime(10, 0).atZone(zone).toInstant();
        jdbcTemplate.update("""
                INSERT INTO fitness.planned_workouts (id, student_id, planned_start_at, planned_end_at, original_planned_start_at, created_by)
                VALUES (?, ?, ?, ?, ?, ?)
                """, UUID.randomUUID(), studentId, Timestamp.from(d1Start), Timestamp.from(d1Start.plusSeconds(3600)), Timestamp.from(d1Start), studentId);

        // Explicit REST_DAY choice on d2 -> REST_DAY
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_day_type_choices (student_id, target_date, calendar_timezone, day_type, chosen_by)
                VALUES (?, ?, 'Asia/Ho_Chi_Minh', 'REST_DAY', ?)
                """, studentId, d2, studentId);
    }

    private void ensurePublishedChickenFood(UUID adminOrUser) {
        Integer existing = jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.nutrition_catalog_foods WHERE fdc_id = 991001", Integer.class);
        if (existing != null && existing > 0) {
            return;
        }
        UUID foodId = UUID.randomUUID();
        UUID revId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_catalog_foods (id, fdc_id, data_type, source_release, source_date, status, created_by)
                VALUES (?, 991001, 'Foundation', '2026-04', CURRENT_DATE, 'PUBLISHED', ?)
                """, foodId, adminOrUser);
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_catalog_revisions
                  (id, food_id, revision_number, name, energy_kcal_per_100g, protein_g_per_100g, carbohydrate_g_per_100g, fat_g_per_100g, source_record_version, source_url, reviewed_by)
                VALUES (?, ?, 1, 'Chicken breast, raw', 120.0, 22.5, 0.0, 2.6, 'v1', 'https://fdc.nal.usda.gov/food-details/991001/nutrients', ?)
                """, revId, foodId, adminOrUser);
        jdbcTemplate.update("UPDATE fitness.nutrition_catalog_foods SET current_revision_id = ? WHERE id = ?", revId, foodId);
    }
}
