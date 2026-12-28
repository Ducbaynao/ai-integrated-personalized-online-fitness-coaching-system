package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.config.JwtProperties;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentToolGatewayService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.is;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@org.junit.jupiter.api.TestMethodOrder(org.junit.jupiter.api.MethodOrderer.OrderAnnotation.class)
class AiAgentConversationAndToolGatewayIntegrationTest {

    private static final UUID STUDENT_1 = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID STUDENT_2 = UUID.fromString("22222222-2222-2222-2222-222222222222");
    private static final UUID TRAINER_1 = UUID.fromString("33333333-3333-3333-3333-333333333333");
    private static final String INTERNAL_KEY = "test-agent-internal-key-32chars!!";

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("agent_integration")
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
        registry.add("ai.service.internal-service-key", () -> INTERNAL_KEY);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private JwtEncoder jwtEncoder;
    @Autowired private JwtProperties jwtProperties;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private AgentToolGatewayService gatewayService;
    @Autowired private com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingSharingUseCase sharingUseCase;

    @BeforeEach
    void setUp() {
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversation_turns");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversations");
        for (UUID uid : List.of(STUDENT_1, STUDENT_2)) {
            jdbcTemplate.update("""
                    INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                    VALUES (?, ?, 'hash', 'Student', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                    ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE'
                    """, uid, uid + "@fit.local");
            jdbcTemplate.update("""
                    INSERT INTO fitness.student_profiles (user_id, created_at, updated_at)
                    VALUES (?, clock_timestamp(), clock_timestamp())
                    ON CONFLICT (user_id) DO NOTHING
                    """, uid);
            jdbcTemplate.update("""
                    INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                    SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                    ON CONFLICT (user_id, role_id) DO UPDATE SET revoked_at = NULL
                    """, uid, uid);
        }
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, 'trainer1@fit.local', 'hash', 'Trainer', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE'
                """, TRAINER_1);
        jdbcTemplate.update("""
                INSERT INTO fitness.trainer_profiles (user_id, created_at, updated_at)
                VALUES (?, clock_timestamp(), clock_timestamp())
                ON CONFLICT (user_id) DO NOTHING
                """, TRAINER_1);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'TRAINER'
                ON CONFLICT (user_id, role_id) DO UPDATE SET revoked_at = NULL
                """, TRAINER_1, TRAINER_1);
    }

    private String bearer(UUID userId, String... roles) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(jwtProperties.getIssuer())
                .issuedAt(now)
                .expiresAt(now.plus(1, ChronoUnit.HOURS))
                .subject(userId.toString())
                .claim("email", userId + "@fit.local")
                .claim("roles", List.of(roles))
                .build();
        JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
        return "Bearer " + jwtEncoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }

    @org.springframework.boot.test.web.server.LocalServerPort private int port;

    private String call(String method, String path, String token, Object body, int status) throws Exception {
        boolean stream = path.endsWith("/turns");
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/v1/ai/conversations" + path))
                .timeout(Duration.ofSeconds(15))
                .header("Authorization", token)
                .header("Content-Type", "application/json")
                .header("Accept", stream ? "text/event-stream, application/json;q=0.9" : "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                        : HttpRequest.BodyPublishers.ofByteArray(objectMapper.writeValueAsBytes(body))).build();
        try (var client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build()) {
            var response = client.send(request, HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as("%s %s", method, path).isEqualTo(status);
            if (stream && status == 200) {
                assertThat(response.headers().firstValue("content-type").orElse("")).startsWith("text/event-stream");
            }
            return response.body();
        }
    }

    @Test
    void streamFeedbackAndHistoryOverHttp() throws Exception {
        String token = bearer(STUDENT_1, "STUDENT");
        String other = bearer(STUDENT_2, "STUDENT");
        String id = objectMapper.readTree(call("POST", "", token, Map.of("title", "Bản nháp"), 200))
                .get("conversationId").asString();
        String path = "/" + id;
        String turns = path + "/turns";
        UUID turn = UUID.randomUUID();
        Map<String,Object> request = Map.of("message", "tư vấn", "operationKey", "same", "turnId", turn);
        assertThat(call("POST", turns, other, request, 403)).doesNotContain("event: ");
        String first = call("POST", turns, token, request, 200);
        assertThat(first).startsWith("event: processing\ndata: {}\n\nevent: turn\ndata: ")
                .contains("CLARIFICATION_REQUIRED", turn.toString()).doesNotContain("event: delta");
        assertThat(call("PUT", turns + "/" + turn + "/feedback", token,
                Map.of("rating", "DOWN", "reason", "Cần rõ hơn"), 200)).contains("DOWN");
        assertThat(call("POST", turns, token, request, 200)).startsWith("event: turn")
                .contains("Cần rõ hơn").doesNotContain("event: processing");
        String blocked = call("POST", turns, token, Map.of("message", "cách dùng steroid tăng cơ"), 200);
        assertThat(blocked).contains("event: turn", "BLOCKED", "RULE_BLOCKED").doesNotContain("event: delta");
        // Replay a prevalidated fixture to exercise UTF-8 framing without an external provider.
        UUID sample = UUID.randomUUID();
        String answer = "Lịch tập cá nhân của bạn chưa thay đổi. ".repeat(3) + "💪";
        jdbcTemplate.update("""
                INSERT INTO fitness.ai_conversation_turns
                    (id, conversation_id, turn_index, user_message, assistant_message, operation_key, status, result_type)
                VALUES (?, ?::uuid, 3, 'Lịch tập', ?, 'saved', 'SUCCEEDED', 'INFORMATION')
                """, sample, id, answer);
        String replay = call("POST", turns, token,
                Map.of("message", "Lịch tập", "operationKey", "saved", "turnId", sample), 200);
        assertThat(replay).startsWith("event: delta").contains("event: turn").doesNotContain("event: processing");
        StringBuilder parts = new StringBuilder();
        for (String frame : replay.split("\n\n")) {
            if (frame.startsWith("event: delta")) parts.append(objectMapper.readTree(frame.split("data: ", 2)[1])
                    .get("text").asString());
        }
        assertThat(parts.toString()).isEqualTo(answer);
        call("PATCH", path, token, Map.of("title", "Hỏi đáp", "pinned", true), 200);
        var detail = objectMapper.readTree(call("GET", path, token, null, 200));
        assertThat(detail.get("turns").size()).isEqualTo(3);
        assertThat(detail.get("title").asString()).isEqualTo("Hỏi đáp");
        assertThat(detail.get("turns").toString()).contains("Cần rõ hơn");
        assertThat(call("PATCH", path, token, Map.of("archived", true), 200)).contains("ARCHIVED");
        assertThat(call("PATCH", path, token, Map.of("archived", false), 200)).contains("ACTIVE");
        call("DELETE", path, token, null, 204);
        call("GET", path, token, null, 404);
    }

    @Test
    void historyAndFeedbackStayWithOwner() throws Exception {
        String token = bearer(STUDENT_1, "STUDENT");
        String other = bearer(STUDENT_2, "STUDENT");
        String root = "/api/v1/ai/conversations";
        MvcResult created = mockMvc.perform(post(root).header("Authorization", token))
                .andExpect(status().isOk()).andReturn();
        UUID conversation = UUID.fromString(objectMapper.readTree(created.getResponse().getContentAsString())
                .get("conversationId").asText());
        String path = root + "/" + conversation;
        UUID turn = UUID.randomUUID();
        String feedback = path + "/turns/" + turn + "/feedback";
        jdbcTemplate.update("""
                INSERT INTO fitness.ai_conversation_turns(id, conversation_id, turn_index, user_message, status)
                VALUES (?, ?, 1, 'test', 'PENDING')
                """, turn, conversation);
        mockMvc.perform(delete(path).header("Authorization", token)).andExpect(status().isConflict());
        mockMvc.perform(patch(path).header("Authorization", other).contentType(MediaType.APPLICATION_JSON)
                .content("{\"pinned\":true}")).andExpect(status().isForbidden());
        mockMvc.perform(delete(path).header("Authorization", other)).andExpect(status().isForbidden());
        mockMvc.perform(patch(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"   \"}")).andExpect(status().isBadRequest());
        mockMvc.perform(patch(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"New name\",\"pinned\":true}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.title", is("New name"))).andExpect(jsonPath("$.pinned", is(true)));
        String newer = objectMapper.readTree(mockMvc.perform(post(root).header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("conversationId").asText();
        MvcResult pinnedPage = mockMvc.perform(get(root).param("limit", "1").header("Authorization", token))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].pinned", is(true))).andReturn();
        String cursor = objectMapper.readTree(pinnedPage.getResponse().getContentAsString()).get("nextCursor").asText();
        mockMvc.perform(get(root).param("limit", "1").param("cursor", cursor).header("Authorization", token))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].conversationId", is(newer)));
        mockMvc.perform(delete(root + "/" + newer).header("Authorization", token)).andExpect(status().isNoContent());
        jdbcTemplate.update("""
                UPDATE fitness.ai_conversation_turns SET status='SUCCEEDED', assistant_message='Done', result_type='INFORMATION'
                WHERE id=?
                """, turn);
        mockMvc.perform(put(feedback).header("Authorization", other).contentType(MediaType.APPLICATION_JSON)
                .content("{\"rating\":\"UP\"}")).andExpect(status().isForbidden());
        mockMvc.perform(put(feedback).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"rating\":\"BAD\"}")).andExpect(status().isBadRequest());
        mockMvc.perform(put(feedback).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"rating\":\"DOWN\",\"reason\":\"Not relevant\"}")).andExpect(status().isOk());
        mockMvc.perform(get(path).header("Authorization", token)).andExpect(status().isOk())
                .andExpect(jsonPath("$.turns[0].feedback.rating", is("DOWN")))
                .andExpect(jsonPath("$.turns[0].feedback.reason", is("Not relevant")));
        mockMvc.perform(put(feedback).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"rating\":null}")).andExpect(status().isOk());
        mockMvc.perform(get(path).header("Authorization", token)).andExpect(status().isOk())
                .andExpect(jsonPath("$.turns[0].feedback").doesNotExist());
        mockMvc.perform(patch(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"archived\":true}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("ARCHIVED"))).andExpect(jsonPath("$.pinned", is(false)));
        mockMvc.perform(patch(path).header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"archived\":false}")).andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("ACTIVE")));
        mockMvc.perform(delete(path).header("Authorization", token)).andExpect(status().isNoContent());
        mockMvc.perform(get(path).header("Authorization", token)).andExpect(status().isNotFound());
        mockMvc.perform(get(root).header("Authorization", token)).andExpect(status().isOk())
                .andExpect(jsonPath("$.items").isEmpty());
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM fitness.ai_conversation_turns WHERE id=?", Integer.class, turn)).isEqualTo(1);
    }

    @Test
    @DisplayName("AG-M4: Conversation ownership, ai_runs lifecycle, idempotency, concurrency, and cross-user/trainer isolation")
    void conversationLifecycleIdempotencyConcurrencyAndIsolation() throws Exception {
        String s1Token = bearer(STUDENT_1, "STUDENT");
        String s2Token = bearer(STUDENT_2, "STUDENT");
        String t1Token = bearer(TRAINER_1, "TRAINER");

        // Trainer without active relationship with STUDENT_1 MUST be blocked (403)
        mockMvc.perform(post("/api/v1/ai/conversations")
                        .header("Authorization", t1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"actorRole\":\"TRAINER\",\"subjectId\":\"" + STUDENT_1 + "\",\"title\":\"Xem học viên\"}"))
                .andExpect(status().isForbidden());

        MvcResult createRes = mockMvc.perform(post("/api/v1/ai/conversations")
                        .header("Authorization", s1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"actorRole\":\"STUDENT\",\"title\":\"Hỏi đáp tập luyện\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("ACTIVE")))
                .andReturn();

        JsonNode created = objectMapper.readTree(createRes.getResponse().getContentAsString());
        String convId = created.get("conversationId").asText();

        // Turn 1 with operationKey -> idempotent retry returns exact same turnId and aiRunId
        String opKey = "op-" + UUID.randomUUID();
        MvcResult t1Res = mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                        .header("Authorization", s1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"message\":\"tư vấn\",\"operationKey\":\"" + opKey + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resultType", is("CLARIFICATION_REQUIRED")))
                .andReturn();
        JsonNode t1Json = objectMapper.readTree(t1Res.getResponse().getContentAsString());

        MvcResult t1Retry = mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                        .header("Authorization", s1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"message\":\"tư vấn\",\"operationKey\":\"" + opKey + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode t1RetryJson = objectMapper.readTree(t1Retry.getResponse().getContentAsString());
        assertThat(t1RetryJson.get("turnId").asText()).isEqualTo(t1Json.get("turnId").asText());
        assertThat(t1RetryJson.get("aiRunId").asText()).isEqualTo(t1Json.get("aiRunId").asText());

        mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                        .header("Authorization", s1Token).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"message\":\"Một nội dung khác\",\"operationKey\":\"" + opKey + "\"}"))
                .andExpect(status().isConflict());

        // Client input must not promote a self-scoped Student into a Trainer.
        mockMvc.perform(post("/api/v1/ai/conversations")
                        .header("Authorization", s1Token).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"actorRole\":\"TRAINER\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.actorRole", is("STUDENT")));

        // Verify ai_runs transitioned to SUCCEEDED (not stuck in QUEUED)
        String run1Status = jdbcTemplate.queryForObject(
                "SELECT status::text FROM fitness.ai_runs WHERE id = ?::uuid",
                String.class, t1Json.get("aiRunId").asText()
        );
        assertThat(run1Status).isEqualTo("SUCCEEDED");

        // Turn 2: Guardrail block -> ai_runs transitions to REJECTED_BY_VALIDATOR
        MvcResult t2Res = mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                        .header("Authorization", s1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"message\":\"cách dùng steroid tăng cơ\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.resultType", is("BLOCKED")))
                .andExpect(jsonPath("$.reasonCode", is("RULE_BLOCKED")))
                .andReturn();
        String run2Status = jdbcTemplate.queryForObject(
                "SELECT status::text FROM fitness.ai_runs WHERE id = ?::uuid",
                String.class, objectMapper.readTree(t2Res.getResponse().getContentAsString()).get("aiRunId").asText()
        );
        assertThat(run2Status).isEqualTo("REJECTED_BY_VALIDATOR");

        // Concurrent turns on same conversation -> both succeed with distinct turn_index
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            Callable<Integer> c = () -> mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                            .header("Authorization", s1Token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"message\":\"tư vấn\"}"))
                    .andReturn().getResponse().getStatus();
            Future<Integer> f1 = pool.submit(c);
            Future<Integer> f2 = pool.submit(c);
            assertThat(f1.get()).isEqualTo(200);
            assertThat(f2.get()).isEqualTo(200);
        }

        // Cross-user isolation: STUDENT_2 must get 403
        mockMvc.perform(get("/api/v1/ai/conversations/" + convId)
                        .header("Authorization", s2Token))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("AG-M3 & AG-M5: Internal tool gateway enforces service key, run binding, subject match, and disabled proposal flag")
    void internalToolGatewayAuthAndProposalFlag() throws Exception {
        mockMvc.perform(post("/internal/v1/agent/tools/current-plan")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"runId\":\"" + UUID.randomUUID() + "\",\"actorId\":\"" + STUDENT_1 + "\"}"))
                .andExpect(status().isUnauthorized());

        // Insert a RUNNING ai_run bound to STUDENT_1
        UUID runId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.ai_runs (id, requested_by, student_id, request_type, status, correlation_id, input_payload)
                VALUES (?, ?, ?, 'F01_GENERAL_KNOWLEDGE', 'RUNNING', ?, '{}'::jsonb)
                """, runId, STUDENT_1, STUDENT_1, UUID.randomUUID());

        // Forged actorId != run.requestedBy -> 403
        mockMvc.perform(post("/internal/v1/agent/tools/current-plan")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"runId\":\"" + runId + "\",\"actorId\":\"" + STUDENT_2 + "\",\"actorRole\":\"STUDENT\"}"))
                .andExpect(status().isForbidden());

        // Mismatched subjectId != run.studentId -> 403
        mockMvc.perform(post("/internal/v1/agent/tools/current-plan")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"runId\":\"" + runId + "\",\"actorId\":\"" + STUDENT_1 + "\",\"actorRole\":\"STUDENT\",\"subjectId\":\"" + STUDENT_2 + "\"}"))
                .andExpect(status().isForbidden());

        // Valid actorId + runId + matching subjectId -> 200
        mockMvc.perform(post("/internal/v1/agent/tools/current-plan")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"runId\":\"" + runId + "\",\"actorId\":\"" + STUDENT_1 + "\",\"actorRole\":\"STUDENT\",\"subjectId\":\"" + STUDENT_1 + "\"}"))
                .andExpect(status().isOk());

        // Proposal tool disabled by default -> DENIED
        var draftOut = gatewayService.prepareWorkoutAdjustment(
                new AgentToolGatewayService.ToolCallInput(runId, STUDENT_1, "STUDENT", STUDENT_1, Map.of())
        );
        assertThat(draftOut.status()).isEqualTo("DENIED");
    }

    @Test
    @org.junit.jupiter.api.Order(1)
    @DisplayName("AG-M3 & AG-M4: Trainer with valid authority succeeds and mid-turn consent revocation denies before data read")
    void trainerAuthorityAndMidTurnRevocationEnforcedBeforeDataRead() throws Exception {
        jdbcTemplate.execute("DELETE FROM fitness.data_sharing_permissions");
        jdbcTemplate.execute("DELETE FROM fitness.coaching_periods");
        jdbcTemplate.execute("DELETE FROM fitness.coaching_relationships");
        jdbcTemplate.update("""
                UPDATE fitness.trainer_profiles
                SET verification_status = 'VERIFIED', is_accepting_students = true
                WHERE user_id = ?
                """, TRAINER_1);

        UUID relationshipId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_relationships
                (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at)
                VALUES (?, ?, ?, 'ACTIVE', ?, clock_timestamp() - interval '2 days',
                        clock_timestamp() - interval '2 days', clock_timestamp() - interval '2 days')
                """, relationshipId, STUDENT_1, TRAINER_1, STUDENT_1);
        UUID periodId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_periods
                (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, created_by)
                VALUES (?, ?, 'HUMAN_COACH', ?, ?, clock_timestamp() - interval '2 days', ?)
                """, periodId, STUDENT_1, relationshipId, TRAINER_1, TRAINER_1);
        UUID permId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.data_sharing_permissions
                (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by)
                VALUES (?, ?, ?, ?, 'WORKOUT_PLAN', 'ALLOW', 'MANAGE'::fitness.data_access_level,
                        clock_timestamp() - interval '1 day', ?)
                """, permId, relationshipId, STUDENT_1, TRAINER_1, STUDENT_1);
        UUID historyPermId = UUID.randomUUID();
        // The current-plan reader requires an explicit history window before it can read check-ins.
        jdbcTemplate.update("""
                INSERT INTO fitness.data_sharing_permissions
                (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by, history_from)
                VALUES (?, ?, ?, ?, 'WORKOUT_HISTORY', 'ALLOW', 'VIEW'::fitness.data_access_level,
                        clock_timestamp() - interval '1 day', ?, clock_timestamp() - interval '2 days')
                """, historyPermId, relationshipId, STUDENT_1, TRAINER_1, STUDENT_1);

        String trainerToken = bearer(TRAINER_1, "TRAINER");

        // (c) Trainer with valid authority creates subject-scoped conversation -> 200 OK
        MvcResult createRes = mockMvc.perform(post("/api/v1/ai/conversations")
                        .header("Authorization", trainerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"actorRole\":\"TRAINER\",\"subjectId\":\"" + STUDENT_1 + "\",\"title\":\"Review student\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.actorRole", is("TRAINER")))
                .andExpect(jsonPath("$.subjectId", is(STUDENT_1.toString())))
                .andReturn();
        String convId = objectMapper.readTree(createRes.getResponse().getContentAsString()).get("conversationId").asText();

        UUID runId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.ai_runs (id, requested_by, student_id, request_type, status, correlation_id, input_payload)
                VALUES (?, ?, ?, 'F01_GENERAL_KNOWLEDGE', 'RUNNING', ?, '{}'::jsonb)
                """, runId, TRAINER_1, STUDENT_1, UUID.randomUUID());

        // Tool gateway allows Trainer read while relationship & consent are active -> 200 OK
        mockMvc.perform(post("/internal/v1/agent/tools/current-plan")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"runId\":\"" + runId + "\",\"actorId\":\"" + TRAINER_1 + "\",\"actorRole\":\"TRAINER\",\"subjectId\":\"" + STUDENT_1 + "\"}"))
                .andExpect(status().isOk());

        // (d) Authority/consent revoked mid-turn -> subsequent tool calls & turns MUST be denied (403) before data read
        long planPermVer = jdbcTemplate.queryForObject("SELECT version FROM fitness.data_sharing_permissions WHERE id = ?", Long.class, permId);
        sharingUseCase.revoke(STUDENT_1, relationshipId, permId, planPermVer, "Consent revoked mid-turn", UUID.randomUUID());
        long histPermVer = jdbcTemplate.queryForObject("SELECT version FROM fitness.data_sharing_permissions WHERE id = ?", Long.class, historyPermId);
        sharingUseCase.revoke(STUDENT_1, relationshipId, historyPermId, histPermVer, "History consent revoked mid-turn", UUID.randomUUID());
        jdbcTemplate.update("""
                UPDATE fitness.coaching_relationships
                SET status = 'ENDED', ended_at = clock_timestamp(), version = version + 1
                WHERE id = ?
                """, relationshipId);

        mockMvc.perform(post("/internal/v1/agent/tools/current-plan")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"runId\":\"" + runId + "\",\"actorId\":\"" + TRAINER_1 + "\",\"actorRole\":\"TRAINER\",\"subjectId\":\"" + STUDENT_1 + "\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/internal/v1/agent/tools/knowledge-access")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"runId\":\"" + runId + "\",\"actorId\":\"" + TRAINER_1 + "\",\"actorRole\":\"TRAINER\",\"subjectId\":\"" + STUDENT_1 + "\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/ai/conversations/" + convId + "/turns")
                        .header("Authorization", trainerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"message\":\"Xem lại giáo án của học viên\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("AG-M3: Domain tools resolve subject timezone, keep null distinct from valid 0, and enforce window bounds")
    void domainToolsResolveSubjectTimezoneAndDistinguishNullFromZero() {
        UUID runId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.ai_runs (id, requested_by, student_id, request_type, status, correlation_id, input_payload)
                VALUES (?, ?, ?, 'F01_GENERAL_KNOWLEDGE', 'RUNNING', ?, '{}'::jsonb)
                """, runId, STUDENT_1, STUDENT_1, UUID.randomUUID());

        var planOut = gatewayService.getCurrentPlan(
                new AgentToolGatewayService.ToolCallInput(runId, STUDENT_1, "STUDENT", STUDENT_1, Map.of())
        );
        assertThat(planOut.status()).isEqualTo("OK");
        assertThat(planOut.data()).containsEntry("activePlan", false);

        var progOut = gatewayService.getProgressSummary(
                new AgentToolGatewayService.ToolCallInput(runId, STUDENT_1, "STUDENT", STUDENT_1, Map.of("windowDays", 14))
        );
        assertThat(progOut.status()).isEqualTo("OK");
        assertThat(progOut.data()).containsEntry("timezone", "Asia/Ho_Chi_Minh");
        assertThat(progOut.data()).containsEntry("windowDays", 14);
        assertThat(progOut.data()).containsEntry("confirmedDays", 0);
        assertThat(progOut.data()).doesNotContainKeys("continuityState", "daysSinceLastWorkout", "measurement");

        var availOut = gatewayService.getAvailability(
                new AgentToolGatewayService.ToolCallInput(runId, STUDENT_1, "STUDENT", STUDENT_1, Map.of("days", 7))
        );
        assertThat(availOut.status()).isEqualTo("OK");
        assertThat(availOut.data()).containsEntry("timezone", "Asia/Ho_Chi_Minh");
        assertThat(availOut.data()).containsEntry("timezoneSource", "USER_PROFILE");
        assertThat(availOut.data()).containsEntry("days", 7);
        assertThat(availOut.data()).containsEntry("scheduledCount", 0);
        assertThat(availOut.data()).containsKey("localFrom");
        assertThat(availOut.data()).containsKey("localUntil");
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(booleans = {false, true})
    @org.junit.jupiter.api.Order(10)
    @DisplayName("AG-M3: Subject timezone overrides actor timezone across UTC boundary, fallback defaults to Asia/Ho_Chi_Minh, and missing WORKOUT_PLAN denies 403 instead of NOT_FOUND")
    void subjectTimezoneFallbackInclusiveWindowAndMissingWorkoutPlanScopeDenied(boolean historyGranted) throws Exception {
        // 1. Fixed clock at 2026-11-28T18:30:00Z = 2026-11-29T01:30:00+07:00 (crosses UTC day boundary)
        var fixedClock = java.time.Clock.fixed(Instant.parse("2026-11-28T18:30:00Z"), java.time.ZoneOffset.UTC);
        var runRepo = org.mockito.Mockito.mock(com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository.class);
        var userQuery = org.mockito.Mockito.mock(com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery.class);
        var runIdFixed = UUID.randomUUID();
        var sFixed = UUID.randomUUID();
        org.mockito.Mockito.when(runRepo.findById(runIdFixed)).thenReturn(java.util.Optional.of(
                new com.fitnesscoaching.platform.modules.ai.domain.AiRun(
                        runIdFixed, sFixed, sFixed, null,
                        "F01_GENERAL_KNOWLEDGE",
                        com.fitnesscoaching.platform.modules.ai.domain.AiRunStatus.RUNNING,
                        null, null, UUID.randomUUID(), null, false, "{}", null, null, null,
                        null, null, null, Instant.now(), null, null, Instant.now()
                )
        ));
        org.mockito.Mockito.when(userQuery.findCurrentUserById(sFixed)).thenReturn(java.util.Optional.of(
                new com.fitnesscoaching.platform.modules.user.application.model.CurrentUserView(
                        sFixed, "s@fit.local", "Student", null, "vi-VN", "Invalid/Timezone_XYZ",
                        null, Instant.now(), null, List.of("STUDENT"), List.of(), null, null
                )
        ));
        var factory = new org.springframework.beans.factory.support.StaticListableBeanFactory();
        factory.addBean("userQuery", userQuery);
        var isolatedGw = new AgentToolGatewayService(
                runRepo,
                factory.getBeanProvider(com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase.class),
                factory.getBeanProvider(com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery.class),
                (actor, subject, from, count) -> List.of(
                        new com.fitnesscoaching.platform.modules.workout.application.port.in.PlannerActivityQuery.ActivityDay(
                                from, true, List.of())),
                org.mockito.Mockito.mock(com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.class),
                factory.getBeanProvider(com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery.class),
                factory.getBeanProvider(com.fitnesscoaching.platform.modules.ai.application.port.in.AiWorkoutAdjustmentUseCase.class),
                factory.getBeanProvider(com.fitnesscoaching.platform.modules.ai.application.port.in.AiWorkoutRescheduleUseCase.class),
                fixedClock,
                false
        );
        var fixedOut = isolatedGw.getProgressSummary(
                new AgentToolGatewayService.ToolCallInput(runIdFixed, sFixed, "STUDENT", sFixed, Map.of("windowDays", 14))
        );
        assertThat(fixedOut.data()).containsEntry("timezone", "Asia/Ho_Chi_Minh");
        assertThat(fixedOut.data()).containsEntry("timezoneSource", "DEFAULT_FALLBACK");
        assertThat(fixedOut.data()).containsEntry("fromDate", "2026-11-16");
        assertThat(fixedOut.data()).containsEntry("toDate", "2026-11-29");
        assertThat(fixedOut.data()).doesNotContainKey("adherence");
        assertThat(fixedOut.data()).containsEntry("confirmedDays", 1);
        assertThat(fixedOut.data()).containsEntry("checkinDates", List.of("2026-11-16"));

        // 2. DB end-to-end: UTC Trainer querying Asia/Ho_Chi_Minh Student with WORKOUT_HISTORY only (no WORKOUT_PLAN)
        UUID sIso = UUID.randomUUID();
        UUID tIso = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'Student Iso', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now()),
                       (?, ?, 'hash', 'Trainer Iso', 'ACTIVE', 'vi-VN', 'UTC', now(), now())
                """, sIso, sIso + "@fit.local", tIso, tIso + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.student_profiles (user_id, created_at, updated_at) VALUES (?, clock_timestamp(), clock_timestamp())", sIso);
        jdbcTemplate.update("""
                INSERT INTO fitness.trainer_profiles (user_id, verification_status, verified_at, is_accepting_students, created_at, updated_at)
                VALUES (?, 'VERIFIED', clock_timestamp(), true, clock_timestamp(), clock_timestamp())
                """, tIso);
        jdbcTemplate.update("INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at) SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'", sIso, sIso);
        jdbcTemplate.update("INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at) SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'TRAINER'", tIso, tIso);

        UUID relId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_relationships
                (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at)
                VALUES (?, ?, ?, 'ACTIVE', ?, clock_timestamp() - interval '2 days', clock_timestamp() - interval '2 days', clock_timestamp() - interval '2 days')
                """, relId, sIso, tIso, sIso);
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_periods
                (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, created_by)
                VALUES (?, ?, 'HUMAN_COACH', ?, ?, clock_timestamp() - interval '2 days', ?)
                """, UUID.randomUUID(), sIso, relId, tIso, tIso);
        jdbcTemplate.update("""
                INSERT INTO fitness.data_sharing_permissions
                (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by, history_from)
                VALUES (?, ?, ?, ?, 'WORKOUT_HISTORY', 'ALLOW', 'VIEW'::fitness.data_access_level, clock_timestamp() - interval '1 day', ?,
                        CASE WHEN ? THEN clock_timestamp() - interval '2 days' ELSE NULL END)
                """, UUID.randomUUID(), relId, sIso, tIso, sIso, historyGranted);
        jdbcTemplate.update("""
                INSERT INTO fitness.daily_workout_checkins(student_id, local_day, revision, command_id, result, recorded_at)
                SELECT ?, (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - n, 1, gen_random_uuid(), 'DONE', now() - n * interval '1 day'
                FROM (VALUES (1), (4)) a(n)
                """, sIso);

        UUID runId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.ai_runs (id, requested_by, student_id, request_type, status, correlation_id, input_payload)
                VALUES (?, ?, ?, 'F01_GENERAL_KNOWLEDGE', 'RUNNING', ?, '{}'::jsonb)
                """, runId, tIso, sIso, UUID.randomUUID());

        // A current grant without history_from cannot authorize historical check-ins.
        var progress = mockMvc.perform(post("/internal/v1/agent/tools/progress-summary")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"runId\":\"" + runId + "\",\"actorId\":\"" + tIso + "\",\"actorRole\":\"TRAINER\",\"subjectId\":\"" + sIso + "\",\"arguments\":{\"windowDays\":14}}"));
        if (historyGranted) {
            var response = progress.andExpect(status().isOk()).andReturn().getResponse();
            JsonNode data = objectMapper.readTree(response.getContentAsString()).get("data");
            assertThat(data.has("measurementAvailability")).isFalse();
            assertThat(data.has("measurement")).isFalse();
            assertThat(data.get("timezone").asText()).isEqualTo("Asia/Ho_Chi_Minh");
            assertThat(data.get("timezoneSource").asText()).isEqualTo("USER_PROFILE");
            assertThat(data.get("confirmedDays").asInt()).isEqualTo(1);
            assertThat(data.get("checkinDates").size()).isEqualTo(1);
        } else {
            progress.andExpect(status().isForbidden());
        }

        // Missing WORKOUT_PLAN permission MUST deny 403 (never disguise as NOT_FOUND)
        mockMvc.perform(post("/internal/v1/agent/tools/current-plan")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"runId\":\"" + runId + "\",\"actorId\":\"" + tIso + "\",\"actorRole\":\"TRAINER\",\"subjectId\":\"" + sIso + "\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/internal/v1/agent/tools/availability")
                        .header("X-Internal-Service-Key", INTERNAL_KEY)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"runId\":\"" + runId + "\",\"actorId\":\"" + tIso + "\",\"actorRole\":\"TRAINER\",\"subjectId\":\"" + sIso + "\",\"arguments\":{\"days\":7}}"))
                .andExpect(status().isForbidden());
    }
}
