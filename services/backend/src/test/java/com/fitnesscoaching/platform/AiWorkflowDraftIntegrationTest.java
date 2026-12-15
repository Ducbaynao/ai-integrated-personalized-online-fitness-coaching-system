package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiRunLifecycleConflictException;
import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.in.CreateF01AiRunCommand;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentDateResolver;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentResolvedPeriod;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentTimeContext;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CommitRevisionCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.ConversationContextType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.ConversationContextView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CreateWorkflowDraftCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.RecordConversationContextCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.domain.AiRun;
import com.fitnesscoaching.platform.modules.ai.domain.AiRunStatus;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingSharingUseCase;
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
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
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
        "app.scheduling.enabled=false"
})
class AiWorkflowDraftIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf07_drafts_it")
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
    @Autowired private TransactionTemplate txTemplate;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MockMvc mockMvc;
    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private AiRunF01UseCase aiRunUseCase;
    @Autowired private AiRunRepository aiRunRepository;
    @Autowired private ObjectProvider<AccountErasureFence> erasureFenceProvider;
    @Autowired private ObjectProvider<CurrentUserQuery> currentUserQueryProvider;
    @Autowired private ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider;
    @Autowired private ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider;
    @Autowired private ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider;
    @Autowired private ObjectProvider<WorkoutPlanQueryUseCase> workoutPlanQueryProvider;
    @Autowired private ObjectProvider<AuditService> auditServiceProvider;
    @Autowired private AccountErasureService accountErasureService;
    @Autowired private AccountErasureWorker accountErasureWorker;
    @Autowired private CoachingSharingUseCase sharingUseCase;

    private final AgentDateResolver dateResolver = new AgentDateResolver();

    @BeforeEach
    void cleanWorkflowTables() {
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversation_contexts");
        jdbcTemplate.execute("DELETE FROM fitness.ai_workflow_draft_revisions");
        jdbcTemplate.execute("UPDATE fitness.ai_conversation_turns SET workflow_draft_id = NULL");
        jdbcTemplate.execute("DELETE FROM fitness.ai_workflow_drafts");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversation_turns");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversations");
    }

    private UUID seedStudent(String timezone) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'Student', 'ACTIVE', 'vi-VN', ?, now(), now())
                """, id, id + "@fit.local", timezone);
        jdbcTemplate.update("INSERT INTO fitness.student_profiles (user_id, created_at, updated_at) VALUES (?, clock_timestamp(), clock_timestamp())", id);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                """, id, id);
        return id;
    }

    private UUID seedVerifiedTrainer() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'Trainer', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, id + "@fit.local");
        jdbcTemplate.update("""
                INSERT INTO fitness.trainer_profiles (user_id, verification_status, verified_at, is_accepting_students, created_at, updated_at)
                VALUES (?, 'VERIFIED', clock_timestamp(), true, clock_timestamp(), clock_timestamp())
                """, id);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'TRAINER'
                """, id, id);
        return id;
    }

    private UUID seedMedia(UUID ownerId, String purpose, String scanStatus) {
        UUID mediaId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.media_files (
                    id, owner_user_id, storage_provider, bucket_name, object_key,
                    content_type, size_bytes, checksum_sha256, media_purpose, visibility, scan_status
                ) VALUES (?, ?, 'S3', 'test-bucket', ?, 'image/png', 128, ?, ?, 'PRIVATE', ?)
                """, mediaId, ownerId, "ai-exercise-images/" + ownerId + "/" + mediaId + ".png",
                "a".repeat(64), purpose, scanStatus);
        return mediaId;
    }

    private UUID seedTurn(UUID conversationId, int turnIndex, String userMessage, UUID mediaId) {
        UUID turnId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.ai_conversation_turns (
                    id, conversation_id, turn_index, operation_key, user_message, assistant_message,
                    result_type, reason_code, status, attached_media_id
                ) VALUES (?, ?, ?, ?, ?, 'Đã ghi nhận.', 'INFORMATION', 'NONE', 'SUCCEEDED', ?)
                """, turnId, conversationId, turnIndex, "turn-op-" + turnId, userMessage, mediaId);
        return turnId;
    }

    private AiWorkflowDraftService newServiceInstance(Clock clock) {
        var restarted = new AiWorkflowDraftService(
                jdbcTemplate,
                transactionManager,
                objectMapper,
                clock,
                aiRunRepository,
                erasureFenceProvider,
                currentUserQueryProvider,
                coachingContextQueryProvider,
                coachingAuthorityQueryProvider,
                exerciseImageMediaPortProvider,
                workoutPlanQueryProvider,
                auditServiceProvider,
                0L
        );
        org.springframework.test.util.ReflectionTestUtils.setField(restarted,"plannerWrites",
                new com.fitnesscoaching.platform.modules.ai.application.service.PlannerWritePolicy(true,true));
        return restarted;
    }

    private static String newStatusKey() {
        byte[] key = new byte[32];
        new java.security.SecureRandom().nextBytes(key);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(key);
    }

    @Test
    void schemaMigrationV85AndPersistentDraftRevisionRestartAndConversationLinkWorkEndToEnd() throws Exception {
        // Verify V85 tables exist cleanly
        List<String> tables = jdbcTemplate.queryForList("""
                SELECT table_name FROM information_schema.tables
                WHERE table_schema = 'fitness'
                  AND table_name IN ('ai_workflow_drafts', 'ai_workflow_draft_revisions', 'ai_conversation_contexts')
                ORDER BY table_name
                """, String.class);
        assertThat(tables).containsExactly("ai_conversation_contexts", "ai_workflow_draft_revisions", "ai_workflow_drafts");

        UUID student1 = seedStudent("Asia/Ho_Chi_Minh");
        var conv = conversationService.createConversation(student1, "STUDENT", student1, "WF-07 IT");

        // Legacy turn without draft remains readable with null workflowDraftSummary and null timeContext
        UUID legacyTurnId = seedTurn(conv.conversationId(), 1, "Câu hỏi cũ", null);
        var legacyDetail = conversationService.getConversation(student1, conv.conversationId());
        assertThat(legacyDetail.turns()).hasSize(1);
        assertThat(legacyDetail.turns().getFirst().timeContext()).isNull();
        assertThat(legacyDetail.turns().getFirst().workflowDraftSummary()).isNull();

        // Turn 2 with clean exercise image media and structured recognition context
        UUID mediaId = seedMedia(student1, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE, "CLEAN");
        UUID turn2Id = seedTurn(conv.conversationId(), 2, "Thêm bài này vào ngày mai", mediaId);
        String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest("img".getBytes(StandardCharsets.UTF_8)));

        ConversationContextView ctx = draftService.recordConversationContext(student1, new RecordConversationContextCommand(
                conv.conversationId(),
                turn2Id,
                ConversationContextType.EXERCISE_RECOGNITION,
                mediaId,
                sha,
                "vision-model-v1",
                "exercise-prompt-v2",
                "1.0.0",
                Map.of("predictedLabel", "Bulgarian Split Squat", "source", "CUSTOM", "decision", "SUPPORTED")
        ));
        assertThat(ctx.mediaId()).isEqualTo(mediaId);
        assertThat(ctx.sourceModelVersion()).isEqualTo("vision-model-v1");

        // Create draft revision 1 at 2026-12-07 23:30 +07:00
        AgentTimeContext tc1 = new AgentTimeContext(
                Instant.parse("2026-12-07T16:30:00Z"),
                "Asia/Ho_Chi_Minh",
                LocalDate.of(2026, 12, 7),
                "MONDAY",
                Instant.parse("2026-12-07T16:30:00Z")
        );
        AgentResolvedPeriod period1 = dateResolver.resolve("Thêm bài này vào ngày mai", tc1);

        WorkflowDraftView rev1 = draftService.createDraft(student1, new CreateWorkflowDraftCommand(
                conv.conversationId(),
                WorkflowType.PLAN_DAY_PATCH,
                WorkflowDraftStatus.DRAFT_READY,
                "create-op-1",
                turn2Id,
                null,
                tc1,
                period1,
                Map.of("sourceTemplateVersion", 3),
                Map.of("exercise", "Bulgarian Split Squat", "sets", 3),
                "Thêm vào ngày 2026-12-08.",
                List.of(),
                null,
                List.of("Chưa chọn giờ tập."),
                Map.of("mediaIds", List.of(mediaId.toString()), "contextIds", List.of(ctx.contextId().toString())),
                null
        ));
        assertThat(rev1.revision()).isEqualTo(1);
        assertThat(rev1.latestRevision()).isEqualTo(1);
        assertThat(rev1.resolvedPeriod().startDate()).isEqualTo(LocalDate.of(2026, 12, 8));

        // Conversation turn now exposes workflowDraftSummary via REST read
        mockMvc.perform(get("/api/v1/ai/conversations/" + conv.conversationId())
                        .with(jwt().jwt(j -> j.subject(student1.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.turns[0].workflowDraftSummary").value(nullValue()))
                .andExpect(jsonPath("$.turns[1].workflowDraftSummary.draftId", is(rev1.draftId().toString())))
                .andExpect(jsonPath("$.turns[1].workflowDraftSummary.draftType", is("PLAN_DAY_PATCH")))
                .andExpect(jsonPath("$.turns[1].workflowDraftSummary.revision", is(1)))
                .andExpect(jsonPath("$.turns[1].workflowDraftSummary.status", is("DRAFT_READY")));

        // Retry createDraft with same creationOperationKey does not duplicate draft
        WorkflowDraftView retryCreate = draftService.createDraft(student1, new CreateWorkflowDraftCommand(
                conv.conversationId(),
                WorkflowType.PLAN_DAY_PATCH,
                WorkflowDraftStatus.DRAFT_READY,
                "create-op-1",
                turn2Id,
                null,
                tc1,
                period1,
                Map.of("sourceTemplateVersion", 3),
                Map.of("exercise", "Bulgarian Split Squat", "sets", 3),
                "Thêm vào ngày 2026-12-08.",
                List.of(),
                null,
                List.of("Chưa chọn giờ tập."),
                Map.of("mediaIds", List.of(mediaId.toString()), "contextIds", List.of(ctx.contextId().toString())),
                null
        ));
        assertThat(retryCreate.draftId()).isEqualTo(rev1.draftId());
        assertThat(jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.ai_workflow_drafts WHERE conversation_id = ?",
                Integer.class, conv.conversationId())).isEqualTo(1);

        // Retry createDraft with same creationOperationKey but different content -> conflict
        assertThatThrownBy(() -> draftService.createDraft(student1, new CreateWorkflowDraftCommand(
                conv.conversationId(),
                WorkflowType.PLAN_DAY_PATCH,
                WorkflowDraftStatus.DRAFT_READY,
                "create-op-1",
                turn2Id,
                null,
                tc1,
                period1,
                Map.of("sourceTemplateVersion", 4),
                Map.of("exercise", "Squat", "sets", 4),
                "Khác nội dung",
                List.of(),
                null,
                List.of(),
                Map.of(),
                null
        ))).isInstanceOf(AiRunLifecycleConflictException.class);

        // Commit revision 2 on a later day (new service instance with later clock)
        AgentTimeContext tc2 = new AgentTimeContext(
                Instant.parse("2026-12-08T02:00:00Z"),
                "Asia/Ho_Chi_Minh",
                LocalDate.of(2026, 12, 8),
                "MONDAY",
                Instant.parse("2026-12-08T02:00:00Z")
        );
        AgentResolvedPeriod period2 = dateResolver.resolve("ngày mai", tc2);
        AiWorkflowDraftService restartedService = newServiceInstance(Clock.fixed(Instant.parse("2026-12-09T03:00:00Z"), ZoneOffset.UTC));

        WorkflowDraftView rev2 = restartedService.commitRevision(student1, new CommitRevisionCommand(
                rev1.draftId(),
                1,
                WorkflowDraftStatus.DRAFT_READY,
                WorkflowDraftStatus.DRAFT_READY,
                "commit-op-2",
                null,
                tc2,
                period2,
                Map.of("sourceTemplateVersion", 4),
                Map.of("exercise", "Bulgarian Split Squat", "sets", 4, "time", "18:00"),
                "Cập nhật 4 hiệp lúc 18:00 ngày 2026-12-09.",
                List.of(),
                null,
                List.of(),
                Map.of("mediaIds", List.of(mediaId.toString()), "contextIds", List.of(ctx.contextId().toString()))
        ));
        assertThat(rev2.revision()).isEqualTo(2);
        assertThat(rev2.latestRevision()).isEqualTo(2);
        assertThat(rev2.resolvedPeriod().startDate()).isEqualTo(LocalDate.of(2026, 12, 9));
        assertThat(rev2.sourceVersions()).containsEntry("sourceTemplateVersion", 4);

        // New instance reads revision 1 immutably (rev1 payload + rev1 period + rev1 sourceVersions + rev1 timeContext)
        WorkflowDraftView reloadedRev1 = restartedService.getDraft(student1, rev1.draftId(), 1);
        assertThat(reloadedRev1.revision()).isEqualTo(1);
        assertThat(reloadedRev1.latestRevision()).isEqualTo(2);
        assertThat(reloadedRev1.timeContext().localToday()).isEqualTo(LocalDate.of(2026, 12, 7));
        assertThat(reloadedRev1.resolvedPeriod().startDate()).isEqualTo(LocalDate.of(2026, 12, 8));
        assertThat(reloadedRev1.sourceVersions()).containsEntry("sourceTemplateVersion", 3);
        assertThat(reloadedRev1.payload()).containsEntry("sets", 3);

        // DB trigger blocks direct UPDATE on immutable revision rows
        assertThatThrownBy(() -> jdbcTemplate.update(
                "UPDATE fitness.ai_workflow_draft_revisions SET explanation = 'tampered' WHERE draft_id = ? AND revision = 1",
                rev1.draftId()
        )).isInstanceOf(DataAccessException.class);

        // Public read API returns latest revision by default, historical revision with ?revision=1, and lists drafts/contexts
        mockMvc.perform(get("/api/v1/ai/workflows/drafts/" + rev1.draftId())
                        .with(jwt().jwt(j -> j.subject(student1.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revision", is(2)))
                .andExpect(jsonPath("$.payload.sets", is(4)))
                .andExpect(jsonPath("$.resolvedPeriod.startDate", is("2026-12-09")))
                .andExpect(jsonPath("$.timeContext.localToday", is("2026-12-08")));

        mockMvc.perform(get("/api/v1/ai/workflows/drafts/" + rev1.draftId() + "?revision=1")
                        .with(jwt().jwt(j -> j.subject(student1.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.revision", is(1)))
                .andExpect(jsonPath("$.payload.sets", is(3)))
                .andExpect(jsonPath("$.resolvedPeriod.startDate", is("2026-12-08")))
                .andExpect(jsonPath("$.timeContext.localToday", is("2026-12-07")));

        mockMvc.perform(get("/api/v1/ai/workflows/conversations/" + conv.conversationId() + "/drafts")
                        .with(jwt().jwt(j -> j.subject(student1.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()", is(1)))
                .andExpect(jsonPath("$[0].revision", is(2)));

        mockMvc.perform(get("/api/v1/ai/workflows/conversations/" + conv.conversationId() + "/contexts")
                        .with(jwt().jwt(j -> j.subject(student1.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()", is(1)))
                .andExpect(jsonPath("$[0].context.predictedLabel", is("Bulgarian Split Squat")));

        // Verify domain business tables were NEVER touched by WF-07 persistence/resume
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_revisions", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_plans", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_session_logs", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items", Integer.class)).isZero();
    }

    @Test
    void concurrentCommitOnlyAllowsOneWinnerAndLateAiCompletionCannotOverwriteNewRevisionOrTerminalStatus() throws Exception {
        UUID student = seedStudent("Asia/Ho_Chi_Minh");
        var conv = conversationService.createConversation(student, "STUDENT", student, "Concurrency IT");
        WorkflowDraftView draft = draftService.createDraft(student, new CreateWorkflowDraftCommand(
                conv.conversationId(),
                WorkflowType.PLAN_RANGE_CREATE,
                WorkflowDraftStatus.DRAFT_READY,
                "conc-create",
                null,
                null,
                null,
                null,
                Map.of("v", 1),
                Map.of("plan", "v1"),
                "Initial",
                List.of(),
                null,
                List.of(),
                Map.of(),
                null
        ));

        // Two concurrent writers at expectedRevision = 1 -> exactly one wins, one gets conflict
        CyclicBarrier barrier = new CyclicBarrier(2);
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            Callable<String> w1 = () -> {
                barrier.await(10, TimeUnit.SECONDS);
                try {
                    WorkflowDraftView v = draftService.commitRevision(student, new CommitRevisionCommand(
                            draft.draftId(), 1, WorkflowDraftStatus.DRAFT_READY, WorkflowDraftStatus.DRAFT_READY,
                            "op-w1", null, null, null, Map.of("v", 2), Map.of("writer", "w1"),
                            "W1", List.of(), null, List.of(), Map.of()));
                    return "OK:" + v.revision();
                } catch (AiRunLifecycleConflictException ex) {
                    return "CONFLICT";
                }
            };
            Callable<String> w2 = () -> {
                barrier.await(10, TimeUnit.SECONDS);
                try {
                    WorkflowDraftView v = draftService.commitRevision(student, new CommitRevisionCommand(
                            draft.draftId(), 1, WorkflowDraftStatus.DRAFT_READY, WorkflowDraftStatus.DRAFT_READY,
                            "op-w2", null, null, null, Map.of("v", 2), Map.of("writer", "w2"),
                            "W2", List.of(), null, List.of(), Map.of()));
                    return "OK:" + v.revision();
                } catch (AiRunLifecycleConflictException ex) {
                    return "CONFLICT";
                }
            };
            Future<String> f1 = pool.submit(w1);
            Future<String> f2 = pool.submit(w2);
            List<String> results = List.of(f1.get(15, TimeUnit.SECONDS), f2.get(15, TimeUnit.SECONDS));
            assertThat(results).containsExactlyInAnyOrder("OK:2", "CONFLICT");
        }

        // Stale revision commit fails
        assertThatThrownBy(() -> draftService.commitRevision(student, new CommitRevisionCommand(
                draft.draftId(), 1, WorkflowDraftStatus.DRAFT_READY, WorkflowDraftStatus.DRAFT_READY,
                "op-stale", null, null, null, Map.of(), Map.of("stale", true),
                null, List.of(), null, List.of(), Map.of()
        ))).isInstanceOf(AiRunLifecycleConflictException.class);

        // Cancelled AiRun completing late cannot mutate revision 2
        AiRun cancelledRun = aiRunUseCase.createF01Run(student, new CreateF01AiRunCommand(
                "Đề xuất giáo án 7 ngày", "vi", null, UUID.randomUUID(), student, false));
        aiRunRepository.transitionStatus(cancelledRun.id(), AiRunStatus.QUEUED, AiRunStatus.CANCELLED, null, Instant.now());

        assertThatThrownBy(() -> draftService.commitRevision(student, new CommitRevisionCommand(
                draft.draftId(), 2, WorkflowDraftStatus.DRAFT_READY, WorkflowDraftStatus.DRAFT_READY,
                "op-late-cancelled-run", cancelledRun.id(), null, null, Map.of(), Map.of("late", true),
                null, List.of(), null, List.of(), Map.of()
        ))).isInstanceOf(AiRunLifecycleConflictException.class);
        assertThat(draftService.getDraft(student, draft.draftId(), null).revision()).isEqualTo(2);

        // Transition to CANCELLED terminal state -> subsequent late update cannot overwrite
        WorkflowDraftView cancelledDraft = draftService.commitRevision(student, new CommitRevisionCommand(
                draft.draftId(), 2, WorkflowDraftStatus.DRAFT_READY, WorkflowDraftStatus.CANCELLED,
                "op-cancel-draft", null, null, null, Map.of(), Map.of("cancelled", true),
                "Cancelled", List.of(), null, List.of(), Map.of()
        ));
        assertThat(cancelledDraft.status()).isEqualTo(WorkflowDraftStatus.CANCELLED);

        assertThatThrownBy(() -> draftService.commitRevision(student, new CommitRevisionCommand(
                draft.draftId(), 3, WorkflowDraftStatus.DRAFT_READY, WorkflowDraftStatus.DRAFT_READY,
                "op-after-terminal", null, null, null, Map.of(), Map.of("resurrect", true),
                null, List.of(), null, List.of(), Map.of()
        ))).isInstanceOf(AiRunLifecycleConflictException.class);

        // Expired draft cannot be committed
        WorkflowDraftView expiredDraft = draftService.createDraft(student, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.PLAN_DAY_PATCH, WorkflowDraftStatus.DRAFT_READY,
                "exp-create", null, null, null, null, Map.of(), Map.of("day", "2026-12-08"),
                null, List.of(), null, List.of(), Map.of(), Instant.parse("2020-01-01T00:00:00Z")
        ));
        assertThatThrownBy(() -> draftService.commitRevision(student, new CommitRevisionCommand(
                expiredDraft.draftId(), 1, WorkflowDraftStatus.DRAFT_READY, WorkflowDraftStatus.DRAFT_READY,
                "op-expired", null, null, null, Map.of(), Map.of("day", "2026-12-09"),
                null, List.of(), null, List.of(), Map.of()
        ))).isInstanceOf(AiRunLifecycleConflictException.class)
                .hasMessageContaining("EXPIRED");
    }

    @Test
    void enforcesOwnershipCrossConversationMediaScopeCapabilityRevocationAndHumanCoachStudentGuard() throws Exception {
        UUID student1 = seedStudent("Asia/Ho_Chi_Minh");
        UUID student2 = seedStudent("Asia/Ho_Chi_Minh");
        UUID trainer = seedVerifiedTrainer();

        UUID relId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_relationships
                (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at)
                VALUES (?, ?, ?, 'ACTIVE', ?, clock_timestamp() - interval '2 days',
                        clock_timestamp() - interval '2 days', clock_timestamp() - interval '2 days')
                """, relId, student1, trainer, student1);
        UUID periodId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_periods
                (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, created_by)
                VALUES (?, ?, 'HUMAN_COACH', ?, ?, clock_timestamp() - interval '2 days', ?)
                """, periodId, student1, relId, trainer, trainer);
        UUID planPermId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.data_sharing_permissions
                (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by)
                VALUES (?, ?, ?, ?, 'WORKOUT_PLAN', 'ALLOW', 'MANAGE'::fitness.data_access_level,
                        clock_timestamp() - interval '1 day', ?)
                """, planPermId, relId, student1, trainer, student1);
        UUID historyPermId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.data_sharing_permissions
                (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by)
                VALUES (?, ?, ?, ?, 'WORKOUT_HISTORY', 'ALLOW', 'VIEW'::fitness.data_access_level,
                        clock_timestamp() - interval '1 day', ?)
                """, historyPermId, relId, student1, trainer, student1);

        var studentConv1 = conversationService.createConversation(student1, "STUDENT", student1, "S1 private");
        var studentConv2 = conversationService.createConversation(student1, "STUDENT", student1, "S1 other conv");
        UUID mediaS1 = seedMedia(student1, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE, "CLEAN");
        UUID mediaS2 = seedMedia(student2, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE, "CLEAN");

        ConversationContextView ctx1 = draftService.recordConversationContext(student1, new RecordConversationContextCommand(
                studentConv1.conversationId(), null, ConversationContextType.EXERCISE_RECOGNITION,
                mediaS1, null, "v1", "p1", "1.0.0", Map.of("predictedLabel", "Squat")
        ));

        // Cross-conversation context reference rejected
        assertThatThrownBy(() -> draftService.createDraft(student1, new CreateWorkflowDraftCommand(
                studentConv2.conversationId(), WorkflowType.PLAN_DAY_PATCH, WorkflowDraftStatus.DRAFT_READY,
                "cross-conv-ctx", null, null, null, null, Map.of(),
                Map.of("ok", true), null, List.of(), null, List.of(),
                Map.of("contextIds", List.of(ctx1.contextId().toString())), null
        ))).isInstanceOf(AiRunAccessDeniedException.class);

        // Cross-account media reference rejected
        assertThatThrownBy(() -> draftService.createDraft(student1, new CreateWorkflowDraftCommand(
                studentConv1.conversationId(), WorkflowType.PLAN_DAY_PATCH, WorkflowDraftStatus.DRAFT_READY,
                "cross-media", null, null, null, null, Map.of(),
                Map.of("ok", true), null, List.of(), null, List.of(),
                Map.of("mediaIds", List.of(mediaS2.toString())), null
        ))).isInstanceOf(AiRunAccessDeniedException.class);

        // HUMAN_COACH student cannot create draft to modify Trainer-managed plan
        assertThatThrownBy(() -> draftService.createDraft(student1, new CreateWorkflowDraftCommand(
                studentConv1.conversationId(), WorkflowType.PLAN_DAY_PATCH, WorkflowDraftStatus.DRAFT_READY,
                "student-mutates-pt-plan", null, null, null, null,
                Map.of("sourcePlanOwnerId", trainer.toString()),
                Map.of("sourcePlanOwnerId", trainer.toString(), "exercise", "Squat"),
                null, List.of(), null, List.of(), Map.of(), null
        ))).isInstanceOf(AiRunAccessDeniedException.class);

        // Student's own private draft is NOT visible to Trainer (even for same subject) or Student2
        WorkflowDraftView privateDraft = draftService.createDraft(student1, new CreateWorkflowDraftCommand(
                studentConv1.conversationId(), WorkflowType.EXERCISE_IDENTIFY, WorkflowDraftStatus.DRAFT_READY,
                "s1-private", null, null, null, null, Map.of(),
                Map.of("predictedLabel", "Squat"), null, List.of(), null, List.of(), Map.of(), null
        ));
        mockMvc.perform(get("/api/v1/ai/workflows/drafts/" + privateDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(student2.toString()))))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/ai/workflows/drafts/" + privateDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isForbidden());

        // Trainer creates draft for student1 while coaching period & WORKOUT_PLAN permission are active
        var trainerConv = conversationService.createConversation(trainer, "TRAINER", student1, "PT plan");
        WorkflowDraftView trainerDraft = draftService.createDraft(trainer, new CreateWorkflowDraftCommand(
                trainerConv.conversationId(), WorkflowType.PLAN_RANGE_CREATE, WorkflowDraftStatus.DRAFT_READY,
                "pt-draft-1", null, null, null, null, Map.of(),
                Map.of("days", 7), "PT draft", List.of(), null, List.of(), Map.of(), null
        ));
        // Student1 cannot read Trainer's private draft
        mockMvc.perform(get("/api/v1/ai/workflows/drafts/" + trainerDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(student1.toString()))))
                .andExpect(status().isForbidden());

        // Revoking WORKOUT_PLAN sharing permission immediately denies Trainer readback of old draft
        long permVer = jdbcTemplate.queryForObject("SELECT version FROM fitness.data_sharing_permissions WHERE id = ?", Long.class, planPermId);
        sharingUseCase.revoke(student1, relId, planPermId, permVer, "Revoked", UUID.randomUUID());

        mockMvc.perform(get("/api/v1/ai/workflows/drafts/" + trainerDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(trainer.toString()))))
                .andExpect(status().isForbidden());

        // Revoking STUDENT role from student1 denies reading their own old draft/contexts
        jdbcTemplate.update("""
                UPDATE fitness.user_roles ur SET revoked_at = clock_timestamp()
                FROM fitness.roles r WHERE r.id = ur.role_id AND ur.user_id = ? AND r.code = 'STUDENT'
                """, student1);
        mockMvc.perform(get("/api/v1/ai/workflows/drafts/" + privateDraft.draftId())
                        .with(jwt().jwt(j -> j.subject(student1.toString()))))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/ai/workflows/conversations/" + studentConv1.conversationId() + "/contexts")
                        .with(jwt().jwt(j -> j.subject(student1.toString()))))
                .andExpect(status().isForbidden());
    }

    @Test
    void corruptPersistedDraftJsonFailsClosed() {
        UUID student = seedStudent("Asia/Ho_Chi_Minh");
        var conv = conversationService.createConversation(student, "STUDENT", student, "Corrupt IT");
        WorkflowDraftView draft = draftService.createDraft(student, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.PLAN_DAY_PATCH, WorkflowDraftStatus.DRAFT_READY,
                "corrupt-1", null, null,
                new AgentTimeContext(Instant.parse("2026-12-07T16:30:00Z"), "Asia/Ho_Chi_Minh",
                        LocalDate.of(2026, 12, 7), "MONDAY", Instant.parse("2026-12-07T16:30:00Z")),
                null, Map.of(), Map.of("x", 1), null, List.of(), null, List.of(), Map.of(), null
        ));

        jdbcTemplate.execute("ALTER TABLE fitness.ai_workflow_draft_revisions DISABLE TRIGGER trg_ai_workflow_draft_revisions_no_update");
        try {
            jdbcTemplate.update("""
                    UPDATE fitness.ai_workflow_draft_revisions
                    SET time_context_json = '{"timezone":"Asia/Ho_Chi_Minh"}'::jsonb
                    WHERE draft_id = ? AND revision = 1
                    """, draft.draftId());
        } finally {
            jdbcTemplate.execute("ALTER TABLE fitness.ai_workflow_draft_revisions ENABLE TRIGGER trg_ai_workflow_draft_revisions_no_update");
        }

        assertThatThrownBy(() -> draftService.getDraft(student, draft.draftId(), 1))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("CORRUPT_WORKFLOW_DRAFT_DATA");
    }

    @Test
    void accountErasureMinimizesDraftsRevisionsContextsAndTurnLinksPreservesAuditAndFencesConcurrentWrites() throws Exception {
        UUID student = seedStudent("Asia/Ho_Chi_Minh");
        var conv = conversationService.createConversation(student, "STUDENT", student, "Erasure IT");
        UUID mediaId = seedMedia(student, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE, "CLEAN");
        // Also link mediaId to exercise_media (another domain) to prove media_files is NOT deleted by workflow erasure
        UUID exerciseId = UUID.randomUUID();
        UUID variationId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.exercises (id, code, name, movement_pattern, admin_status)
                VALUES (?, ?, 'Sample Exercise', 'SQUAT', 'ACTIVE')
                """, exerciseId, "WF07-EX-" + exerciseId);
        jdbcTemplate.update("""
                INSERT INTO fitness.exercise_variations (id, exercise_id, code, name, is_default, is_active)
                VALUES (?, ?, ?, 'Sample Exercise Default', true, true)
                """, variationId, exerciseId, "WF07-VAR-" + variationId);
        jdbcTemplate.update("""
                INSERT INTO fitness.exercise_media (id, exercise_variation_id, media_id, purpose, sort_order)
                VALUES (?, ?, ?, 'DEMO_IMAGE', 1)
                """, UUID.randomUUID(), variationId, mediaId);

        UUID turnId = seedTurn(conv.conversationId(), 1, "Bí mật sức khỏe", mediaId);
        draftService.recordConversationContext(student, new RecordConversationContextCommand(
                conv.conversationId(), turnId, ConversationContextType.EXERCISE_RECOGNITION,
                mediaId, null, "v1", "p1", "1.0.0", Map.of("sensitiveNote", "PII private note")
        ));
        WorkflowDraftView draft = draftService.createDraft(student, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.PLAN_DAY_PATCH, WorkflowDraftStatus.DRAFT_READY,
                "erase-create-1", turnId, null,
                new AgentTimeContext(Instant.parse("2026-12-07T16:30:00Z"), "Asia/Ho_Chi_Minh",
                        LocalDate.of(2026, 12, 7), "MONDAY", Instant.parse("2026-12-07T16:30:00Z")),
                null, Map.of(), Map.of("privateDraft", "sensitive workout plan"),
                "Private explanation", List.of(), null, List.of(), Map.of("mediaIds", List.of(mediaId.toString())),
                Instant.parse("2026-12-14T16:30:00Z")
        ));

        // Concurrent write waiting behind AccountErasureService.request cutoff fence must be denied and never recreate data
        CountDownLatch held = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        UUID erasureReqId;
        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            Future<UUID> cutoffFuture = executor.submit(() -> txTemplate.execute(tx -> {
                UUID id = accountErasureService.request(student, UUID.randomUUID(), newStatusKey()).id();
                held.countDown();
                try {
                    if (!release.await(20, TimeUnit.SECONDS)) {
                        throw new IllegalStateException("barrier timeout");
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(e);
                }
                return id;
            }));

            assertThat(held.await(15, TimeUnit.SECONDS)).isTrue();
            Future<?> blockedWrite = executor.submit(() -> draftService.commitRevision(student, new CommitRevisionCommand(
                    draft.draftId(), 1, WorkflowDraftStatus.DRAFT_READY, WorkflowDraftStatus.DRAFT_READY,
                    "post-cutoff-race", null, null, null, Map.of(), Map.of("late", "should never persist"),
                    null, List.of(), null, List.of(), Map.of()
            )));
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
            while (System.nanoTime() < deadline && jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
                    Integer.class) < 1) {
                Thread.sleep(15);
            }
            release.countDown();
            erasureReqId = cutoffFuture.get(15, TimeUnit.SECONDS);
            assertThatThrownBy(() -> blockedWrite.get(15, TimeUnit.SECONDS))
                    .hasCauseInstanceOf(AiRunAccessDeniedException.class);
        }

        // Run erasure cleanup worker
        assertThat(accountErasureWorker.processOne()).isTrue();

        // Private revisions & contexts deleted; turns unlinked; draft tombstoned; audit action preserved without actor PII
        assertThat(jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.ai_workflow_draft_revisions WHERE draft_id = ?",
                Integer.class, draft.draftId())).isZero();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.ai_conversation_contexts WHERE conversation_id = ?",
                Integer.class, conv.conversationId())).isZero();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT workflow_draft_id FROM fitness.ai_conversation_turns WHERE id = ?",
                UUID.class, turnId)).isNull();
        assertThat(jdbcTemplate.queryForObject(
                "SELECT status FROM fitness.ai_workflow_drafts WHERE id = ?",
                String.class, draft.draftId())).isEqualTo("CANCELLED");
        assertThat(jdbcTemplate.queryForObject(
                "SELECT erasure_request_id FROM fitness.ai_workflow_drafts WHERE id = ?",
                UUID.class, draft.draftId())).isEqualTo(erasureReqId);
        assertThat(jdbcTemplate.queryForObject(
                "SELECT erased_at FROM fitness.ai_workflow_drafts WHERE id = ?",
                java.sql.Timestamp.class, draft.draftId())).isNotNull();

        // Tombstone guard prevents reviving or modifying erased draft
        assertThatThrownBy(() -> jdbcTemplate.update(
                "UPDATE fitness.ai_workflow_drafts SET erased_at = NULL WHERE id = ?",
                draft.draftId()
        )).isInstanceOf(DataAccessException.class);

        // Audit metadata preserved (action + target_type) while actor_user_id/target_id redacted
        assertThat(jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.audit_logs WHERE action = 'WF_DRAFT_CREATED' AND target_type = 'AI_WORKFLOW_DRAFT' AND actor_user_id IS NULL AND target_id IS NULL",
                Integer.class)).isGreaterThanOrEqualTo(1);

        // Cross-domain referenced media_files row still exists (not deleted by workflow erasure)
        assertThat(jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.media_files WHERE id = ? AND deleted_at IS NULL",
                Integer.class, mediaId)).isEqualTo(1);

        // Read API stays denied even if account status were flipped back to ACTIVE
        jdbcTemplate.update("UPDATE fitness.users SET status = 'ACTIVE'::fitness.account_status WHERE id = ?", student);
        mockMvc.perform(get("/api/v1/ai/workflows/drafts/" + draft.draftId())
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isForbidden());
    }
}
