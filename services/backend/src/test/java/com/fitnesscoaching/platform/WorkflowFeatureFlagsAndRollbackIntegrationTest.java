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
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportCommandPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * WF-30 Feature Flags & Safe Rollback Drill (all workflow flags at safe default = false):
 * - Verifies capabilities endpoint reflects disabled flags and unsupported save = false.
 * - Verifies backend blocks new requests & in-flight/existing drafts when flags are disabled (no late domain writes).
 * - Verifies receipt replay contract and historical domain reads remain intact when AI flags are turned off.
 */
@SpringBootTest(properties = {
        "ai.exercise-image.enabled=false",
        "ai.workflow.dated-planner-enabled=false",
        "ai.workflow.plan-range-generate-enabled=false",
        "ai.workflow.inbody-extract-enabled=false",
        "ai.workflow.inbody-confirm-enabled=false",
        "ai.workflow.nutrition-meal-plan-enabled=false"
})
@ActiveProfiles("test")
class WorkflowFeatureFlagsAndRollbackIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf30_flags_rollback_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static {
        postgres.start();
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
    }

    @Autowired private AiWorkflowDraftController draftController;
    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private AiWorkflowCommandService commandService;
    @Autowired private MonthlyPlannerReadPort monthlyPlannerReadPort;
    @Autowired private com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService monthlyPlannerService;
    @Autowired private InbodyReportCommandPort inbodyReportCommandPort;
    @Autowired private JdbcTemplate jdbcTemplate;

    @Test
    void disabledFlagsExposeAccurateCapabilitiesBlockNewAndLateMutationsAndPreserveHistory() {
        UUID studentId = seedStudent();
        Jwt studentJwt = Jwt.withTokenValue("tok")
                .header("alg", "none")
                .subject(studentId.toString())
                .build();

        // 1. Capabilities endpoint reflects all flags false & unsupported save false
        var caps = draftController.getCapabilities(studentJwt).getBody();
        assertThat(caps).isNotNull();
        assertThat(caps.datedPlannerEnabled()).isFalse();
        assertThat(caps.planDayPatchSaveEnabled()).isFalse();
        assertThat(caps.planRangeCreateEnabled()).isFalse();
        assertThat(caps.planRangeSaveEnabled()).isFalse();
        assertThat(caps.inbodyExtractEnabled()).isFalse();
        assertThat(caps.inbodyConfirmSaveEnabled()).isFalse();
        assertThat(caps.nutritionMealPlanEnabled()).isFalse();
        assertThat(caps.nutritionMealPlanSaveEnabled()).isFalse();
        assertThat(caps.datedPlannerApplyEnabled()).isFalse();

        // 2. New NUTRITION_MEAL_PLAN turn is blocked at backend with WF_FEATURE_DISABLED (0 drafts created)
        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF30 Rollback Drill");
        var turn = conversationService.sendTurn(
                studentId, conv.conversationId(),
                "Lập thực đơn 7 ngày từ ngày mai", null, "wf30-turn-1");
        assertThat(turn.workflowDraftSummary()).isNull();

        // 3. Existing drafts (simulating pre-rollback in-flight/ready drafts) cannot trigger domain writes when flags are OFF
        Instant now = Instant.now();
        LocalDate contextToday = now.atZone(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).toLocalDate();
        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", contextToday, "MONDAY", now);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                contextToday.plusDays(1), contextToday.plusDays(4), tc, "3 ngày", "EXPLICIT_DAYS");

        var mealDraft = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.NUTRITION_MEAL_PLAN, WorkflowDraftStatus.DRAFT_READY,
                "wf30-meal-draft-1", null, null, tc, period, Map.of(),
                Map.of("days", Map.of(contextToday.plusDays(1).toString(), Map.of("meals", List.of()))),
                "Pre-rollback meal draft", List.of(), Map.of(), List.of(), Map.of(), null
        ));

        assertThatThrownBy(() -> commandService.clarifyDraft(studentId, mealDraft.draftId(),
                new ClarifyWorkflowDraftRequest(1, "wf30-reval-off", "REVALIDATE_NUTRITION_MEAL_PLAN", Map.of())))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_FEATURE_DISABLED"));

        assertThatThrownBy(() -> commandService.decideDraft(studentId, mealDraft.draftId(),
                new WorkflowDecisionRequest(1, "wf30-meal-accept-off", DecisionAction.ACCEPT, null)))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_FEATURE_DISABLED"));

        var inbodyDraft = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.INBODY_EXTRACT, WorkflowDraftStatus.DRAFT_READY,
                "wf30-inbody-draft-1", null, null, tc, null, Map.of(),
                Map.of("mergedFields", Map.of("weightKg", "70.0")),
                "Pre-rollback InBody draft", List.of(), Map.of(), List.of(), Map.of(), null
        ));
        assertThatThrownBy(() -> commandService.decideDraft(studentId, inbodyDraft.draftId(),
                new WorkflowDecisionRequest(1, "wf30-inbody-accept-off", DecisionAction.ACCEPT, "INBODY_NEW_VERSION")))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_FEATURE_DISABLED"));

        // 4. Receipt replay still obeys contract on PATCH while flags are off
        var patchDraft = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.PLAN_DAY_PATCH, WorkflowDraftStatus.DRAFT_READY,
                "wf30-patch-draft-1", null, null, tc, period, Map.of(),
                Map.of("targetDayKey", "1"),
                "Pre-rollback patch draft", List.of(), Map.of(), List.of(), Map.of(), null
        ));
        var original = org.springframework.test.util.ReflectionTestUtils.getField(commandService,"plannerWrites");
        int committed;
        try {
            org.springframework.test.util.ReflectionTestUtils.setField(commandService,"plannerWrites",new com.fitnesscoaching.platform.modules.ai.application.service.PlannerWritePolicy(true,false));
            committed = commandService.patchDraft(studentId, patchDraft.draftId(),
                    new PatchWorkflowDraftRequest(1, "wf30-replay-key-1", "EDIT_SUMMARY", Map.of("summary", "Updated"))).revision();
        } finally {
            org.springframework.test.util.ReflectionTestUtils.setField(commandService,"plannerWrites",original);
        }
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> commandService.patchDraft(studentId,patchDraft.draftId(),
                new PatchWorkflowDraftRequest(committed,"wf30-new-key","EDIT_SUMMARY",Map.of("summary","Cannot write"))))
                .isInstanceOf(com.fitnesscoaching.platform.common.exception.AiWorkflowException.class);
        var replay1 = commandService.patchDraft(studentId, patchDraft.draftId(),
                new PatchWorkflowDraftRequest(1, "wf30-replay-key-1", "EDIT_SUMMARY", Map.of("summary", "Updated")));
        assertThat(replay1.revision()).isEqualTo(committed);

        // 5. Historical domain data remains readable when all AI workflow flags are disabled
        UUID legacyTplId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.monthly_planner_templates (id, owner_id, name, version, days, updated_at)
                VALUES (?, ?, 'Saved Legacy Plan', 1, CAST('{"days":{"1":{"exercises":[]}}}' AS jsonb), now())
                """, legacyTplId, studentId);
        var tplOpt = monthlyPlannerReadPort.findOwnedTemplate(studentId, legacyTplId);
        assertThat(tplOpt).isPresent();
        assertThat(tplOpt.get().name()).isEqualTo("Saved Legacy Plan");

        UUID inbodyId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.inbody_reports (id, owner_id, version, fields, history, saved_at)
                VALUES (?, ?, 1, CAST('{"weightKg":"70.5"}' AS jsonb), CAST('[]' AS jsonb), now())
                """, inbodyId, studentId);
        var latestInbody = inbodyReportCommandPort.latestReport(studentId);
        assertThat(latestInbody).isNotNull();
        assertThat(latestInbody.version()).isEqualTo(1L);

        // 6. DATED_RANGE Apply is enforced OFF at backend when dated-planner-apply-enabled=false
        UUID datedTplId = UUID.randomUUID();
        LocalDate tomorrow = contextToday.plusDays(1);
        jdbcTemplate.update("""
                INSERT INTO fitness.monthly_planner_templates
                (id, owner_id, name, version, days, schema_version, template_kind, start_date, end_exclusive, timezone, updated_at)
                VALUES (?, ?, 'Dated Off Test', 1, CAST('{"days":{}}' AS jsonb), 2, 'DATED_RANGE', ?, ?, 'Asia/Ho_Chi_Minh', now())
                """, datedTplId, studentId, tomorrow, tomorrow.plusDays(3));
        assertThatThrownBy(() -> monthlyPlannerService.apply(studentId, datedTplId,
                new com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Apply(
                        0L, 1L, java.time.YearMonth.from(tomorrow).toString(), "Asia/Ho_Chi_Minh", "wf30-dated-apply-off",
                        0L, Map.of(java.time.YearMonth.from(tomorrow).toString(), 0L), "FULL_RANGE")))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class)
                .satisfies(ex -> assertThat(((org.springframework.web.server.ResponseStatusException) ex).getStatusCode().value()).isEqualTo(503));
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=?",
                Integer.class, studentId)).isZero();
    }

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF30 Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf30-" + id + "@fit.local");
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
}
