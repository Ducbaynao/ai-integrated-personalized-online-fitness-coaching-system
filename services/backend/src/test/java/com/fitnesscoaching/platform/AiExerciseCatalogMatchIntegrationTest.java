package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentCitationValidator;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.TurnView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowCommandResponse;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseCatalogMatcherService;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseRecognitionContextService;
import com.fitnesscoaching.platform.modules.ai.application.service.PlanDayPatchService;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowIntentFallbackClassifier;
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
import org.springframework.beans.factory.support.StaticListableBeanFactory;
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

import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.service.mode=http",
        "ai.exercise-image.enabled=true",
        "ai.workflow.dated-planner-enabled=true",
        "account.erasure.worker-enabled=false",
        "account.erasure.request-enabled=true",
        "app.scheduling.enabled=false"
})
class AiExerciseCatalogMatchIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf11_match_it")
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
    @Autowired private AiWorkflowCommandService workflowCommandService;
    @Autowired private ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider;
    @Autowired private ObjectProvider<ExerciseRecognitionContextService> recognitionContextServiceProvider;
    @Autowired private ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider;
    @Autowired private AiWorkflowDraftService workflowDraftService;
    @Autowired private ObjectProvider<AiWorkflowDraftService> workflowDraftServiceProvider;
    @Autowired private ObjectProvider<PlanDayPatchService> planDayPatchServiceProvider;
    @Autowired private AccountErasureService accountErasureService;
    @Autowired private AccountErasureWorker accountErasureWorker;

    private AiAgentConversationService buildService(int port) {
        AiServiceProperties props = new AiServiceProperties(
                true, "http", "http://127.0.0.1:" + port, "internal-secret", 2000, 10000);
        return new AiAgentConversationService(
                jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                props, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                exerciseImageMediaPortProvider, currentUserQueryProvider, timePreferencesQueryProvider,
                coachingContextQueryProvider, fallbackClassifierProvider, workflowCommandServiceProvider,
                recognitionContextServiceProvider, catalogMatcherProvider, workflowDraftServiceProvider, planDayPatchServiceProvider,
                true, false, true
        );
    }

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF11 Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf11-" + id + "@fit.local");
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

    @Test
    void fullCatalogAndCustomMatchingClarifySelectionRevalidationResumeAndErasure() throws Exception {
        UUID studentA = seedStudent();
        UUID studentB = seedStudent();

        UUID plankExId = seedCatalogExercise("WF11-PLANK-" + UUID.randomUUID(), "Forearm Plank");
        UUID plankVarId = seedVariation(plankExId, "WF11-PLANK-STD", "Standard Forearm Plank", true);

        UUID squatExId = seedCatalogExercise("WF11-SQUAT-" + UUID.randomUUID(), "Squat");
        UUID squatBbVarId = seedVariation(squatExId, "WF11-SQUAT-BB", "Barbell Back Squat", true);
        UUID squatDbVarId = seedVariation(squatExId, "WF11-SQUAT-DB", "Dumbbell Squat", false);

        UUID rdlExId = seedCatalogExercise("WF11-RDL-" + UUID.randomUUID(), "Romanian Deadlift");
        seedVariation(rdlExId, "WF11-RDL-BB", "Barbell Romanian Deadlift", true);

        int exercisesBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.exercises", Integer.class);

        UUID mediaSquat = seedExerciseImage(studentA, "1".repeat(64));
        UUID mediaBulgarian = seedExerciseImage(studentA, "2".repeat(64));
        UUID mediaAsk = seedExerciseImage(studentA, "3".repeat(64));

        AtomicInteger httpCalls = new AtomicInteger(0);
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/internal/v1/agent/turns", exchange -> {
            try {
                httpCalls.incrementAndGet();
                byte[] reqBytes = exchange.getRequestBody().readAllBytes();
                @SuppressWarnings("unchecked")
                Map<String, Object> reqBody = objectMapper.readValue(reqBytes, Map.class);
                @SuppressWarnings("unchecked")
                Map<String, Object> binding = (Map<String, Object>) reqBody.get("binding");
                UUID runId = UUID.fromString(String.valueOf(binding.get("runId")));
                UUID correlationId = UUID.fromString(String.valueOf(binding.get("correlationId")));
                String mid = String.valueOf(binding.get("attachedMediaId"));

                Map<String, Object> rec = new LinkedHashMap<>();
                rec.put("mediaId", mid);
                rec.put("provider", "openai_vision");
                rec.put("model", "gpt-4.1-mini-2025-04-14");
                rec.put("promptVersion", ExerciseRecognitionContextService.DEFAULT_PROMPT_VERSION);
                rec.put("schemaVersion", ExerciseRecognitionContextService.DEFAULT_SCHEMA_VERSION);
                rec.put("resultSource", "PROVIDER");

                String resultType = "INFORMATION";
                String answer = "OK";
                String clarification = null;
                if (mid.equals(mediaSquat.toString())) {
                    rec.put("decision", "SUPPORTED");
                    rec.put("predictedLabel", "Squat");
                    rec.put("observedExercise", "Two-leg squat pattern");
                    rec.put("imageSha256", "1".repeat(64));
                    answer = "Bài tập là Squat.";
                } else if (mid.equals(mediaBulgarian.toString())) {
                    rec.put("decision", "SUPPORTED");
                    rec.put("predictedLabel", "Bulgarian Split Squat");
                    rec.put("observedExercise", "Single-leg rear-foot-elevated split squat");
                    rec.put("imageSha256", "2".repeat(64));
                    answer = "Bài tập là Bulgarian Split Squat.";
                } else {
                    rec.put("decision", "ASK");
                    rec.put("predictedLabel", null);
                    rec.put("observedExercise", "Blurry silhouette");
                    rec.put("askReason", "Ảnh bị mờ");
                    rec.put("imageSha256", "3".repeat(64));
                    resultType = "CLARIFICATION_REQUIRED";
                    answer = "";
                    clarification = "Ảnh bị mờ, vui lòng chụp rõ hơn.";
                }

                Map<String, Object> resp = new LinkedHashMap<>();
                resp.put("runId", runId.toString());
                resp.put("correlationId", correlationId.toString());
                resp.put("runStatus", "SUCCEEDED");
                resp.put("resultType", resultType);
                resp.put("reasonCode", "CLARIFICATION_REQUIRED".equals(resultType) ? "CLARIFICATION_REQUIRED" : "NONE");
                resp.put("answerBasis", "CLARIFICATION_REQUIRED".equals(resultType) ? "NONE" : "EXERCISE_IMAGE_OBSERVED");
                resp.put("answer", answer);
                resp.put("clarificationQuestion", clarification);
                resp.put("citations", List.of());
                resp.put("evidenceChunkIds", List.of());
                resp.put("recognition", rec);
                resp.put("stopReason", "COMPLETED");
                resp.put("promptVersion", "v1");
                resp.put("model", "gpt-4.1-mini-2025-04-14");
                resp.put("provider", "openai");
                resp.put("steps", List.of(Map.of(
                        "action", "TOOL_CALL",
                        "toolName", "recognize_exercise_image",
                        "status", "OK"
                )));
                resp.put("usage", Map.ofEntries(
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

                byte[] out = objectMapper.writeValueAsString(resp).getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, out.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(out);
                }
            } catch (Exception ex) {
                exchange.sendResponseHeaders(500, 0);
                exchange.close();
            }
        });
        server.start();

        try {
            AiAgentConversationService svc = buildService(server.getAddress().getPort());
            var convExact = svc.createConversation(studentA, "Exact", null, null);
            var convMulti = svc.createConversation(studentA, "MultiVar", null, null);
            var convCustom = svc.createConversation(studentA, "Custom", null, null);
            var convAsk = svc.createConversation(studentA, "Ask", null, null);
            var convOther = svc.createConversation(studentB, "Other", null, null);

            // 1. Exact single-variation catalog match -> ready proposal, no provider call or domain write.
            TurnView exactTurn = svc.sendTurn(studentA, convExact.conversationId(),
                    "Thêm bài Forearm Plank vào ngày mai", UUID.randomUUID(), "wf11-exact", null);
            assertThat(httpCalls.get()).isZero();
            assertThat(exactTurn.resultType()).isEqualTo("PROPOSAL_DRAFT");
            assertThat(exactTurn.reasonCode()).isEqualTo("NONE");
            assertThat(exactTurn.assistantMessage()).doesNotContain("đã thêm").doesNotContain("đã lưu");
            assertThat(exactTurn.workflowDraftSummary()).isNotNull();
            WorkflowDraftView exactDraft = workflowDraftService.getDraft(studentA, exactTurn.workflowDraftSummary().draftId(), null);
            assertThat(assertReadySelection(exactDraft, "CATALOG").get("id")).isEqualTo(plankExId.toString());
            @SuppressWarnings("unchecked")
            Map<String, Object> exactRef = (Map<String, Object>) exactDraft.payload().get("resolvedExerciseRef");
            assertThat(exactRef.get("source")).isEqualTo("CATALOG");
            assertThat(exactRef.get("catalogExerciseId")).isEqualTo(plankExId.toString());
            assertThat(exactRef.get("catalogVariationId")).isEqualTo(plankVarId.toString());
            assertThat(exactRef.get("confirmationState")).isEqualTo("CATALOG_AUTO_MATCHED");

            // 2. Controlled alias ("RDL") -> 0 HTTP calls, matches Romanian Deadlift
            TurnView aliasTurn = svc.sendTurn(studentA, convExact.conversationId(),
                    "Thêm bài RDL vào ngày mai", UUID.randomUUID(), "wf11-alias", null);
            assertThat(httpCalls.get()).isZero();
            assertThat(aliasTurn.resultType()).isEqualTo("PROPOSAL_DRAFT");
            assertThat(aliasTurn.workflowDraftSummary()).isNotNull();
            WorkflowDraftView aliasDraft = workflowDraftService.getDraft(studentA, aliasTurn.workflowDraftSummary().draftId(), null);
            assertThat(assertReadySelection(aliasDraft, "CATALOG").get("id")).isEqualTo(rdlExId.toString());
            @SuppressWarnings("unchecked")
            Map<String, Object> aliasRef = (Map<String, Object>) aliasDraft.payload().get("resolvedExerciseRef");
            assertThat(aliasRef.get("catalogExerciseId")).isEqualTo(rdlExId.toString());
            assertThat(aliasRef.get("matchMethod")).isEqualTo("CONTROLLED_ALIAS");

            // 3. Pure recognition ("Đây là bài gì?") must NOT create a draft or force variation selection
            TurnView idOnly = svc.sendTurn(studentA, convMulti.conversationId(),
                    "Đây là bài gì?", UUID.randomUUID(), "wf11-id-squat", mediaSquat);
            assertThat(httpCalls.get()).isEqualTo(1);
            assertThat(idOnly.resultType()).isEqualTo("INFORMATION");
            assertThat(idOnly.workflowDraftSummary()).isNull();

            // 4. "Thêm bài này vào ngày mai" on multi-variation Squat -> AMBIGUOUS (0 extra HTTP calls)
            TurnView multiPatch = svc.sendTurn(studentA, convMulti.conversationId(),
                    "Thêm bài này vào ngày mai", UUID.randomUUID(), "wf11-multi-squat", null);
            assertThat(httpCalls.get()).isEqualTo(1);
            assertThat(multiPatch.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(multiPatch.reasonCode()).isEqualTo("WF_AMBIGUOUS_EXERCISE_MATCH");
            assertThat(multiPatch.workflowDraftSummary()).isNotNull();
            UUID multiDraftId = multiPatch.workflowDraftSummary().draftId();

            // Reject selection outside options
            assertThatThrownBy(() -> workflowCommandService.clarifyDraft(studentA, multiDraftId,
                    new ClarifyWorkflowDraftRequest(1, "cmd-bad-opt", "SELECT_EXERCISE_MATCH",
                            Map.of("optionId", "forged-opt", "source", "CATALOG",
                                    "catalogExerciseId", plankExId.toString()))))
                    .isInstanceOf(AiWorkflowException.class);

            // Reject cross-account selection
            assertThatThrownBy(() -> workflowCommandService.clarifyDraft(studentB, multiDraftId,
                    new ClarifyWorkflowDraftRequest(1, "cmd-cross-acc", "SELECT_EXERCISE_MATCH",
                            Map.of("optionId", squatExId + ":" + squatBbVarId, "source", "CATALOG"))))
                    .isInstanceOf(AiWorkflowException.class)
                    .hasMessage("Access denied to workflow draft.");

            // Deactivate Dumbbell Squat variation between display & selection -> rejected clearly
            jdbcTemplate.update("UPDATE fitness.exercise_variations SET is_active = false WHERE id = ?", squatDbVarId);
            assertThatThrownBy(() -> workflowCommandService.clarifyDraft(studentA, multiDraftId,
                    new ClarifyWorkflowDraftRequest(1, "cmd-deactivated-var", "SELECT_EXERCISE_MATCH",
                            Map.of("optionId", squatExId + ":" + squatDbVarId, "source", "CATALOG"))))
                    .isInstanceOf(AiWorkflowException.class)
                    .hasMessageContaining("missing or does not belong");

            // Select active Barbell Back Squat variation -> succeeds, 0 LLM calls, idempotent replay
            WorkflowCommandResponse selectedResp = workflowCommandService.clarifyDraft(studentA, multiDraftId,
                    new ClarifyWorkflowDraftRequest(1, "cmd-select-bb", "SELECT_EXERCISE_MATCH",
                            Map.of("optionId", squatExId + ":" + squatBbVarId, "source", "CATALOG")));
            assertThat(selectedResp.operationStatus()).isEqualTo("COMPLETED");
            assertThat(selectedResp.revision()).isEqualTo(2);
            Map<String, Object> selectedItem = assertReadySelection(selectedResp, "CATALOG");
            assertThat(selectedItem.get("id")).isEqualTo(squatExId.toString());
            assertThat(selectedItem.get("catalogVariationId")).isEqualTo(squatBbVarId.toString());
            // No parameters were requested: the single-confirm workflow uses transparent recommendations.
            assertThat(selectedItem).containsEntry("sets", "3").containsEntry("kind", "reps")
                    .containsEntry("count", "10").containsEntry("time", "18:00").containsEntry("restSeconds", 90);
            assertThat(selectedItem.get("parameterSources")).isEqualTo(Map.of(
                    "sets", "PROFILE_OR_GOAL", "count", "PROFILE_OR_GOAL",
                    "restSeconds", "PROFILE_OR_GOAL", "time", "DEFAULT_BASELINE", "load", "GUIDANCE_ONLY"));
            assertThat(selectedItem.get("load")).isEqualTo("");
            assertThat(String.valueOf(selectedItem.get("loadGuidance"))).isNotBlank();
            WorkflowCommandResponse replayResp = workflowCommandService.clarifyDraft(studentA, multiDraftId,
                    new ClarifyWorkflowDraftRequest(1, "cmd-select-bb", "SELECT_EXERCISE_MATCH",
                            Map.of("optionId", squatExId + ":" + squatBbVarId, "source", "CATALOG")));
            assertThat(replayResp.revision()).isEqualTo(2);
            assertThat(replayResp.operationStatus()).isEqualTo("COMPLETED");
            assertPayloadJsonEqual(replayResp.payload(), selectedResp.payload());
            assertThat(assertReadySelection(replayResp, "CATALOG").get("itemId")).isEqualTo(selectedItem.get("itemId"));
            assertThat(httpCalls.get()).isEqualTo(1);

            // Stale revision rejected
            assertThatThrownBy(() -> workflowCommandService.clarifyDraft(studentA, multiDraftId,
                    new ClarifyWorkflowDraftRequest(1, "cmd-stale-rev", "SELECT_EXERCISE_MATCH",
                            Map.of("optionId", "custom", "source", "CUSTOM", "displayName", "Other"))))
                    .isInstanceOf(AiWorkflowException.class);

            // 5. UNMATCHED becomes a ready CUSTOM proposal; only final ACCEPT may confirm/save it.
            TurnView idBulgarian = svc.sendTurn(studentA, convCustom.conversationId(),
                    "Đây là bài gì?", UUID.randomUUID(), "wf11-id-bulg", mediaBulgarian);
            assertThat(httpCalls.get()).isEqualTo(2);
            assertThat(idBulgarian.recognition().predictedLabel()).isEqualTo("Bulgarian Split Squat");

            TurnView bulgPatch = svc.sendTurn(studentA, convCustom.conversationId(),
                    "Thêm bài này vào ngày mai", UUID.randomUUID(), "wf11-patch-bulg", null);
            assertThat(httpCalls.get()).isEqualTo(2);
            assertThat(bulgPatch.resultType()).as("CUSTOM reason: %s", bulgPatch.reasonCode()).isEqualTo("PROPOSAL_DRAFT");
            assertThat(bulgPatch.reasonCode()).isEqualTo("NONE");
            UUID customDraftId = bulgPatch.workflowDraftSummary().draftId();

            WorkflowDraftView customResp = workflowDraftService.getDraft(studentA, customDraftId, null);
            assertThat(customResp.revision()).isEqualTo(1);
            Map<String, Object> customItem = assertReadySelection(customResp, "CUSTOM");
            assertThat(customItem.get("id")).isEqualTo("");
            assertThat(customItem.get("catalogVariationId")).isNull();
            assertThat(customItem.get("name")).isEqualTo("Bulgarian Split Squat");
            @SuppressWarnings("unchecked")
            Map<String, Object> customRef = (Map<String, Object>) customResp.payload().get("resolvedExerciseRef");
            assertThat(customRef.get("source")).isEqualTo("CUSTOM");
            assertThat(customRef.get("catalogExerciseId")).isNull();
            assertThat(customRef.get("catalogVariationId")).isNull();
            assertThat(customRef.get("displayName")).isEqualTo("Bulgarian Split Squat");
            assertThat(customRef.get("variantLabel")).isNull();
            assertThat(customRef.get("confirmationState")).isEqualTo("PENDING_CUSTOM_CONFIRMATION");
            assertThat(customRef.get("sourceMediaId")).isEqualTo(mediaBulgarian.toString());

            // Resume reads saved selection
            WorkflowDraftView resumedCustom = workflowDraftService.getDraft(studentA, customDraftId, null);
            assertThat(resumedCustom.revision()).isEqualTo(1);
            assertThat(resumedCustom.payload().get("resolvedExerciseRef")).isNotNull();
            assertPayloadJsonEqual(resumedCustom.payload(), customResp.payload());
            TurnView customReplay = svc.sendTurn(studentA, convCustom.conversationId(),
                    "Thêm bài này vào ngày mai", UUID.randomUUID(), "wf11-patch-bulg", null);
            assertThat(customReplay.turnId()).isEqualTo(bulgPatch.turnId());
            assertThat(customReplay.workflowDraftSummary().draftId()).isEqualTo(customDraftId);
            assertThat(customReplay.workflowDraftSummary().revision()).isEqualTo(1);
            assertThat(httpCalls.get()).isEqualTo(2);

            // 6. ASK recognition cannot become CUSTOM or CATALOG
            svc.sendTurn(studentA, convAsk.conversationId(), "Đây là bài gì?",
                    UUID.randomUUID(), "wf11-id-ask", mediaAsk);
            assertThat(httpCalls.get()).isEqualTo(3);
            TurnView askPatch = svc.sendTurn(studentA, convAsk.conversationId(),
                    "Thêm bài này vào ngày mai", UUID.randomUUID(), "wf11-patch-ask", null);
            assertThat(httpCalls.get()).isEqualTo(3);
            assertThat(askPatch.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
            assertThat(askPatch.workflowDraftSummary()).isNull();

            // 7. Cross-conversation reference from studentA rejected for studentB
            assertThat(convOther).isNotNull();
            assertThatThrownBy(() -> workflowDraftService.getDraft(studentB, customDraftId, null))
                    .isInstanceOf(AiRunAccessDeniedException.class);

            // 8. Zero domain writes in exercises, planner templates, schedule batches, or inbody
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.exercises", Integer.class))
                    .isEqualTo(exercisesBefore);
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class)).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_schedule_batches", Integer.class)).isZero();
            assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class)).isZero();

            // 9. Account erasure cleans WF-11 drafts/revisions/receipts
            byte[] keyBytes = new byte[32];
            new SecureRandom().nextBytes(keyBytes);
            String statusKey = Base64.getUrlEncoder().withoutPadding().encodeToString(keyBytes);
            accountErasureService.request(studentA, UUID.randomUUID(), statusKey);
            assertThat(accountErasureWorker.processOne()).isTrue();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.ai_workflow_draft_revisions WHERE draft_id IN (?, ?)",
                    Integer.class, multiDraftId, customDraftId)).isZero();
            assertThat(jdbcTemplate.queryForObject(
                    "SELECT count(*) FROM fitness.ai_workflow_command_receipts WHERE actor_id = ?",
                    Integer.class, studentA)).isZero();
        } finally {
            server.stop(0);
        }
    }

    private void assertPayloadJsonEqual(Map<String, Object> actual, Map<String, Object> expected) {
        // JSON persistence can narrow an integral Long to Integer; compare the complete wire payload.
        assertThat(objectMapper.readTree(objectMapper.writeValueAsString(actual)))
                .isEqualTo(objectMapper.readTree(objectMapper.writeValueAsString(expected)));
    }

    private static Map<String, Object> assertReadySelection(WorkflowDraftView draft, String source) {
        return assertReadySelection(draft.status().name(), draft.missingData(), draft.resolvedPeriod().startDate().toString(),
                draft.timeContext().localToday().plusDays(1).toString(), draft.payload(), source);
    }

    private static Map<String, Object> assertReadySelection(WorkflowCommandResponse response, String source) {
        return assertReadySelection(response.status().name(), response.missingData(), response.resolvedPeriod().startDate().toString(),
                response.timeContext().localToday().plusDays(1).toString(), response.payload(), source);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> assertReadySelection(String status, List<String> missingData, String target,
            String tomorrow, Map<String, Object> payload, String source) {
        assertThat(status).isEqualTo("DRAFT_READY");
        assertThat(missingData).isEmpty();
        assertThat(target).isEqualTo(tomorrow);
        assertThat(payload.get("targetDate")).isEqualTo(target);
        Map<String, Object> days = (Map<String, Object>) payload.get("days");
        assertThat(days).containsOnlyKeys(target);
        Map<String, Object> day = (Map<String, Object>) days.get(target);
        List<Map<String, Object>> exercises = (List<Map<String, Object>>) day.get("exercises");
        assertThat(exercises).hasSize(1);
        Map<String, Object> item = exercises.getFirst();
        assertThat(item.get("source")).isEqualTo(source);
        for (String key : List.of("itemId", "sets", "kind", "count", "time")) {
            assertThat(item.get(key)).as(key).isNotNull();
            assertThat(item.get(key).toString()).isNotBlank();
        }
        Map<String, Object> diff = (Map<String, Object>) payload.get("diff");
        assertThat(diff.get("addedExercises")).isEqualTo(List.of(item));
        return item;
    }
}
