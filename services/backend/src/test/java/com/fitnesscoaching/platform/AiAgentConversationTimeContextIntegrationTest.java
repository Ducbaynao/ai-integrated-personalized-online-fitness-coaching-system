package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentCitationValidator;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeRetrievalUseCase;
import com.fitnesscoaching.platform.modules.content.application.service.F01RunEvidenceTracker;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE)
@ActiveProfiles("test")
class AiAgentConversationTimeContextIntegrationTest {

    private static final UUID STUDENT_HCM = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final UUID STUDENT_NYC = UUID.fromString("22222222-2222-2222-2222-222222222222");

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("agent_time_context_it")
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

    private static final class MutableClock extends Clock {
        private final AtomicReference<Instant> current;

        MutableClock(Instant initial) {
            this.current = new AtomicReference<>(initial);
        }

        void setInstant(Instant next) {
            this.current.set(next);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return Clock.fixed(current.get(), zone);
        }

        @Override
        public Instant instant() {
            return current.get();
        }
    }

    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private AiRunF01UseCase aiRunUseCase;
    @Autowired private AiRunRepository aiRunRepository;
    @Autowired private ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider;
    @Autowired private KnowledgeRetrievalUseCase retrievalUseCase;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private PlatformTransactionManager transactionManager;
    @Autowired private F01RunEvidenceTracker evidenceTracker;
    @Autowired private AgentCitationValidator citationValidator;
    @Autowired private ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider;
    @Autowired private ObjectProvider<CurrentUserQuery> currentUserQueryProvider;
    @Autowired private ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider;

    @BeforeEach
    void setUp() {
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversation_turns");
        jdbcTemplate.execute("DELETE FROM fitness.ai_conversations");
        seedUser(STUDENT_HCM, "Asia/Ho_Chi_Minh");
        seedUser(STUDENT_NYC, "America/New_York");
    }

    private void seedUser(UUID id, String timezone) {
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'Student', 'ACTIVE', 'vi-VN', ?, now(), now())
                ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE', timezone = EXCLUDED.timezone
                """, id, id + "@fit.local", timezone);
        jdbcTemplate.update("""
                INSERT INTO fitness.student_profiles (user_id, created_at, updated_at)
                VALUES (?, clock_timestamp(), clock_timestamp())
                ON CONFLICT (user_id) DO NOTHING
                """, id);
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                ON CONFLICT (user_id, role_id) DO UPDATE SET revoked_at = NULL
                """, id, id);
    }

    private AiAgentConversationService newServiceInstance(Clock clock, String baseUrl) {
        return new AiAgentConversationService(
                jdbcTemplate,
                aiRunUseCase,
                aiRunRepository,
                coachingAuthorityQueryProvider,
                retrievalUseCase,
                new AiServiceProperties(true, "http", baseUrl, "internal-key", 2000, 5000),
                objectMapper,
                clock,
                transactionManager,
                evidenceTracker,
                citationValidator,
                exerciseImageMediaPortProvider,
                currentUserQueryProvider,
                coachingContextQueryProvider,
                true,
                false,
                false
        );
    }

    @Test
    void verifiesFlywayV84SchemaPersistenceRetryRestartAndCorruptSnapshotHandling() throws Exception {
        // (a) Schema has time_context_json of type jsonb
        String dataType = jdbcTemplate.queryForObject("""
                SELECT data_type FROM information_schema.columns
                WHERE table_schema = 'fitness' AND table_name = 'ai_conversation_turns' AND column_name = 'time_context_json'
                """, String.class);
        assertThat(dataType).isEqualTo("jsonb");

        List<Map<String, Object>> capturedRequests = new ArrayList<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/internal/v1/agent/turns", exchange -> {
            String reqBody = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            Map<String, Object> parsed = objectMapper.readValue(reqBody, new TypeReference<Map<String, Object>>() {});
            capturedRequests.add(parsed);
            @SuppressWarnings("unchecked")
            Map<String, Object> binding = (Map<String, Object>) parsed.get("binding");
            Map<String, Object> resp = Map.of(
                    "runId", binding.get("runId"),
                    "correlationId", binding.get("correlationId"),
                    "runStatus", "SUCCEEDED",
                    "resultType", "INFORMATION",
                    "reasonCode", "NONE",
                    "answerBasis", "DATA_UNAVAILABLE_NOTICE",
                    "answer", "OK",
                    "citations", List.of(),
                    "evidenceChunkIds", List.of(),
                    "steps", List.of()
            );
            byte[] bytes = objectMapper.writeValueAsBytes(resp);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();

        try {
            MutableClock clock = new MutableClock(Instant.parse("2026-12-07T16:55:00Z")); // 23:55 UTC+7 -> 2026-12-07
            AiAgentConversationService instance1 = newServiceInstance(clock, baseUrl);
            var conv = instance1.createConversation(STUDENT_HCM, "STUDENT", STUDENT_HCM, "WF-05 IT");

            // (b) Legacy turn with SQL NULL time_context_json remains readable
            UUID legacyTurnId = UUID.randomUUID();
            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_conversation_turns (id, conversation_id, turn_index, operation_key, user_message, assistant_message, result_type, reason_code, status)
                    VALUES (?, ?, 1, 'legacy-op', 'Legacy q', 'Legacy a', 'INFORMATION', 'NONE', 'SUCCEEDED')
                    """, legacyTurnId, conv.conversationId());
            var detailWithLegacy = instance1.getConversation(STUDENT_HCM, conv.conversationId());
            assertThat(detailWithLegacy.turns()).hasSize(1);
            assertThat(detailWithLegacy.turns().get(0).timeContext()).isNull();

            // (c) New turn persists TimeContext in PostgreSQL and reads it back
            var turn2 = instance1.sendTurn(STUDENT_HCM, conv.conversationId(), "Lịch ngày mai", null, "op-before-midnight", null);
            assertThat(turn2.timeContext()).isNotNull();
            assertThat(turn2.timeContext().localToday()).isEqualTo(LocalDate.of(2026, 12, 7));

            // (d) New service instance reading same DB preserves original snapshot even after midnight
            MutableClock laterClock = new MutableClock(Instant.parse("2026-12-07T17:05:00Z")); // 00:05 UTC+7 -> 2026-12-08
            AiAgentConversationService instance2 = newServiceInstance(laterClock, baseUrl);
            var reloaded = instance2.getConversation(STUDENT_HCM, conv.conversationId());
            assertThat(reloaded.turns().get(1).timeContext().localToday()).isEqualTo(LocalDate.of(2026, 12, 7));

            // (e) Retry same operationKey after midnight returns frozen snapshot without extra turn or model call
            var retryTurn2 = instance2.sendTurn(STUDENT_HCM, conv.conversationId(), "Lịch ngày mai", null, "op-before-midnight", null);
            assertThat(retryTurn2.turnId()).isEqualTo(turn2.turnId());
            assertThat(retryTurn2.timeContext().localToday()).isEqualTo(LocalDate.of(2026, 12, 7));
            assertThat(capturedRequests).hasSize(1);

            // (f) New operationKey after midnight creates new snapshot (2026-12-08)
            var turn3 = instance2.sendTurn(STUDENT_HCM, conv.conversationId(), "Lịch hôm nay", null, "op-after-midnight", null);
            assertThat(turn3.timeContext().localToday()).isEqualTo(LocalDate.of(2026, 12, 8));
            assertThat(capturedRequests).hasSize(2);

            // (g) Different timezone at same instant (18:00Z -> 2026-12-08 HCM vs 2026-12-07 NYC)
            laterClock.setInstant(Instant.parse("2026-12-07T18:00:00Z"));
            var convNyc = instance2.createConversation(STUDENT_NYC, "STUDENT", STUDENT_NYC, "NYC");
            var turnNyc = instance2.sendTurn(STUDENT_NYC, convNyc.conversationId(), "Today", null, "op-nyc", null);
            assertThat(turnNyc.timeContext().timezone()).isEqualTo("America/New_York");
            assertThat(turnNyc.timeContext().localToday()).isEqualTo(LocalDate.of(2026, 12, 7));

            // (h) Corrupt non-null JSON in time_context_json fails closed (never silently treated as null)
            jdbcTemplate.update("""
                    UPDATE fitness.ai_conversation_turns
                    SET time_context_json = '{"timezone":"Asia/Ho_Chi_Minh"}'::jsonb
                    WHERE id = ?
                    """, turn3.turnId());
            assertThatThrownBy(() -> instance2.getConversation(STUDENT_HCM, conv.conversationId()))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("CORRUPT_TIME_CONTEXT");
        } finally {
            server.stop(0);
        }
    }
}
