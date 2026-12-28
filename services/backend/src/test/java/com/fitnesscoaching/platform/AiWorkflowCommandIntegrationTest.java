package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiWorkflowErasure;
import com.fitnesscoaching.platform.modules.ai.application.port.in.CreateF01AiRunCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentDateResolver;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentResolvedPeriod;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentTimeContext;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentTimeContextResolver;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.CommandOperationType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.OperationCompletionOutcome;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.OperationCompletionResult;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowCommandResponse;
import com.fitnesscoaching.platform.modules.ai.domain.AiRun;
import com.fitnesscoaching.platform.modules.ai.domain.AiRunStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CreateWorkflowDraftCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowAcceptHandler;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureService;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureWorker;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutPlanQueryUseCase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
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
import org.springframework.transaction.PlatformTransactionManager;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.is;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "account.erasure.worker-enabled=false",
        "account.erasure.request-enabled=true",
        "ai.workflow.dated-planner-enabled=true",
        "ai.workflow.plan-range-generate-enabled=true",
        "ai.agent.v4.enabled=true",
        "app.scheduling.enabled=false"
})
class AiWorkflowCommandIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf08_commands_it")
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

    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private PlatformTransactionManager transactionManager;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MockMvc mockMvc;
    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private AiWorkflowCommandService commandService;
    @Autowired private AiRunF01UseCase aiRunUseCase;
    @Autowired private AiRunRepository aiRunRepository;
    @Autowired private AccountErasureService accountErasureService;
    @Autowired private AccountErasureWorker accountErasureWorker;
    @Autowired private AiWorkflowErasure workflowErasure;
    @Autowired private ObjectProvider<AgentTimeContextResolver> timeContextResolverProvider;
    @Autowired private ObjectProvider<AccountErasureFence> erasureFenceProvider;
    @Autowired private ObjectProvider<CurrentUserQuery> currentUserQueryProvider;
    @Autowired private ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider;
    @Autowired private ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider;
    @Autowired private ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider;
    @Autowired private ObjectProvider<WorkoutPlanQueryUseCase> workoutPlanQueryProvider;
    @Autowired private ObjectProvider<AuditService> auditServiceProvider;

    @BeforeEach
    void cleanWorkflowTables() {
        jdbcTemplate.execute("DELETE FROM fitness.ai_workflow_command_receipts");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversation_contexts");
        jdbcTemplate.execute("DELETE FROM fitness.ai_workflow_draft_revisions");
        jdbcTemplate.execute("UPDATE fitness.ai_conversation_turns SET workflow_draft_id = NULL");
        jdbcTemplate.execute("DELETE FROM fitness.ai_workflow_drafts");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversation_turns");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversations");
        jdbcTemplate.execute("DELETE FROM fitness.monthly_planner_templates");
        jdbcTemplate.execute("DELETE FROM fitness.monthly_planner_months");
        jdbcTemplate.execute("DELETE FROM fitness.inbody_reports");
    }

    private UUID createStudent(String email) {
        UUID userId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'Student User', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, userId, email + "-" + userId);
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", userId);
        jdbcTemplate.update("INSERT INTO fitness.student_profiles (user_id, created_at, updated_at) VALUES (?, clock_timestamp(), clock_timestamp())", userId);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                """, userId, userId);
        return userId;
    }

    private UUID createSelfDirectedPeriod(UUID studentId) {
        UUID periodId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_periods (id, student_id, mode, started_at, created_by)
                VALUES (?, ?, 'SELF_DIRECTED', clock_timestamp() - interval '1 day', ?)
                """, periodId, studentId, studentId);
        return periodId;
    }

    private UUID createTrainerWithActiveCoaching(UUID studentId, String trainerEmail) {
        UUID trainerId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'Trainer User', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, trainerId, trainerEmail + "-" + trainerId);
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", trainerId);
        jdbcTemplate.update("""
                INSERT INTO fitness.trainer_profiles (user_id, verification_status, verified_at, is_accepting_students, created_at, updated_at)
                VALUES (?, 'VERIFIED', clock_timestamp(), true, clock_timestamp(), clock_timestamp())
                """, trainerId);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'TRAINER'
                """, trainerId, trainerId);
        UUID relId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_relationships
                    (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at)
                VALUES (?, ?, ?, 'ACTIVE', ?, clock_timestamp() - interval '2 days',
                        clock_timestamp() - interval '2 days', clock_timestamp() - interval '2 days')
                """, relId, studentId, trainerId, studentId);
        UUID periodId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_periods
                    (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, created_by)
                VALUES (?, ?, 'HUMAN_COACH', ?, ?, clock_timestamp() - interval '2 days', ?)
                """, periodId, studentId, relId, trainerId, trainerId);
        jdbcTemplate.update("""
                INSERT INTO fitness.data_sharing_permissions
                    (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by)
                VALUES (?, ?, ?, ?, 'WORKOUT_PLAN', 'ALLOW', 'MANAGE'::fitness.data_access_level,
                        clock_timestamp() - interval '1 day', ?)
                """, UUID.randomUUID(), relId, studentId, trainerId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.data_sharing_permissions
                    (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by)
                VALUES (?, ?, ?, ?, 'WORKOUT_HISTORY', 'ALLOW', 'VIEW'::fitness.data_access_level,
                        clock_timestamp() - interval '1 day', ?)
                """, UUID.randomUUID(), relId, studentId, trainerId, studentId);
        return trainerId;
    }

    private WorkflowDraftView createPlanPatchDraft(UUID actorId, UUID convId, String opKey) {
        Instant fixedNow = Instant.parse("2026-12-07T10:00:00Z");
        AgentTimeContext tc = new AgentTimeContext(
                fixedNow, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY", fixedNow);
        AgentResolvedPeriod period = new AgentDateResolver().resolve("ngày mai", tc);
        return draftService.createDraft(actorId, new CreateWorkflowDraftCommand(
                convId,
                WorkflowType.PLAN_DAY_PATCH,
                WorkflowDraftStatus.DRAFT_READY,
                opKey,
                null,
                null,
                tc,
                period,
                Map.of(),
                Map.of("targetDayKey", "8", "addedExercise", Map.of(
                        "source", "CUSTOM", "displayName", "Bulgarian Split Squat", "sets", "3", "time", "18:00")),
                "Initial patch draft",
                List.of(),
                null,
                List.of(),
                Map.of(),
                null
        ));
    }

    @Test
    void v4ChatCommandsRequirePendingTurnAndRunningRunButCompletedReceiptsRemainReplayable() {
        UUID actor = createStudent("wf-v4-run@fit.local");
        createSelfDirectedPeriod(actor);
        UUID conv = conversationService.createConversation(actor, "STUDENT", actor, "V4 command").conversationId();
        var draft = createPlanPatchDraft(actor, conv, "v4-run-draft");
        for (int index = 1; index <= 3; index++) {
            UUID turn = UUID.randomUUID();
            AiRun run = aiRunUseCase.createF01Run(actor, new CreateF01AiRunCommand(
                    "Update draft", "vi", null, UUID.randomUUID(), actor, false));
            aiRunUseCase.transitionRunStatus(run.id(), AiRunStatus.QUEUED, AiRunStatus.RUNNING, Instant.now(), null);
            String key = index == 3 ? null : "operation-" + index;
            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_conversation_turns
                        (id,conversation_id,turn_index,operation_key,ai_run_id,user_message,status)
                    VALUES (?,?,?,?,?,'Update draft',?)
                    """, turn, conv, index, key, run.id(), index == 1 ? "CANCELLED" : "PENDING");
            if (index == 2) aiRunRepository.transitionStatus(
                    run.id(), AiRunStatus.RUNNING, AiRunStatus.CANCELLED, null, Instant.now());
            var request = new PatchWorkflowDraftRequest(1, "chat:" + (key == null ? turn : key),
                    "EDIT", Map.of("targetDayKey", "9"));
            if (index < 3) {
                assertThatThrownBy(() -> commandService.patchDraft(actor, draft.draftId(), request))
                        .isInstanceOf(AiWorkflowException.class)
                        .extracting("errorCode").isEqualTo("WF_LATE_COMPLETION_DISCARDED");
                assertThat(draftService.getDraft(actor, draft.draftId(), null).revision()).isEqualTo(1);
            } else {
                assertThat(commandService.patchDraft(actor, draft.draftId(), request).revision()).isEqualTo(2);
                assertThat(jdbcTemplate.queryForObject("""
                        SELECT ai_run_id FROM fitness.ai_workflow_command_receipts
                        WHERE actor_id = ? AND command_key = ?
                        """, UUID.class, actor, request.commandKey())).isEqualTo(run.id());
                jdbcTemplate.update("UPDATE fitness.ai_conversation_turns SET status='SUCCEEDED' WHERE id=?", turn);
                assertThat(commandService.patchDraft(actor, draft.draftId(), request).revision()).isEqualTo(2);
            }
        }
    }

    @Test
    void v4QuickTimeBatchRollsBackInvalidLastItemAndCommitsOneRevision() {
        UUID actor = createStudent("wf-v4-batch@fit.local");
        createSelfDirectedPeriod(actor);
        UUID conv = conversationService.createConversation(actor, "STUDENT", actor, "V4 batch").conversationId();
        Instant now = Instant.now();
        LocalDate start = LocalDate.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).plusDays(1);
        var time = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", start.minusDays(1),
                start.minusDays(1).getDayOfWeek().name(), now);
        var period = new AgentResolvedPeriod(AgentResolvedPeriod.Status.RESOLVED, start, start.plusDays(2),
                start.plusDays(1), 2, false, "2 days", "RANGE", null, null, List.of());
        var days = Map.of(start.toString(), Map.of("date", start.toString(), "exercises", List.of(Map.of("itemId", "a"))),
                start.plusDays(1).toString(), Map.of("date", start.plusDays(1).toString(), "exercises", List.of(Map.of("itemId", "b"))));
        var draft = draftService.createDraft(actor, new CreateWorkflowDraftCommand(conv, WorkflowType.PLAN_RANGE_CREATE,
                WorkflowDraftStatus.DRAFT_READY, "v4-time", null, null, time, period, Map.of(),
                Map.of("days", days), "Two days", List.of(), null, List.of(), Map.of(), null));
        java.util.function.BiFunction<LocalDate, String, Map<String, Object>> edit = (date, id) -> Map.of(
                "date", date.toString(), "exerciseOps", List.of(Map.of("op", "UPDATE_ITEM", "itemId", id, "time", "07:00")));
        var first = edit.apply(start, "a");
        var bad = new PatchWorkflowDraftRequest(1, "batch-invalid", "EDIT_PLAN_RANGE_DAY", Map.of(
                "rangeDayUpdates", List.of(first, edit.apply(start.plusDays(1), "unknown"))));
        assertThatThrownBy(() -> commandService.patchDraft(actor, draft.draftId(), bad)).isInstanceOf(AiWorkflowException.class);
        assertThat(draftService.getDraft(actor, draft.draftId(), null).revision()).isEqualTo(1);
        var valid = new PatchWorkflowDraftRequest(1, "batch-valid", "EDIT_PLAN_RANGE_DAY", Map.of(
                "rangeDayUpdates", List.of(first, edit.apply(start.plusDays(1), "b"))));
        var changed = commandService.patchDraft(actor, draft.draftId(), valid);
        assertThat(changed.revision()).isEqualTo(2);
        assertThat(changed.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        assertThat(changed.payload().get("days").toString()).contains("time=07:00");
        assertThat(commandService.patchDraft(actor, draft.draftId(), valid).revision()).isEqualTo(2);
    }

    @Test
    void patchValidForbiddenFieldsInbodySchemaAndDateReplayViaHttp() throws Exception {
        UUID studentId = createStudent("wf08-patch@fit.local");
        createSelfDirectedPeriod(studentId);
        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF-08 Patch");
        WorkflowDraftView planDraft = createPlanPatchDraft(studentId, conv.conversationId(), "create-plan-1");

        // 1. Forbidden key (status) -> 422 WF_VALIDATION_FAILED
        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", planDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "patch-forbidden-1",
                                  "patchType": "EDIT_EXERCISE",
                                  "changes": { "status": "SAVED_TO_LIBRARY" }
                                }
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errorCode", is("WF_VALIDATION_FAILED")));

        // 2. CUSTOM exercise with catalogExerciseId -> 422 WF_VALIDATION_FAILED
        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", planDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "patch-custom-id",
                                  "patchType": "EDIT_EXERCISE",
                                  "changes": {
                                    "addedExercise": {
                                      "source": "CUSTOM",
                                      "catalogExerciseId": "11111111-2222-4333-8444-555555555555",
                                      "displayName": "Squat"
                                    }
                                  }
                                }
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errorCode", is("WF_VALIDATION_FAILED")));

        // 3. Valid PATCH with relative date expression -> rev 2, 0 model calls
        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", planDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "patch-plan-ok-1",
                                  "patchType": "EDIT_EXERCISE",
                                  "changes": {
                                    "targetDateExpression": "ngày mai",
                                    "exerciseUpdates": { "sets": "4", "time": "19:00" }
                                  }
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revision", is(2)))
                .andExpect(jsonPath("$.status", is("DRAFT_READY")))
                .andExpect(jsonPath("$.payload.addedExercise.sets", is("4")))
                .andExpect(jsonPath("$.usage.modelCalls", is(0)));

        // 4. Retry same commandKey + body -> returns rev 2 without incrementing revision
        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", planDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "patch-plan-ok-1",
                                  "patchType": "EDIT_EXERCISE",
                                  "changes": {
                                    "targetDateExpression": "ngày mai",
                                    "exerciseUpdates": { "sets": "4", "time": "19:00" }
                                  }
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revision", is(2)));

        // 5. Same commandKey with different body -> 409 WF_COMMAND_CONFLICT
        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", planDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "patch-plan-ok-1",
                                  "patchType": "EDIT_EXERCISE",
                                  "changes": { "exerciseUpdates": { "sets": "5" } }
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.errorCode", is("WF_COMMAND_CONFLICT")));

        // 6. INBODY_EXTRACT PATCH: reject smmKg in userEditedFields, reject date mismatch on UPDATE_SAME_DATE, accept bodyFatPercent
        WorkflowDraftView inbodyDraft = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(),
                WorkflowType.INBODY_EXTRACT,
                WorkflowDraftStatus.DRAFT_READY,
                "create-inbody-1",
                null, null, null, null,
                Map.of("inbodyMeasuredDate", "2026-12-06"),
                Map.of("saveMode", "INBODY_NEW_VERSION",
                        "extractedFields", Map.of("measuredAt", "2026-12-07T09:00", "weightKg", "72.4")),
                "InBody OCR draft",
                List.of(), null, List.of(), Map.of(), null
        ));

        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", inbodyDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "patch-inbody-bad-key",
                                  "patchType": "EDIT_INBODY_FIELDS",
                                  "changes": { "userEditedFields": { "smmKg": "33.1" } }
                                }
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errorCode", is("WF_VALIDATION_FAILED")));

        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", inbodyDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "patch-inbody-bad-date",
                                  "patchType": "EDIT_INBODY_FIELDS",
                                  "changes": { "saveMode": "INBODY_UPDATE_SAME_DATE" }
                                }
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errorCode", is("WF_VALIDATION_FAILED")));

        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", inbodyDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "patch-inbody-ok",
                                  "patchType": "EDIT_INBODY_FIELDS",
                                  "changes": {
                                    "saveMode": "INBODY_NEW_VERSION",
                                    "userEditedFields": { "bodyFatPercent": "16.8" }
                                  }
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revision", is(2)))
                .andExpect(jsonPath("$.payload.userEditedFields.bodyFatPercent", is("16.8")));
    }

    @Test
    void concurrentPatchesHaveSingleWinnerAndCrossDraftSameCommandKeyConflicts() throws Exception {
        UUID studentId = createStudent("wf08-conc@fit.local");
        createSelfDirectedPeriod(studentId);
        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF-08 Conc");
        WorkflowDraftView draft1 = createPlanPatchDraft(studentId, conv.conversationId(), "conc-d1");
        WorkflowDraftView draft2 = createPlanPatchDraft(studentId, conv.conversationId(), "conc-d2");

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            // A. Two concurrent PATCHes on draft1 at expectedRevision=1 -> 1 winner, 1 WF_REVISION_CONFLICT
            CyclicBarrier b1 = new CyclicBarrier(2);
            Callable<Integer> c1 = () -> {
                b1.await(5, TimeUnit.SECONDS);
                return mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", draft1.draftId())
                                .with(jwt().jwt(j -> j.subject(studentId.toString())))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"expectedRevision":1,"commandKey":"race-1a","patchType":"EDIT","changes":{"targetDayKey":"9"}}
                                        """))
                        .andReturn().getResponse().getStatus();
            };
            Callable<Integer> c2 = () -> {
                b1.await(5, TimeUnit.SECONDS);
                return mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", draft1.draftId())
                                .with(jwt().jwt(j -> j.subject(studentId.toString())))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"expectedRevision":1,"commandKey":"race-1b","patchType":"EDIT","changes":{"targetDayKey":"10"}}
                                        """))
                        .andReturn().getResponse().getStatus();
            };
            Future<Integer> f1 = pool.submit(c1);
            Future<Integer> f2 = pool.submit(c2);
            assertThat(List.of(f1.get(10, TimeUnit.SECONDS), f2.get(10, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 409);

            // B. Same commandKey concurrently on two DIFFERENT drafts -> 1 succeeds, 1 gets 409 WF_COMMAND_CONFLICT
            CyclicBarrier b2 = new CyclicBarrier(2);
            Callable<Integer> d1Call = () -> {
                b2.await(5, TimeUnit.SECONDS);
                return mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", draft1.draftId())
                                .with(jwt().jwt(j -> j.subject(studentId.toString())))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"expectedRevision":2,"commandKey":"shared-cross-draft-key","patchType":"EDIT","changes":{"targetDayKey":"11"}}
                                        """))
                        .andReturn().getResponse().getStatus();
            };
            Callable<Integer> d2Call = () -> {
                b2.await(5, TimeUnit.SECONDS);
                return mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", draft2.draftId())
                                .with(jwt().jwt(j -> j.subject(studentId.toString())))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"expectedRevision":1,"commandKey":"shared-cross-draft-key","patchType":"EDIT","changes":{"targetDayKey":"12"}}
                                        """))
                        .andReturn().getResponse().getStatus();
            };
            Future<Integer> df1 = pool.submit(d1Call);
            Future<Integer> df2 = pool.submit(d2Call);
            assertThat(List.of(df1.get(10, TimeUnit.SECONDS), df2.get(10, TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(200, 409);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void clarifyValidatesOptionsAndDoesNotFabricateDraftReadyForRangeCreate() throws Exception {
        UUID studentId = createStudent("wf08-clarify@fit.local");
        createSelfDirectedPeriod(studentId);
        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF-08 Clarify");
        Instant fixedNow = Instant.parse("2026-12-07T10:00:00Z");
        AgentTimeContext tc = new AgentTimeContext(
                fixedNow, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY", fixedNow);
        AgentResolvedPeriod ambiguous = new AgentDateResolver().resolve("Lập giáo án 1 tháng", tc);
        assertThat(ambiguous.clarificationOptions()).isNotEmpty();
        var chosenOpt = ambiguous.clarificationOptions().getFirst();

        WorkflowDraftView rangeDraft = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(),
                WorkflowType.PLAN_RANGE_CREATE,
                WorkflowDraftStatus.NEEDS_INPUT,
                "create-range-clarify",
                null, null, tc, ambiguous,
                Map.of(), Map.of(),
                "Needs month start clarification",
                List.of("resolvedPeriod"),
                Map.of("type", "SELECT_PERIOD"),
                List.of(), Map.of(), null
        ));

        // 1. Arbitrary optionId rejected -> 422 WF_VALIDATION_FAILED
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/clarify", rangeDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "clarify-bad-opt",
                                  "clarificationType": "SELECT_PERIOD",
                                  "selection": { "optionId": "INVENTED_OPTION" }
                                }
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errorCode", is("WF_VALIDATION_FAILED")));

        // 2. Valid option -> records resolvedPeriod, keeps NEEDS_INPUT (no fake DRAFT_READY plan), 0 LLM calls
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/clarify", rangeDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "clarify-period-ok",
                                  "clarificationType": "SELECT_PERIOD",
                                  "selection": {
                                    "optionId": "%s",
                                    "startDate": "%s"
                                  }
                                }
                                """.formatted(chosenOpt.optionId(), chosenOpt.startDate())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revision", is(2)))
                .andExpect(jsonPath("$.status", is("NEEDS_INPUT")))
                .andExpect(jsonPath("$.operationStatus", is("GENERATOR_NOT_IMPLEMENTED")))
                .andExpect(jsonPath("$.resolvedPeriod.status", is("RESOLVED")))
                .andExpect(jsonPath("$.usage.modelCalls", is(0)));

        // 3. Stale expectedRevision -> 409 WF_REVISION_CONFLICT
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/clarify", rangeDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "expectedRevision": 1,
                                  "commandKey": "clarify-stale-rev",
                                  "clarificationType": "SELECT_PERIOD",
                                  "selection": { "optionId": "%s" }
                                }
                                """.formatted(chosenOpt.optionId())))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.errorCode", is("WF_REVISION_CONFLICT")));
    }

    @Test
    void decisionRejectCancelAcceptWithoutHandlerAndSourceConflict() throws Exception {
        UUID studentId = createStudent("wf08-decision@fit.local");
        createSelfDirectedPeriod(studentId);
        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF-08 Decision");

        // 1. REJECT -> terminal REJECTED, 0 domain rows, subsequent PATCH rejected, REJECT replay succeeds
        WorkflowDraftView draftReject = createPlanPatchDraft(studentId, conv.conversationId(), "dec-reject");
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draftReject.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedRevision":1,"commandKey":"cmd-reject-1","action":"REJECT"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("REJECTED")))
                .andExpect(jsonPath("$.usage.modelCalls", is(0)));

        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", draftReject.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedRevision":1,"commandKey":"patch-after-reject","patchType":"EDIT","changes":{"targetDayKey":"9"}}
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.errorCode", is("WF_INVALID_STATE_TRANSITION")));

        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draftReject.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedRevision":1,"commandKey":"cmd-reject-1","action":"REJECT"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("REJECTED")));

        // 2. Enabled handler still rejects a fabricated snapshot without a start date.
        WorkflowDraftView draftAccept = createPlanPatchDraft(studentId, conv.conversationId(), "dec-accept-disabled");
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draftAccept.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedRevision":1,"commandKey":"cmd-accept-disabled","action":"ACCEPT"}
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errorCode", is("WF_VALIDATION_FAILED")));

        // 2b. Disabled InBody and unvalidated range must both fail closed.
        WorkflowDraftView draftInbodyAccept = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.INBODY_EXTRACT, WorkflowDraftStatus.DRAFT_READY,
                "dec-accept-disabled-inbody", null, null, null, null, Map.of("inbodyReportVersion", 0),
                Map.of("extractedFields", Map.of("measuredAt", "2026-12-06T09:15", "weightKg", "70")),
                "Ready", List.of(), null, List.of(), Map.of(), null));
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draftInbodyAccept.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedRevision":1,"commandKey":"cmd-accept-inbody-disabled","action":"ACCEPT"}
                                """))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.errorCode", is("WF_FEATURE_DISABLED")));

        WorkflowDraftView draftPlanRangeNoHandler = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.PLAN_RANGE_CREATE, WorkflowDraftStatus.DRAFT_READY,
                "dec-accept-nohandler-planrange", null, null, null, null, Map.of(),
                Map.of("days", Map.of()), "Ready", List.of(), null, List.of(), Map.of(), null));
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draftPlanRangeNoHandler.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedRevision":1,"commandKey":"cmd-accept-nohandler","action":"ACCEPT"}
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errorCode", is("WF_VALIDATION_FAILED")));

        assertThat(draftService.getDraft(studentId, draftAccept.draftId(), null).status())
                .isEqualTo(WorkflowDraftStatus.DRAFT_READY);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class)).isZero();

        // 3. ACCEPT with stale sourceTemplateVersion -> 409 WF_SOURCE_VERSION_CONFLICT
        UUID tmplId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.monthly_planner_templates
                    (id, owner_id, name, version, days, updated_at)
                VALUES (?, ?, 'Template v2', 2, '{}'::jsonb, now())
                """, tmplId, studentId);
        WorkflowDraftView draftStaleSrc = draftService.createDraft(studentId, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.PLAN_DAY_PATCH, WorkflowDraftStatus.DRAFT_READY,
                "dec-stale-src", null, null, null, null,
                Map.of("sourceTemplateId", tmplId.toString(), "sourceTemplateVersion", 1),
                Map.of("targetDayKey", "8"), "Stale template ref", List.of(), null, List.of(), Map.of(), null
        ));
        mockMvc.perform(post("/api/v1/ai/workflows/drafts/{draftId}/decision", draftStaleSrc.draftId())
                        .with(jwt().jwt(j -> j.subject(studentId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedRevision":1,"commandKey":"cmd-accept-stale-src","action":"ACCEPT"}
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.errorCode", is("WF_SOURCE_VERSION_CONFLICT")));
    }

    @Test
    void testOnlyAcceptHandlerAtomicityRollbackAndReplay() {
        UUID studentId = createStudent("wf08-handler@fit.local");
        createSelfDirectedPeriod(studentId);
        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF-08 Handler");
        WorkflowDraftView draft = createPlanPatchDraft(studentId, conv.conversationId(), "handler-draft");

        AtomicInteger calls = new AtomicInteger();
        AtomicInteger shouldFail = new AtomicInteger(1);

        WorkflowAcceptHandler testHandler = new WorkflowAcceptHandler() {
            @Override
            public WorkflowType supportedType() {
                return WorkflowType.PLAN_DAY_PATCH;
            }

            @Override
            public Map<String, Object> accept(AcceptContext ctx) {
                calls.incrementAndGet();
                jdbcTemplate.update("""
                        INSERT INTO fitness.monthly_planner_templates
                            (id, owner_id, name, version, days, updated_at)
                        VALUES (?, ?, 'Test Saved Template', 1, '{}'::jsonb, now())
                        """, ctx.draftId(), ctx.actorId());
                if (shouldFail.get() == 1) {
                    throw new IllegalStateException("Simulated domain save failure");
                }
                return Map.of("templateId", ctx.draftId().toString(), "version", 1);
            }
        };

        AiWorkflowCommandService cmdWithHandler = new AiWorkflowCommandService(
                jdbcTemplate, transactionManager, objectMapper,
                Clock.systemUTC(), draftService, timeContextResolverProvider, List.of(testHandler)
        );

        // 1. Handler throws -> full rollback (no template saved, draft stays DRAFT_READY, no receipt)
        assertThatThrownBy(() -> cmdWithHandler.decideDraft(studentId, draft.draftId(),
                new com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest(
                        1, "cmd-handler-fail", com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction.ACCEPT, null)))
                .isInstanceOf(IllegalStateException.class);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class)).isZero();
        assertThat(draftService.getDraft(studentId, draft.draftId(), null).status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);

        // 2. Handler succeeds -> atomic commit + idempotent replay without calling handler twice or reporting stale
        shouldFail.set(0);
        calls.set(0);
        WorkflowCommandResponse ok = cmdWithHandler.decideDraft(studentId, draft.draftId(),
                new com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest(
                        1, "cmd-handler-ok", com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction.ACCEPT, null));
        assertThat(ok.status()).isEqualTo(WorkflowDraftStatus.SAVED_TO_LIBRARY);
        assertThat(ok.domainResult()).containsEntry("templateId", draft.draftId().toString());
        assertThat(calls.get()).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class)).isEqualTo(1);

        WorkflowCommandResponse replayed = cmdWithHandler.decideDraft(studentId, draft.draftId(),
                new com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest(
                        1, "cmd-handler-ok", com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction.ACCEPT, null));
        assertThat(replayed.status()).isEqualTo(WorkflowDraftStatus.SAVED_TO_LIBRARY);
        assertThat(calls.get()).isEqualTo(1);
    }

    @Test
    void replayBlockedAfterPermissionRevokedAndErasureCleansReceipts() throws Exception {
        UUID studentId = createStudent("wf08-revoke-student@fit.local");
        UUID trainerId = createTrainerWithActiveCoaching(studentId, "wf08-revoke-trainer@fit.local");
        var trainerConv = conversationService.createConversation(trainerId, "TRAINER", studentId, "Trainer Draft");
        WorkflowDraftView trainerDraft = createPlanPatchDraft(trainerId, trainerConv.conversationId(), "trainer-draft-1");

        // Trainer executes PATCH -> succeeds and writes receipt
        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", trainerDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(trainerId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedRevision":1,"commandKey":"trainer-patch-1","patchType":"EDIT","changes":{"targetDayKey":"10"}}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revision", is(2)));

        // Revoke coaching authority -> replay with same commandKey MUST return 403, NOT cached receipt
        jdbcTemplate.update("""
                UPDATE fitness.coaching_periods
                SET ended_at = clock_timestamp()
                WHERE student_id = ? AND trainer_id = ?
                """, studentId, trainerId);

        mockMvc.perform(patch("/api/v1/ai/workflows/drafts/{draftId}", trainerDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(trainerId.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"expectedRevision":1,"commandKey":"trainer-patch-1","patchType":"EDIT","changes":{"targetDayKey":"10"}}
                                """))
                .andExpect(status().isForbidden());

        // Erasure cleans ai_workflow_command_receipts for erased account
        byte[] statusKeyBytes = new byte[32];
        new java.security.SecureRandom().nextBytes(statusKeyBytes);
        String statusKey = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(statusKeyBytes);
        accountErasureService.request(trainerId, UUID.randomUUID(), statusKey);
        assertThat(accountErasureWorker.processOne()).isTrue();

        Integer remainingReceipts = jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.ai_workflow_command_receipts WHERE actor_id = ? OR draft_id = ?",
                Integer.class, trainerId, trainerDraft.draftId());
        assertThat(remainingReceipts).isZero();
    }

    @Test
    void inFlightOperationLateCompletionCrashRecoveryAndRestartResume() {
        UUID studentId = createStudent("wf08-inflight@fit.local");
        createSelfDirectedPeriod(studentId);
        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF-08 InFlight");
        WorkflowDraftView draft = createPlanPatchDraft(studentId, conv.conversationId(), "inflight-draft");
        AiRun run1 = aiRunUseCase.createF01Run(studentId, new CreateF01AiRunCommand(
                "Clarify plan", "vi", null, UUID.randomUUID(), studentId, false));

        // 1. Start IN_FLIGHT -> retry returns IN_FLIGHT without restarting
        WorkflowCommandResponse started = commandService.startInFlightOperation(
                studentId, draft.draftId(), "inflight-cmd-1", 1,
                CommandOperationType.CLARIFY, Map.of("step", "gen"), run1.id());
        assertThat(started.operationStatus()).isEqualTo("IN_FLIGHT");

        WorkflowCommandResponse retried = commandService.startInFlightOperation(
                studentId, draft.draftId(), "inflight-cmd-1", 1,
                CommandOperationType.CLARIFY, Map.of("step", "gen"), run1.id());
        assertThat(retried.operationStatus()).isEqualTo("IN_FLIGHT");

        // 2. User cancels draft while external call is running -> late completion is discarded
        commandService.decideDraft(studentId, draft.draftId(),
                new com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest(
                        1, "cancel-while-running",
                        com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction.CANCEL, null));

        OperationCompletionResult lateResult = commandService.completeInFlightOperation(
                studentId, draft.draftId(), "inflight-cmd-1", CommandOperationType.CLARIFY, 1, run1.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "20"),
                "Late result", List.of(), null, List.of());
        assertThat(lateResult.outcome()).isEqualTo(OperationCompletionOutcome.DISCARDED_LATE);
        assertThat(lateResult.reasonCode()).isEqualTo("WF_LATE_COMPLETION_DISCARDED");
        assertThat(draftService.getDraft(studentId, draft.draftId(), null).status()).isEqualTo(WorkflowDraftStatus.CANCELLED);

        // 3. Crash recovery marks stale IN_FLIGHT receipts FAILED; old worker returning afterwards MUST NOT write
        WorkflowDraftView draft2 = createPlanPatchDraft(studentId, conv.conversationId(), "inflight-draft-2");
        AiRun run2 = aiRunUseCase.createF01Run(studentId, new CreateF01AiRunCommand(
                "Clarify plan 2", "vi", null, UUID.randomUUID(), studentId, false));
        commandService.startInFlightOperation(
                studentId, draft2.draftId(), "inflight-stale-cmd", 1,
                CommandOperationType.CLARIFY, Map.of("step", "gen2"), run2.id());
        jdbcTemplate.update("""
                UPDATE fitness.ai_workflow_command_receipts
                SET updated_at = now() - interval '10 minutes'
                WHERE command_key = 'inflight-stale-cmd'
                """);
        int recovered = commandService.recoverStaleInFlightOperations(Duration.ofMinutes(5));
        assertThat(recovered).isEqualTo(1);

        OperationCompletionResult afterRecover = commandService.completeInFlightOperation(
                studentId, draft2.draftId(), "inflight-stale-cmd", CommandOperationType.CLARIFY, 1, run2.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "22"),
                "Stale worker", List.of(), null, List.of());
        assertThat(afterRecover.outcome()).isEqualTo(OperationCompletionOutcome.DISCARDED_LATE);
        assertThat(afterRecover.reasonCode()).isEqualTo("WF_OPERATION_INTERRUPTED");
        assertThat(draftService.getDraft(studentId, draft2.draftId(), null).revision()).isEqualTo(1);

        assertThatThrownBy(() -> commandService.startInFlightOperation(
                studentId, draft2.draftId(), "inflight-stale-cmd", 1,
                CommandOperationType.CLARIFY, Map.of("step", "gen2"), run2.id()))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("exceeded timeout");

        // 4. Resume / replay using a brand-new service instance (simulating restart)
        AiWorkflowDraftService freshDraftService = new AiWorkflowDraftService(
                jdbcTemplate, transactionManager, objectMapper, Clock.systemUTC(), aiRunRepository,
                erasureFenceProvider, currentUserQueryProvider, coachingContextQueryProvider,
                coachingAuthorityQueryProvider, exerciseImageMediaPortProvider, workoutPlanQueryProvider,
                auditServiceProvider, 0L
        );
        AiWorkflowCommandService freshCommandService = new AiWorkflowCommandService(
                jdbcTemplate, transactionManager, objectMapper, Clock.systemUTC(),
                freshDraftService, timeContextResolverProvider, List.of()
        );
        WorkflowCommandResponse resumedReplay = freshCommandService.decideDraft(studentId, draft.draftId(),
                new com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest(
                        1, "cancel-while-running",
                        com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction.CANCEL, null));
        assertThat(resumedReplay.status()).isEqualTo(WorkflowDraftStatus.CANCELLED);
        assertThat(freshDraftService.getDraft(studentId, draft.draftId(), null).status()).isEqualTo(WorkflowDraftStatus.CANCELLED);
    }

    @Test
    void inFlightOperationBindingAiRunExpiryAndIdempotentCompletionGuards() {
        UUID studentA = createStudent("wf08-hard-a@fit.local");
        UUID studentB = createStudent("wf08-hard-b@fit.local");
        createSelfDirectedPeriod(studentA);
        createSelfDirectedPeriod(studentB);
        var convA = conversationService.createConversation(studentA, "STUDENT", studentA, "Hardening A");
        WorkflowDraftView draftA = createPlanPatchDraft(studentA, convA.conversationId(), "hard-a");
        WorkflowDraftView draftB = createPlanPatchDraft(studentA, convA.conversationId(), "hard-b");

        AiRun runA = aiRunUseCase.createF01Run(studentA, new CreateF01AiRunCommand(
                "Generate clarify", "vi", null, UUID.randomUUID(), studentA, false));
        AiRun runOtherActor = aiRunUseCase.createF01Run(studentB, new CreateF01AiRunCommand(
                "Other actor run", "vi", null, UUID.randomUUID(), studentB, false));

        // 1. AiRun belonging to another actor/subject is rejected on start
        assertThatThrownBy(() -> commandService.startInFlightOperation(
                studentA, draftA.draftId(), "other-actor-run", 1,
                CommandOperationType.CLARIFY, Map.of("step", "x"), runOtherActor.id()))
                .isInstanceOf(AiWorkflowException.class)
                .extracting(e -> ((AiWorkflowException) e).getErrorCode())
                .isEqualTo("WF_ACCESS_DENIED");

        // 2. Start CLARIFY on draftA with runA
        commandService.startInFlightOperation(
                studentA, draftA.draftId(), "bind-cmd-1", 1,
                CommandOperationType.CLARIFY, Map.of("step", "gen"), runA.id());

        // 3. Complete on draftB using draftA's commandKey -> 409 WF_COMMAND_CONFLICT; draftA receipt & both drafts untouched
        assertThatThrownBy(() -> commandService.completeInFlightOperation(
                studentA, draftB.draftId(), "bind-cmd-1", CommandOperationType.CLARIFY, 1, runA.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "15"),
                null, List.of(), null, List.of()))
                .isInstanceOf(AiWorkflowException.class)
                .extracting(e -> ((AiWorkflowException) e).getErrorCode())
                .isEqualTo("WF_COMMAND_CONFLICT");
        assertThat(draftService.getDraft(studentA, draftA.draftId(), null).revision()).isEqualTo(1);
        assertThat(draftService.getDraft(studentA, draftB.draftId(), null).revision()).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM fitness.ai_workflow_command_receipts WHERE command_key = 'bind-cmd-1'",
                String.class)).isEqualTo("IN_FLIGHT");

        // 4. Wrong expectedBaseRevision, wrong operationType, wrong aiRunId -> 409 WF_COMMAND_CONFLICT
        assertThatThrownBy(() -> commandService.completeInFlightOperation(
                studentA, draftA.draftId(), "bind-cmd-1", CommandOperationType.CLARIFY, 2, runA.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "15"),
                null, List.of(), null, List.of()))
                .isInstanceOf(AiWorkflowException.class)
                .extracting(e -> ((AiWorkflowException) e).getErrorCode())
                .isEqualTo("WF_COMMAND_CONFLICT");

        assertThatThrownBy(() -> commandService.completeInFlightOperation(
                studentA, draftA.draftId(), "bind-cmd-1", CommandOperationType.PATCH, 1, runA.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "15"),
                null, List.of(), null, List.of()))
                .isInstanceOf(AiWorkflowException.class)
                .extracting(e -> ((AiWorkflowException) e).getErrorCode())
                .isEqualTo("WF_COMMAND_CONFLICT");

        assertThatThrownBy(() -> commandService.completeInFlightOperation(
                studentA, draftA.draftId(), "bind-cmd-1", CommandOperationType.CLARIFY, 1, UUID.randomUUID(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "15"),
                null, List.of(), null, List.of()))
                .isInstanceOf(AiWorkflowException.class)
                .extracting(e -> ((AiWorkflowException) e).getErrorCode())
                .isEqualTo("WF_COMMAND_CONFLICT");

        // 5. Generic completion trying DRAFT_READY with missingData -> 422 WF_VALIDATION_FAILED (no fake ready)
        assertThatThrownBy(() -> commandService.completeInFlightOperation(
                studentA, draftA.draftId(), "bind-cmd-1", CommandOperationType.CLARIFY, 1, runA.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "15"),
                null, List.of("sourceTemplate"), null, List.of()))
                .isInstanceOf(AiWorkflowException.class)
                .extracting(e -> ((AiWorkflowException) e).getErrorCode())
                .isEqualTo("WF_VALIDATION_FAILED");

        // 6. Valid positive completion + idempotent retry does NOT increment revision twice
        OperationCompletionResult applied = commandService.completeInFlightOperation(
                studentA, draftA.draftId(), "bind-cmd-1", CommandOperationType.CLARIFY, 1, runA.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "15"),
                "Clarified by AI", List.of(), null, List.of());
        assertThat(applied.outcome()).isEqualTo(OperationCompletionOutcome.APPLIED);
        assertThat(applied.revision()).isEqualTo(2);

        OperationCompletionResult replayed = commandService.completeInFlightOperation(
                studentA, draftA.draftId(), "bind-cmd-1", CommandOperationType.CLARIFY, 1, runA.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "15"),
                "Clarified by AI", List.of(), null, List.of());
        assertThat(replayed.outcome()).isEqualTo(OperationCompletionOutcome.ALREADY_COMPLETED);
        assertThat(draftService.getDraft(studentA, draftA.draftId(), null).revision()).isEqualTo(2);

        // 7. PATCH in-flight allows aiRunId=null; AiRun invalidated (CANCELLED/FAILED/REJECTED_BY_VALIDATOR) blocks completion
        commandService.startInFlightOperation(
                studentA, draftB.draftId(), "patch-null-run", 1,
                CommandOperationType.PATCH, Map.of("targetDayKey", "16"), null);
        OperationCompletionResult patchOk = commandService.completeInFlightOperation(
                studentA, draftB.draftId(), "patch-null-run", CommandOperationType.PATCH, 1, null,
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "16"),
                "Patched", List.of(), null, List.of());
        assertThat(patchOk.outcome()).isEqualTo(OperationCompletionOutcome.APPLIED);

        AiRun cancelledRun = aiRunUseCase.createF01Run(studentA, new CreateF01AiRunCommand(
                "Will cancel", "vi", null, UUID.randomUUID(), studentA, false));
        commandService.startInFlightOperation(
                studentA, draftB.draftId(), "cancelled-run-cmd", 2,
                CommandOperationType.CLARIFY, Map.of("step", "c"), cancelledRun.id());
        aiRunRepository.transitionStatus(cancelledRun.id(), AiRunStatus.QUEUED, AiRunStatus.CANCELLED, null, Instant.now());

        OperationCompletionResult discardedCancelled = commandService.completeInFlightOperation(
                studentA, draftB.draftId(), "cancelled-run-cmd", CommandOperationType.CLARIFY, 2, cancelledRun.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "17"),
                null, List.of(), null, List.of());
        assertThat(discardedCancelled.outcome()).isEqualTo(OperationCompletionOutcome.DISCARDED_LATE);
        assertThat(draftService.getDraft(studentA, draftB.draftId(), null).revision()).isEqualTo(2);
        assertThat(draftService.getDraft(studentA, draftB.draftId(), null).status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);

        // 8. Draft expires after start -> completion discarded with WF_DRAFT_EXPIRED
        AiRun expRun = aiRunUseCase.createF01Run(studentA, new CreateF01AiRunCommand(
                "Will expire", "vi", null, UUID.randomUUID(), studentA, false));
        commandService.startInFlightOperation(
                studentA, draftB.draftId(), "expired-draft-cmd", 2,
                CommandOperationType.CLARIFY, Map.of("step", "exp"), expRun.id());
        jdbcTemplate.update(
                "UPDATE fitness.ai_workflow_drafts SET expires_at = now() - interval '1 minute' WHERE id = ?",
                draftB.draftId());

        OperationCompletionResult expiredRes = commandService.completeInFlightOperation(
                studentA, draftB.draftId(), "expired-draft-cmd", CommandOperationType.CLARIFY, 2, expRun.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "18"),
                null, List.of(), null, List.of());
        assertThat(expiredRes.outcome()).isEqualTo(OperationCompletionOutcome.DISCARDED_LATE);
        assertThat(expiredRes.reasonCode()).isEqualTo("WF_DRAFT_EXPIRED");
        assertThat(draftService.getDraft(studentA, draftB.draftId(), null).revision()).isEqualTo(2);
    }

    @Test
    void inFlightCompletionConcurrentWithPatchAndPermissionRevocation() throws Exception {
        UUID student = createStudent("wf08-race-s@fit.local");
        UUID trainer = createTrainerWithActiveCoaching(student, "wf08-race-t@fit.local");
        var trainerConv = conversationService.createConversation(trainer, "TRAINER", student, "Race Conv");
        WorkflowDraftView tDraft1 = createPlanPatchDraft(trainer, trainerConv.conversationId(), "race-t1");
        WorkflowDraftView tDraft2 = createPlanPatchDraft(trainer, trainerConv.conversationId(), "race-t2");

        // 1. Concurrent completeInFlightOperation vs PATCH on tDraft1 -> consistent outcome, no overwrite
        AiRun run1 = aiRunUseCase.createF01Run(trainer, new CreateF01AiRunCommand(
                "Race run", "vi", null, UUID.randomUUID(), student, false));
        commandService.startInFlightOperation(
                trainer, tDraft1.draftId(), "race-complete-cmd", 1,
                CommandOperationType.CLARIFY, Map.of("step", "r1"), run1.id());

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CyclicBarrier barrier = new CyclicBarrier(2);
            Future<String> compFuture = pool.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                OperationCompletionResult res = commandService.completeInFlightOperation(
                        trainer, tDraft1.draftId(), "race-complete-cmd", CommandOperationType.CLARIFY, 1, run1.id(),
                        WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "21"),
                        "Completed", List.of(), null, List.of());
                return res.outcome().name();
            });
            Future<String> patchFuture = pool.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                try {
                    commandService.patchDraft(trainer, tDraft1.draftId(),
                            new PatchWorkflowDraftRequest(1, "race-patch-cmd", "EDIT", Map.of("targetDayKey", "22")));
                    return "PATCHED";
                } catch (AiWorkflowException ex) {
                    return ex.getErrorCode();
                }
            });

            String compOut = compFuture.get(10, TimeUnit.SECONDS);
            String patchOut = patchFuture.get(10, TimeUnit.SECONDS);
            assertThat(draftService.getDraft(trainer, tDraft1.draftId(), null).revision()).isEqualTo(2);
            if ("APPLIED".equals(compOut)) {
                assertThat(patchOut).isEqualTo("WF_REVISION_CONFLICT");
            } else {
                assertThat(compOut).isEqualTo("DISCARDED_LATE");
                assertThat(patchOut).isEqualTo("PATCHED");
            }
        } finally {
            pool.shutdownNow();
        }

        // 2. Permission revocation while external work is running -> completion throws 403 and does NOT write
        AiRun run2 = aiRunUseCase.createF01Run(trainer, new CreateF01AiRunCommand(
                "Revoke run", "vi", null, UUID.randomUUID(), student, false));
        commandService.startInFlightOperation(
                trainer, tDraft2.draftId(), "revoke-inflight-cmd", 1,
                CommandOperationType.CLARIFY, Map.of("step", "r2"), run2.id());

        jdbcTemplate.update(
                "UPDATE fitness.coaching_periods SET ended_at = clock_timestamp() WHERE student_id = ? AND trainer_id = ?",
                student, trainer);

        assertThatThrownBy(() -> commandService.completeInFlightOperation(
                trainer, tDraft2.draftId(), "revoke-inflight-cmd", CommandOperationType.CLARIFY, 1, run2.id(),
                WorkflowDraftStatus.DRAFT_READY, null, Map.of("targetDayKey", "25"),
                null, List.of(), null, List.of()))
                .isInstanceOf(AiWorkflowException.class)
                .extracting(e -> ((AiWorkflowException) e).getStatus().value())
                .isEqualTo(403);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT current_revision FROM fitness.ai_workflow_drafts WHERE id = ?",
                Integer.class, tDraft2.draftId())).isEqualTo(1);
    }
}
