package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiWorkflowErasure;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentCitationValidator;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.TurnView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseRecognitionContextService;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowIntentFallbackClassifier;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeRetrievalUseCase;
import com.fitnesscoaching.platform.modules.content.application.service.F01RunEvidenceTracker;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserTimePreferencesQuery;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureService;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureWorker;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;

import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.service.mode=http",
        "ai.exercise-image.enabled=true",
        "account.erasure.worker-enabled=false",
        "account.erasure.request-enabled=true",
        "app.scheduling.enabled=false"
})
class AiExerciseRecognitionContextIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf10_recognition_it")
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
    @Autowired private ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider;
    @Autowired private ObjectProvider<CurrentUserQuery> currentUserQueryProvider;
    @Autowired private ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider;
    @Autowired private ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider;
    @Autowired private ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider;
    @Autowired private ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider;
    @Autowired private ObjectProvider<ExerciseRecognitionContextService> recognitionContextServiceProvider;
    @Autowired private AiWorkflowDraftService workflowDraftService;
    @Autowired private AccountErasureService accountErasureService;
    @Autowired private AccountErasureWorker accountErasureWorker;
    @Autowired private AccountErasureFence erasureFence;

    @BeforeEach
    void cleanTables() {
        jdbcTemplate.execute("DELETE FROM fitness.ai_workflow_command_receipts");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversation_contexts");
        jdbcTemplate.execute("DELETE FROM fitness.ai_workflow_draft_revisions");
        jdbcTemplate.execute("UPDATE fitness.ai_conversation_turns SET workflow_draft_id = NULL");
        jdbcTemplate.execute("DELETE FROM fitness.ai_workflow_drafts");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversation_turns");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversations");
        jdbcTemplate.execute("DELETE FROM fitness.ai_runs");
        jdbcTemplate.execute("DELETE FROM fitness.media_files");
    }

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF10 Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, id + "@fit.local");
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

    private UUID seedExerciseImage(UUID ownerId, String sha256) {
        UUID mediaId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.media_files (
                    id, owner_user_id, storage_provider, bucket_name, object_key,
                    content_type, size_bytes, checksum_sha256, media_purpose, visibility, scan_status
                ) VALUES (?, ?, 'S3', 'test-bucket', ?, 'image/jpeg', 2048, ?, 'AI_EXERCISE_IMAGE', 'PRIVATE', 'CLEAN')
                """, mediaId, ownerId, "ai-exercise/" + mediaId + ".jpg", sha256);
        return mediaId;
    }

    private AiAgentConversationService buildService(int port, ObjectProvider<ExerciseRecognitionContextService> customRecProvider) {
        AiServiceProperties httpProps = new AiServiceProperties(
                true, "http", "http://127.0.0.1:" + port, "test-key", 5000, 10000);
        return new AiAgentConversationService(
                jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                httpProps, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                exerciseImageMediaPortProvider, currentUserQueryProvider, timePreferencesQueryProvider,
                coachingContextQueryProvider, fallbackClassifierProvider, workflowCommandServiceProvider,
                customRecProvider != null ? customRecProvider : recognitionContextServiceProvider,
                true, false, true);
    }

    private HttpServer startStub(
            AtomicInteger httpCalls,
            Function<Map<String, Object>, Map<String, Object>> recognitionBuilder
    ) throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/internal/v1/agent/turns", exchange -> {
            try {
                httpCalls.incrementAndGet();
                byte[] reqBytes = exchange.getRequestBody().readAllBytes();
                @SuppressWarnings("unchecked")
                Map<String, Object> reqBody = objectMapper.readValue(reqBytes, Map.class);
                @SuppressWarnings("unchecked")
                Map<String, Object> binding = (Map<String, Object>) reqBody.get("binding");
                Map<String, Object> rec = recognitionBuilder.apply(reqBody);
                String decision = String.valueOf(rec.get("decision"));
                String label = rec.get("predictedLabel") != null ? String.valueOf(rec.get("predictedLabel")) : null;

                Map<String, Object> respBody = new java.util.LinkedHashMap<>();
                respBody.put("runId", binding.get("runId"));
                respBody.put("correlationId", binding.get("correlationId"));
                respBody.put("answer", "SUPPORTED".equals(decision) ? "Bài tập trong ảnh là " + label + "." : "");
                respBody.put("answerBasis", "SUPPORTED".equals(decision) ? "EXERCISE_IMAGE_OBSERVED" : "NONE");
                respBody.put("resultType", "SUPPORTED".equals(decision) ? "INFORMATION" : "CLARIFICATION_REQUIRED");
                respBody.put("reasonCode", "SUPPORTED".equals(decision) ? "NONE" : "CLARIFICATION_REQUIRED");
                if (!"SUPPORTED".equals(decision)) {
                    respBody.put("clarificationQuestion", "Ảnh chưa đủ rõ, vui lòng chụp lại.");
                }
                respBody.put("citations", List.of());
                respBody.put("evidenceChunkIds", List.of());
                respBody.put("steps", List.of(Map.of(
                        "action", "TOOL_CALL",
                        "toolName", "recognize_exercise_image",
                        "status", "OK"
                )));
                respBody.put("recognition", rec);
                respBody.put("usage", Map.ofEntries(
                        Map.entry("modelCalls", 2),
                        Map.entry("visionCalls", 1),
                        Map.entry("toolCalls", 1),
                        Map.entry("cacheHits", 0),
                        Map.entry("providerAttempts", 2),
                        Map.entry("visionAttempts", 1),
                        Map.entry("retryCount", 0),
                        Map.entry("tokensComplete", true),
                        Map.entry("inputTokens", 80),
                        Map.entry("outputTokens", 20),
                        Map.entry("totalTokens", 100)
                ));
                byte[] out = objectMapper.writeValueAsBytes(respBody);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, out.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(out);
                }
            } catch (Throwable t) {
                t.printStackTrace();
                byte[] err = String.valueOf(t.getMessage()).getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(500, err.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(err);
                }
            }
        });
        server.start();
        return server;
    }

    @Test
    void fullRecognitionPersistenceReferenceResolutionCacheHitInvalidationAndErasure() throws Exception {
        UUID studentA = seedStudent();
        UUID studentB = seedStudent();
        Integer exercisesBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.exercises", Integer.class);
        String sha1 = "1".repeat(64);
        String sha2 = "2".repeat(64);
        String shaAsk = "3".repeat(64);
        UUID media1 = seedExerciseImage(studentA, sha1);
        UUID media1Duplicate = seedExerciseImage(studentA, sha1);
        UUID media2 = seedExerciseImage(studentA, sha2);
        UUID mediaAsk = seedExerciseImage(studentA, shaAsk);
        UUID mediaB = seedExerciseImage(studentB, sha1);

        Map<String, String> shaByMediaId = new ConcurrentHashMap<>();
        shaByMediaId.put(media1.toString(), sha1);
        shaByMediaId.put(media1Duplicate.toString(), sha1);
        shaByMediaId.put(media2.toString(), sha2);
        shaByMediaId.put(mediaAsk.toString(), shaAsk);
        shaByMediaId.put(mediaB.toString(), sha1);

        AtomicInteger httpCalls = new AtomicInteger(0);
        HttpServer server = startStub(httpCalls, req -> {
            @SuppressWarnings("unchecked")
            Map<String, Object> binding = (Map<String, Object>) req.get("binding");
            String mid = String.valueOf(binding.get("attachedMediaId"));
            String sha = shaByMediaId.get(mid);
            if (mid.equals(mediaAsk.toString())) {
                return Map.of(
                        "mediaId", mid,
                        "decision", "ASK",
                        "observedExercise", "Blurred prone posture",
                        "askReason", "Không rõ góc khuỷu tay.",
                        "provider", "openai_vision",
                        "model", "gpt-4.1-mini-2025-04-14",
                        "promptVersion", ExerciseRecognitionContextService.DEFAULT_PROMPT_VERSION,
                        "schemaVersion", ExerciseRecognitionContextService.DEFAULT_SCHEMA_VERSION,
                        "imageSha256", sha,
                        "resultSource", "PROVIDER"
                );
            }
            String label = sha.equals(sha2) ? "Side Plank" : "Bulgarian Split Squat";
            String observed = sha.equals(sha2) ? "Lateral forearm plank" : "Single-leg split squat";
            return Map.of(
                    "mediaId", mid,
                    "decision", "SUPPORTED",
                    "predictedLabel", label,
                    "observedExercise", observed,
                    "provider", "openai_vision",
                    "model", "gpt-4.1-mini-2025-04-14",
                    "promptVersion", ExerciseRecognitionContextService.DEFAULT_PROMPT_VERSION,
                    "schemaVersion", ExerciseRecognitionContextService.DEFAULT_SCHEMA_VERSION,
                    "imageSha256", sha,
                    "resultSource", "PROVIDER"
            );
        });

        try {
            AiAgentConversationService svc = buildService(server.getAddress().getPort(), null);
            var convA = svc.createConversation(studentA, "STUDENT", studentA, "WF-10 IT");
            var convA2 = svc.createConversation(studentA, "STUDENT", studentA, "WF-10 Second Conv");
            var convB = svc.createConversation(studentB, "STUDENT", studentB, "WF-10 Student B");

            // 1. "bài này" before any image -> CLARIFICATION_REQUIRED (0 HTTP calls)
            TurnView noImageRef = svc.sendTurn(studentA, convA.conversationId(), "Thêm bài này vào ngày mai",
                    UUID.randomUUID(), "wf10-no-img", null);
            assertThat(noImageRef.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(httpCalls.get()).isZero();

            // 2. ASK image stored structurally, never treated as SUPPORTED
            TurnView askTurn = svc.sendTurn(studentA, convA.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf10-ask", mediaAsk);
            assertThat(askTurn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(askTurn.recognition()).isNotNull();
            assertThat(askTurn.recognition().decision()).isEqualTo("ASK");
            assertThat(askTurn.recognition().predictedLabel()).isNull();
            assertThat(httpCalls.get()).isEqualTo(1);

            TurnView refAfterAsk = svc.sendTurn(studentA, convA.conversationId(), "Thêm bài này vào ngày mai",
                    UUID.randomUUID(), "wf10-ref-ask", null);
            assertThat(refAfterAsk.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(httpCalls.get()).isEqualTo(1);

            // 3. Recognize SUPPORTED image 1 -> persisted + TurnView.recognition populated
            TurnView rec1 = svc.sendTurn(studentA, convA.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf10-rec1", media1);
            assertThat(rec1.resultType()).isEqualTo("INFORMATION");
            assertThat(rec1.recognition()).isNotNull();
            assertThat(rec1.recognition().predictedLabel()).isEqualTo("Bulgarian Split Squat");
            assertThat(rec1.recognition().resultSource()).isEqualTo("PROVIDER");
            assertThat(httpCalls.get()).isEqualTo(2);

            // 4. Retry same operationKey -> idempotent replay (0 duplicate contexts, 0 HTTP calls)
            TurnView rec1Replay = svc.sendTurn(studentA, convA.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf10-rec1", media1);
            assertThat(rec1Replay.turnId()).isEqualTo(rec1.turnId());
            assertThat(httpCalls.get()).isEqualTo(2);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.ai_conversation_contexts WHERE turn_id = ?",
                    Integer.class, rec1.turnId())).isEqualTo(1);

            // 5. Follow-up "bài này" & "Thêm bài này vào ngày mai" -> 0 HTTP calls, preserves recognition + WF_PLAN_PATCH_NOT_IMPLEMENTED
            TurnView refName = svc.sendTurn(studentA, convA.conversationId(), "Bài này tên gì?",
                    UUID.randomUUID(), "wf10-ref-name", null);
            assertThat(refName.resultType()).isEqualTo("INFORMATION");
            assertThat(refName.recognition()).isNotNull();
            assertThat(refName.recognition().predictedLabel()).isEqualTo("Bulgarian Split Squat");
            assertThat(httpCalls.get()).isEqualTo(2);

            TurnView refPatch = svc.sendTurn(studentA, convA.conversationId(), "Thêm bài này vào ngày mai",
                    UUID.randomUUID(), "wf10-ref-patch", null);
            assertThat(refPatch.resultType()).isEqualTo("INSUFFICIENT_DATA");
            assertThat(refPatch.reasonCode()).isEqualTo("WF_PLAN_PATCH_NOT_IMPLEMENTED");
            assertThat(refPatch.recognition()).isNotNull();
            assertThat(refPatch.recognition().predictedLabel()).isEqualTo("Bulgarian Split Squat");
            assertThat(httpCalls.get()).isEqualTo(2);

            // 6. Reload using a fresh service instance -> persisted structured recognition survives
            AiAgentConversationService reloadedSvc = buildService(server.getAddress().getPort(), null);
            var loadedConv = reloadedSvc.getConversation(studentA, convA.conversationId());
            assertThat(loadedConv.turns().stream().filter(t -> t.turnId().equals(rec1.turnId())).findFirst())
                    .isPresent()
                    .get()
                    .satisfies(t -> assertThat(t.recognition().predictedLabel()).isEqualTo("Bulgarian Split Squat"));
            assertThat(workflowDraftService.listConversationContexts(studentA, convA.conversationId())).hasSize(2);

            // 7. Cache hit on duplicate media with same SHA-256 (0 HTTP calls, 0 new tokens, cacheHits=1)
            TurnView cachedTurn = svc.sendTurn(studentA, convA.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf10-cache-hit", media1Duplicate);
            assertThat(cachedTurn.resultType()).isEqualTo("INFORMATION");
            assertThat(cachedTurn.recognition()).isNotNull();
            assertThat(cachedTurn.recognition().resultSource()).isEqualTo("CACHE");
            assertThat(cachedTurn.recognition().originContextId()).isEqualTo(rec1.recognition().recognitionId());
            assertThat(httpCalls.get()).isEqualTo(2);
            Map<String, Object> cacheRun = jdbcTemplate.queryForMap(
                    "SELECT input_token_count, output_token_count, output_payload::text AS payload FROM fitness.ai_runs WHERE id = ?",
                    cachedTurn.aiRunId());
            assertThat(cacheRun.get("input_token_count")).isNull();
            assertThat(cacheRun.get("output_token_count")).isNull();
            assertThat(String.valueOf(cacheRun.get("payload"))).contains("\"cacheHits\": 1");
            assertThat(String.valueOf(cacheRun.get("payload"))).contains("\"modelCalls\": 0");

            // 8. Explicit re-recognize bypasses cache (HTTP calls 2 -> 3)
            TurnView reRecTurn = svc.sendTurn(studentA, convA.conversationId(), "Nhận diện lại ảnh này giúp tôi",
                    UUID.randomUUID(), "wf10-rerec", media1Duplicate);
            assertThat(reRecTurn.resultType()).isEqualTo("INFORMATION");
            assertThat(reRecTurn.recognition().resultSource()).isEqualTo("PROVIDER");
            assertThat(httpCalls.get()).isEqualTo(3);

            // 9. Different model version forces cache miss (HTTP calls 3 -> 4)
            StaticListableBeanFactory vBf = new StaticListableBeanFactory();
            vBf.addBean("recSvc", new ExerciseRecognitionContextService(
                    jdbcTemplate, objectMapper, clock, erasureFence, exerciseImageMediaPortProvider,
                    "gpt-4.1-mini-2026-01-01",
                    ExerciseRecognitionContextService.DEFAULT_PROMPT_VERSION,
                    ExerciseRecognitionContextService.DEFAULT_SCHEMA_VERSION,
                    0L));
            AiAgentConversationService vSvc = buildService(
                    server.getAddress().getPort(), vBf.getBeanProvider(ExerciseRecognitionContextService.class));
            vSvc.sendTurn(studentA, convA.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf10-ver-miss", media1Duplicate);
            assertThat(httpCalls.get()).isEqualTo(4);

            // 10. Cross-account same SHA-256 NEVER reuses studentA's cache (HTTP calls 4 -> 5)
            TurnView studentBTurn = svc.sendTurn(studentB, convB.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf10-cross-acc", mediaB);
            assertThat(studentBTurn.recognition().resultSource()).isEqualTo("PROVIDER");
            assertThat(httpCalls.get()).isEqualTo(5);
            // Cross-conversation explicit recognitionId from convA rejected in convA2
            assertThat(svc.sendTurn(studentA, convA2.conversationId(),
                    "Thêm bài này " + rec1.recognition().recognitionId() + " vào ngày mai",
                    UUID.randomUUID(), "wf10-cross-conv-ref", null).resultType())
                    .isEqualTo("CLARIFICATION_REQUIRED");
            assertThatThrownBy(() -> workflowDraftService.listConversationContexts(studentB, convA.conversationId()))
                    .isInstanceOf(AiRunAccessDeniedException.class);

            // 11. Multiple distinct exercises in convA -> "bài này" asks clarification; explicit recognitionId works
            TurnView rec2 = svc.sendTurn(studentA, convA.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf10-rec2", media2);
            assertThat(rec2.recognition().predictedLabel()).isEqualTo("Side Plank");
            assertThat(httpCalls.get()).isEqualTo(6);

            TurnView ambiguousRef = svc.sendTurn(studentA, convA.conversationId(), "Thêm bài này vào ngày mai",
                    UUID.randomUUID(), "wf10-ambig", null);
            assertThat(ambiguousRef.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(ambiguousRef.reasonCode()).isEqualTo("WF_AMBIGUOUS_EXERCISE_REFERENCE");
            assertThat(httpCalls.get()).isEqualTo(6);

            TurnView explicitRef = svc.sendTurn(studentA, convA.conversationId(),
                    "Thêm bài này " + rec2.recognition().recognitionId() + " vào ngày mai",
                    UUID.randomUUID(), "wf10-explicit", null);
            assertThat(explicitRef.resultType()).isEqualTo("INSUFFICIENT_DATA");
            assertThat(explicitRef.reasonCode()).isEqualTo("WF_PLAN_PATCH_NOT_IMPLEMENTED");
            assertThat(explicitRef.recognition().predictedLabel()).isEqualTo("Side Plank");

            // 12. Revoke media2 -> explicit reference to rec2 and reuse of media2 denied/rejected (0 HTTP calls)
            jdbcTemplate.update("UPDATE fitness.media_files SET deleted_at = now() WHERE id = ?", media2);
            TurnView afterRevokeRef = svc.sendTurn(studentA, convA.conversationId(),
                    "Thêm bài này " + rec2.recognition().recognitionId() + " vào ngày mai",
                    UUID.randomUUID(), "wf10-revoked-ref", null);
            assertThat(afterRevokeRef.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThatThrownBy(() -> svc.sendTurn(studentA, convA.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf10-revoked-reuse", media2))
                    .isInstanceOf(AiRunAccessDeniedException.class);
            assertThat(httpCalls.get()).isEqualTo(6);

            // 13. Zero domain writes in catalog, planner templates, inbody, or schedule/drafts
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.exercises", Integer.class))
                    .isEqualTo(exercisesBefore);
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class)).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class)).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class)).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches", Integer.class)).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts", Integer.class)).isZero();

            // 14. Account erasure cleans ai_conversation_contexts for studentB & blocks post-erasure writes
            byte[] statusKeyBytes = new byte[32];
            new java.security.SecureRandom().nextBytes(statusKeyBytes);
            String statusKey = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(statusKeyBytes);
            accountErasureService.request(studentB, UUID.randomUUID(), statusKey);
            assertThat(accountErasureWorker.processOne()).isTrue();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.ai_conversation_contexts WHERE actor_id = ? OR subject_id = ?",
                    Integer.class, studentB, studentB)).isZero();
            assertThatThrownBy(() -> svc.sendTurn(studentB, convB.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf10-post-erase", mediaB))
                    .isInstanceOf(com.fitnesscoaching.platform.common.exception.AccountUnavailableException.class)
                    .hasMessage("Actor account is not active");
            assertThat(httpCalls.get()).isEqualTo(6);
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.ai_conversation_contexts WHERE actor_id = ? OR subject_id = ?",
                    Integer.class, studentB, studentB)).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.ai_workflow_drafts", Integer.class)).isZero();
        } finally {
            server.stop(0);
        }
    }

    @Test
    void concurrentRequestsSameImageCoalesceAndCancelledTurnDoesNotPersistContext() throws Exception {
        UUID student = seedStudent();
        String shaConcurrent = "4".repeat(64);
        String shaCancel = "5".repeat(64);
        UUID mediaConcurrent = seedExerciseImage(student, shaConcurrent);
        UUID mediaCancel = seedExerciseImage(student, shaCancel);

        AtomicInteger httpCalls = new AtomicInteger(0);
        CountDownLatch slowEntered = new CountDownLatch(1);
        CountDownLatch releaseSlow = new CountDownLatch(1);

        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/internal/v1/agent/turns", exchange -> {
            try {
                httpCalls.incrementAndGet();
                byte[] reqBytes = exchange.getRequestBody().readAllBytes();
                @SuppressWarnings("unchecked")
                Map<String, Object> reqBody = objectMapper.readValue(reqBytes, Map.class);
                @SuppressWarnings("unchecked")
                Map<String, Object> binding = (Map<String, Object>) reqBody.get("binding");
                String mid = String.valueOf(binding.get("attachedMediaId"));
                if (mid.equals(mediaCancel.toString())) {
                    slowEntered.countDown();
                    releaseSlow.await(5, TimeUnit.SECONDS);
                } else {
                    Thread.sleep(150);
                }
                Map<String, Object> respBody = Map.ofEntries(
                        Map.entry("runId", binding.get("runId")),
                        Map.entry("correlationId", binding.get("correlationId")),
                        Map.entry("answer", "Bài tập là Push-up."),
                        Map.entry("answerBasis", "EXERCISE_IMAGE_OBSERVED"),
                        Map.entry("resultType", "INFORMATION"),
                        Map.entry("reasonCode", "NONE"),
                        Map.entry("citations", List.of()),
                        Map.entry("evidenceChunkIds", List.of()),
                        Map.entry("steps", List.of(Map.of(
                                "action", "TOOL_CALL",
                                "toolName", "recognize_exercise_image",
                                "status", "OK"
                        ))),
                        Map.entry("recognition", Map.of(
                                "mediaId", mid,
                                "decision", "SUPPORTED",
                                "predictedLabel", "Push-up",
                                "observedExercise", "Standard push-up",
                                "provider", "openai_vision",
                                "model", "gpt-4.1-mini-2025-04-14",
                                "promptVersion", ExerciseRecognitionContextService.DEFAULT_PROMPT_VERSION,
                                "schemaVersion", ExerciseRecognitionContextService.DEFAULT_SCHEMA_VERSION,
                                "imageSha256", mid.equals(mediaCancel.toString()) ? shaCancel : shaConcurrent,
                                "resultSource", "PROVIDER"
                        )),
                        Map.entry("usage", Map.ofEntries(
                                Map.entry("modelCalls", 2),
                                Map.entry("visionCalls", 1),
                                Map.entry("toolCalls", 1),
                                Map.entry("cacheHits", 0),
                                Map.entry("providerAttempts", 2),
                                Map.entry("visionAttempts", 1),
                                Map.entry("retryCount", 0),
                                Map.entry("tokensComplete", true),
                                Map.entry("inputTokens", 50),
                                Map.entry("outputTokens", 15),
                                Map.entry("totalTokens", 65)
                        ))
                );
                byte[] out = objectMapper.writeValueAsBytes(respBody);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, out.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(out);
                }
            } catch (Throwable t) {
                t.printStackTrace();
            }
        });
        server.start();

        var executor = Executors.newFixedThreadPool(2);
        try {
            AiAgentConversationService svc = buildService(server.getAddress().getPort(), null);
            var conv = svc.createConversation(student, "STUDENT", student, "WF-10 Concurrency IT");

            // 1. Two concurrent requests for same image -> coalesced into 1 HTTP Vision call
            CyclicBarrier barrier = new CyclicBarrier(2);
            Future<TurnView> f1 = executor.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                return svc.sendTurn(student, conv.conversationId(), "Đây là bài gì?",
                        UUID.randomUUID(), "wf10-conc-1", mediaConcurrent);
            });
            Future<TurnView> f2 = executor.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                return svc.sendTurn(student, conv.conversationId(), "Đây là bài gì?",
                        UUID.randomUUID(), "wf10-conc-2", mediaConcurrent);
            });
            TurnView t1 = f1.get(15, TimeUnit.SECONDS);
            TurnView t2 = f2.get(15, TimeUnit.SECONDS);
            assertThat(t1.resultType()).isEqualTo("INFORMATION");
            assertThat(t2.resultType()).isEqualTo("INFORMATION");
            assertThat(httpCalls.get()).isEqualTo(1);

            // 2. Cancelled turn while Vision HTTP is in flight -> late result does NOT persist context
            Future<TurnView> slowFuture = executor.submit(() -> svc.sendTurn(
                    student, conv.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf10-cancel-inflight", mediaCancel));
            assertThat(slowEntered.await(5, TimeUnit.SECONDS)).isTrue();
            UUID pendingTurnId = jdbcTemplate.queryForObject(
                    "SELECT id FROM fitness.ai_conversation_turns WHERE conversation_id = ? AND operation_key = 'wf10-cancel-inflight'",
                    UUID.class, conv.conversationId());
            svc.cancelTurn(student, conv.conversationId(), pendingTurnId);
            releaseSlow.countDown();
            TurnView cancelledView = slowFuture.get(15, TimeUnit.SECONDS);
            assertThat(cancelledView.status()).isEqualTo("CANCELLED");
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.ai_conversation_contexts WHERE turn_id = ?",
                    Integer.class, pendingTurnId)).isZero();
        } finally {
            executor.shutdownNow();
            server.stop(0);
        }
    }
}
