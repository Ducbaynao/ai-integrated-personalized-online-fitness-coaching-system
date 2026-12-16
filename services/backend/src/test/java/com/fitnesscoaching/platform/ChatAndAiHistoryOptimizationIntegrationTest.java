package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.config.JwtProperties;
import com.fitnesscoaching.platform.modules.chat.ChatService;
import com.fitnesscoaching.platform.modules.chat.SocialChatService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.BeansException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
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
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.sql.DataSource;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Import(ChatAndAiHistoryOptimizationIntegrationTest.QueryCounterConfig.class)
class ChatAndAiHistoryOptimizationIntegrationTest {

    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("chat_history_perf_test")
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
        registry.add("ai.agent.enabled", () -> "true");
        registry.add("ai.agent.mode", () -> "simulated");
    }

    static final AtomicBoolean COUNTING = new AtomicBoolean(false);
    static final AtomicInteger SQL_COUNT = new AtomicInteger(0);

    @TestConfiguration
    static class QueryCounterConfig {
        @Bean
        BeanPostProcessor dataSourceCountingWrapper() {
            return new BeanPostProcessor() {
                @Override
                public Object postProcessAfterInitialization(Object bean, String beanName) throws BeansException {
                    if (bean instanceof DataSource ds) {
                        return Proxy.newProxyInstance(
                                DataSource.class.getClassLoader(),
                                new Class[]{DataSource.class},
                                (proxy, method, args) -> {
                                    Object res = method.invoke(ds, args);
                                    if ("getConnection".equals(method.getName()) && res instanceof Connection conn) {
                                        return wrapConnection(conn);
                                    }
                                    return res;
                                }
                        );
                    }
                    return bean;
                }
            };
        }

        private static Connection wrapConnection(Connection conn) {
            return (Connection) Proxy.newProxyInstance(
                    Connection.class.getClassLoader(),
                    new Class[]{Connection.class},
                    (proxy, method, args) -> {
                        try {
                            Object res = method.invoke(conn, args);
                            String name = method.getName();
                            if (("prepareStatement".equals(name) || "createStatement".equals(name)) && res != null) {
                                return wrapStatement(res);
                            }
                            return res;
                        } catch (java.lang.reflect.InvocationTargetException ex) {
                            throw ex.getTargetException();
                        }
                    }
            );
        }

        private static Object wrapStatement(Object stmt) {
            return Proxy.newProxyInstance(
                    stmt.getClass().getClassLoader(),
                    stmt.getClass().getInterfaces(),
                    (proxy, method, args) -> {
                        if (COUNTING.get() && method.getName().startsWith("execute")) {
                            SQL_COUNT.incrementAndGet();
                        }
                        try {
                            return method.invoke(stmt, args);
                        } catch (java.lang.reflect.InvocationTargetException ex) {
                            throw ex.getTargetException();
                        }
                    }
            );
        }
    }

    @Autowired
    MockMvc mockMvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    JwtEncoder jwtEncoder;

    @Autowired
    JwtProperties jwtProperties;

    @Autowired
    ObjectMapper objectMapper;

    @Autowired
    SocialChatService socialChatService;

    @Autowired
    ChatService chatService;

    @Autowired
    TransactionTemplate txTemplate;

    @Autowired
    com.fitnesscoaching.platform.modules.notification.InAppNotificationService notifications;

    @Test
    void notificationPageQueryCountDoesNotGrowWithUnreadHistory() throws Exception {
        UUID sender = createUser("Sender", "STUDENT");
        UUID recipient = createUser("Recipient", "STUDENT");
        var request = socialChatService.request(sender, new SocialChatService.Contact(recipient, UUID.randomUUID().toString()));
        socialChatService.decide(recipient, request.id(),
                new SocialChatService.Decision("ACCEPT", request.version(), UUID.randomUUID().toString()));
        UUID thread = socialChatService.open(sender, new SocialChatService.Open(recipient, UUID.randomUUID().toString())).id();
        for (int i = 1; i <= 200; i++) {
            socialChatService.send(sender, thread, new SocialChatService.Send("message " + i, UUID.randomUUID().toString()));
            if (i != 20 && i != 200) continue;
            int expected = i;
            int statements = measureSql(() -> {
                var page = notifications.list(recipient, 0, 20, true);
                assertThat(page.unreadCount()).isEqualTo(expected);
                assertThat(page.items()).hasSize(20);
            });
            assertThat(statements).isBetween(1, 10);
        }
    }

    private int measureSql(ThrowingRunnable action) throws Exception {
        SQL_COUNT.set(0);
        COUNTING.set(true);
        try {
            action.run();
            return SQL_COUNT.get();
        } finally {
            COUNTING.set(false);
        }
    }

    @FunctionalInterface
    interface ThrowingRunnable {
        void run() throws Exception;
    }

    private String bearer(UUID userId, String... roles) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(jwtProperties.getIssuer())
                .subject(userId.toString())
                .issuedAt(now.minusSeconds(5))
                .expiresAt(now.plusSeconds(3600))
                .claim("roles", List.of(roles))
                .build();
        return "Bearer " + jwtEncoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
    }

    private UUID createUser(String displayName, String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id, email, password_hash, display_name, status)
                VALUES (?, ?, 'synthetic-hash', ?, 'ACTIVE')
                """, id, "bench-" + id + "@synthetic.test", displayName);
        jdbc.update("""
                INSERT INTO fitness.user_roles(user_id, role_id)
                SELECT ?, id FROM fitness.roles WHERE code = ?
                """, id, role);
        if ("STUDENT".equals(role)) {
            jdbc.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)", id);
        } else if ("TRAINER".equals(role)) {
            jdbc.update("""
                    INSERT INTO fitness.trainer_profiles(user_id, verification_status, activity_status)
                    VALUES (?, 'VERIFIED'::fitness.trainer_verification_state, 'ACTIVE'::fitness.trainer_activity_status)
                    """, id);
        }
        return id;
    }

    private UUID createCoachingPeriod(UUID studentId, UUID trainerId, Instant startedAt, Instant endedAt) {
        UUID relId = UUID.randomUUID();
        UUID periodId = UUID.randomUUID();
        String relStatus = endedAt == null ? "ACTIVE" : "ENDED";
        Timestamp startTs = Timestamp.from(startedAt);
        Timestamp endTs = endedAt != null ? Timestamp.from(endedAt) : null;
        jdbc.update("""
                INSERT INTO fitness.coaching_relationships
                (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at, ended_at, version)
                VALUES (?, ?, ?, ?::fitness.coaching_relationship_status, ?, ?, ?, ?, ?, 0)
                """, relId, studentId, trainerId, relStatus, studentId, startTs, startTs, startTs, endTs);
        jdbc.update("""
                INSERT INTO fitness.coaching_periods
                (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, ended_at, created_by)
                VALUES (?, ?, 'HUMAN_COACH'::fitness.coaching_mode, ?, ?, ?, ?, ?)
                """, periodId, studentId, relId, trainerId, startTs, endTs, trainerId);
        if (endedAt == null) {
            jdbc.update("""
                    INSERT INTO fitness.data_sharing_permissions
                    (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by)
                    VALUES (?, ?, ?, ?, 'WORKOUT_HISTORY', 'ALLOW', 'VIEW'::fitness.data_access_level,
                            clock_timestamp() - interval '1 day', ?)
                    """, UUID.randomUUID(), relId, studentId, trainerId, studentId);
        }
        return periodId;
    }

    @Test
    @DisplayName("Cursor pagination, authorization pre-filtering, bounded query counts, AI context split, and EXPLAIN plans")
    void benchmarkAndVerifyAllHistoryOptimizations() throws Exception {
        UUID trainer = createUser("Coach Benchmark", "TRAINER");
        UUID student = createUser("Student Benchmark", "STUDENT");
        UUID outsider = createUser("Outsider Benchmark", "STUDENT");
        String trainerBearer = bearer(trainer, "TRAINER");
        String studentBearer = bearer(student, "STUDENT");
        String outsiderBearer = bearer(outsider, "STUDENT");

        // 1. Seed 55 AI conversations (including duplicate updated_at timestamps) + 65 turns in conv[0]
        List<UUID> aiConvIds = new ArrayList<>();
        Instant baseTime = Instant.parse("2026-11-01T10:00:00Z");
        for (int i = 0; i < 55; i++) {
            UUID cid = UUID.randomUUID();
            aiConvIds.add(cid);
            // Deliberately share exact same updated_at every 5 rows to test tie-breaker (updated_at DESC, id DESC)
            Instant updatedAt = baseTime.plusSeconds((i / 5) * 60L);
            jdbc.update("""
                    INSERT INTO fitness.ai_conversations(id, owner_user_id, actor_role, subject_id, title, status, created_at, updated_at)
                    VALUES (?, ?, 'STUDENT', ?, ?, 'ACTIVE', ?, ?)
                    """, cid, student, student, "AI Chat " + i, Timestamp.from(updatedAt), Timestamp.from(updatedAt));
        }
        UUID bigAiConv = aiConvIds.getLast();
        UUID emptyAiConv = aiConvIds.getFirst();
        for (int t = 1; t <= 65; t++) {
            UUID runId = UUID.randomUUID();
            String status = (t % 10 == 0) ? "FAILED" : "SUCCEEDED";
            jdbc.update("""
                    INSERT INTO fitness.ai_runs(id, requested_by, student_id, request_type, status, correlation_id, input_payload)
                    VALUES (?, ?, ?, 'F01_GENERAL_KNOWLEDGE', 'SUCCEEDED', ?, '{}'::jsonb)
                    """, runId, student, student, UUID.randomUUID());
            jdbc.update("""
                    INSERT INTO fitness.ai_conversation_turns
                    (id, conversation_id, turn_index, ai_run_id, user_message, assistant_message, result_type, reason_code, citations_json, status, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, 'INFORMATION', 'NONE', '[{"documentId":"WHO_PA_2020","version":"1.0","chunkId":"c1","locator":{"sectionPath":"sec","heading":"h","sectionIndex":0},"excerpt":"ex"}]'::jsonb, ?, ?)
                    """, UUID.randomUUID(), bigAiConv, t, runId, "Question " + t, "Answer " + t, status,
                    Timestamp.from(baseTime.plusSeconds(t)));
        }

        // Seed 30 revoked-period + 25 active-period trainer-scoped AI conversations (pre-filter test)
        Instant now = Instant.now();
        for (int i = 0; i < 30; i++) {
            UUID revokedStudent = createUser("Revoked Student " + i, "STUDENT");
            createCoachingPeriod(revokedStudent, trainer, now.minus(30, ChronoUnit.DAYS), now.minus(1, ChronoUnit.DAYS));
            UUID cid = UUID.randomUUID();
            Instant ts = now.minusSeconds(i); // newest timestamps belong to revoked students!
            jdbc.update("""
                    INSERT INTO fitness.ai_conversations(id, owner_user_id, actor_role, subject_id, title, status, created_at, updated_at)
                    VALUES (?, ?, 'TRAINER', ?, ?, 'ACTIVE', ?, ?)
                    """, cid, trainer, revokedStudent, "Revoked AI " + i, Timestamp.from(ts), Timestamp.from(ts));
        }
        List<UUID> activeStudents = new ArrayList<>();
        for (int i = 0; i < 25; i++) {
            UUID activeStudent = createUser("Active Student " + i, "STUDENT");
            activeStudents.add(activeStudent);
            createCoachingPeriod(activeStudent, trainer, now.minus(10, ChronoUnit.DAYS), null);
            UUID cid = UUID.randomUUID();
            Instant ts = now.minusSeconds(1000 + i);
            jdbc.update("""
                    INSERT INTO fitness.ai_conversations(id, owner_user_id, actor_role, subject_id, title, status, created_at, updated_at)
                    VALUES (?, ?, 'TRAINER', ?, ?, 'ACTIVE', ?, ?)
                    """, cid, trainer, activeStudent, "Active AI " + i, Timestamp.from(ts), Timestamp.from(ts));
        }

        // 2. Seed Coaching conversations + 70 messages (with duplicate sent_at) across 25 active students
        List<UUID> coachingConvIds = new ArrayList<>();
        for (int i = 0; i < 25; i++) {
            UUID st = activeStudents.get(i);
            UUID pId = jdbc.queryForObject("SELECT id FROM fitness.coaching_periods WHERE student_id=? ORDER BY started_at DESC LIMIT 1", UUID.class, st);
            UUID relId = jdbc.queryForObject("SELECT coaching_relationship_id FROM fitness.coaching_periods WHERE id=?", UUID.class, pId);
            UUID cId = UUID.randomUUID();
            coachingConvIds.add(cId);
            Instant ts = baseTime.plusSeconds((i / 4) * 60L);
            jdbc.update("""
                    INSERT INTO fitness.conversations(id, conversation_type, coaching_relationship_id, coaching_period_id, student_id, trainer_id, created_at, updated_at)
                    VALUES (?, 'DIRECT_COACHING', ?, ?, ?, ?, ?, ?)
                    """, cId, relId, pId, st, trainer, Timestamp.from(ts), Timestamp.from(ts));
            jdbc.update("INSERT INTO fitness.conversation_members(conversation_id, user_id) VALUES (?, ?), (?, ?)",
                    cId, st, cId, trainer);
        }
        // Also seed 15 historical closed-period coaching conversations for trainer (must be filtered BEFORE LIMIT)
        for (int i = 0; i < 15; i++) {
            UUID closedSt = createUser("Closed Chat St " + i, "STUDENT");
            UUID closedPeriod = createCoachingPeriod(closedSt, trainer, now.minus(40, ChronoUnit.DAYS), now.minus(2, ChronoUnit.DAYS));
            UUID relId = jdbc.queryForObject("SELECT coaching_relationship_id FROM fitness.coaching_periods WHERE id=?", UUID.class, closedPeriod);
            UUID cId = UUID.randomUUID();
            Instant ts = now.minusSeconds(i); // newest!
            jdbc.update("""
                    INSERT INTO fitness.conversations(id, conversation_type, coaching_relationship_id, coaching_period_id, student_id, trainer_id, created_at, updated_at)
                    VALUES (?, 'DIRECT_COACHING', ?, ?, ?, ?, ?, ?)
                    """, cId, relId, closedPeriod, closedSt, trainer, Timestamp.from(ts), Timestamp.from(ts));
        }

        UUID richCoachingConv = coachingConvIds.getFirst();
        for (int m = 1; m <= 70; m++) {
            Instant sentAt = baseTime.plusSeconds((m / 5) * 60L); // tied timestamps every 5 messages
            jdbc.update("""
                    INSERT INTO fitness.messages(id, conversation_id, sender_id, message_type, body, status, sent_at)
                    VALUES (?, ?, ?, 'TEXT', ?, 'SENT', ?)
                    """, UUID.randomUUID(), richCoachingConv, trainer, "Coach Msg " + m, Timestamp.from(sentAt));
        }

        // 3. Seed 25 Social chat threads (direct + group) with tied updated_at + 70 messages in thread[0]
        List<UUID> peers = new ArrayList<>();
        for (int i = 0; i < 25; i++) {
            UUID peer = createUser("Social Friend " + i, "STUDENT");
            peers.add(peer);
            var req = socialChatService.request(student, new SocialChatService.Contact(peer, UUID.randomUUID().toString()));
            socialChatService.decide(peer, req.id(), new SocialChatService.Decision("ACCEPT", req.version(), UUID.randomUUID().toString()));
        }
        List<UUID> socialThreads = new ArrayList<>();
        for (int i = 0; i < 25; i++) {
            UUID tId = socialChatService.open(student, new SocialChatService.Open(peers.get(i), UUID.randomUUID().toString())).id();
            socialThreads.add(tId);
            Instant ts = baseTime.plusSeconds((i / 4) * 60L);
            jdbc.update("UPDATE fitness.conversations SET updated_at = ? WHERE id = ?", Timestamp.from(ts), tId);
        }
        UUID richSocialThread = socialThreads.getFirst();
        for (int m = 1; m <= 70; m++) {
            UUID msgId = UUID.randomUUID();
            Instant sentAt = baseTime.plusSeconds((m / 5) * 60L);
            UUID sender = (m % 2 == 0) ? peers.getFirst() : student;
            UUID recipient = (m % 2 == 0) ? student : peers.getFirst();
            jdbc.update("""
                    INSERT INTO fitness.messages(id, conversation_id, sender_id, message_type, body, status, sent_at)
                    VALUES (?, ?, ?, 'TEXT', ?, 'SENT', ?)
                    """, msgId, richSocialThread, sender, "Social Msg " + m, Timestamp.from(sentAt));
            jdbc.update("""
                    INSERT INTO fitness.message_read_receipts(message_id, user_id, read_at)
                    VALUES (?, ?, ?)
                    """, msgId, recipient, (m <= 65) ? Timestamp.from(sentAt) : null);
        }

        // ANALYZE tables for accurate PostgreSQL query planner statistics
        jdbc.execute("ANALYZE fitness.ai_conversations");
        jdbc.execute("ANALYZE fitness.ai_conversation_turns");
        jdbc.execute("ANALYZE fitness.conversations");
        jdbc.execute("ANALYZE fitness.messages");
        jdbc.execute("ANALYZE fitness.message_read_receipts");
        jdbc.execute("ANALYZE fitness.coaching_periods");

        // --- Verify AI Conversations Pagination (55 rows, tied updated_at) ---
        Set<String> seenAiConvIds = new HashSet<>();
        String aiCursor = null;
        for (int p = 0; p < 3; p++) {
            String url = "/api/v1/ai/conversations?limit=20" + (aiCursor != null ? "&cursor=" + aiCursor : "");
            MvcResult res = mockMvc.perform(get(url).header("Authorization", studentBearer))
                    .andExpect(status().isOk())
                    .andReturn();
            JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
            for (JsonNode item : json.get("items")) {
                assertThat(seenAiConvIds.add(item.get("conversationId").asText())).isTrue();
            }
            if (p < 2) {
                assertThat(json.get("items").size()).isEqualTo(20);
                assertThat(json.get("hasMore").asBoolean()).isTrue();
                aiCursor = json.get("nextCursor").asText();
            } else {
                assertThat(json.get("items").size()).isEqualTo(15);
                assertThat(json.get("hasMore").asBoolean()).isFalse();
                assertThat(json.get("nextCursor").isNull()).isTrue();
            }
        }
        assertThat(seenAiConvIds).hasSize(55);

        // Trainer pre-filtering BEFORE LIMIT: 30 revoked newest + 25 active -> page 1 still returns full 20!
        MvcResult trainerPage1 = mockMvc.perform(get("/api/v1/ai/conversations?limit=20").header("Authorization", trainerBearer))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode trJson1 = objectMapper.readTree(trainerPage1.getResponse().getContentAsString());
        assertThat(trJson1.get("items").size()).isEqualTo(20);
        assertThat(trJson1.get("hasMore").asBoolean()).isTrue();

        // --- Verify AI Turns Cursor Pagination (65 turns -> 30 + 30 + 5) ---
        List<Integer> collectedTurnIndices = new ArrayList<>();
        String turnCursor = null;
        for (int p = 0; p < 3; p++) {
            String url = "/api/v1/ai/conversations/" + bigAiConv + "?limit=30" + (turnCursor != null ? "&cursor=" + turnCursor : "");
            MvcResult res = mockMvc.perform(get(url).header("Authorization", studentBearer))
                    .andExpect(status().isOk())
                    .andReturn();
            JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
            List<Integer> pageIndices = new ArrayList<>();
            json.get("turns").forEach(t -> pageIndices.add(t.get("turnIndex").asInt()));
            assertThat(pageIndices).isSorted();
            collectedTurnIndices.addAll(0, pageIndices);
            if (p < 2) {
                assertThat(pageIndices).hasSize(30);
                assertThat(json.get("hasMore").asBoolean()).isTrue();
                turnCursor = json.get("nextCursor").asText();
            } else {
                assertThat(pageIndices).hasSize(5);
                assertThat(json.get("hasMore").asBoolean()).isFalse();
            }
        }
        assertThat(collectedTurnIndices).hasSize(65);
        assertThat(collectedTurnIndices.getFirst()).isEqualTo(1);
        assertThat(collectedTurnIndices.getLast()).isEqualTo(65);

        // Empty AI conversation
        mockMvc.perform(get("/api/v1/ai/conversations/" + emptyAiConv).header("Authorization", studentBearer))
                .andExpect(status().isOk())
                .andExpect(res -> {
                    JsonNode j = objectMapper.readTree(res.getResponse().getContentAsString());
                    assertThat(j.get("turns").size()).isZero();
                    assertThat(j.get("hasMore").asBoolean()).isFalse();
                });

        // Cross-scope & invalid cursor rejected with 400; unauthorized user gets 403
        mockMvc.perform(get("/api/v1/ai/conversations/" + bigAiConv + "?cursor=" + emptyAiConv + "|10")
                .header("Authorization", studentBearer)).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/v1/ai/conversations/" + bigAiConv)
                .header("Authorization", outsiderBearer)).andExpect(status().isForbidden());

        // Context query count check during sendTurn on 65-turn conversation
        int aiTurnSql = measureSql(() -> mockMvc.perform(post("/api/v1/ai/conversations/" + bigAiConv + "/turns")
                .header("Authorization", studentBearer)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"message\":\"tư vấn tập luyện\",\"operationKey\":\"" + UUID.randomUUID() + "\"}"))
                .andExpect(status().isOk()));
        System.out.println("[BENCHMARK] AI sendTurn SQL statements on 65-turn conversation: " + aiTurnSql);
        assertThat(aiTurnSql).isLessThanOrEqualTo(35);

        // --- Verify Coaching Chat Pagination & Zero N+1 ---
        final List<JsonNode> coachingPages = new ArrayList<>();
        int coachInboxSql = measureSql(() -> {
            MvcResult r = mockMvc.perform(get("/api/v1/chat/conversations?size=20").header("Authorization", trainerBearer))
                    .andExpect(status().isOk()).andReturn();
            coachingPages.add(objectMapper.readTree(r.getResponse().getContentAsString()));
        });
        JsonNode coachP1 = coachingPages.getFirst();
        assertThat(coachP1.get("items").size()).isEqualTo(20);
        assertThat(coachP1.get("hasMore").asBoolean()).isTrue();
        System.out.println("[BENCHMARK] Coaching inbox (20 of 25 active + 15 closed) SQL statements: " + coachInboxSql);
        assertThat(coachInboxSql).isLessThanOrEqualTo(20);

        MvcResult coachP2Res = mockMvc.perform(get("/api/v1/chat/conversations?size=20&cursor=" + coachP1.get("nextCursor").asText())
                .header("Authorization", trainerBearer)).andExpect(status().isOk()).andReturn();
        assertThat(objectMapper.readTree(coachP2Res.getResponse().getContentAsString()).get("items").size()).isEqualTo(5);

        // Coaching messages 70 -> 30 + 30 + 10 with tied sent_at
        Set<String> seenCoachMsgIds = new HashSet<>();
        String msgCursor = null;
        for (int p = 0; p < 3; p++) {
            String url = "/api/v1/chat/conversations/" + richCoachingConv + "/messages?size=30"
                    + (msgCursor != null ? "&cursor=" + msgCursor : "");
            MvcResult res = mockMvc.perform(get(url).header("Authorization", trainerBearer))
                    .andExpect(status().isOk()).andReturn();
            JsonNode j = objectMapper.readTree(res.getResponse().getContentAsString());
            j.get("items").forEach(m -> assertThat(seenCoachMsgIds.add(m.get("id").asText())).isTrue());
            msgCursor = j.get("nextCursor").isNull() ? null : j.get("nextCursor").asText();
        }
        assertThat(seenCoachMsgIds).hasSize(70);
        // Cross-conversation message cursor must fail 400; outsider gets 404 concealed
        mockMvc.perform(get("/api/v1/chat/conversations/" + coachingConvIds.get(1) + "/messages?cursor=" + richCoachingConv + "|" + Instant.now() + "|" + UUID.randomUUID())
                .header("Authorization", trainerBearer)).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/v1/chat/conversations/" + richCoachingConv + "/messages")
                .header("Authorization", outsiderBearer)).andExpect(status().isNotFound());

        // --- Verify Social Chat Batch Queries (20 threads & 30 messages) + Unread + Ordering ---
        final List<JsonNode> socialPages = new ArrayList<>();
        int socialInboxSql = measureSql(() -> {
            MvcResult r = mockMvc.perform(get("/api/v1/social-chat/threads").header("Authorization", studentBearer))
                    .andExpect(status().isOk()).andReturn();
            socialPages.add(objectMapper.readTree(r.getResponse().getContentAsString()));
        });
        JsonNode sp1 = socialPages.getFirst();
        assertThat(sp1.get("items").size()).isEqualTo(20);
        assertThat(sp1.get("hasMore").asBoolean()).isTrue();
        sp1.get("items").forEach(thread -> {
            assertThat(thread.get("members").size()).isPositive();
            thread.get("members").forEach(member -> assertThat(member.get("canCoach").isBoolean()).isTrue());
        });
        System.out.println("[BENCHMARK] Social inbox (20 threads batched) SQL statements: " + socialInboxSql);
        assertThat(socialInboxSql).isLessThanOrEqualTo(10); // Down from ~150+ queries!

        // Check page 2 via cursor + verify total 25 threads deduplicated
        Set<String> seenSocialThreads = new HashSet<>();
        sp1.get("items").forEach(i -> seenSocialThreads.add(i.get("id").asText()));
        MvcResult sp2Res = mockMvc.perform(get("/api/v1/social-chat/threads?cursor=" + sp1.get("nextCursor").asText())
                .header("Authorization", studentBearer)).andExpect(status().isOk()).andReturn();
        JsonNode sp2 = objectMapper.readTree(sp2Res.getResponse().getContentAsString());
        assertThat(sp2.get("items").size()).isEqualTo(5);
        assertThat(sp2.get("hasMore").asBoolean()).isFalse();
        sp2.get("items").forEach(i -> assertThat(seenSocialThreads.add(i.get("id").asText())).isTrue());
        assertThat(seenSocialThreads).hasSize(25);

        // Social messages 30-item page SQL count check (down from ~120+ queries)
        final List<JsonNode> socialMsgPages = new ArrayList<>();
        int socialMsgSql = measureSql(() -> {
            MvcResult r = mockMvc.perform(get("/api/v1/social-chat/threads/" + richSocialThread + "/messages")
                    .header("Authorization", studentBearer)).andExpect(status().isOk()).andReturn();
            socialMsgPages.add(objectMapper.readTree(r.getResponse().getContentAsString()));
        });
        System.out.println("[BENCHMARK] Social messages page (30 msgs batched) SQL statements: " + socialMsgSql);
        assertThat(socialMsgSql).isLessThanOrEqualTo(8);
        assertThat(socialMsgPages.getFirst().get("items").size()).isEqualTo(30);

        // New message arrives while loading older pages + conversation reorders to top
        String nextMsgCursor = socialMsgPages.getFirst().get("nextCursor").asText();
        UUID oldestThread = socialThreads.getLast();
        mockMvc.perform(post("/api/v1/social-chat/threads/" + richSocialThread + "/messages")
                .header("Authorization", bearer(peers.getFirst(), "STUDENT"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"body\":\"Tin mới trong lúc tải cũ\",\"commandKey\":\"" + UUID.randomUUID() + "\"}"))
                .andExpect(status().isOk());
        MvcResult olderAfterNewRes = mockMvc.perform(get("/api/v1/social-chat/threads/" + richSocialThread + "/messages?cursor=" + nextMsgCursor)
                .header("Authorization", studentBearer)).andExpect(status().isOk()).andReturn();
        assertThat(objectMapper.readTree(olderAfterNewRes.getResponse().getContentAsString()).get("items").size()).isEqualTo(30);

        // Sending in oldest thread moves it to #1 on refreshed page 0
        mockMvc.perform(post("/api/v1/social-chat/threads/" + oldestThread + "/messages")
                .header("Authorization", bearer(peers.getLast(), "STUDENT"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"body\":\"Đẩy lên đầu\",\"commandKey\":\"" + UUID.randomUUID() + "\"}"))
                .andExpect(status().isOk());
        MvcResult reorderedInbox = mockMvc.perform(get("/api/v1/social-chat/threads").header("Authorization", studentBearer))
                .andExpect(status().isOk()).andReturn();
        assertThat(objectMapper.readTree(reorderedInbox.getResponse().getContentAsString())
                .get("items").get(0).get("id").asText()).isEqualTo(oldestThread.toString());

        // Invalid cursor -> 400
        mockMvc.perform(get("/api/v1/social-chat/threads?cursor=bad-cursor")
                .header("Authorization", studentBearer)).andExpect(status().isBadRequest());

        // --- EXPLAIN (ANALYZE, BUFFERS) verification on V83 indexed queries ---
        jdbc.execute("ANALYZE fitness.ai_conversations, fitness.ai_conversation_turns, fitness.conversations, fitness.messages, fitness.message_read_receipts");

        List<String> aiConvPlan = explainAnalyze("""
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT id, actor_role, subject_id, title, status, updated_at
                FROM fitness.ai_conversations
                WHERE owner_user_id = ?::uuid
                ORDER BY updated_at DESC, id DESC
                LIMIT 20
                """, student.toString());
        System.out.println("[EXPLAIN ai_conversations] " + String.join(" | ", aiConvPlan));
        assertThat(String.join("\n", aiConvPlan)).contains("Index");

        List<String> aiCtxPlan = explainAnalyze("""
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT user_message, assistant_message, clarification_question
                FROM fitness.ai_conversation_turns
                WHERE conversation_id = ?::uuid AND status = 'SUCCEEDED'
                ORDER BY turn_index DESC
                LIMIT 6
                """, bigAiConv.toString());
        System.out.println("[EXPLAIN ai_context_turns] " + String.join(" | ", aiCtxPlan));
        assertThat(String.join("\n", aiCtxPlan)).contains("Index");

        List<String> coachingInboxPlanNatural = explainAnalyze("""
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT id, coaching_period_id, student_id, trainer_id, created_at, updated_at
                FROM fitness.conversations
                WHERE coaching_period_id IS NOT NULL AND trainer_id = ?::uuid
                ORDER BY updated_at DESC, id DESC
                LIMIT 21
                """, trainer.toString());
        System.out.println("[EXPLAIN coaching_inbox natural] " + String.join(" | ", coachingInboxPlanNatural));
        List<String> coachingInboxPlanForced = explainAnalyzeWithSeqScanOff("""
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT id, coaching_period_id, student_id, trainer_id, created_at, updated_at
                FROM fitness.conversations
                WHERE coaching_period_id IS NOT NULL AND trainer_id = ?::uuid
                ORDER BY updated_at DESC, id DESC
                LIMIT 21
                """, trainer.toString());
        System.out.println("[EXPLAIN coaching_inbox enable_seqscan=off] " + String.join(" | ", coachingInboxPlanForced));
        assertThat(String.join("\n", coachingInboxPlanForced)).contains("ix_conversations_coaching_trainer_updated");

        List<String> msgPagePlan = explainAnalyze("""
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT id, sender_id, body, sent_at, content_kind, content_revoked_at
                FROM fitness.messages
                WHERE conversation_id = ?::uuid AND deleted_at IS NULL
                ORDER BY sent_at DESC, id DESC
                LIMIT 31
                """, richSocialThread.toString());
        System.out.println("[EXPLAIN social_messages] " + String.join(" | ", msgPagePlan));
        // Small fixtures may legitimately favor a sequential scan. Verify that the
        // intended index is usable separately, without prescribing the natural plan.
        List<String> msgPagePlanForced = explainAnalyzeWithSeqScanOff("""
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT id, sender_id, body, sent_at, content_kind, content_revoked_at
                FROM fitness.messages
                WHERE conversation_id = ?::uuid AND deleted_at IS NULL
                ORDER BY sent_at DESC, id DESC
                LIMIT 31
                """, richSocialThread.toString());
        System.out.println("[EXPLAIN social_messages enable_seqscan=off] " + String.join(" | ", msgPagePlanForced));
        assertThat(String.join("\n", msgPagePlanForced)).contains("ix_messages_active_page");

        List<String> unreadCountPlanNatural = explainAnalyze("""
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT m.conversation_id, count(*)::int AS unread
                FROM fitness.message_read_receipts rr
                JOIN fitness.messages m ON m.id = rr.message_id
                WHERE rr.user_id = ?::uuid AND rr.read_at IS NULL AND m.deleted_at IS NULL
                GROUP BY m.conversation_id
                """, student.toString());
        System.out.println("[EXPLAIN social_unread natural] " + String.join(" | ", unreadCountPlanNatural));
        List<String> unreadCountPlanForced = explainAnalyzeWithSeqScanOff("""
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT m.conversation_id, count(*)::int AS unread
                FROM fitness.message_read_receipts rr
                JOIN fitness.messages m ON m.id = rr.message_id
                WHERE rr.user_id = ?::uuid AND rr.read_at IS NULL AND m.deleted_at IS NULL
                GROUP BY m.conversation_id
                """, student.toString());
        System.out.println("[EXPLAIN social_unread enable_seqscan=off] " + String.join(" | ", unreadCountPlanForced));
        assertThat(String.join("\n", unreadCountPlanForced)).contains("ix_message_read_receipts_user_unread");
    }

    private List<String> explainAnalyze(String sql, String uuidParam) {
        return jdbc.query(sql, (rs, row) -> rs.getString(1), uuidParam);
    }

    private List<String> explainAnalyzeWithSeqScanOff(String sql, String uuidParam) {
        return txTemplate.execute(status -> {
            status.setRollbackOnly();
            jdbc.execute("SET LOCAL enable_seqscan = off");
            return jdbc.query(sql, (rs, row) -> rs.getString(1), uuidParam);
        });
    }
}
