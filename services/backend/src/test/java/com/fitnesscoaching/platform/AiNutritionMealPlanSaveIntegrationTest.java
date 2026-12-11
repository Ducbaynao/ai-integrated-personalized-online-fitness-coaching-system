package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.adapter.in.web.AiWorkflowDraftController;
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
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.nutrition.NutritionAccountErasure;
import com.fitnesscoaching.platform.modules.nutrition.NutritionMealPlanReferenceController;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = {
        "ai.agent.enabled=true",
        "ai.service.mode=simulated",
        "ai.workflow.nutrition-meal-plan-enabled=true",
        "ai.workflow.nutrition-meal-plan-save-enabled=true",
        "account.erasure.worker-enabled=false",
        "app.scheduling.enabled=false"
})
@ActiveProfiles("test")
class AiNutritionMealPlanSaveIntegrationTest {

    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf27b_meal_plan_save_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static {
        postgres.start();
    }

    @DynamicPropertySource
    static void dbProperties(DynamicPropertyRegistry registry) {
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

    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private AiWorkflowCommandService commandService;
    @Autowired private AiWorkflowDraftController draftController;
    @Autowired private NutritionMealPlanReferenceController mealPlanController;
    @Autowired private NutritionMealPlanReferencePort referencePort;
    @Autowired private NutritionAccountErasure nutritionAccountErasure;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private TransactionTemplate txTemplate;

    @Test
    void savesValidatedAndUnverifiedOverlappingReferencesEnforcesGuardsReplayAndErasure() throws Exception {
        UUID studentId = seedStudent();
        UUID otherStudentId = seedStudent();
        UUID trainerId = seedTrainer(studentId);
        UUID foodId = ensurePublishedChickenFood(studentId);
        seedActiveNutritionTarget(studentId, new java.math.BigDecimal("2100.00"));
        UUID existingTemplateId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.monthly_planner_templates (id, owner_id, name, version, days)
                VALUES (?, ?, 'Existing workout reference', 1, '{"1":{"notes":"Keep workout"}}'::jsonb)
                """, existingTemplateId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.monthly_planner_selections
                    (id, student_id, template_id, template_version, template_kind, applied_start_date,
                     applied_end_exclusive, applied_timezone, snapshot_days, status, selection_version, actor_id, command_key)
                VALUES (?, ?, ?, 1, 'LEGACY_30_DAY', '2026-12-01', '2026-12-31', 'Asia/Ho_Chi_Minh',
                        '{"1":{"notes":"Keep workout"}}'::jsonb, 'ACTIVE', 1, ?, 'existing-active-workout')
                """, UUID.randomUUID(), studentId, existingTemplateId, studentId);
        var targetsBefore = jdbcTemplate.queryForList("SELECT * FROM fitness.daily_nutrition_targets");
        var activePlansBefore = jdbcTemplate.queryForList("SELECT * FROM fitness.monthly_planner_selections");
        Instant now = Instant.now();

        // Capabilities expose nutritionMealPlanSaveEnabled=true when both flags are enabled
        var caps = draftController.getCapabilities(jwtFor(studentId)).getBody();
        assertThat(caps).isNotNull();
        assertThat(caps.nutritionMealPlanEnabled()).isTrue();
        assertThat(caps.nutritionMealPlanSaveEnabled()).isTrue();

        // 1. Create UNVERIFIED draft & save reference -> allowed, preserves UNVERIFIED + warnings + fullyValidated=false
        WorkflowDraftView unverifiedDraft = createMealPlanDraft(
                studentId, "STUDENT", studentId, "SELF_DIRECTED", null,
                "wf27b-draft-unverified", "2026-12-29", "2027-01-02",
                foodId, "UNVERIFIED", false, true, 1, now);
        assertThat(mealPlanController.listOwnedMealPlanReferences(jwtFor(studentId))).isEmpty();

        // 1a. Edit via PATCH -> invalidates validation (mealPlanValidationPending=true) -> ACCEPT blocked (409 WF_VALIDATION_STALE)
        var patched = commandService.patchDraft(studentId, unverifiedDraft.draftId(),
                new PatchWorkflowDraftRequest(1, "wf27b-patch-1", "EDIT_NUTRITION_MEAL_DAY",
                        Map.of("summary", "Thực đơn giữ cơ 4 ngày (chỉnh sửa)")));
        assertThat(patched.revision()).isEqualTo(2);
        assertThat(patched.payload().get("mealPlanValidationPending")).isEqualTo(true);

        assertThatThrownBy(() -> commandService.decideDraft(studentId, unverifiedDraft.draftId(),
                new WorkflowDecisionRequest(2, "wf27b-accept-stale", DecisionAction.ACCEPT, "Menu A")))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_INVALID_STATE_TRANSITION"));

        // 1b. Revalidate (0 LLM calls) -> revision 3, still UNVERIFIED -> ACCEPT succeeds
        var revalidated = commandService.clarifyDraft(studentId, unverifiedDraft.draftId(),
                new ClarifyWorkflowDraftRequest(2, "wf27b-reval-1", "REVALIDATE_NUTRITION_MEAL_PLAN", Map.of()));
        assertThat(revalidated.revision()).isEqualTo(3);

        // Cross-user ACCEPT blocked
        assertThatThrownBy(() -> commandService.decideDraft(otherStudentId, unverifiedDraft.draftId(),
                new WorkflowDecisionRequest(3, "wf27b-cross-accept", DecisionAction.ACCEPT, "Steal")))
                .isInstanceOf(AiWorkflowException.class);

        // Concurrent ACCEPT race: only 1 reference saved, same commandKey replay returns identical receipt
        var executor = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        Future<?> f1 = executor.submit(() -> {
            ready.countDown();
            go.await(5, TimeUnit.SECONDS);
            return commandService.decideDraft(studentId, unverifiedDraft.draftId(),
                    new WorkflowDecisionRequest(3, "wf27b-accept-unverified", DecisionAction.ACCEPT, null, "Thực đơn A (chưa đủ bằng chứng)"));
        });
        Future<?> f2 = executor.submit(() -> {
            ready.countDown();
            go.await(5, TimeUnit.SECONDS);
            return commandService.decideDraft(studentId, unverifiedDraft.draftId(),
                    new WorkflowDecisionRequest(3, "wf27b-accept-unverified", DecisionAction.ACCEPT, null, "Thực đơn A (chưa đủ bằng chứng)"));
        });
        ready.await(5, TimeUnit.SECONDS);
        go.countDown();
        var r1 = (com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowCommandResponse) f1.get(15, TimeUnit.SECONDS);
        var r2 = (com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowCommandResponse) f2.get(15, TimeUnit.SECONDS);
        executor.shutdownNow();

        assertThat(r1.status()).isEqualTo(WorkflowDraftStatus.MEAL_PLAN_SAVED);
        assertThat(r2.status()).isEqualTo(WorkflowDraftStatus.MEAL_PLAN_SAVED);
        assertThat(r1.domainResult().get("mealPlanId")).isEqualTo(r2.domainResult().get("mealPlanId"));

        // Replay after save returns cached receipt without creating duplicate row
        var replay = commandService.decideDraft(studentId, unverifiedDraft.draftId(),
                new WorkflowDecisionRequest(3, "wf27b-accept-unverified", DecisionAction.ACCEPT, null, "Thực đơn A (chưa đủ bằng chứng)"));
        assertThat(replay.operationStatus()).isEqualTo("COMPLETED");
        assertThat(replay.domainResult().get("mealPlanId")).isEqualTo(r1.domainResult().get("mealPlanId"));
        assertThat(countRows("fitness.nutrition_meal_plans", "owner_id", studentId)).isEqualTo(1L);

        UUID savedPlan1Id = UUID.fromString(String.valueOf(r1.domainResult().get("mealPlanId")));
        var detail1 = mealPlanController.getOwnedMealPlanReference(jwtFor(studentId), savedPlan1Id);
        assertThat(detail1.validationStatus()).isEqualTo("UNVERIFIED");
        assertThat(detail1.fullyValidated()).isFalse();
        assertThat(detail1.totalsComplete()).isTrue();
        assertThat(detail1.unverifiedChecks()).isNotEmpty();
        assertThat(detail1.findings()).isNotEmpty();
        assertThat(detail1.sourceDraftId()).isEqualTo(unverifiedDraft.draftId());
        assertThat(detail1.sourceDraftRevision()).isEqualTo(3);

        // Cross-user read is blocked (404)
        assertThatThrownBy(() -> mealPlanController.getOwnedMealPlanReference(jwtFor(otherStudentId), savedPlan1Id))
                .isInstanceOf(ResponseStatusException.class);

        // 2. Save a second overlapping reference (VALIDATED) for the same student -> both exist independently
        WorkflowDraftView validatedDraft = createMealPlanDraft(
                studentId, "STUDENT", studentId, "SELF_DIRECTED", null,
                "wf27b-draft-validated", "2026-12-30", "2027-01-03",
                foodId, "VALIDATED", true, true, 1, now);
        var saved2Resp = commandService.decideDraft(studentId, validatedDraft.draftId(),
                new WorkflowDecisionRequest(1, "wf27b-accept-validated", DecisionAction.ACCEPT, null, "Thực đơn B (đối chiếu đủ)"));
        assertThat(saved2Resp.status()).isEqualTo(WorkflowDraftStatus.MEAL_PLAN_SAVED);

        var list = mealPlanController.listOwnedMealPlanReferences(jwtFor(studentId));
        assertThat(list).hasSize(2);
        assertThat(list).extracting(NutritionMealPlanReferencePort.MealPlanReferenceSummary::title)
                .containsExactlyInAnyOrder("Thực đơn B (đối chiếu đủ)", "Thực đơn A (chưa đủ bằng chứng)");

        // 3. PT in HUMAN_COACH cannot confirm save on behalf of Student (403)
        assertThatThrownBy(() -> commandService.decideDraft(trainerId, validatedDraft.draftId(),
                new WorkflowDecisionRequest(1, "wf27b-trainer-accept", DecisionAction.ACCEPT, "PT Save")))
                .isInstanceOf(AiWorkflowException.class);

        // 4. CONFLICT_DETECTED cannot bypass via UNVERIFIED save policy
        WorkflowDraftView conflictDraft = createMealPlanDraft(
                studentId, "STUDENT", studentId, "SELF_DIRECTED", null,
                "wf27b-draft-conflict", "2027-01-08", "2027-01-10",
                foodId, "CONFLICT_DETECTED", false, true, 1, now);
        assertThatThrownBy(() -> commandService.decideDraft(studentId, conflictDraft.draftId(),
                new WorkflowDecisionRequest(1, "wf27b-conflict-accept", DecisionAction.ACCEPT, "Conflict Save")))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_VALIDATION_CONFLICT_BLOCKED"));

        // 5. Zero writes to Food Log, Nutrition Proposal, Planner Templates, or Workout Schedules; Nutrition Target count unchanged (1 seeded)
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items", Long.class)).isZero();
        assertThat(countRows("fitness.nutrition_goals", "student_id", studentId)).isEqualTo(1L);
        assertThat(countRows("fitness.nutrition_proposals", "student_id", studentId)).isZero();
        assertThat(countRows("fitness.monthly_planner_templates", "owner_id", studentId)).isEqualTo(1L);
        assertThat(countRows("fitness.workout_schedule_batches", "student_id", studentId)).isZero();
        assertThat(jdbcTemplate.queryForList("SELECT * FROM fitness.daily_nutrition_targets")).isEqualTo(targetsBefore);
        assertThat(jdbcTemplate.queryForList("SELECT * FROM fitness.monthly_planner_selections")).isEqualTo(activePlansBefore);

        // 6. Account erasure deletes saved meal plan references
        txTemplate.executeWithoutResult(st -> nutritionAccountErasure.minimizeAuthoredMealText(studentId));
        assertThat(referencePort.listOwnedReferences(studentId)).isEmpty();
    }

    private WorkflowDraftView createMealPlanDraft(
            UUID actorId,
            String actorRole,
            UUID subjectId,
            String coachingMode,
            UUID coachingPeriodId,
            String opKey,
            String startDate,
            String endExclusive,
            UUID foodId,
            String validationStatus,
            boolean fullyValidated,
            boolean totalsComplete,
            int validatedRevision,
            Instant now
    ) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("itemId", "meal-item-1");
        item.put("foodName", "Chicken breast, raw");
        item.put("catalogFoodId", foodId.toString());
        item.put("quantity", 150);
        item.put("basis", "GRAM");
        item.put("preparationState", "RAW");
        item.put("matchStatus", "MATCHED");
        item.put("calculationStatus", "COMPUTED");
        item.put("energyKcal", 180.00);

        Map<String, Object> daysMap = new LinkedHashMap<>();
        LocalDate cur = LocalDate.parse(startDate);
        LocalDate endExcl = LocalDate.parse(endExclusive);
        while (cur.isBefore(endExcl)) {
            Map<String, Object> day = new LinkedHashMap<>();
            day.put("date", cur.toString());
            day.put("dayType", "DEFAULT");
            day.put("meals", List.of(Map.of("mealSlot", "LUNCH", "title", "Bữa trưa", "items", List.of(item))));
            daysMap.put(cur.toString(), day);
            cur = cur.plusDays(1);
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("summary", "Thực đơn tham khảo");
        payload.put("validationStatus", validationStatus);
        payload.put("fullyValidated", fullyValidated);
        payload.put("totalsComplete", totalsComplete);
        payload.put("mealPlanValidationPending", false);
        payload.put("validatedRevision", validatedRevision);
        boolean isUnverified = "UNVERIFIED".equals(validationStatus);
        payload.put("dietaryProfile", isUnverified
                ? Map.of(
                        "allergyStatus", "DECLARED",
                        "noAllergiesReported", false,
                        "allergies", List.of("Shellfish"),
                        "dietaryPreferences", List.of(),
                        "foodRestrictions", List.of()
                )
                : Map.of(
                        "allergyStatus", "NONE_REPORTED",
                        "noAllergiesReported", true,
                        "allergies", List.of(),
                        "dietaryPreferences", List.of(),
                        "foodRestrictions", List.of()
                ));
        payload.put("unverifiedChecks", "UNVERIFIED".equals(validationStatus)
                ? List.of(Map.of("reasonCode", "INSUFFICIENT_EVIDENCE", "message", "Chưa có metadata dị ứng trong Food DB"))
                : List.of());
        payload.put("findings", List.of(Map.of("severity", validationStatus, "reasonCode", "TEST_FINDING")));
        payload.put("days", daysMap);

        var conv = conversationService.createConversation(actorId, actorRole, subjectId, "WF-27b Test Conv");

        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh",
                now.atZone(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).toLocalDate(), "MONDAY", now);
        return draftService.createDraft(actorId, new CreateWorkflowDraftCommand(
                conv.conversationId(),
                WorkflowType.NUTRITION_MEAL_PLAN,
                WorkflowDraftStatus.DRAFT_READY,
                opKey,
                null,
                null,
                tc,
                AgentResolvedPeriod.resolved(LocalDate.parse(startDate), LocalDate.parse(endExclusive), tc, "3 ngày", "EXPLICIT"),
                Map.of(),
                payload,
                "Thực đơn tham khảo",
                List.of(),
                Map.of(),
                List.of(),
                Map.of(),
                now.plusSeconds(3600)
        ));
    }

    private long countRows(String table, String column, UUID id) {
        Long count = jdbcTemplate.queryForObject(
                "SELECT count(*) FROM " + table + " WHERE " + column + " = ?", Long.class, id);
        return count != null ? count : 0L;
    }

    private Jwt jwtFor(UUID userId) {
        return Jwt.withTokenValue("test-token-" + userId)
                .header("alg", "none")
                .subject(userId.toString())
                .build();
    }

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF27b Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf27b-" + id + "@fit.local");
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

    private UUID seedTrainer(UUID studentId) {
        UUID trainerId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF27b Trainer', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, trainerId, "wf27b-pt-" + trainerId + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", trainerId);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'TRAINER'
                """, trainerId, trainerId);
        return trainerId;
    }

    private UUID ensurePublishedChickenFood(UUID creatorId) {
        List<UUID> existing = jdbcTemplate.query(
                "SELECT id FROM fitness.nutrition_catalog_foods WHERE fdc_id = 991002 LIMIT 1",
                (rs, n) -> UUID.fromString(rs.getString(1)));
        if (!existing.isEmpty()) {
            return existing.get(0);
        }
        UUID foodId = UUID.randomUUID();
        UUID revId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_catalog_foods (id, fdc_id, data_type, source_release, source_date, status, created_by)
                VALUES (?, 991002, 'Foundation', '2026-04', CURRENT_DATE, 'PUBLISHED', ?)
                """, foodId, creatorId);
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_catalog_revisions
                  (id, food_id, revision_number, name, energy_kcal_per_100g, protein_g_per_100g, carbohydrate_g_per_100g, fat_g_per_100g, source_record_version, source_url, reviewed_by)
                VALUES (?, ?, 1, 'Chicken breast, raw', 120.0, 22.5, 0.0, 2.6, 'v1', 'https://fdc.nal.usda.gov/food-details/991002/nutrients', ?)
                """, revId, foodId, creatorId);
        jdbcTemplate.update("UPDATE fitness.nutrition_catalog_foods SET current_revision_id = ? WHERE id = ?", revId, foodId);
        return foodId;
    }

    private void seedActiveNutritionTarget(UUID studentId, java.math.BigDecimal kcalTarget) {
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
}
