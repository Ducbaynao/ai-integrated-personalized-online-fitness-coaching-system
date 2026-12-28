package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentCitationValidator;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentResolvedPeriod;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.TurnView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowCommandResponse;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseCatalogMatcherService;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseRecognitionContextService;
import com.fitnesscoaching.platform.modules.ai.application.service.PlanDayPatchService;
import com.fitnesscoaching.platform.modules.ai.application.service.PlannerWritePolicy;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowIntentFallbackClassifier;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRangeContextBuilder;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeRetrievalUseCase;
import com.fitnesscoaching.platform.modules.content.application.service.F01RunEvidenceTracker;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserTimePreferencesQuery;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureService;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureWorker;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.service.mode=http",
        "ai.exercise-image.enabled=true",
        "ai.workflow.dated-planner-enabled=true",
        "ai.workflow.plan-range-generate-enabled=false",
        "account.erasure.worker-enabled=false",
        "account.erasure.request-enabled=true",
        "app.scheduling.enabled=false"
})
class AiPlanDayPatchIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf12_patch_it")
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
    @Autowired private AiRunF01UseCase aiRunUseCase;
    @Autowired private AiRunRepository aiRunRepository;
    @Autowired private ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider;
    @Autowired private KnowledgeRetrievalUseCase retrievalUseCase;
    @Autowired private ObjectMapper objectMapper;
    @org.springframework.test.context.bean.override.convention.TestBean
    private java.time.Clock clock;

    static java.time.Clock clock() {
        return java.time.Clock.fixed(java.time.Instant.parse("2026-12-12T05:00:00Z"), java.time.ZoneOffset.UTC);
    }
    @Autowired private PlatformTransactionManager transactionManager;
    @Autowired private F01RunEvidenceTracker evidenceTracker;
    @Autowired private AgentCitationValidator citationValidator;
    @Autowired private ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider;
    @Autowired private ObjectProvider<CurrentUserQuery> currentUserQueryProvider;
    @Autowired private ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider;
    @Autowired private ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider;
    @Autowired private ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider;
    @Autowired private AiWorkflowCommandService workflowCommandService;
    @Autowired private ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider;
    @Autowired private ObjectProvider<ExerciseRecognitionContextService> recognitionContextServiceProvider;
    @Autowired private ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider;
    @Autowired private AiWorkflowDraftService workflowDraftService;
    @Autowired private PlannerWritePolicy plannerWrites;
    @Autowired private ObjectProvider<AiWorkflowDraftService> workflowDraftServiceProvider;
    @Autowired private ObjectProvider<PlanDayPatchService> planDayPatchServiceProvider;
    @Autowired private ObjectProvider<WorkflowRangeContextBuilder> rangeContextBuilderProvider;
    @Autowired private AccountErasureService accountErasureService;
    @Autowired private AccountErasureWorker accountErasureWorker;

    private AiAgentConversationService buildService(int port) {
        AiServiceProperties props = new AiServiceProperties(
                true, "http", "http://127.0.0.1:" + port, "internal-secret", 2000, 10000);
        AiAgentConversationService svc = new AiAgentConversationService(
                jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                props, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                exerciseImageMediaPortProvider, currentUserQueryProvider, timePreferencesQueryProvider,
                coachingContextQueryProvider, fallbackClassifierProvider, workflowCommandServiceProvider,
                recognitionContextServiceProvider, catalogMatcherProvider, workflowDraftServiceProvider,
                planDayPatchServiceProvider, true, false, true
        );
        org.springframework.test.util.ReflectionTestUtils.setField(
                svc, "rangeContextBuilderProvider", rangeContextBuilderProvider);
        org.springframework.test.util.ReflectionTestUtils.setField(svc, "plannerWrites", plannerWrites);
        return svc;
    }

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF12 Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf12-" + id + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", id);
        jdbcTemplate.update("INSERT INTO fitness.student_profiles (user_id, created_at, updated_at) VALUES (?, clock_timestamp(), clock_timestamp())", id);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                """, id, id);
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_periods (id, student_id, mode, started_at, created_by)
                VALUES (?, ?, 'SELF_DIRECTED', clock_timestamp() - interval '1 day', ?)
                """, UUID.randomUUID(), id, id);
        return id;
    }

    private UUID seedCatalogExercise(String code, String name) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO fitness.exercises (id, code, name, admin_status, created_at, updated_at) " +
                        "VALUES (?, ?, ?, 'ACTIVE', now(), now())",
                id, code, name);
        return id;
    }

    private UUID seedVariation(UUID exerciseId, String code, String name, boolean isDefault) {
        UUID varId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO fitness.exercise_variations (id, exercise_id, code, name, is_default, is_active, created_at) " +
                        "VALUES (?, ?, ?, ?, ?, true, now())",
                varId, exerciseId, code, name, isDefault);
        return varId;
    }

    private UUID seedDatedTemplate(UUID ownerId, String name, long version, String daysJson) {
        UUID tmplId = UUID.randomUUID();
        jdbcTemplate.update(
                "INSERT INTO fitness.monthly_planner_templates (id, owner_id, name, version, days, updated_at) " +
                        "VALUES (?, ?, ?, ?, ?::jsonb, now())",
                tmplId, ownerId, name, version, daysJson);
        return tmplId;
    }

    @Test
    void fullPlanDayPatchSourceSelectionDedupMissingTimeConflictConcurrencyResumeAndErasure() throws Exception {
        UUID studentA = seedStudent();
        UUID studentB = seedStudent();

        UUID plankExId = seedCatalogExercise("WF12-PLANK-" + UUID.randomUUID(), "Forearm Plank");
        seedVariation(plankExId, "WF12-PLANK-STD", "Standard Forearm Plank", true);

        UUID squatExId = seedCatalogExercise("WF12-SQUAT-" + UUID.randomUUID(), "Squat");
        UUID squatBbId = seedVariation(squatExId, "WF12-SQUAT-BB", "Barbell Back Squat", true);

        LocalDate tomorrow = LocalDate.now(clock.withZone(ZoneId.of("Asia/Ho_Chi_Minh"))).plusDays(1);
        int tomorrowDom = tomorrow.getDayOfMonth();
        int otherDom = tomorrowDom == 15 ? 16 : 15;
        String anchorMonth = java.time.YearMonth.from(tomorrow).toString();
        String legacyDaysJson = """
                {
                  "days": {
                    "%d": {
                      "title": "Leg Day",
                      "workoutTime": "17:00",
                      "exercises": [
                        {
                          "id": "%s",
                          "name": "Barbell Back Squat",
                          "sets": "4",
                          "kind": "reps",
                          "count": "8",
                          "load": "80",
                          "time": "17:00",
                          "source": "CATALOG",
                          "itemId": "orig-1",
                          "order": 0
                        }
                      ],
                      "meals": [
                        {
                          "name": "Lunch",
                          "food": "Chicken & Rice",
                          "time": "12:00",
                          "kcal": "650",
                          "itemId": "meal-1",
                          "order": 0
                        }
                      ]
                    },
                    "%d": {
                      "title": "Rest",
                      "workoutTime": "",
                      "exercises": [],
                      "meals": []
                    },
                    "29": {
                      "title": "Day 29",
                      "workoutTime": "18:00",
                      "exercises": [
                        {
                          "id": "%s",
                          "name": "Barbell Back Squat",
                          "sets": "3",
                          "kind": "reps",
                          "count": "10",
                          "load": "60",
                          "time": "18:00",
                          "source": "CATALOG",
                          "itemId": "orig-29",
                          "order": 0
                        }
                      ],
                      "meals": []
                    }
                  }
                }
                """.formatted(tomorrowDom, squatExId, otherDom, squatExId);

        // Only 1 legacy template for studentA -> MUST still ask (never auto-select)
        UUID tmplId = seedDatedTemplate(studentA, "My Legacy 30 Plan", 2L, legacyDaysJson);
        UUID unclassifiedIsoTmpl = seedDatedTemplate(studentA, "Unclassified ISO", 1L,
                "{\"days\":{\"2026-12-10\":{\"title\":\"X\",\"workoutTime\":\"\",\"exercises\":[],\"meals\":[]}}}");
        UUID studentBTmpl = seedDatedTemplate(studentB, "Student B Plan", 1L, "{\"days\":{}}");

        int exercisesBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.exercises", Integer.class);
        int templatesBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class);

        AtomicInteger httpCalls = new AtomicInteger(0);
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/internal/v1/agent/turns", exchange -> {
            httpCalls.incrementAndGet();
            exchange.sendResponseHeaders(500, 0);
            exchange.close();
        });
        server.start();

        try {
            AiAgentConversationService svc = buildService(server.getAddress().getPort());
            var conv = svc.createConversation(studentA, "WF12", null, null);

            // 1. Normal flow: Send PLAN_DAY_PATCH -> 0 HTTP calls, auto-builds complete PROPOSAL_DRAFT (DRAFT_READY) without randomly picking single template
            TurnView turn1 = svc.sendTurn(studentA, conv.conversationId(),
                    "Thêm bài Forearm Plank vào ngày mai", UUID.randomUUID(), "wf12-turn1", null);
            assertThat(httpCalls.get()).isZero();
            assertThat(turn1.resultType()).isEqualTo("PROPOSAL_DRAFT");
            assertThat(turn1.workflowDraftSummary()).isNotNull();
            assertThat(turn1.workflowDraftSummary().status()).isEqualTo("DRAFT_READY");
            WorkflowDraftView directDraft = workflowDraftService.getDraft(studentA, turn1.workflowDraftSummary().draftId(), null);
            assertThat(directDraft.sourceVersions().get("sourceKind")).isEqualTo("NEW_TEMPLATE");
            assertThat(directDraft.payload().get("diff")).isNotNull();

            // Create a NEEDS_INPUT draft to exercise explicit SELECT_SOURCE_TEMPLATE edge-case guards (cross-owner, unclassified, legacy unmappable, missing time, concurrency)
            UUID draftId = workflowDraftService.createDraft(studentA, new com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                    conv.conversationId(),
                    com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType.PLAN_DAY_PATCH,
                    WorkflowDraftStatus.NEEDS_INPUT,
                    "wf12-explicit-edge-draft",
                    null,
                    null,
                    turn1.timeContext(),
                    directDraft.resolvedPeriod(),
                    Map.of(),
                    new java.util.LinkedHashMap<>(Map.of(
                            "targetDate", tomorrow.toString(),
                            "resolvedExerciseRef", directDraft.payload().get("resolvedExerciseRef")
                    )),
                    "Awaiting source selection",
                    List.of("sourceTemplate"),
                    Map.of("clarificationType", "SELECT_SOURCE_TEMPLATE"),
                    List.of(),
                    Map.of(),
                    null
            )).draftId();

            // Cross-owner template rejected
            assertThatThrownBy(() -> workflowCommandService.clarifyDraft(studentA, draftId,
                    new ClarifyWorkflowDraftRequest(1, "cmd-other-tmpl", "SELECT_SOURCE_TEMPLATE",
                            Map.of("optionId", "template:" + studentBTmpl, "sourceKind", "TEMPLATE",
                                    "sourceTemplateId", studentBTmpl.toString()))))
                    .isInstanceOf(AiWorkflowException.class);

            // Unclassified ISO template lacking DATED_RANGE metadata -> NEEDS_INPUT (never infers range from ISO keys)
            WorkflowCommandResponse unclassifiedResp = workflowCommandService.clarifyDraft(studentA, draftId,
                    new ClarifyWorkflowDraftRequest(1, "cmd-unclassified", "SELECT_SOURCE_TEMPLATE",
                            Map.of("optionId", "template:" + unclassifiedIsoTmpl, "sourceKind", "TEMPLATE",
                                    "sourceTemplateId", unclassifiedIsoTmpl.toString())));
            assertThat(unclassifiedResp.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
            assertThat(unclassifiedResp.clarification().get("pendingReason")).isEqualTo("DATED_TEMPLATE_NOT_SUPPORTED");

            // Legacy template with day 29 content & non-leap Feb 2026 -> NEEDS_INPUT (LEGACY_UNMAPPABLE_DAYS)
            WorkflowCommandResponse febResp = workflowCommandService.clarifyDraft(studentA, draftId,
                    new ClarifyWorkflowDraftRequest(2, "cmd-feb-unmap", "SELECT_SOURCE_TEMPLATE",
                            Map.of("optionId", "template:" + tmplId, "sourceKind", "TEMPLATE",
                                    "sourceTemplateId", tmplId.toString(), "sourceTemplateVersion", 2L,
                                    "legacyAnchorMonth", "2026-02")));
            assertThat(febResp.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
            assertThat(febResp.clarification().get("pendingReason")).isEqualTo("LEGACY_UNMAPPABLE_DAYS");

            // 2. Select legacy template with adequate anchorMonth WITHOUT time -> patches snapshot, preserves Squat + Lunch + empty otherDay + day 29, stays NEEDS_INPUT for time
            WorkflowCommandResponse needTimeResp = workflowCommandService.clarifyDraft(studentA, draftId,
                    new ClarifyWorkflowDraftRequest(3, "cmd-sel-src", "SELECT_SOURCE_TEMPLATE",
                            Map.of("optionId", "template:" + tmplId, "sourceKind", "TEMPLATE",
                                    "sourceTemplateId", tmplId.toString(), "sourceTemplateVersion", 2L,
                                    "legacyAnchorMonth", anchorMonth, "expandRangeToIncludeTarget", true,
                                    "sets", "3", "kind", "seconds", "count", "45")));
            assertThat(needTimeResp.status()).isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
            assertThat(needTimeResp.revision()).isEqualTo(4);
            assertThat(needTimeResp.missingData()).containsExactly("time");
            @SuppressWarnings("unchecked")
            Map<String, Object> diff2 = (Map<String, Object>) needTimeResp.payload().get("diff");
            assertThat(diff2.get("action")).isEqualTo("ADDED");
            assertThat(diff2.get("preservedExercisesOnTargetDay")).isEqualTo(1);
            assertThat(diff2.get("preservedMealsOnTargetDay")).isEqualTo(1);
            assertThat(diff2.get("preservedOtherDaysCount")).isEqualTo(2); // empty otherDay + day 29

            // Retry same commandKey -> idempotent replay, no duplicate item or revision
            WorkflowCommandResponse replay = workflowCommandService.clarifyDraft(studentA, draftId,
                    new ClarifyWorkflowDraftRequest(3, "cmd-sel-src", "SELECT_SOURCE_TEMPLATE",
                            Map.of("optionId", "template:" + tmplId, "sourceKind", "TEMPLATE",
                                    "sourceTemplateId", tmplId.toString(), "sourceTemplateVersion", 2L,
                                    "legacyAnchorMonth", anchorMonth, "expandRangeToIncludeTarget", true,
                                    "sets", "3", "kind", "seconds", "count", "45")));
            assertThat(replay.revision()).isEqualTo(4);

            // 3. Provide missing time -> transitions to DRAFT_READY
            WorkflowCommandResponse readyResp = workflowCommandService.clarifyDraft(studentA, draftId,
                    new ClarifyWorkflowDraftRequest(4, "cmd-time", "PROVIDE_MISSING_TIME",
                            Map.of("time", "18:30")));
            assertThat(readyResp.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
            assertThat(readyResp.revision()).isEqualTo(5);

            // Resume reads exact snapshot and diff
            WorkflowDraftView resumed = workflowDraftService.getDraft(studentA, draftId, null);
            assertThat(resumed.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
            assertThat(resumed.payload().get("diff")).isNotNull();

            // 4. Concurrent PATCH at revision 5 -> single winner, other gets 409 WF_REVISION_CONFLICT
            CyclicBarrier barrier = new CyclicBarrier(2);
            var pool = Executors.newFixedThreadPool(2);
            Future<Boolean> f1 = pool.submit(() -> {
                barrier.await();
                try {
                    workflowCommandService.patchDraft(studentA, draftId,
                            new PatchWorkflowDraftRequest(5, "cmd-conc-1", "EXERCISE_EDIT", Map.of("targetDate", tomorrow.toString())));
                    return true;
                } catch (AiWorkflowException ex) {
                    return false;
                }
            });
            Future<Boolean> f2 = pool.submit(() -> {
                barrier.await();
                try {
                    workflowCommandService.patchDraft(studentA, draftId,
                            new PatchWorkflowDraftRequest(5, "cmd-conc-2", "EXERCISE_EDIT", Map.of("targetDate", tomorrow.toString())));
                    return true;
                } catch (AiWorkflowException ex) {
                    return false;
                }
            });
            assertThat((f1.get() ? 1 : 0) + (f2.get() ? 1 : 0)).isEqualTo(1);
            pool.shutdown();

            // 5. Source template version changes in DB -> subsequent PATCH rejected with WF_SOURCE_VERSION_CONFLICT
            jdbcTemplate.update("UPDATE fitness.monthly_planner_templates SET version = 3 WHERE id = ?", tmplId);
            assertThatThrownBy(() -> workflowCommandService.patchDraft(studentA, draftId,
                    new PatchWorkflowDraftRequest(6, "cmd-src-conflict", "EXERCISE_EDIT", Map.of("targetDate", tomorrow.toString()))))
                    .isInstanceOf(AiWorkflowException.class)
                    .hasMessageContaining("version changed");

            // 6. Duplicate exercise on target day -> NO_OP (Barbell Back Squat already in tomorrow's plan)
            TurnView dupTurn = svc.sendTurn(studentA, conv.conversationId(),
                    "Thêm bài Squat vào ngày mai", UUID.randomUUID(), "wf12-dup-turn", null);
            UUID dupDraftId = dupTurn.workflowDraftSummary().draftId();
            WorkflowCommandResponse noOpResp = workflowCommandService.clarifyDraft(studentA, dupDraftId,
                    new ClarifyWorkflowDraftRequest(1, "cmd-dup-src", "SELECT_SOURCE_TEMPLATE",
                            Map.of("optionId", "template:" + tmplId, "sourceKind", "TEMPLATE",
                                    "sourceTemplateId", tmplId.toString(), "sourceTemplateVersion", 3L,
                                    "legacyAnchorMonth", anchorMonth, "expandRangeToIncludeTarget", true,
                                    "legacyDuplicateDecision", "NOOP_TREAT_AS_SAME")));
            assertThat(noOpResp.operationStatus()).isEqualTo("NO_OP");
            assertThat(noOpResp.payload().get("noOp")).isEqualTo(true);

            // 7. Zero LLM calls & zero writes to domain tables
            assertThat(httpCalls.get()).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.exercises", Integer.class))
                    .isEqualTo(exercisesBefore);
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class))
                    .isEqualTo(templatesBefore);
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class)).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches", Integer.class)).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class)).isZero();

            // 8. Account erasure cleans drafts/revisions/receipts
            byte[] keyBytes = new byte[32];
            new SecureRandom().nextBytes(keyBytes);
            accountErasureService.request(studentA, UUID.randomUUID(), Base64.getUrlEncoder().withoutPadding().encodeToString(keyBytes));
            assertThat(accountErasureWorker.processOne()).isTrue();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.ai_workflow_draft_revisions WHERE draft_id IN (?, ?)",
                    Integer.class, draftId, dupDraftId)).isZero();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.ai_workflow_command_receipts WHERE actor_id = ?",
                    Integer.class, studentA)).isZero();
        } finally {
            server.stop(0);
        }
    }

    @Test
    void naturalDayPatchAfterImageIdentificationReusesRecognitionWithoutVisionOrSafetyFalsePositiveAndContinuesInlineChat() throws Exception {
        UUID student = seedStudent();
        UUID mediaId = UUID.randomUUID();
        byte[] dummyBytes = new byte[] {1, 2, 3, 4};
        String sha256 = java.util.HexFormat.of().formatHex(
                java.security.MessageDigest.getInstance("SHA-256").digest(dummyBytes));
        jdbcTemplate.update("""
                INSERT INTO fitness.media_files (
                    id, owner_user_id, storage_provider, bucket_name, object_key,
                    content_type, size_bytes, checksum_sha256, media_purpose, visibility, scan_status
                ) VALUES (?, ?, 'S3', 'test-bucket', ?, 'image/jpeg', 4, ?, 'AI_EXERCISE_IMAGE', 'PRIVATE', 'CLEAN')
                """, mediaId, student, "ai-exercise/" + mediaId + ".jpg", sha256);

        AtomicInteger visionCalls = new AtomicInteger(0);
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/internal/v1/agent/turns", exchange -> {
            visionCalls.incrementAndGet();
            byte[] reqBytes = exchange.getRequestBody().readAllBytes();
            var reqNode = objectMapper.readTree(reqBytes);
            var binding = reqNode.get("binding");
            String runId = binding.get("runId").asText();
            String corrId = binding.get("correlationId").asText();
            Map<String, Object> body = new java.util.LinkedHashMap<>();
            body.put("runId", runId);
            body.put("correlationId", corrId);
            body.put("runStatus", "SUCCEEDED");
            body.put("resultType", "INFORMATION");
            body.put("reasonCode", "NONE");
            body.put("answerBasis", "EXERCISE_IMAGE_OBSERVED");
            body.put("answer", "Đây là bài Lat pulldown (Wide Grip).");
            body.put("citations", List.of());
            body.put("evidenceChunkIds", List.of());
            body.put("steps", List.of(Map.of(
                    "step", 1, "action", "TOOL_CALL", "toolName", "recognize_exercise_image", "status", "OK"
            )));
            body.put("usage", Map.of("modelCalls", 1, "visionCalls", 1, "providerAttempts", 1, "visionAttempts", 1, "tokensComplete", false));
            body.put("recognition", Map.of(
                    "mediaId", mediaId.toString(),
                    "imageSha256", sha256,
                    "decision", "SUPPORTED",
                    "predictedLabel", "Lat pulldown",
                    "observedExercise", "Cable Lat Pulldown",
                    "reasoningBrief", "Wide grip cable pulldown",
                    "resultSource", "PROVIDER",
                    "modelVersion", "fake-vision-v1",
                    "promptVersion", "v2",
                    "schemaVersion", "v2"
            ));
            byte[] respBytes = objectMapper.writeValueAsBytes(body);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, respBytes.length);
            exchange.getResponseBody().write(respBytes);
            exchange.close();
        });
        server.start();

        try {
            AiAgentConversationService svc = buildService(server.getAddress().getPort());
            var conv = svc.createConversation(student, "STUDENT", student, "UAT Scenario A");

            // Turn 1: send image -> Vision identifies Lat pulldown (1 fake provider call)
            TurnView idTurn = svc.sendTurn(student, conv.conversationId(),
                    "Đây là bài gì", UUID.randomUUID(), "uat-id-1", mediaId);
            assertThat(idTurn.resultType()).isEqualTo("INFORMATION");
            assertThat(idTurn.recognition().predictedLabel()).isEqualTo("Lat pulldown");
            assertThat(visionCalls.get()).isEqualTo(1);

            // Turn 2: natural Vietnamese phrases -> PLAN_DAY_PATCH DRAFT_READY, 0 extra vision calls, no safety block
            for (String msg : List.of(
                    "Tôi muốn tập bài này trong ngày mai.",
                    "Mai tôi tập bài này.",
                    "Cho bài vừa rồi vào giáo án ngày mai.",
                    "Tôi muốn tập lat pulldown vào thứ sáu."
            )) {
                TurnView patchTurn = svc.sendTurn(student, conv.conversationId(),
                        msg, UUID.randomUUID(), "uat-patch-" + msg.hashCode(), null);
                assertThat(patchTurn.resultType())
                        .as("Message '%s' must produce PROPOSAL_DRAFT instead of BLOCKED", msg)
                        .isEqualTo("PROPOSAL_DRAFT");
                assertThat(patchTurn.reasonCode()).isEqualTo("NONE");
                assertThat(patchTurn.workflowDraftSummary()).isNotNull();
                assertThat(patchTurn.workflowDraftSummary().draftType()).isEqualTo("PLAN_DAY_PATCH");
                assertThat(patchTurn.workflowDraftSummary().status()).isEqualTo("DRAFT_READY");
            }
            assertThat(visionCalls.get()).isEqualTo(1);

            // Multiple open drafts -> short reply asks clearly instead of guessing
            TurnView ambigDraftTurn = svc.sendTurn(student, conv.conversationId(),
                    "ngày mai", UUID.randomUUID(), "uat-ambig-draft", null);
            assertThat(ambigDraftTurn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(ambigDraftTurn.reasonCode()).isEqualTo("WF_AMBIGUOUS_DRAFT_TARGET");

            // Fresh conversation: missing date -> NEEDS_INPUT draft -> chat reply "ngày mai" -> DRAFT_READY (idempotent retry)
            var conv2 = svc.createConversation(student, "STUDENT", student, "UAT Inline Continue");
            svc.sendTurn(student, conv2.conversationId(), "Đây là bài gì", UUID.randomUUID(), "uat2-id", mediaId);
            int visionCallsBeforeFollowUps = visionCalls.get();
            TurnView missingDateTurn = svc.sendTurn(student, conv2.conversationId(),
                    "Tôi muốn tập bài này", UUID.randomUUID(), "uat2-nodate", null);
            assertThat(missingDateTurn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(missingDateTurn.workflowDraftSummary()).isNotNull();
            UUID missingDraftId = missingDateTurn.workflowDraftSummary().draftId();

            TurnView continued = svc.sendTurn(student, conv2.conversationId(),
                    "ngày mai", UUID.randomUUID(), "uat2-reply-tomorrow", null);
            assertThat(continued.resultType()).isEqualTo("PROPOSAL_DRAFT");
            assertThat(continued.workflowDraftSummary().draftId()).isEqualTo(missingDraftId);
            assertThat(continued.workflowDraftSummary().status()).isEqualTo("DRAFT_READY");
            int revAfterContinue = continued.workflowDraftSummary().revision();

            // Retry same operationKey does not create duplicate revision
            TurnView retried = svc.sendTurn(student, conv2.conversationId(),
                    "ngày mai", UUID.randomUUID(), "uat2-reply-tomorrow", null);
            assertThat(retried.turnId()).isEqualTo(continued.turnId());
            assertThat(workflowDraftService.getDraft(student, missingDraftId, null).revision())
                    .isEqualTo(revAfterContinue);
            assertThat(visionCalls.get()).isEqualTo(visionCallsBeforeFollowUps);

            // A disabled generator must not create a new draft, even for an explicit workout request.
            var rangeConv = svc.createConversation(student, "STUDENT", student, "Range rollback");
            TurnView rangeTurn = svc.sendTurn(student, rangeConv.conversationId(),
                    "Lập giáo án chỉ tập 7 ngày từ ngày mai", UUID.randomUUID(), "uat2-range", null);
            assertThat(rangeTurn.reasonCode()).isEqualTo("WF_FEATURE_DISABLED");
            assertThat(rangeTurn.workflowDraftSummary()).isNull();

            // Model a draft created before rollback. It must remain readable but cannot generate.
            var time = rangeTurn.timeContext();
            var start = time.localToday().plusDays(1);
            var period = AgentResolvedPeriod.resolved(start, start.plusDays(7), time, "7 ngày từ ngày mai", "TEST");
            UUID rangeDraftId = workflowDraftService.createDraft(student, new AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                    rangeConv.conversationId(), AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE,
                    WorkflowDraftStatus.NEEDS_INPUT, "uat2-pre-rollback", null, null, time, period,
                    Map.of(), Map.of(), "Missing equipment", List.of("equipment"),
                    Map.of("type", "PROVIDE_RANGE_PREFERENCES"), List.of(), Map.of(), null
            )).draftId();
            assertThatThrownBy(() -> workflowCommandService.clarifyDraft(student, rangeDraftId,
                    new ClarifyWorkflowDraftRequest(1, "uat2-range-gen", "PROVIDE_RANGE_PREFERENCES",
                            Map.of("equipment", List.of("DUMBBELL"), "requireGeneration", true))))
                    .isInstanceOf(AiWorkflowException.class)
                    .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_FEATURE_DISABLED"));
            assertThat(workflowDraftService.getDraft(student, rangeDraftId, null).status())
                    .isEqualTo(WorkflowDraftStatus.NEEDS_INPUT);
        } finally {
            server.stop(0);
        }
    }
}
