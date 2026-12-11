package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiFeatureDisabledException;
import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentCitationValidator;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.TurnView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseCatalogMatcherService;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseRecognitionContextService;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionValidatorService;
import com.fitnesscoaching.platform.modules.ai.application.service.PlanDayPatchService;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowIntentFallbackClassifier;
import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeRetrievalUseCase;
import com.fitnesscoaching.platform.modules.content.application.service.F01RunEvidenceTracker;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort.AuthorizedMediaBytes;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort.UploadedExerciseImage;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserTimePreferencesQuery;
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
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.service.mode=http",
        "ai.exercise-image.enabled=true",
        "ai.workflow.inbody-extract-enabled=true",
        "account.erasure.worker-enabled=false",
        "app.scheduling.enabled=false"
})
class AiInbodyExtractIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf16_inbody_it")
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
    @Autowired private Clock clock;
    @Autowired private PlatformTransactionManager transactionManager;
    @Autowired private F01RunEvidenceTracker evidenceTracker;
    @Autowired private AgentCitationValidator citationValidator;
    @Autowired private ObjectProvider<CurrentUserQuery> currentUserQueryProvider;
    @Autowired private ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider;
    @Autowired private ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider;
    @Autowired private ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider;
    @Autowired private ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider;
    @Autowired private ObjectProvider<ExerciseRecognitionContextService> recognitionContextServiceProvider;
    @Autowired private ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider;
    @Autowired private ObjectProvider<AiWorkflowDraftService> workflowDraftServiceProvider;
    @Autowired private ObjectProvider<PlanDayPatchService> planDayPatchServiceProvider;
    @Autowired private ObjectProvider<InbodyExtractionValidatorService> inbodyValidatorProvider;
    @Autowired private AiWorkflowDraftService draftService;

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF16 Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf16-" + id + "@fit.local");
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

    private static ObjectProvider<ExerciseImageMediaPort> mediaProvider(UUID ownerId, UUID inbodyMediaId, UUID exerciseMediaId) {
        String sha = "c".repeat(64);
        ExerciseImageMediaPort port = new ExerciseImageMediaPort() {
            @Override
            public UploadedExerciseImage uploadExerciseImage(UUID actorId, byte[] fileBytes, String filename) {
                throw new UnsupportedOperationException();
            }

            @Override
            public boolean isOwnedCleanMediaWithPurpose(UUID mediaId, UUID ownerUserId, String expectedPurpose) {
                if (!ownerId.equals(ownerUserId)) return false;
                if (PURPOSE_AI_INBODY_IMAGE.equals(expectedPurpose)) return inbodyMediaId.equals(mediaId);
                if (PURPOSE_AI_EXERCISE_IMAGE.equals(expectedPurpose)) return exerciseMediaId.equals(mediaId);
                return false;
            }

            @Override
            public Optional<UploadedExerciseImage> findOwnedCleanMediaMetadata(UUID mediaId, UUID expectedOwnerId, String expectedPurpose) {
                if (!isOwnedCleanMediaWithPurpose(mediaId, expectedOwnerId, expectedPurpose)) return Optional.empty();
                return Optional.of(new UploadedExerciseImage(mediaId, sha, "image/jpeg", 2048L));
            }

            @Override
            public AuthorizedMediaBytes loadCleanOwnedMediaBytes(UUID mediaId, UUID expectedOwnerId, String expectedPurpose, int maxBytes) {
                return new AuthorizedMediaBytes(mediaId, new byte[]{1, 2, 3}, "image/jpeg", sha);
            }
        };
        return new ObjectProvider<>() {
            @Override public ExerciseImageMediaPort getObject(Object... args) { return port; }
            @Override public ExerciseImageMediaPort getIfAvailable() { return port; }
            @Override public ExerciseImageMediaPort getIfUnique() { return port; }
            @Override public ExerciseImageMediaPort getObject() { return port; }
        };
    }

    private AiAgentConversationService buildService(int port, ObjectProvider<ExerciseImageMediaPort> mediaProv, boolean inbodyEnabled) {
        AiServiceProperties props = new AiServiceProperties(
                true, "http", "http://127.0.0.1:" + port, "internal-secret", 2000, 10000);
        return new AiAgentConversationService(
                jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                props, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                mediaProv, currentUserQueryProvider, timePreferencesQueryProvider,
                coachingContextQueryProvider, fallbackClassifierProvider, workflowCommandServiceProvider,
                recognitionContextServiceProvider, catalogMatcherProvider, workflowDraftServiceProvider,
                planDayPatchServiceProvider, inbodyValidatorProvider, true, false, true, inbodyEnabled
        );
    }

    @Test
    void inbodyExtractEnforcesPurposeFlagPersistsDraftSupportsPartialErrorAndIdempotentRetryWithoutDomainWrites() throws Exception {
        UUID studentA = seedStudent();
        UUID studentB = seedStudent();
        UUID inbodyMediaId = UUID.randomUUID();
        UUID exerciseMediaId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.media_files
                  (id, owner_user_id, storage_provider, bucket_name, object_key, content_type, size_bytes, media_purpose, visibility, scan_status)
                VALUES (?, ?, 'LOCAL', 'test-bucket', ?, 'image/jpeg', 2048, ?, 'PRIVATE', 'CLEAN')
                """, inbodyMediaId, studentA, "ai-inbody-images/" + studentA + "/" + inbodyMediaId + ".jpg",
                ExerciseImageMediaPort.PURPOSE_AI_INBODY_IMAGE);
        jdbcTemplate.update("""
                INSERT INTO fitness.media_files
                  (id, owner_user_id, storage_provider, bucket_name, object_key, content_type, size_bytes, media_purpose, visibility, scan_status)
                VALUES (?, ?, 'LOCAL', 'test-bucket', ?, 'image/jpeg', 2048, ?, 'PRIVATE', 'CLEAN')
                """, exerciseMediaId, studentA, "ai-exercise-images/" + studentA + "/" + exerciseMediaId + ".jpg",
                ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE);

        AtomicInteger inbodyCalls = new AtomicInteger();
        AtomicInteger agentTurnCalls = new AtomicInteger();
        AtomicReference<String> nextResponseJson = new AtomicReference<>();

        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/internal/v1/workflows/inbody/extract", ex -> {
            inbodyCalls.incrementAndGet();
            byte[] bytes = nextResponseJson.get().getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, bytes.length);
            try (var os = ex.getResponseBody()) { os.write(bytes); }
        });
        server.createContext("/internal/v1/agent/turns", ex -> {
            agentTurnCalls.incrementAndGet();
            ex.sendResponseHeaders(500, 0);
            ex.close();
        });
        server.start();

        try {
            var mediaProv = mediaProvider(studentA, inbodyMediaId, exerciseMediaId);
            AiAgentConversationService disabledSvc = buildService(server.getAddress().getPort(), mediaProv, false);
            AiAgentConversationService enabledSvc = buildService(server.getAddress().getPort(), mediaProv, true);

            var conv = enabledSvc.createConversation(studentA, "STUDENT", null, "WF-16 InBody");

            // 1. Feature disabled -> blocked with 0 HTTP calls
            assertThatThrownBy(() -> disabledSvc.sendTurn(
                    studentA, conv.conversationId(), "Đọc phiếu InBody này", UUID.randomUUID(), "wf16-disabled", inbodyMediaId))
                    .isInstanceOf(AiFeatureDisabledException.class);
            assertThat(inbodyCalls.get()).isZero();

            // 2. Wrong purpose (exercise media attached to InBody intent) & wrong owner -> 403, 0 HTTP calls
            assertThatThrownBy(() -> enabledSvc.sendTurn(
                    studentA, conv.conversationId(), "Đọc phiếu InBody này", UUID.randomUUID(), "wf16-wrong-purpose", exerciseMediaId))
                    .isInstanceOf(AiRunAccessDeniedException.class);
            assertThatThrownBy(() -> enabledSvc.sendTurn(
                    studentB, conv.conversationId(), "Đọc phiếu InBody này", UUID.randomUUID(), "wf16-wrong-owner", inbodyMediaId))
                    .isInstanceOf(AiRunAccessDeniedException.class);
            assertThat(inbodyCalls.get()).isZero();

            // 3. SUCCEEDED extraction -> creates DRAFT_READY INBODY_EXTRACT draft with server provenance
            nextResponseJson.set("""
                    {
                      "status": "SUCCEEDED",
                      "measuredAtRaw": "2026-12-06 09:15",
                      "measuredAt": "2026-12-06T09:15",
                      "rawModelOutput": {
                        "status": "SUCCEEDED",
                        "measuredAtRaw": "2026-12-06 09:15",
                        "fields": {
                          "measuredAt": {"rawText": "2026-12-06 09:15", "rawUnit": "", "origin": "EXTRACTED"},
                          "weightKg": {"rawText": "72,4", "rawUnit": "kg", "origin": "EXTRACTED"},
                          "skeletalMuscleKg": {"rawText": "33,1", "rawUnit": "kg", "origin": "EXTRACTED"},
                          "bodyFatPercent": {"rawText": "16,8", "rawUnit": "%", "origin": "EXTRACTED"}
                        },
                        "history": [],
                        "unreadableFields": [],
                        "warnings": []
                      },
                      "provider": "openai",
                      "model": "gpt-4.1-mini-2025-04-14",
                      "promptVersion": "inbody-vision-extract-v1",
                      "schemaVersion": "inbody_extract_v1",
                      "imageSha256": "__SHA__",
                      "usage": {
                        "modelCalls": 1, "visionCalls": 1, "toolCalls": 0, "cacheHits": 0,
                        "providerAttempts": 1, "visionAttempts": 1, "retryCount": 0,
                        "inputTokens": 100, "outputTokens": 50, "totalTokens": 150,
                        "tokensComplete": true, "latencyMs": 120
                      }
                    }
                    """.replace("__SHA__", "c".repeat(64)));

            int inbodyReportsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class);
            TurnView okTurn = enabledSvc.sendTurn(
                    studentA, conv.conversationId(), "Đọc phiếu InBody này", UUID.randomUUID(), "wf16-ok-1", inbodyMediaId);

            assertThat(inbodyCalls.get()).isEqualTo(1);
            assertThat(agentTurnCalls.get()).isZero();
            assertThat(okTurn.workflowDraftSummary()).isNotNull();
            assertThat(okTurn.workflowDraftSummary().draftType()).isEqualTo("INBODY_EXTRACT");
            assertThat(okTurn.workflowDraftSummary().status()).isEqualTo("DRAFT_READY");

            // Resume via draftService
            WorkflowDraftView loadedDraft = draftService.getDraft(studentA, okTurn.workflowDraftSummary().draftId(), null);
            assertThat(loadedDraft.workflowType()).isEqualTo(WorkflowType.INBODY_EXTRACT);
            assertThat(loadedDraft.status()).isEqualTo(WorkflowDraftStatus.DRAFT_READY);
            @SuppressWarnings("unchecked")
            Map<String, Object> extracted = (Map<String, Object>) loadedDraft.payload().get("extractedFields");
            assertThat(extracted).containsEntry("weightKg", "72.4").containsEntry("skeletalMuscleKg", "33.1");
            @SuppressWarnings("unchecked")
            Map<String, Object> prov = (Map<String, Object>) loadedDraft.payload().get("provenance");
            assertThat(prov.get("mediaId")).isEqualTo(inbodyMediaId.toString());
            assertThat(prov.get("mediaSha256")).isEqualTo("c".repeat(64));

            // 4. Retry same operationKey -> returns existing turn, 0 extra HTTP calls
            TurnView retryTurn = enabledSvc.sendTurn(
                    studentA, conv.conversationId(), "Đọc phiếu InBody này", UUID.randomUUID(), "wf16-ok-1", inbodyMediaId);
            assertThat(retryTurn.turnId()).isEqualTo(okTurn.turnId());
            assertThat(inbodyCalls.get()).isEqualTo(1);

            // 5. PARTIAL -> NEEDS_INPUT (never DRAFT_READY)
            nextResponseJson.set("""
                    {
                      "status": "PARTIAL",
                      "measuredAtRaw": "06/12 09:15",
                      "rawModelOutput": {
                        "status": "PARTIAL",
                        "measuredAtRaw": "06/12 09:15",
                        "fields": {
                          "weightKg": {"rawText": "72.4", "rawUnit": "kg", "origin": "EXTRACTED"}
                        },
                        "history": [],
                        "unreadableFields": ["measuredAt"],
                        "warnings": []
                      },
                      "provider": "openai",
                      "model": "gpt-4.1-mini-2025-04-14",
                      "promptVersion": "inbody-vision-extract-v1",
                      "schemaVersion": "inbody_extract_v1",
                      "usage": {"modelCalls": 1, "visionCalls": 1, "providerAttempts": 1, "visionAttempts": 1, "retryCount": 0, "tokensComplete": false, "latencyMs": 90}
                    }
                    """);
            TurnView partialTurn = enabledSvc.sendTurn(
                    studentA, conv.conversationId(), "Đọc lại phiếu InBody này", UUID.randomUUID(), "wf16-partial-1", inbodyMediaId);
            assertThat(partialTurn.workflowDraftSummary().status()).isEqualTo("NEEDS_INPUT");
            assertThat(partialTurn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");

            // 6. OPERATIONAL_ERROR -> FAILED turn, NO draft created
            nextResponseJson.set("""
                    {
                      "status": "OPERATIONAL_ERROR",
                      "errorCode": "WF_PROVIDER_TIMEOUT",
                      "errorMessage": "Timed out",
                      "usage": {"modelCalls": 1, "visionCalls": 1, "providerAttempts": 2, "visionAttempts": 2, "retryCount": 1, "tokensComplete": false, "latencyMs": 500}
                    }
                    """);
            TurnView errTurn = enabledSvc.sendTurn(
                    studentA, conv.conversationId(), "Trích xuất phiếu InBody", UUID.randomUUID(), "wf16-err-1", inbodyMediaId);
            assertThat(errTurn.status()).isEqualTo("FAILED");
            assertThat(errTurn.workflowDraftSummary()).isNull();

            // 7. In-flight cancellation -> late completion must NOT persist a draft
            CountDownLatch entered = new CountDownLatch(1);
            CountDownLatch release = new CountDownLatch(1);
            AtomicInteger draftsBeforeCancel = new AtomicInteger(
                    jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts", Integer.class));

            HttpServer raceServer = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            raceServer.createContext("/internal/v1/workflows/inbody/extract", ex -> {
                entered.countDown();
                try { release.await(5, TimeUnit.SECONDS); } catch (InterruptedException ignored) {}
                byte[] bytes = """
                        {
                          "status": "SUCCEEDED",
                          "measuredAtRaw": "2026-12-06 09:15",
                          "measuredAt": "2026-12-06T09:15",
                          "rawModelOutput": {
                            "status": "SUCCEEDED",
                            "measuredAtRaw": "2026-12-06 09:15",
                            "fields": {"weightKg": {"rawText": "72.4", "rawUnit": "kg", "origin": "EXTRACTED"}},
                            "history": [], "unreadableFields": [], "warnings": []
                          },
                          "provider": "openai", "model": "gpt-4.1-mini-2025-04-14",
                          "promptVersion": "inbody-vision-extract-v1", "schemaVersion": "inbody_extract_v1",
                          "usage": {"modelCalls": 1, "visionCalls": 1, "providerAttempts": 1, "visionAttempts": 1, "retryCount": 0, "tokensComplete": true, "latencyMs": 10}
                        }
                        """.getBytes(StandardCharsets.UTF_8);
                ex.getResponseHeaders().add("Content-Type", "application/json");
                ex.sendResponseHeaders(200, bytes.length);
                try (var os = ex.getResponseBody()) { os.write(bytes); }
            });
            raceServer.start();
            try {
                AiAgentConversationService raceSvc = buildService(raceServer.getAddress().getPort(), mediaProv, true);
                UUID cancelCorr = UUID.randomUUID();
                AtomicReference<TurnView> raceResult = new AtomicReference<>();
                AtomicReference<Throwable> raceErr = new AtomicReference<>();
                Thread t = new Thread(() -> {
                    try {
                        raceResult.set(raceSvc.sendTurn(
                                studentA, conv.conversationId(), "Đọc phiếu InBody này", cancelCorr, "wf16-cancel-race", inbodyMediaId));
                    } catch (Throwable th) {
                        raceErr.set(th);
                    }
                });
                t.start();
                assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
                jdbcTemplate.update(
                        "UPDATE fitness.ai_conversation_turns SET status = 'CANCELLED' WHERE conversation_id = ? AND operation_key = 'wf16-cancel-race'",
                        conv.conversationId());
                jdbcTemplate.update(
                        "UPDATE fitness.ai_runs SET status = 'CANCELLED' WHERE correlation_id = ?",
                        cancelCorr);
                release.countDown();
                t.join(5000);
                assertThat(raceErr.get()).isNull();
                assertThat(raceResult.get()).isNotNull();
                assertThat(raceResult.get().status()).isEqualTo("CANCELLED");
                assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts", Integer.class))
                        .isEqualTo(draftsBeforeCancel.get());
            } finally {
                raceServer.stop(0);
            }

            // 8. Zero writes to domain inbody_reports or measurements
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class))
                    .isEqualTo(inbodyReportsBefore);
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.measurements", Integer.class))
                    .isZero();
        } finally {
            server.stop(0);
        }
    }

    @Test
    void partialOptionalUnreadableIsDraftReadyAndMissingMeasuredAtContinuesInChatWithoutReOcr() throws Exception {
        UUID student = seedStudent();
        UUID inbodyMediaId = UUID.randomUUID();
        UUID exerciseMediaId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.media_files
                  (id, owner_user_id, storage_provider, bucket_name, object_key, content_type, size_bytes, media_purpose, visibility, scan_status)
                VALUES (?, ?, 'LOCAL', 'test-bucket', ?, 'image/jpeg', 2048, ?, 'PRIVATE', 'CLEAN')
                """, inbodyMediaId, student, "ai-inbody-images/" + student + "/" + inbodyMediaId + ".jpg",
                ExerciseImageMediaPort.PURPOSE_AI_INBODY_IMAGE);

        AtomicInteger inbodyCalls = new AtomicInteger();
        AtomicReference<String> nextResponseJson = new AtomicReference<>();
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/internal/v1/workflows/inbody/extract", ex -> {
            inbodyCalls.incrementAndGet();
            byte[] bytes = nextResponseJson.get().getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, bytes.length);
            try (var os = ex.getResponseBody()) { os.write(bytes); }
        });
        server.start();

        try {
            var mediaProv = mediaProvider(student, inbodyMediaId, exerciseMediaId);
            AiAgentConversationService svc = buildService(server.getAddress().getPort(), mediaProv, true);
            var conv = svc.createConversation(student, "STUDENT", null, "InBody UX");

            // 1. PARTIAL due to optional unreadableFields, but measuredAt + valid metrics (including 0) are present -> DRAFT_READY, extractionStatus remains PARTIAL
            nextResponseJson.set("""
                    {
                      "status": "PARTIAL",
                      "measuredAtRaw": "2026-12-06 09:15",
                      "rawModelOutput": {
                        "status": "PARTIAL",
                        "measuredAtRaw": "2026-12-06 09:15",
                        "fields": {
                          "weightKg": {"rawText": "72.4", "rawUnit": "kg", "origin": "EXTRACTED"},
                          "bodyFatMassKg": {"rawText": "0", "rawUnit": "kg", "origin": "EXTRACTED"}
                        },
                        "history": [],
                        "unreadableFields": ["targetWeightKg"],
                        "warnings": []
                      },
                      "provider": "openai",
                      "model": "gpt-4.1-mini-2025-04-14",
                      "promptVersion": "inbody-vision-extract-v1",
                      "schemaVersion": "inbody_extract_v1",
                      "usage": {"modelCalls": 1, "visionCalls": 1, "providerAttempts": 1, "visionAttempts": 1, "retryCount": 0, "tokensComplete": true, "latencyMs": 80}
                    }
                    """);
            TurnView partialReady = svc.sendTurn(
                    student, conv.conversationId(), "Đọc phiếu InBody", UUID.randomUUID(), "ux-partial-ready", inbodyMediaId);
            assertThat(partialReady.resultType()).isEqualTo("PROPOSAL_DRAFT");
            assertThat(partialReady.assistantMessage()).isEqualTo("Đã đọc được 2 chỉ số InBody.");
            assertThat(partialReady.workflowDraftSummary()).isNotNull();
            assertThat(partialReady.workflowDraftSummary().status()).isEqualTo("DRAFT_READY");
            WorkflowDraftView partialDraft = draftService.getDraft(student, partialReady.workflowDraftSummary().draftId(), null);
            assertThat(partialDraft.payload().get("extractionStatus")).isEqualTo("PARTIAL");
            @SuppressWarnings("unchecked")
            Map<String, Object> mergedPartial = (Map<String, Object>) partialDraft.payload().get("mergedFields");
            assertThat(mergedPartial).containsEntry("weightKg", "72.4").containsEntry("bodyFatMassKg", "0");
            assertThat(mergedPartial).doesNotContainKey("targetWeightKg");

            // 2. Missing measuredAt -> NEEDS_INPUT with short question, then chat reply updates same draft with 0 extra OCR calls
            nextResponseJson.set("""
                    {
                      "status": "PARTIAL",
                      "measuredAtRaw": "",
                      "rawModelOutput": {
                        "status": "PARTIAL",
                        "measuredAtRaw": "",
                        "fields": {
                          "weightKg": {"rawText": "70.5", "rawUnit": "kg", "origin": "EXTRACTED"}
                        },
                        "history": [],
                        "unreadableFields": ["measuredAt"],
                        "warnings": []
                      },
                      "provider": "openai",
                      "model": "gpt-4.1-mini-2025-04-14",
                      "promptVersion": "inbody-vision-extract-v1",
                      "schemaVersion": "inbody_extract_v1",
                      "usage": {"modelCalls": 1, "visionCalls": 1, "providerAttempts": 1, "visionAttempts": 1, "retryCount": 0, "tokensComplete": false, "latencyMs": 80}
                    }
                    """);
            TurnView missingDateTurn = svc.sendTurn(
                    student, conv.conversationId(), "Đọc phiếu InBody mới", UUID.randomUUID(), "ux-missing-date", inbodyMediaId);
            assertThat(missingDateTurn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(missingDateTurn.clarificationQuestion()).isEqualTo("Phiếu này đo ngày nào?");
            assertThat(missingDateTurn.workflowDraftSummary().status()).isEqualTo("NEEDS_INPUT");
            UUID targetDraftId = missingDateTurn.workflowDraftSummary().draftId();
            int callsBeforeReply = inbodyCalls.get();

            // Close/cancel other open draft first so single open draft resolves unambiguously, or test direct chat reply
            // Actually, let's cancel the first draft internally to simulate single open draft awaiting date
            workflowCommandServiceProvider.getObject().decideDraft(
                    student, partialDraft.draftId(),
                    new com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest(
                            1, "cancel-first",
                            com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction.CANCEL,
                            null, null));

            TurnView dateReplyTurn = svc.sendTurn(
                    student, conv.conversationId(), "06/12/2026 09:15", UUID.randomUUID(), "ux-date-reply", null);
            assertThat(inbodyCalls.get()).isEqualTo(callsBeforeReply); // 0 extra OCR calls
            assertThat(dateReplyTurn.workflowDraftSummary()).isNotNull();
            assertThat(dateReplyTurn.workflowDraftSummary().draftId()).isEqualTo(targetDraftId);
            assertThat(dateReplyTurn.workflowDraftSummary().revision()).isEqualTo(2);
            assertThat(dateReplyTurn.workflowDraftSummary().status()).isEqualTo("DRAFT_READY");
            assertThat(dateReplyTurn.assistantMessage()).isEqualTo("Đã đọc được 1 chỉ số InBody.");

            // 3. 0 valid metrics -> NEEDS_INPUT reupload prompt, no DRAFT_READY
            nextResponseJson.set("""
                    {
                      "status": "PARTIAL",
                      "measuredAtRaw": "2026-12-06 09:15",
                      "rawModelOutput": {
                        "status": "PARTIAL",
                        "measuredAtRaw": "2026-12-06 09:15",
                        "fields": {},
                        "history": [],
                        "unreadableFields": ["weightKg"],
                        "warnings": []
                      },
                      "provider": "openai",
                      "model": "gpt-4.1-mini-2025-04-14",
                      "promptVersion": "inbody-vision-extract-v1",
                      "schemaVersion": "inbody_extract_v1",
                      "usage": {"modelCalls": 1, "visionCalls": 1, "providerAttempts": 1, "visionAttempts": 1, "retryCount": 0, "tokensComplete": false, "latencyMs": 80}
                    }
                    """);
            TurnView zeroMetricsTurn = svc.sendTurn(
                    student, conv.conversationId(), "Đọc phiếu InBody mờ", UUID.randomUUID(), "ux-zero-metrics", inbodyMediaId);
            assertThat(zeroMetricsTurn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(zeroMetricsTurn.clarificationQuestion()).isEqualTo("Ảnh chưa đủ rõ để đọc chỉ số. Bạn gửi lại ảnh rõ hơn nhé.");
            assertThat(zeroMetricsTurn.workflowDraftSummary().status()).isEqualTo("NEEDS_INPUT");
        } finally {
            server.stop(0);
        }
    }
}
