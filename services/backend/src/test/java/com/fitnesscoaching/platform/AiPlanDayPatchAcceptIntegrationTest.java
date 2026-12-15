package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowCommandResponse;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CreateWorkflowDraftCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentDateResolver;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentResolvedPeriod;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentTimeContext;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureService;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureWorker;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;

import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.is;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.workflow.dated-planner-enabled=true",
        "ai.workflow.dated-planner-max-days=90",
        "account.erasure.worker-enabled=false",
        "account.erasure.request-enabled=true",
        "app.scheduling.enabled=false"
})
class AiPlanDayPatchAcceptIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf14_accept_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static {
        postgres.start();
    }

    @DynamicPropertySource
    static void configureProperties(DynamicPropertyRegistry registry) {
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

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private AiWorkflowCommandService commandService;
    @Autowired private AccountErasureService accountErasureService;
    @Autowired private AccountErasureWorker accountErasureWorker;

    private UUID seedStudent(String email) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'Student WF14', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, email);
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", id);
        jdbcTemplate.update("INSERT INTO fitness.student_profiles (user_id, created_at, updated_at) VALUES (?, clock_timestamp(), clock_timestamp())", id);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                """, id, id);
        return id;
    }

    private UUID seedConversation(UUID actorId) {
        UUID convId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.ai_conversations (id, owner_user_id, actor_role, subject_id, title, status)
                VALUES (?, ?, 'STUDENT', ?, 'WF-14 Test', 'ACTIVE')
                """, convId, actorId, actorId);
        return convId;
    }

    private UUID seedSourceTemplate(UUID ownerId, String name, UUID catalogExId) {
        UUID tmplId = UUID.randomUUID();
        String daysJson = """
                {"days":{"1":{"title":"Day 1","workoutTime":"","exercises":[{"id":"%s","name":"Bench Press","sets":"3","kind":"reps","count":"10","load":"40","time":"09:00","source":"CATALOG","itemId":"ex-1","order":0}],"meals":[]}}}
                """.formatted(catalogExId);
        jdbcTemplate.update("""
                INSERT INTO fitness.monthly_planner_templates (id, owner_id, name, version, days)
                VALUES (?, ?, ?, 1, ?::jsonb)
                """, tmplId, ownerId, name, daysJson);
        return tmplId;
    }

    private UUID seedCatalogExercise(String name) {
        UUID exId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO fitness.exercises (id, code, name, admin_status, created_at, updated_at) VALUES (?, ?, ?, 'ACTIVE', now(), now())",
                exId, "WF14-" + exId.toString().substring(0, 8), name);
        return exId;
    }

    private WorkflowDraftView createPatchDraft(UUID actorId, UUID convId, LocalDate targetDate, String opKey) {
        AgentTimeContext timeCtx = new AgentTimeContext(
                Instant.parse("2026-12-08T08:00:00Z"),
                "Asia/Ho_Chi_Minh",
                LocalDate.of(2026, 12, 8),
                "MONDAY",
                Instant.parse("2026-12-08T08:00:00Z")
        );
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                targetDate, targetDate.plusDays(1), timeCtx, targetDate.toString(), "EXPLICIT_ISO_DATE");
        Map<String, Object> ref = Map.of(
                "source", "CUSTOM",
                "displayName", "Bulgarian Split Squat",
                "variantLabel", "Bodyweight",
                "matchMethod", "USER_CONFIRMED_CUSTOM",
                "confirmationState", "USER_CONFIRMED_CUSTOM"
        );
        return draftService.createDraft(actorId, new CreateWorkflowDraftCommand(
                convId,
                WorkflowType.PLAN_DAY_PATCH,
                WorkflowDraftStatus.NEEDS_INPUT,
                opKey,
                null,
                null,
                timeCtx,
                period,
                Map.of(),
                Map.of("targetDate", targetDate.toString(), "resolvedExerciseRef", ref),
                "Select source template",
                List.of("sourceTemplate"),
                Map.of("clarificationType", "SELECT_SOURCE_TEMPLATE", "options", List.of()),
                List.of(),
                Map.of(),
                null
        ));
    }

    @Test
    void fullAcceptSavesDatedTemplateAtomicallyPreservesActiveScheduleSupportsReplayConcurrencyAndErasure() throws Exception {
        UUID student = seedStudent("wf14-student-" + UUID.randomUUID() + "@test.local");
        UUID convId = seedConversation(student);
        UUID benchId = seedCatalogExercise("Bench Press " + UUID.randomUUID().toString().substring(0, 6));
        UUID sourceTmplId = seedSourceTemplate(student, "Giáo án gốc", benchId);

        // 1. Capabilities endpoint reflects enabled flag and disabled unimplemented flows
        mockMvc.perform(get("/api/v1/ai/workflows/capabilities")
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.datedPlannerEnabled", is(true)))
                .andExpect(jsonPath("$.planDayPatchSaveEnabled", is(true)))
                .andExpect(jsonPath("$.planRangeCreateEnabled", is(false)))
                .andExpect(jsonPath("$.inbodyExtractEnabled", is(false)))
                .andExpect(jsonPath("$.datedPlannerApplyEnabled", is(false)));

        // 2. Create draft targeting day 31 (2026-12-31), clarify source + time, then PATCH
        LocalDate targetDate = LocalDate.of(2026, 12, 31);
        WorkflowDraftView draft = createPatchDraft(student, convId, targetDate, "wf14-create-1");

        WorkflowCommandResponse clarified = commandService.clarifyDraft(student, draft.draftId(),
                new ClarifyWorkflowDraftRequest(1, "wf14-clarify-src", "SELECT_SOURCE_TEMPLATE",
                        Map.of("optionId", "template:" + sourceTmplId,
                                "sourceKind", "TEMPLATE",
                                "sourceTemplateId", sourceTmplId.toString(),
                                "sourceTemplateVersion", 1,
                                "legacyAnchorMonth", "2026-12",
                                "expandRangeToIncludeTarget", true,
                                "time", "18:00")));
        assertThat(clarified.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);

        WorkflowCommandResponse patched = commandService.patchDraft(student, draft.draftId(),
                new PatchWorkflowDraftRequest(2, "wf14-patch-1", "EXERCISE_EDIT",
                        Map.of("exerciseUpdates", Map.of("sets", "4", "count", "12", "time", "18:30"))));
        assertThat(patched.revision()).isEqualTo(3);

        int templatesBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class);
        int monthsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class);
        int occurrencesBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches", Integer.class);
        int logsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_session_logs", Integer.class);
        int foodBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items", Integer.class);
        int inbodyBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class);
        int exercisesBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.exercises", Integer.class);

        // 3. ACCEPT via HTTP endpoint -> creates DATED_RANGE template in kho, does NOT touch active schedule
        String acceptBody = objectMapper.writeValueAsString(new WorkflowDecisionRequest(
                3, "wf14-accept-1", DecisionAction.ACCEPT, "SAVE_AS_NEW_TEMPLATE", "Giáo án tháng 12 + Squat"));

        MvcResult acceptResult = mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draft.draftId())
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(acceptBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("SAVED_TO_LIBRARY")))
                .andExpect(jsonPath("$.domainResult.templateName", is("Giáo án tháng 12 + Squat")))
                .andExpect(jsonPath("$.domainResult.templateVersion", is(1)))
                .andExpect(jsonPath("$.domainResult.templateKind", is("DATED_RANGE")))
                .andReturn();

        WorkflowCommandResponse acceptResp = objectMapper.readValue(
                acceptResult.getResponse().getContentAsString(), WorkflowCommandResponse.class);
        UUID savedTemplateId = UUID.fromString(String.valueOf(acceptResp.domainResult().get("templateId")));

        // Verify DB state: +1 template with DATED_RANGE metadata, 0 changes to active schedule/logs/catalog
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class))
                .isEqualTo(templatesBefore + 1);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT template_kind FROM fitness.monthly_planner_templates WHERE id = ?", String.class, savedTemplateId))
                .isEqualTo("DATED_RANGE");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT schema_version FROM fitness.monthly_planner_templates WHERE id = ?", Integer.class, savedTemplateId))
                .isEqualTo(2);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT source_metadata->>'origin' FROM fitness.monthly_planner_templates WHERE id = ?", String.class, savedTemplateId))
                .isEqualTo("AI_WORKFLOW");

        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class))
                .isEqualTo(monthsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches", Integer.class))
                .isEqualTo(occurrencesBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_session_logs", Integer.class))
                .isEqualTo(logsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items", Integer.class))
                .isEqualTo(foodBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class))
                .isEqualTo(inbodyBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.exercises", Integer.class))
                .isEqualTo(exercisesBefore);

        // 4. Retry same commandKey & body -> returns stored receipt, does NOT create second template
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draft.draftId())
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(acceptBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.domainResult.templateId", is(savedTemplateId.toString())));
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class))
                .isEqualTo(templatesBefore + 1);

        // 5. Same commandKey with different body/templateName -> 409 WF_COMMAND_CONFLICT
        String conflictBody = objectMapper.writeValueAsString(new WorkflowDecisionRequest(
                3, "wf14-accept-1", DecisionAction.ACCEPT, "SAVE_AS_NEW_TEMPLATE", "Tên khác"));
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draft.draftId())
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(conflictBody))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.errorCode", is("WF_COMMAND_CONFLICT")));

        // 6. Concurrent ACCEPT race -> exactly 1 winner, 1 conflict
        WorkflowDraftView raceDraft = createPatchDraft(student, convId, LocalDate.of(2026, 12, 28), "wf14-create-race");
        commandService.clarifyDraft(student, raceDraft.draftId(),
                new ClarifyWorkflowDraftRequest(1, "wf14-race-clarify", "SELECT_SOURCE_TEMPLATE",
                        Map.of("optionId", "new-template", "sourceKind", "NEW_TEMPLATE", "time", "19:00")));

        CyclicBarrier barrier = new CyclicBarrier(2);
        var pool = Executors.newFixedThreadPool(2);
        Future<Integer> r1 = pool.submit(() -> {
            barrier.await(5, TimeUnit.SECONDS);
            return mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", raceDraft.draftId())
                            .with(jwt().jwt(j -> j.subject(student.toString())))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(new WorkflowDecisionRequest(
                                    2, "wf14-race-cmd-1", DecisionAction.ACCEPT, "SAVE_AS_NEW_TEMPLATE", "Race A"))))
                    .andReturn().getResponse().getStatus();
        });
        Future<Integer> r2 = pool.submit(() -> {
            barrier.await(5, TimeUnit.SECONDS);
            return mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", raceDraft.draftId())
                            .with(jwt().jwt(j -> j.subject(student.toString())))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(new WorkflowDecisionRequest(
                                    2, "wf14-race-cmd-2", DecisionAction.ACCEPT, "SAVE_AS_NEW_TEMPLATE", "Race B"))))
                    .andReturn().getResponse().getStatus();
        });
        List<Integer> statuses = List.of(r1.get(), r2.get());
        pool.shutdown();
        assertThat(statuses).containsExactlyInAnyOrder(200, 409);

        // 7. Source version conflict -> 409 WF_SOURCE_VERSION_CONFLICT and draft remains DRAFT_READY
        WorkflowDraftView conflictDraft = createPatchDraft(student, convId, LocalDate.of(2026, 12, 27), "wf14-create-src-conf");
        commandService.clarifyDraft(student, conflictDraft.draftId(),
                new ClarifyWorkflowDraftRequest(1, "wf14-src-clarify", "SELECT_SOURCE_TEMPLATE",
                        Map.of("optionId", "template:" + sourceTmplId,
                                "sourceKind", "TEMPLATE",
                                "sourceTemplateId", sourceTmplId.toString(),
                                "sourceTemplateVersion", 1,
                                "legacyAnchorMonth", "2026-12",
                                "expandRangeToIncludeTarget", true,
                                "time", "20:00")));
        jdbcTemplate.update("UPDATE fitness.monthly_planner_templates SET version = 2 WHERE id = ?", sourceTmplId);

        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", conflictDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new WorkflowDecisionRequest(
                                2, "wf14-src-accept", DecisionAction.ACCEPT, "SAVE_AS_NEW_TEMPLATE", "Should Fail"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.errorCode", is("WF_SOURCE_VERSION_CONFLICT")));
        assertThat(draftService.getDraft(student, conflictDraft.draftId(), null).status())
                .isEqualTo(WorkflowDraftStatus.DRAFT_READY);

        // 8. Account erasure removes templates/provenance/receipts and blocks replay
        byte[] keyBytes = new byte[32];
        new SecureRandom().nextBytes(keyBytes);
        accountErasureService.request(student, UUID.randomUUID(), Base64.getUrlEncoder().withoutPadding().encodeToString(keyBytes));
        assertThat(accountErasureWorker.processOne()).isTrue();

        assertThat(jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.monthly_planner_templates WHERE owner_id = ?", Integer.class, student)).isZero();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.ai_workflow_command_receipts WHERE actor_id = ?", Integer.class, student)).isZero();

        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draft.draftId())
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(acceptBody))
                .andExpect(status().isForbidden());
    }

    @Test
    void humanCoachStudentCannotModifyCurrentMonthAndCanSavePersonalDraftWithoutApplyingToTrainerPlan() throws Exception {
        UUID student = seedStudent("wf14-hc-student-" + UUID.randomUUID() + "@test.local");
        UUID trainer = seedStudent("wf14-hc-trainer-" + UUID.randomUUID() + "@test.local");
        jdbcTemplate.update("INSERT INTO fitness.trainer_profiles (user_id, verification_status, created_at, updated_at) VALUES (?, 'VERIFIED', now(), now())", trainer);

        UUID relId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_relationships (id, student_id, trainer_id, status, requested_by, accepted_at, started_at)
                VALUES (?, ?, ?, 'ACTIVE', ?, now() - interval '1 day', now() - interval '1 day')
                """, relId, student, trainer, trainer);
        UUID periodId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_periods (id, student_id, trainer_id, coaching_relationship_id, mode, started_at, created_by)
                VALUES (?, ?, ?, ?, 'HUMAN_COACH', now() - interval '1 day', ?)
                """, periodId, student, trainer, relId, trainer);

        UUID convId = seedConversation(student);
        WorkflowDraftView draft = createPatchDraft(student, convId, LocalDate.of(2026, 12, 31), "wf14-hc-create");

        // Attempting to target CURRENT_MONTH in HUMAN_COACH is denied
        org.assertj.core.api.Assertions.assertThatThrownBy(() ->
                        commandService.clarifyDraft(student, draft.draftId(),
                                new ClarifyWorkflowDraftRequest(1, "wf14-hc-month", "SELECT_SOURCE_TEMPLATE",
                                        Map.of("optionId", "current-month:2026-12",
                                                "sourceKind", "CURRENT_MONTH",
                                                "sourceMonth", "2026-12",
                                                "sourceMonthVersion", 0,
                                                "time", "18:00"))))
                .hasMessageContaining("HUMAN_COACH");

        // Saving a personal NEW_TEMPLATE draft to personal library succeeds, but active schedule stays untouched
        WorkflowCommandResponse clarified = commandService.clarifyDraft(student, draft.draftId(),
                new ClarifyWorkflowDraftRequest(1, "wf14-hc-new", "SELECT_SOURCE_TEMPLATE",
                        Map.of("optionId", "new-template", "sourceKind", "NEW_TEMPLATE", "time", "18:00")));
        assertThat(clarified.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);

        int monthsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class);
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draft.draftId())
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new WorkflowDecisionRequest(
                                2, "wf14-hc-accept", DecisionAction.ACCEPT, "SAVE_AS_NEW_TEMPLATE", "Personal HC Draft"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("SAVED_TO_LIBRARY")))
                .andExpect(jsonPath("$.domainResult.templateKind", is("DATED_RANGE")));
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class))
                .isEqualTo(monthsBefore);
    }

    @Test
    void acceptPreservesRestSecondsLoadUnitLoadGuidanceAndParameterSourcesAcrossReadAndLegacyCompatibility() throws Exception {
        UUID student = seedStudent("wf14-preserve-" + UUID.randomUUID() + "@test.local");
        UUID convId = seedConversation(student);

        // Seed a legacy template missing new fields (restSeconds/loadUnit/loadGuidance/parameterSources)
        UUID legacyTmplId = UUID.randomUUID();
        String legacyDaysJson = """
                {"days":{"1":{"title":"Legacy Day","workoutTime":"","exercises":[{"id":"","name":"Legacy Plank","sets":"3","kind":"seconds","count":"45","load":"","time":"08:00","source":"CUSTOM","itemId":"leg-1","order":0}],"meals":[]}}}
                """;
        jdbcTemplate.update("""
                INSERT INTO fitness.monthly_planner_templates (id, owner_id, name, version, days)
                VALUES (?, ?, 'Legacy Template', 1, ?::jsonb)
                """, legacyTmplId, student, legacyDaysJson);

        AgentTimeContext timeCtx = new AgentTimeContext(
                Instant.parse("2026-12-08T08:00:00Z"),
                "Asia/Ho_Chi_Minh",
                LocalDate.of(2026, 12, 8),
                "MONDAY",
                Instant.parse("2026-12-08T08:00:00Z")
        );
        LocalDate targetDate = LocalDate.of(2026, 12, 9);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                targetDate, targetDate.plusDays(1), timeCtx, "ngày mai", "RELATIVE_TOMORROW");

        Map<String, Object> addedExercise = new java.util.LinkedHashMap<>();
        addedExercise.put("id", "");
        addedExercise.put("name", "Lat pulldown");
        addedExercise.put("variantLabel", "Wide Grip");
        addedExercise.put("sets", "4");
        addedExercise.put("kind", "reps");
        addedExercise.put("count", "10");
        addedExercise.put("load", "");
        addedExercise.put("loadGuidance", "Chọn mức tạ vừa sức (RIR 2–3)");
        addedExercise.put("restSeconds", 90);
        addedExercise.put("time", "18:00");
        addedExercise.put("source", "CUSTOM");
        addedExercise.put("itemId", "wf12-preserve-1");
        addedExercise.put("order", 0);
        // Legacy snapshot: acceptance must preserve provenance rather than regenerate it.
        addedExercise.put("parameterSources", Map.of("sets", "PROFILE_OR_GOAL", "load", "GUIDANCE_ONLY"));

        Map<String, Object> payload = new java.util.LinkedHashMap<>();
        payload.put("templateKind", "DATED_RANGE");
        payload.put("schemaVersion", 2);
        payload.put("startDate", "2026-12-09");
        payload.put("endExclusive", "2026-12-10");
        payload.put("targetDate", "2026-12-09");
        payload.put("addedItemId", "wf12-preserve-1");
        payload.put("noOp", false);
        payload.put("resolvedExerciseRef", Map.of(
                "source", "CUSTOM",
                "displayName", "Lat pulldown",
                "variantLabel", "Wide Grip",
                "confirmationState", "PENDING_CUSTOM_CONFIRMATION"
        ));
        payload.put("days", Map.of(
                "2026-12-09", Map.of(
                        "title", "",
                        "workoutTime", "",
                        "exercises", List.of(addedExercise),
                        "meals", List.of()
                )
        ));
        payload.put("diff", Map.of("action", "ADDED", "addedExercises", List.of(addedExercise)));

        WorkflowDraftView draft = draftService.createDraft(student, new CreateWorkflowDraftCommand(
                convId,
                WorkflowType.PLAN_DAY_PATCH,
                WorkflowDraftStatus.DRAFT_READY,
                "wf14-preserve-create",
                null,
                null,
                timeCtx,
                period,
                Map.of("sourceKind", "NEW_TEMPLATE"),
                payload,
                null,
                List.of(),
                null,
                List.of(),
                Map.of(),
                null
        ));

        int monthsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class);
        String acceptBody = objectMapper.writeValueAsString(new WorkflowDecisionRequest(
                1, "wf14-preserve-accept", DecisionAction.ACCEPT, "SAVE_AS_NEW_TEMPLATE", "Giáo án Lat pulldown"));

        MvcResult acceptRes = mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draft.draftId())
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(acceptBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("SAVED_TO_LIBRARY")))
                .andReturn();
        String savedTemplateId = objectMapper.readTree(acceptRes.getResponse().getContentAsString())
                .get("domainResult").get("templateId").asText();

        // Retry with same commandKey does not create duplicate template
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draft.draftId())
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(acceptBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.domainResult.templateId", is(savedTemplateId)));

        // Active monthly calendar is untouched
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class))
                .isEqualTo(monthsBefore);

        // Read back via GET /api/v1/planner/templates?includeDated=true
        MvcResult listRes = mockMvc.perform(get("/api/v1/planner/templates?includeDated=true")
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andReturn();

        var templatesNode = objectMapper.readTree(listRes.getResponse().getContentAsString());
        assertThat(templatesNode.size()).isEqualTo(2);

        tools.jackson.databind.JsonNode savedNode = null;
        tools.jackson.databind.JsonNode legacyNode = null;
        for (var node : templatesNode) {
            if (savedTemplateId.equals(node.get("id").asText())) savedNode = node;
            if (legacyTmplId.toString().equals(node.get("id").asText())) legacyNode = node;
        }
        assertThat(savedNode).isNotNull();
        assertThat(legacyNode).isNotNull();

        var savedEx = savedNode.get("days").get("2026-12-09").get("exercises").get(0);
        assertThat(savedEx.get("name").asText()).isEqualTo("Lat pulldown");
        assertThat(savedEx.get("variantLabel").asText()).isEqualTo("Wide Grip");
        assertThat(savedEx.get("sets").asText()).isEqualTo("4");
        assertThat(savedEx.get("count").asText()).isEqualTo("10");
        assertThat(savedEx.get("time").asText()).isEqualTo("18:00");
        assertThat(savedEx.get("source").asText()).isEqualTo("CUSTOM");
        assertThat(savedEx.get("restSeconds").asInt()).isEqualTo(90);
        assertThat(savedEx.get("loadGuidance").asText()).isEqualTo("Chọn mức tạ vừa sức (RIR 2–3)");
        assertThat(savedEx.get("loadUnit").isNull()).isTrue();
        assertThat(savedEx.get("parameterSources").get("sets").asText()).isEqualTo("PROFILE_OR_GOAL");
        assertThat(savedEx.get("parameterSources").get("load").asText()).isEqualTo("GUIDANCE_ONLY");

        var legacyEx = legacyNode.get("days").get("1").get("exercises").get(0);
        assertThat(legacyEx.get("name").asText()).isEqualTo("Legacy Plank");
        assertThat(legacyEx.get("restSeconds").isNull()).isTrue();
        assertThat(legacyEx.get("loadUnit").isNull()).isTrue();
        assertThat(legacyEx.get("loadGuidance").isNull()).isTrue();
    }
}
