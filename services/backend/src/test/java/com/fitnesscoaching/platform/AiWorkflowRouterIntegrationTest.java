package com.fitnesscoaching.platform;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeRetrievalUseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserTimePreferencesQuery;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentCitationValidator;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService.TurnView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.content.application.service.F01RunEvidenceTracker;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowIntentFallbackClassifier;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowIntentFallbackClassifier.FallbackClassification;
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
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.service.mode=simulated",
        "ai.exercise-image.enabled=false",
        "account.erasure.worker-enabled=false",
        "account.erasure.request-enabled=true",
        "ai.workflow.plan-range-generate-enabled=true",
        "app.scheduling.enabled=false"
})
class AiWorkflowRouterIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf09_router_it")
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
    @Autowired private AiAgentConversationService conversationService;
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
    @Autowired private ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider;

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
    }

    private UUID seedStudent() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF09 Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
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

    @Test
    void sendTurnRoutesCodeFirstRecordsUsageOnAiRunAndDoesNotDoubleCountOnReplay() {
        UUID studentId = seedStudent();
        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF-09 Router IT");

        // 1. Scheduling plan range with clear date -> WF-20 context preparation returns CLARIFICATION_REQUIRED when goal/equipment missing (0 model calls, 0 domain writes)
        TurnView planCreateTurn = conversationService.sendTurn(
                studentId, conv.conversationId(),
                "Lập lịch tập 10 ngày từ ngày mai", UUID.randomUUID(), "wf09-op-create", null);
        assertThat(planCreateTurn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
        assertThat(planCreateTurn.reasonCode()).isEqualTo("WF_CONTEXT_NEEDS_INPUT");
        Map<String, Object> runRow = jdbcTemplate.queryForMap(
                "SELECT input_token_count, output_token_count, output_payload FROM fitness.ai_runs WHERE id = ?",
                planCreateTurn.aiRunId());
        assertThat(runRow.get("input_token_count")).isNull();
        assertThat(runRow.get("output_token_count")).isNull();
        assertThat(String.valueOf(runRow.get("output_payload"))).contains("\"route\"", "\"PLAN_RANGE_CREATE\"");
        assertThat(String.valueOf(runRow.get("output_payload"))).contains("\"modelCalls\"", "0");

        // 2. Idempotent replay with same operationKey returns same turn without creating another AiRun
        TurnView replayedTurn = conversationService.sendTurn(
                studentId, conv.conversationId(),
                "Lập lịch tập 10 ngày từ ngày mai", UUID.randomUUID(), "wf09-op-create", null);
        assertThat(replayedTurn.turnId()).isEqualTo(planCreateTurn.turnId());
        assertThat(jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.ai_runs WHERE requested_by = ?",
                Integer.class, studentId)).isEqualTo(1);

        // 3. Ambiguous "đồng ý" -> CLARIFICATION_REQUIRED (WF_AMBIGUOUS_CONFIRMATION), 0 domain writes
        TurnView ambiguousConfirm = conversationService.sendTurn(
                studentId, conv.conversationId(),
                "đồng ý", UUID.randomUUID(), "wf09-op-ok", null);
        assertThat(ambiguousConfirm.resultType()).isEqualTo("CLARIFICATION_REQUIRED");
        assertThat(ambiguousConfirm.reasonCode()).isEqualTo("WF_AMBIGUOUS_CONFIRMATION");

        // 4. Feature disabled on exercise identification question -> BLOCKED (WF_FEATURE_DISABLED)
        TurnView disabledImg = conversationService.sendTurn(
                studentId, conv.conversationId(),
                "Đây là bài gì?", UUID.randomUUID(), "wf09-op-img", null);
        assertThat(disabledImg.resultType()).isEqualTo("BLOCKED");
        assertThat(disabledImg.reasonCode()).isEqualTo("WF_FEATURE_DISABLED");

        // 5. InBody intent without image -> CLARIFICATION_REQUIRED, never routed to exercise recognizer
        TurnView inbodyTurn = conversationService.sendTurn(
                studentId, conv.conversationId(),
                "Đọc phiếu InBody giúp tôi", UUID.randomUUID(), "wf09-op-inbody", null);
        assertThat(inbodyTurn.resultType()).isEqualTo("CLARIFICATION_REQUIRED");

        // 6. Knowledge question with days ("Nghỉ 3 ngày có mất cơ không?") -> NOT blocked as scheduling
        TurnView knowledgeTurn = conversationService.sendTurn(
                studentId, conv.conversationId(),
                "Nghỉ 3 ngày có mất cơ không?", UUID.randomUUID(), "wf09-op-know", null);
        assertThat(knowledgeTurn.reasonCode()).isNotEqualTo("WF_GENERATOR_NOT_IMPLEMENTED");
        assertThat(knowledgeTurn.reasonCode()).isNotEqualTo("WF_PLAN_PATCH_NOT_IMPLEMENTED");

        // 7. Zero domain writes in any unimplemented route
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_months", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class)).isZero();
    }

    @Test
    void httpStubPropagatesRemainingBudgetBlocksZeroBudgetAndReplaysWithoutHttpCalls() throws Exception {
        UUID studentId = seedStudent();
        var conv = conversationService.createConversation(studentId, "STUDENT", studentId, "WF-09 HTTP Budget IT");

        List<Map<String, Object>> capturedRequests = new CopyOnWriteArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/internal/v1/agent/turns", exchange -> {
            try {
                byte[] reqBytes = exchange.getRequestBody().readAllBytes();
                @SuppressWarnings("unchecked")
                Map<String, Object> reqBody = objectMapper.readValue(reqBytes, Map.class);
                capturedRequests.add(reqBody);
                @SuppressWarnings("unchecked")
                Map<String, Object> binding = (Map<String, Object>) reqBody.get("binding");
                Map<String, Object> respBody = Map.ofEntries(
                        Map.entry("runId", binding.get("runId")),
                        Map.entry("correlationId", binding.get("correlationId")),
                        Map.entry("answer", "Không tìm thấy lịch hiện tại."),
                        Map.entry("answerBasis", "DATA_UNAVAILABLE_NOTICE"),
                        Map.entry("resultType", "INFORMATION"),
                        Map.entry("reasonCode", "NONE"),
                        Map.entry("citations", List.of()),
                        Map.entry("evidenceChunkIds", List.of()),
                        Map.entry("steps", List.of(Map.of(
                                "action", "TOOL_CALL",
                                "toolName", "get_current_plan",
                                "status", "NOT_FOUND"
                        ))),
                        Map.entry("usage", Map.ofEntries(
                                Map.entry("modelCalls", 1),
                                Map.entry("visionCalls", 0),
                                Map.entry("toolCalls", 0),
                                Map.entry("cacheHits", 0),
                                Map.entry("providerAttempts", 1),
                                Map.entry("visionAttempts", 0),
                                Map.entry("retryCount", 0),
                                Map.entry("tokensComplete", true),
                                Map.entry("inputTokens", 30),
                                Map.entry("outputTokens", 12),
                                Map.entry("totalTokens", 42)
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
                byte[] err = String.valueOf(t.getMessage()).getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(500, err.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(err);
                }
            }
        });
        server.start();
        try {
            AiServiceProperties httpProps = new AiServiceProperties(
                    true, "http", "http://127.0.0.1:" + server.getAddress().getPort(), "test-key", 5000, 1000);

            WorkflowIntentFallbackClassifier fallback = mock(WorkflowIntentFallbackClassifier.class);
            when(fallback.classify(anyString(), anyBoolean(), anyLong()))
                    .thenReturn(new FallbackClassification("KNOWLEDGE_QUERY", List.of("search_knowledge"), 15, 5, 20, 1, 0, null))
                    .thenAnswer(inv -> {
                        Thread.sleep(1100);
                        return new FallbackClassification("KNOWLEDGE_QUERY", List.of("search_knowledge"), 15, 5, 20, 1, 0, null);
                    });

            StaticListableBeanFactory beanFactory = new StaticListableBeanFactory();
            beanFactory.addBean("workflowIntentFallbackClassifier", fallback);
            ObjectProvider<WorkflowIntentFallbackClassifier> fallbackProvider =
                    beanFactory.getBeanProvider(WorkflowIntentFallbackClassifier.class);

            AiAgentConversationService httpService = new AiAgentConversationService(
                    jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                    httpProps, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                    exerciseImageMediaPortProvider, currentUserQueryProvider, timePreferencesQueryProvider,
                    coachingContextQueryProvider, fallbackProvider, workflowCommandServiceProvider,
                    true, false, false);

            // 1. Ambiguous prompt triggers fallback (1 call) -> remainingModelCalls=4 sent to FastAPI stub
            TurnView first = httpService.sendTurn(
                    studentId, conv.conversationId(),
                    "câu ngắn mơ hồ", UUID.randomUUID(), "wf09-http-1", null);
            assertThat(capturedRequests).hasSize(1);
            assertThat(first.reasonCode()).isEqualTo("NONE");
            assertThat(first.resultType()).isEqualTo("INFORMATION");
            Map<String, Object> req1 = capturedRequests.get(0);
            assertThat(req1.get("remainingModelCalls")).isEqualTo(4);
            assertThat(req1.get("remainingVisionCalls")).isEqualTo(1);
            assertThat(req1.get("remainingRetries")).isEqualTo(1);
            assertThat(((Number) req1.get("remainingDeadlineMs")).longValue()).isBetween(1L, 1000L);

            Map<String, Object> run1 = jdbcTemplate.queryForMap(
                    "SELECT input_token_count, output_token_count, output_payload FROM fitness.ai_runs WHERE id = ?",
                    first.aiRunId());
            assertThat(run1.get("input_token_count")).isEqualTo(45);
            assertThat(run1.get("output_token_count")).isEqualTo(17);
            assertThat(String.valueOf(run1.get("output_payload"))).contains("\"tokensComplete\": true");

            // 2. Replay with same operationKey sends 0 HTTP requests
            TurnView replayed = httpService.sendTurn(
                    studentId, conv.conversationId(),
                    "câu ngắn mơ hồ", UUID.randomUUID(), "wf09-http-1", null);
            assertThat(replayed.turnId()).isEqualTo(first.turnId());
            assertThat(capturedRequests).hasSize(1);

            // 3. Fallback consumes remaining 1000ms deadline -> 0 HTTP requests sent to FastAPI (WF_BUDGET_EXCEEDED)
            TurnView exhausted = httpService.sendTurn(
                    studentId, conv.conversationId(),
                    "câu ngắn mơ hồ lần hai", UUID.randomUUID(), "wf09-http-2", null);
            assertThat(exhausted.reasonCode()).isEqualTo("WF_BUDGET_EXCEEDED");
            assertThat(capturedRequests).hasSize(1);
        } finally {
            server.stop(0);
        }
    }
}
