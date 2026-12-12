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
import com.fitnesscoaching.platform.modules.nutrition.NutritionReferenceMealTimeService;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService;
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
        "app.scheduling.enabled=false",
        "ai.workflow.dated-planner-apply-enabled=true"
})
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
@ActiveProfiles("test")
class AiNutritionMealPlanSaveIntegrationTest {
    @Autowired NutritionReferenceMealTimeService mealTimes;

    @Test
    @SuppressWarnings("unchecked")
    void explicitMealTimesPersistReloadAndApplyAcrossMonthsByIdentity() throws Exception {
        UUID owner = seedStudent(); UUID id = savedCustomReference(owner);
        var original = referencePort.findOwnedReference(owner, id).orElseThrow();
        var baseDay = (Map<String, Object>) original.days().get("2026-01-01");
        var baseMeal = ((List<Map<String, Object>>) baseDay.get("meals")).getFirst();
        var sourceDays = new LinkedHashMap<String, Object>();
        for (String date : List.of("2026-01-01", "2026-01-03")) {
            var day = new LinkedHashMap<>(baseDay);
            List<Map<String, Object>> meals = new java.util.ArrayList<>();
            for (String mealId : List.of("d", "b", "a", "c")) {
                var meal = new LinkedHashMap<>(baseMeal); meal.put("mealId", mealId); meal.put("mealSlot", "SNACK"); meal.remove("suggestedTime"); meal.remove("timeStatus"); meals.add(meal);
            }
            day.put("meals", meals); sourceDays.put(date, day);
        }
        jdbcTemplate.update("UPDATE fitness.nutrition_meal_plans SET days_json=?::jsonb WHERE id=?", mapper.writeValueAsString(sourceDays), id);
        var legacyDay = (Map<?, ?>) referencePort.findOwnedReference(owner, id).orElseThrow().days().get("2026-01-03");
        assertThat(((List<?>) legacyDay.get("meals")).stream().map(row -> ((Map<?, ?>) row).get("suggestedTime")).toList())
                .isEqualTo(List.of("15:30", "16:00", "16:30", "17:00"));
        var before = protectedNutritionState(owner);
        var changes = List.of(new NutritionReferenceMealTimeService.Change("2026-01-01", "a", "08:15"),
                new NutritionReferenceMealTimeService.Change("2026-01-01", "b", "12:45"),
                new NutritionReferenceMealTimeService.Change("2026-01-01", "c", "16:10"),
                new NutritionReferenceMealTimeService.Change("2026-01-01", "d", "20:20"),
                new NutritionReferenceMealTimeService.Change("2026-01-03", "b", "13:15"));
        var edit = new NutritionReferenceMealTimeService.Edit(1, "meal-time-save", changes);
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch("/api/v1/nutrition/meal-plans/" + id + "/meal-times")
                .with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt().jwt(j -> j.subject(owner.toString())))
                .contentType("application/json").content(mapper.writeValueAsString(edit)))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.version").value(2));
        assertThat(mealTimes.edit(owner, id, edit).version()).isEqualTo(2);
        var saved = referencePort.findOwnedReference(owner, id).orElseThrow();
        assertThat(saved.provenance()).isEqualTo(original.provenance());
        assertThat(saved.validationStatus()).isEqualTo("UNVERIFIED"); assertThat(saved.fullyValidated()).isFalse();
        assertThatThrownBy(() -> mealTimes.edit(seedStudent(), id, edit)).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> mealTimes.edit(owner, id, new NutritionReferenceMealTimeService.Edit(1, "stale", changes)))
                .isInstanceOf(ResponseStatusException.class).satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(409));
        assertThatThrownBy(() -> mealTimes.edit(owner, id, new NutritionReferenceMealTimeService.Edit(1, "meal-time-save", changes.subList(0, 1))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> mealTimes.edit(owner, id, new NutritionReferenceMealTimeService.Edit(2, "bad-time", List.of(new NutritionReferenceMealTimeService.Change("2026-01-01", "a", "25:00")))))
                .isInstanceOf(ResponseStatusException.class);
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/nutrition/meal-plans/" + id)
                .with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt().jwt(j -> j.subject(owner.toString()))))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.days['2026-01-01'].meals[0].time").value("20:20"));
        var command = new MonthlyPlannerService.Apply(0, 2, "2027-01", "Asia/Ho_Chi_Minh", "meal-time-apply", 0L,
                Map.of("2027-01", 0L, "2027-02", 0L), "REPLACE_ALL", LocalDate.parse("2027-01-31"), true, true);
        planner.applyNutrition(owner, id, command); planner.applyNutrition(owner, id, command);
        var january = planner.month(owner, "2027-01"); var february = planner.month(owner, "2027-02");
        assertThat(january.version()).isEqualTo(1); assertThat(february.version()).isEqualTo(1);
        assertThat(january.days().get("31").meals()).extracting(MonthlyPlannerService.Meal::itemId, MonthlyPlannerService.Meal::time)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("d", "20:20"), org.assertj.core.groups.Tuple.tuple("b", "12:45"),
                        org.assertj.core.groups.Tuple.tuple("a", "08:15"), org.assertj.core.groups.Tuple.tuple("c", "16:10"));
        assertThat(february.days().get("2").meals()).extracting(MonthlyPlannerService.Meal::time).containsExactly("15:30", "13:15", "16:30", "17:00");
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/planner/months/2027-02")
                .with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt().jwt(j -> j.subject(owner.toString()))))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.days['2'].meals[1].time").value("13:15"));
        assertThat(protectedNutritionState(owner)).isEqualTo(before);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.nutrition_reference_time_commands WHERE owner_id=?", Integer.class, owner)).isEqualTo(1);
        var cleared = mealTimes.edit(owner, id, new NutritionReferenceMealTimeService.Edit(2, "clear-time",
                List.of(new NutritionReferenceMealTimeService.Change("2026-01-01", "a", ""))));
        var clearedMeals = (List<Map<String, Object>>) ((Map<String, Object>) cleared.days().get("2026-01-01")).get("meals");
        assertThat(clearedMeals.get(2)).doesNotContainKey("time");
        assertThat(clearedMeals.getFirst().get("time")).isEqualTo("20:20");
        var days = new java.util.TreeMap<String,MonthlyPlannerService.Day>();
        var first = january.days().get("31");
        var exercise = new MonthlyPlannerService.Exercise("", "Squat", "3", "reps", "10", "", "18:00", "CUSTOM");
        days.put("2026-01-01", new MonthlyPlannerService.Day("Training", "", List.of(exercise), first.meals(), first.nutritionDay()));
        days.put("2026-01-03", february.days().get("2"));
        var promote = new MonthlyPlannerService.SaveTemplate("Combined", 3, days, "promote-v93", 2, "DATED_RANGE",
                saved.startDate(), saved.endExclusive(), saved.timezone(), null);
        var combined = planner.saveTemplate(owner, id, promote);
        assertThat(combined.version()).isEqualTo(4);
        assertThat(planner.saveTemplate(owner, id, promote).version()).isEqualTo(4);
        assertThat(planner.templates(owner, true)).singleElement().satisfies(row -> {
            assertThat(row.id()).isEqualTo(id);
            assertThat(row.days().get("2026-01-01").exercises()).containsExactly(exercise);
            assertThat(row.days().get("2026-01-01").nutritionDay()).containsKey("meals");
        });
        assertThat(planner.activeSelection(owner).templateId()).isEqualTo(id);
        assertThat(planner.activeSelection(owner).syncStatus()).isEqualTo("TEMPLATE_UPDATED");
        assertThatThrownBy(() -> mealTimes.edit(owner, id, new NutritionReferenceMealTimeService.Edit(3, "frozen", changes)))
                .isInstanceOf(ResponseStatusException.class);
        assertThat(planner.month(owner, "2027-01").version()).isEqualTo(1); // editing source is not Apply
        jdbcTemplate.update("UPDATE fitness.users SET status='SUSPENDED' WHERE id=?", owner);
        assertThatThrownBy(() -> mealTimes.edit(owner, id, edit)).isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(403));
    }

    @Test
    void mixedTemplateKeepsTimeByIdentityWithDifferentMealOrder() {
        UUID owner = seedStudent();
        var rich = Map.<String, Object>of("validationStatus", "UNVERIFIED", "meals", List.of(
                Map.of("mealId", "early", "mealSlot", "SNACK", "time", "07:00", "items", List.of()),
                Map.of("mealId", "late", "mealSlot", "SNACK", "items", List.of())));
        var legacyProjection = new MonthlyPlannerService.Day("", "", List.of(), List.of(
                new MonthlyPlannerService.Meal("Early", "Custom food", "", "", "early", 0)), rich);
        assertThat(legacyProjection.meals().getFirst().time()).isEqualTo("07:00");
        var day = new MonthlyPlannerService.Day("Workout", "18:00", List.of(), List.of(
                new MonthlyPlannerService.Meal("Late", "Custom food", "20:20", "", "late", 0),
                new MonthlyPlannerService.Meal("Early", "Custom food", "08:15", "", "early", 1)), rich);
        var source = planner.saveTemplate(owner, UUID.randomUUID(), new MonthlyPlannerService.SaveTemplate("Mixed", 0,
                Map.of("2027-01-01", day), "mixed-time-save", 2, "DATED_RANGE", LocalDate.parse("2027-01-01"), LocalDate.parse("2027-01-02"), "Asia/Ho_Chi_Minh", null));
        var loaded = planner.templates(owner, true).stream().filter(t -> t.id().equals(source.id())).findFirst().orElseThrow();
        assertThat(loaded.days().get("2027-01-01").nutritionDay().get("meals")).isEqualTo(day.nutritionDay().get("meals"));
        planner.applyRange(owner, source.id(), new MonthlyPlannerService.Apply(0, 1, "2027-02", "Asia/Ho_Chi_Minh", "mixed-time-apply", 0L,
                Map.of("2027-02", 0L), "REPLACE_ALL", LocalDate.parse("2027-02-01"), true));
        var result = planner.month(owner, "2027-02").days().get("1");
        assertThat(result.workoutTime()).isEqualTo("18:00");
        assertThat(result.meals()).extracting(MonthlyPlannerService.Meal::time).containsExactly("20:20", "08:15");
        assertThat(result.nutritionDay().get("meals")).isEqualTo(day.nutritionDay().get("meals"));
        assertThat(((Map<?, ?>) ((List<?>) result.nutritionDay().get("meals")).getFirst()).get("time")).isEqualTo("08:15");
    }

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
    @Autowired private com.fitnesscoaching.platform.modules.workout.WorkoutAccountErasure workoutErasure;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private org.springframework.test.web.servlet.MockMvc mvc;
    @Autowired private tools.jackson.databind.ObjectMapper mapper;
    @Autowired private TransactionTemplate txTemplate;
    @Autowired private com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService planner;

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
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items i JOIN fitness.meals m ON m.id=i.meal_id WHERE m.student_id=?", Long.class, studentId)).isZero();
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

    @Test
    void appliesCustomMealsAcrossMonthsReplacingScheduledButProtectingActualAndActivePlan() throws Exception {
        UUID owner = seedStudent();
        UUID planId = savedCustomReference(owner);
        var source = referencePort.findOwnedReference(owner, planId).orElseThrow();
        LocalDate start = LocalDate.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).plusMonths(1).withDayOfMonth(1).minusDays(1);
        String firstMonth = java.time.YearMonth.from(start).toString();
        String nextMonth = java.time.YearMonth.from(start.plusDays(2)).toString();
        var workout = new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Day(
                "Keep training", "18:00", List.of(new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Exercise(
                "", "Custom Squat", "3", "reps", "10", "", "18:00", "CUSTOM")), List.of());
        planner.saveMonth(owner, firstMonth, new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.SaveMonth(
                0, Map.of(String.valueOf(start.getDayOfMonth()), workout), "seed-calendar"));
        seedActiveNutritionTarget(owner, new java.math.BigDecimal("2100"));
        txTemplate.executeWithoutResult(status -> {
            UUID activePlan=UUID.randomUUID();
            jdbcTemplate.update("INSERT INTO fitness.workout_plans(id,student_id,name,source,status,created_by,decision_owner_type,decision_owner_id) VALUES (?,?, 'Keep active plan','STUDENT','DRAFT',?,'STUDENT',?)",activePlan,owner,owner,owner);
            jdbcTemplate.update("INSERT INTO fitness.workout_plan_versions(workout_plan_id,version_number,created_by,locked_at,locked_by,lock_reason) VALUES (?,1,?,clock_timestamp(),?,'APPROVED')",activePlan,owner,owner);
            jdbcTemplate.update("UPDATE fitness.workout_plans SET status='ACTIVE',version=version+1 WHERE id=?",activePlan);
        });
        Instant workoutAt = start.atTime(18,0).atZone(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).toInstant();
        jdbcTemplate.update("INSERT INTO fitness.planned_workouts(id,student_id,planned_start_at,planned_end_at,original_planned_start_at,status,version,created_by) VALUES (?,?,?,?,?,'SCHEDULED',1,?)",
                UUID.randomUUID(),owner,java.sql.Timestamp.from(workoutAt),java.sql.Timestamp.from(workoutAt.plusSeconds(3600)),java.sql.Timestamp.from(workoutAt),owner);
        UUID eatenMeal=UUID.randomUUID();
        jdbcTemplate.update("INSERT INTO fitness.meals(id,student_id,meal_type,consumed_at,created_by) VALUES (?,?,'LUNCH',clock_timestamp(),?)",eatenMeal,owner,owner);
        jdbcTemplate.update("INSERT INTO fitness.food_log_items(meal_id,food_name_snapshot,entry_source,entry_kind) VALUES (?,'Synthetic logged lunch','MANUAL','DESCRIPTION_ONLY')",eatenMeal);
        var protectedBefore = protectedNutritionState(owner);
        var command = new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Apply(
                1, 1, firstMonth, "Asia/Ho_Chi_Minh", "apply-meal", 0L,
                Map.of(firstMonth, 1L, nextMonth, 0L), "REPLACE_ALL", start, true, true);
        var http = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/planner/nutrition/" + planId + "/apply")
                .with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt().jwt(j -> j.subject(owner.toString())))
                .contentType("application/json").content(mapper.writeValueAsString(command)))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk()).andReturn();
        var result = mapper.readValue(http.getResponse().getContentAsString(),
                com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Month.class);
        assertThat(result.appliedMonths()).hasSize(2);
        assertThat(result.replacedWorkoutDays()).contains(String.valueOf(start.getDayOfMonth()));
        assertThat(planner.month(owner, firstMonth).replacedWorkoutDays()).contains(String.valueOf(start.getDayOfMonth()));
        var first = planner.month(owner, firstMonth).days().get(String.valueOf(start.getDayOfMonth()));
        assertThat(first.exercises()).isEmpty();
        assertThat(first.meals().getFirst().time()).isEqualTo("12:00"); // explicitly confirmed at Apply
        assertThat(first.meals().getFirst().kcal()).isEmpty(); // unknown is not zero
        assertThat(first.nutritionDay().get("validationStatus")).isEqualTo("UNVERIFIED");
        assertThat(first.nutritionDay().get("fullyValidated")).isEqualTo(false);
        var appliedMeal = (Map<?, ?>) ((List<?>) first.nutritionDay().get("meals")).getFirst();
        assertThat(appliedMeal.get("timeStatus")).isEqualTo("CONFIRMED");
        assertThat(appliedMeal.get("items")).isEqualTo(((Map<?, ?>) ((List<?>) ((Map<?, ?>) source.days().get("2026-01-01")).get("meals")).getFirst()).get("items"));
        assertThat(planner.month(owner, nextMonth).days()).containsKey("2"); // original two-day gap preserved
        assertThat(planner.activeSelection(owner).templateId()).isEqualTo(planId);
        assertThat(planner.activeSelection(owner).syncStatus()).isEqualTo("IN_SYNC");
        var replay = planner.applyNutrition(owner, planId, command);
        assertThat(replay.activeSelection().selectionId()).isEqualTo(result.activeSelection().selectionId());
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=?", Integer.class, owner)).isEqualTo(1);
        assertThat(referencePort.findOwnedReference(owner, planId).orElseThrow()).isEqualTo(source);
        var after = protectedNutritionState(owner);
        assertThat(after.remove("planned_workouts")).isNotEqualTo(protectedBefore.remove("planned_workouts"));
        assertThat(after).isEqualTo(protectedBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT status FROM fitness.planned_workouts WHERE student_id=? AND planned_start_at=?",
                String.class, owner, java.sql.Timestamp.from(workoutAt))).isEqualTo("CANCELLED");
    }

    @Test
    void mealApplyRejectsCrossUserStaleRevisionMissingConfirmationAndCalendarConflictBeforeAnyWrite() {
        UUID owner = seedStudent(); UUID other = seedStudent(); UUID id = savedCustomReference(owner);
        LocalDate start = LocalDate.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).plusDays(2);
        var months = new java.util.TreeMap<String, Long>();
        for (int i=0;i<3;i++) months.put(java.time.YearMonth.from(start.plusDays(i)).toString(),0L);
        var valid = new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Apply(
                0,1,start.toString().substring(0,7),"Asia/Ho_Chi_Minh","guarded-apply",0L,months,"REPLACE_ALL",start,true,true);
        assertThatThrownBy(() -> planner.applyNutrition(other,id,valid)).isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException)e).getStatusCode().value()).isEqualTo(404));
        assertThatThrownBy(() -> planner.applyNutrition(owner, id, new MonthlyPlannerService.Apply(
                0,1,valid.month(),valid.timezone(),"no-times",0L,months,"REPLACE_ALL",start,true,false)))
                .isInstanceOf(ResponseStatusException.class);
        var noConfirm = new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Apply(
                0,1,valid.month(),valid.timezone(),"no-confirm",0L,months,"REPLACE_ALL",start,false);
        assertThatThrownBy(() -> planner.applyNutrition(owner,id,noConfirm)).isInstanceOf(ResponseStatusException.class);
        var stale = new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Apply(
                0,2,valid.month(),valid.timezone(),"stale-reference",0L,months,"REPLACE_ALL",start,true,true);
        assertThatThrownBy(() -> planner.applyNutrition(owner,id,stale)).isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException)e).getStatusCode().value()).isEqualTo(409));
        planner.saveMonth(owner, valid.month(), new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.SaveMonth(
                0, Map.of(), "concurrent-calendar"));
        assertThatThrownBy(() -> planner.applyNutrition(owner,id,valid)).isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException)e).getStatusCode().value()).isEqualTo(409));
        assertThat(planner.activeSelection(owner).active()).isFalse();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_receipts WHERE actor_id=? AND command_key='guarded-apply'",Integer.class,owner)).isZero();
    }

    @Test
    void concurrentMealApplyUsesOneReceiptAndRevokedAccountCannotReplay() throws Exception {
        UUID owner=seedStudent(); UUID id=savedCustomReference(owner);
        LocalDate start=LocalDate.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).plusDays(5);
        Map<String,Long> months=new java.util.TreeMap<>();
        for(int i=0;i<3;i++) months.put(java.time.YearMonth.from(start.plusDays(i)).toString(),0L);
        var command=new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Apply(
                0,1,start.toString().substring(0,7),"Asia/Ho_Chi_Minh","concurrent-meal",0L,months,"REPLACE_ALL",start,true,true);
        var pool=Executors.newFixedThreadPool(2); CountDownLatch ready=new CountDownLatch(2); CountDownLatch go=new CountDownLatch(1);
        try {
            java.util.concurrent.Callable<UUID> work=()->{ready.countDown(); go.await(5,TimeUnit.SECONDS); return planner.applyNutrition(owner,id,command).selectionId();};
            var a=pool.submit(work); var b=pool.submit(work); assertThat(ready.await(5,TimeUnit.SECONDS)).isTrue();go.countDown();
            assertThat(a.get(15,TimeUnit.SECONDS)).isEqualTo(b.get(15,TimeUnit.SECONDS));
        } finally { pool.shutdownNow(); }
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=?",Integer.class,owner)).isEqualTo(1);
        jdbcTemplate.update("UPDATE fitness.users SET status='SUSPENDED' WHERE id=?",owner);
        assertThatThrownBy(()->planner.applyNutrition(owner,id,command)).isInstanceOf(ResponseStatusException.class)
                .satisfies(e->assertThat(((ResponseStatusException)e).getStatusCode().value()).isEqualTo(403));
    }

    @Test
    void chosenStartWorkoutEndpointCannotFallBackToLegacyDates() throws Exception {
        UUID owner=seedStudent();
        LocalDate start=LocalDate.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).plusDays(3);
        var day=new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Day("Workout","18:00",List.of(),List.of());
        var source=planner.saveTemplate(owner,UUID.randomUUID(),new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.SaveTemplate(
                "Workout",0,Map.of("2026-01-01",day),"save-range-api",2,"DATED_RANGE",LocalDate.parse("2026-01-01"),LocalDate.parse("2026-01-02"),"Asia/Ho_Chi_Minh",null));
        var command=new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Apply(0,1,start.toString().substring(0,7),"Asia/Ho_Chi_Minh","range-api",0L,
                Map.of(start.toString().substring(0,7),0L),"REPLACE_ALL",start,true,true);
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/planner/templates/"+source.id()+"/apply-range")
                .with(org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt().jwt(j->j.subject(owner.toString())))
                .contentType("application/json").content(mapper.writeValueAsString(command)))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.activeSelection.appliedStartDate").value(start.toString()));
        assertThat(planner.month(owner,start.toString().substring(0,7)).days()).containsKey(String.valueOf(start.getDayOfMonth()));
    }

    private Map<String,Object> protectedNutritionState(UUID owner) {
        Map<String,Object> state=new LinkedHashMap<>();
        for(String table:List.of("meals","food_log_items","nutrition_goals","nutrition_goal_versions","daily_nutrition_targets","workout_plans","workout_plan_versions","planned_workouts","planned_meals")) {
            // Compare digests of complete stored rows: updates/deletes must be detected without logging health payloads.
            state.put(table,jdbcTemplate.queryForObject("SELECT md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id)::text,'[]')) FROM fitness."+table+" t",String.class));
        }
        return state;
    }

    @Test
    void nineLegacyPlansKeepIdentityAndHistoryOnFirstEdit() {
        UUID owner = seedStudent();
        var refs = List.of(savedCustomReference(owner), savedCustomReference(owner), savedCustomReference(owner));
        var exercise = new MonthlyPlannerService.Exercise("", "Squat", "3", "reps", "10", "", "18:00", "CUSTOM");
        var training = new MonthlyPlannerService.Day("Workout", "", List.of(exercise), List.of());
        var start = LocalDate.parse("2026-01-01");
        for (int i = 0; i < 6; i++) {
            planner.saveTemplate(owner, UUID.randomUUID(), i < 4
                    ? new MonthlyPlannerService.SaveTemplate("AI", 0, Map.of(start.toString(),training), "ai-"+i,
                            2,"DATED_RANGE",start,start.plusDays(3),"Asia/Ho_Chi_Minh",Map.of("origin","AI_WORKFLOW"))
                    : new MonthlyPlannerService.SaveTemplate("Manual",0,Map.of("1",training),"manual-"+i));
        }
        var before = planner.month(owner,"2026-01");
        assertThat(planner.templates(owner,true)).hasSize(6);
        for (var old : planner.templates(owner,true)) {
            var key = old.startDate() == null ? "1" : start.toString();
            var snack = new MonthlyPlannerService.Meal("Snack","Banana","16:10","","snack",0);
            var mixed = new MonthlyPlannerService.Day("Workout","",List.of(exercise),List.of(snack));
            var update = new MonthlyPlannerService.SaveTemplate("Edited",old.version(),Map.of(key,mixed),
                    "edit-workout-"+old.id(),old.schemaVersion(),old.templateKind(),old.startDate(),old.endExclusive(),
                    old.timezone(),old.sourceMetadata());
            planner.saveTemplate(owner,old.id(),update);
            var saved = planner.templates(owner,true).stream().filter(plan -> plan.id().equals(old.id())).findFirst().orElseThrow();
            assertThat(saved.version()).isEqualTo(old.version()+1);
            assertThat(saved.days().get(key).meals()).extracting(MonthlyPlannerService.Meal::time).containsExactly("16:10");
            assertThat(saved.days().get(key).exercises()).extracting(MonthlyPlannerService.Exercise::time).containsExactly("18:00");
            assertThat(saved.endExclusive()).isEqualTo(old.endExclusive());
        }
        for (var id : refs) {
            var original = referencePort.findOwnedReference(owner,id).orElseThrow();
            var days = new LinkedHashMap<String,MonthlyPlannerService.Day>();
            original.days().forEach((date, value) -> {
                @SuppressWarnings("unchecked") var rich = (Map<String,Object>) value;
                var meal = new MonthlyPlannerService.Meal("Lunch","Cá hấp rau củ","","","meal-0",0);
                days.put(date,new MonthlyPlannerService.Day("", "", List.of(exercise), List.of(meal),rich));
            });
            var request = new MonthlyPlannerService.SaveTemplate("Combined",1,days,"edit-"+id,2,
                    "DATED_RANGE",start,start.plusDays(3),original.timezone(),null);
            assertThatThrownBy(() -> planner.saveTemplate(seedStudent(),id,request)).isInstanceOf(ResponseStatusException.class);
            assertThat(planner.saveTemplate(owner,id,request).version()).isEqualTo(2);
            assertThat(planner.saveTemplate(owner,id,request).id()).isEqualTo(id);
            assertThat(referencePort.findOwnedReference(owner,id)).contains(original);
        }
        assertThat(planner.templates(owner,true)).hasSize(9).extracting(MonthlyPlannerService.Template::id)
                .doesNotHaveDuplicates().containsAll(refs);
        assertThat(planner.month(owner,"2026-01")).isEqualTo(before);
        var other = seedStudent();
        var otherPlan = savedCustomReference(other);
        txTemplate.executeWithoutResult(status -> {
            workoutErasure.minimizeAuthoredVersionSummaries(owner);
            nutritionAccountErasure.minimizeAuthoredMealText(owner);
        });
        assertThat(planner.templates(owner,true)).isEmpty();
        assertThat(referencePort.listOwnedReferences(owner)).isEmpty();
        assertThat(referencePort.findOwnedReference(other,otherPlan)).isPresent();
    }

    private UUID savedCustomReference(UUID owner) {
        var draft=createMealPlanDraft(owner,"STUDENT",owner,"SELF_DIRECTED",null,"custom-"+UUID.randomUUID(),
                "2026-01-01","2026-01-04",UUID.randomUUID(),"UNVERIFIED",false,false,1,Instant.now());
        Map<String,Object> item=new LinkedHashMap<>();
        item.put("itemId","custom-reference");item.put("foodNameQuery","Cá hấp rau củ"); item.put("quantity",1);
        item.put("basis","SERVING");item.put("portionLabel","đĩa nhỏ");item.put("resolutionStatus","CUSTOM_REFERENCE");
        item.put("catalogFoodId",null);item.put("computedNutrients",null);item.put("allergenEvidence","Có cá: kiểm tra dị ứng cá");
        var day=Map.<String,Object>of("date","2026-01-01","totalsComplete",false,"meals",List.of(Map.of(
                "mealSlot","LUNCH","title","Bữa trưa","totalsComplete",false,"items",List.of(item))));
        var command=new NutritionMealPlanReferencePort.SaveMealPlanReferenceCommand(owner,owner,"Thực đơn 3 ngày",
                LocalDate.parse("2026-01-01"),LocalDate.parse("2026-01-04"),"Asia/Ho_Chi_Minh",false,"UNVERIFIED",false,
                List.of(),List.of(),Map.of(),Map.of("source","AI_REFERENCE"),Map.of("2026-01-01",day,"2026-01-03",day),draft.draftId(),1,"save-"+UUID.randomUUID());
        return txTemplate.execute(s->referencePort.saveReference(command).id());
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
