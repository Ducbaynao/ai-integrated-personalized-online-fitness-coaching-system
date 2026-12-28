package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.in.CompleteF01AiRunCommand;
import com.fitnesscoaching.platform.modules.ai.application.port.in.CreateF01AiRunCommand;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.domain.AiRun;
import com.fitnesscoaching.platform.modules.ai.domain.AiRunStatus;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery.CurrentCoachingContext;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery.Mode;
import com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeRetrievalUseCase;
import com.fitnesscoaching.platform.modules.content.application.service.F01RunEvidenceTracker;
import com.fitnesscoaching.platform.modules.user.application.model.CurrentUserView;
import com.fitnesscoaching.platform.modules.user.application.model.UserCapabilitiesView;
import com.fitnesscoaching.platform.modules.user.application.model.UserSettingsView;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AiAgentConversationTimeContextTest {

    private static final class MutableClock extends Clock {
        private final AtomicReference<Instant> current;
        private final ZoneId zone;

        MutableClock(Instant initial) {
            this.current = new AtomicReference<>(initial);
            this.zone = ZoneOffset.UTC;
        }

        void setInstant(Instant next) {
            this.current.set(next);
        }

        @Override
        public ZoneId getZone() {
            return zone;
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

    @SuppressWarnings("unchecked")
    private static <T> ObjectProvider<T> providerOf(T value) {
        ObjectProvider<T> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(value);
        return provider;
    }

    @ParameterizedTest
    @ValueSource(ints = { 5_000, 120_000 })
    void sendTurnSendsTimeContextAndCoachingModeToFastApiAndFreezesSnapshotAcrossMidnightRetry(int readMs) throws Exception {
        ObjectMapper objectMapper = new ObjectMapper();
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
                    "answerBasis", "DOMAIN_DATA_OBSERVED",
                    "answer", "Đã nhận.",
                    "citations", List.of(),
                    "evidenceChunkIds", List.of(),
                    "steps", List.of(Map.of(
                            "step", 1,
                            "action", "TOOL_CALL",
                            "toolName", "get_current_plan",
                            "status", "OK"
                    ))
            );
            byte[] bytes = objectMapper.writeValueAsBytes(resp);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();

        try {
            MutableClock clock = new MutableClock(Instant.parse("2026-12-07T16:55:00Z")); // 23:55 Asia/Ho_Chi_Minh (2026-12-07)
            UUID actorId = UUID.randomUUID();
            UUID convId = UUID.randomUUID();

            CurrentUserQuery userQuery = mock(CurrentUserQuery.class);
            when(userQuery.findCurrentUserById(actorId)).thenReturn(Optional.of(new CurrentUserView(
                    actorId, "s@example.com", "Student", AccountStatus.ACTIVE, "vi", "Asia/Ho_Chi_Minh",
                    Instant.parse("2026-01-01T00:00:00Z"), Instant.parse("2026-01-01T00:00:00Z"),
                    null, List.of("STUDENT"), List.of(),
                    new UserCapabilitiesView(true, false, false),
                    new UserSettingsView(1, "METRIC", Map.of(), Map.of())
            )));

            CurrentCoachingContextQuery coachingQuery = mock(CurrentCoachingContextQuery.class);
            when(coachingQuery.findEffectiveContext(actorId, false)).thenReturn(Optional.of(
                    new CurrentCoachingContext(UUID.randomUUID(), Mode.SELF_DIRECTED, null, null,
                            Instant.parse("2026-01-01T00:00:00Z"), null)
            ));

            JdbcTemplate jdbc = mock(JdbcTemplate.class);
            PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
            when(txManager.getTransaction(any())).thenReturn(new SimpleTransactionStatus());

            when(jdbc.query(anyString(), any(RowMapper.class), eq(convId))).thenAnswer(inv -> List.of(
                    new AiAgentConversationService.ConversationSummary(
                            convId, "STUDENT", actorId, "Test", "ACTIVE", clock.instant()
                    )
            ));
            when(jdbc.queryForObject(anyString(), eq(UUID.class), eq(convId))).thenReturn(convId);
            when(jdbc.queryForObject(anyString(), eq(Integer.class), eq(convId))).thenReturn(1);

            AtomicReference<String> storedTimeContextJson = new AtomicReference<>();
            AtomicReference<UUID> storedTurnId = new AtomicReference<>();
            AtomicReference<UUID> storedRunId = new AtomicReference<>();

            when(jdbc.update(anyString(), any(Object[].class))).thenAnswer(inv -> {
                String sql = inv.getArgument(0);
                if (sql.contains("INSERT INTO fitness.ai_conversation_turns")) {
                    storedTurnId.set(inv.getArgument(1));
                    storedRunId.set(inv.getArgument(5));
                    storedTimeContextJson.set(inv.getArgument(8));
                }
                return 1;
            });

            when(jdbc.query(anyString(), any(RowMapper.class), eq(convId), eq("op-1"))).thenAnswer(inv -> {
                if (storedTimeContextJson.get() == null) {
                    return List.of();
                }
                ResultSet rs = mock(ResultSet.class);
                when(rs.getObject("id")).thenReturn(storedTurnId.get());
                when(rs.getInt("turn_index")).thenReturn(1);
                when(rs.getObject("ai_run_id")).thenReturn(storedRunId.get());
                when(rs.getString("user_message")).thenReturn("Lịch ngày mai");
                when(rs.getString("assistant_message")).thenReturn("Đã nhận.");
                when(rs.getString("clarification_question")).thenReturn(null);
                when(rs.getString("result_type")).thenReturn("INFORMATION");
                when(rs.getString("reason_code")).thenReturn("NONE");
                when(rs.getString("citations_text")).thenReturn("[]");
                when(rs.getString("draft_text")).thenReturn(null);
                when(rs.getString("status")).thenReturn("SUCCEEDED");
                when(rs.getTimestamp("created_at")).thenReturn(Timestamp.from(Instant.parse("2026-12-07T16:55:00Z")));
                when(rs.getObject("attached_media_id")).thenReturn(null);
                when(rs.getString("time_context_text")).thenReturn(storedTimeContextJson.get());
                RowMapper<?> mapper = inv.getArgument(1);
                return List.of(mapper.mapRow(rs, 0));
            });

            when(jdbc.query(anyString(), any(RowMapper.class), eq(convId), eq("op-2"))).thenReturn(List.of());

            AiRunF01UseCase aiRunUseCase = mock(AiRunF01UseCase.class);
            when(aiRunUseCase.createF01Run(eq(actorId), any(CreateF01AiRunCommand.class))).thenAnswer(inv -> {
                CreateF01AiRunCommand cmd = inv.getArgument(1);
                AiRun run = mock(AiRun.class);
                when(run.id()).thenReturn(UUID.randomUUID());
                when(run.correlationId()).thenReturn(cmd.correlationId());
                when(run.requestedBy()).thenReturn(actorId);
                when(run.status()).thenReturn(AiRunStatus.QUEUED);
                return run;
            });
            when(aiRunUseCase.completeF01Run(any(CompleteF01AiRunCommand.class))).thenReturn(null);

            AiAgentConversationService service = new AiAgentConversationService(
                    jdbc,
                    aiRunUseCase,
                    mock(AiRunRepository.class),
                    providerOf(null),
                    mock(KnowledgeRetrievalUseCase.class),
                    new AiServiceProperties(true, "http", "http://127.0.0.1:" + server.getAddress().getPort(), "k", 2000, readMs),
                    objectMapper,
                    clock,
                    txManager,
                    new F01RunEvidenceTracker(),
                    new AgentCitationValidator(new F01RunEvidenceTracker(), mock(KnowledgeRetrievalUseCase.class)),
                    providerOf(null),
                    providerOf(userQuery),
                    providerOf(coachingQuery),
                    true,
                    false,
                    false
            );

            var turn1 = service.sendTurn(actorId, convId, "Lịch ngày mai", null, "op-1", null);
            assertNotNull(turn1.timeContext());
            var wire = capturedRequests.getFirst();
            long remainingMs = ((Number) wire.get("remainingDeadlineMs")).longValue();
            assertTrue(remainingMs > 0 && remainingMs <= Math.min(readMs, 90_000));
            if (readMs == 120_000) assertEquals(90_000, remainingMs);
            assertEquals(Math.max(1.0, remainingMs / 1000.0), ((Number) wire.get("deadlineSeconds")).doubleValue());
            assertEquals(LocalDate.of(2026, 12, 7), turn1.timeContext().localToday());

            @SuppressWarnings("unchecked")
            Map<String, Object> binding1 = (Map<String, Object>) capturedRequests.get(0).get("binding");
            assertEquals("SELF_DIRECTED", binding1.get("coachingMode"));
            @SuppressWarnings("unchecked")
            Map<String, Object> tc1 = (Map<String, Object>) binding1.get("timeContext");
            assertEquals("2026-12-07", tc1.get("localToday"));
            assertEquals("Asia/Ho_Chi_Minh", tc1.get("timezone"));
            @SuppressWarnings("unchecked")
            Map<String, Object> rp1 = (Map<String, Object>) binding1.get("resolvedPeriod");
            assertNotNull(rp1);
            assertEquals("RESOLVED", rp1.get("status"));
            assertEquals("2026-12-08", rp1.get("startDate"));
            assertEquals("2026-12-09", rp1.get("endExclusive"));

            clock.setInstant(Instant.parse("2026-12-07T17:05:00Z"));
            var retryTurn1 = service.sendTurn(actorId, convId, "Lịch ngày mai", null, "op-1", null);
            assertEquals(LocalDate.of(2026, 12, 7), retryTurn1.timeContext().localToday());
            assertEquals(1, capturedRequests.size());

            // Ambiguous scheduling expression "Lập giáo án 1 tháng" returns CLARIFICATION_REQUIRED with 0 LLM/FastAPI calls
            when(jdbc.query(anyString(), any(RowMapper.class), eq(convId), eq("op-ambig"))).thenReturn(List.of());
            var ambigTurn = service.sendTurn(actorId, convId, "Lập giáo án 1 tháng", null, "op-ambig", null);
            assertEquals("CLARIFICATION_REQUIRED", ambigTurn.resultType());
            assertEquals("WF_O01_OPEN", ambigTurn.reasonCode());
            assertEquals(1, capturedRequests.size());

            // Non-scheduling knowledge/image questions with descriptive durations/dates must NOT be blocked
            when(jdbc.query(anyString(), any(RowMapper.class), eq(convId), eq("op-know-1"))).thenReturn(List.of());
            var know1 = service.sendTurn(actorId, convId, "Nghỉ 3 ngày có mất cơ không?", null, "op-know-1", null);
            assertEquals("INFORMATION", know1.resultType());
            assertEquals(2, capturedRequests.size());

            when(jdbc.query(anyString(), any(RowMapper.class), eq(convId), eq("op-know-2"))).thenReturn(List.of());
            var know2 = service.sendTurn(actorId, convId, "Tôi đã tập được 10 ngày, vì sao chưa thấy tiến bộ?", null, "op-know-2", null);
            assertEquals("INFORMATION", know2.resultType());
            assertEquals(3, capturedRequests.size());

            when(jdbc.query(anyString(), any(RowMapper.class), eq(convId), eq("op-img-desc"))).thenReturn(List.of());
            var imgDesc = service.sendTurn(actorId, convId, "Đây là ảnh tôi chụp ngày 10/12, bài này tên gì?", null, "op-img-desc", null);
            assertEquals("BLOCKED", imgDesc.resultType());
            assertEquals("WF_FEATURE_DISABLED", imgDesc.reasonCode());
            assertEquals(3, capturedRequests.size());

            // Compound scheduling request after midnight ("10 ngày từ ngày mai" at 2026-12-08 -> WF-09 code-first NOT_IMPLEMENTED, 0 LLM calls)
            when(jdbc.query(anyString(), any(RowMapper.class), eq(convId), eq("op-compound"))).thenReturn(List.of());
            var compoundTurn = service.sendTurn(actorId, convId, "Lập giáo án 10 ngày từ ngày mai", null, "op-compound", null);
            assertEquals("INSUFFICIENT_DATA", compoundTurn.resultType());
            assertEquals("WF_GENERATOR_NOT_IMPLEMENTED", compoundTurn.reasonCode());
            assertEquals(3, capturedRequests.size());

            var turn2 = service.sendTurn(actorId, convId, "Lịch hôm nay", null, "op-2", null);
            assertEquals(LocalDate.of(2026, 12, 8), turn2.timeContext().localToday());
            assertEquals(4, capturedRequests.size());
            @SuppressWarnings("unchecked")
            Map<String, Object> binding2 = (Map<String, Object>) capturedRequests.get(3).get("binding");
            @SuppressWarnings("unchecked")
            Map<String, Object> rp2 = (Map<String, Object>) binding2.get("resolvedPeriod");
            assertNotNull(rp2);
            assertEquals("RESOLVED", rp2.get("status"));
            assertEquals("2026-12-08", rp2.get("startDate"));
            assertEquals("2026-12-09", rp2.get("endExclusive"));
            assertEquals(1, rp2.get("totalDays"));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void legacyNullTimeContextIsAllowedWhileCorruptNonNullTimeContextFailsClosed() {
        ObjectMapper objectMapper = new ObjectMapper();
        UUID actorId = UUID.randomUUID();
        UUID convId = UUID.randomUUID();
        UUID legacyTurnId = UUID.randomUUID();
        UUID corruptTurnId = UUID.randomUUID();

        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        PlatformTransactionManager txManager = mock(PlatformTransactionManager.class);
        when(jdbc.query(anyString(), any(RowMapper.class), eq(convId))).thenReturn(List.of(
                new AiAgentConversationService.ConversationSummary(
                        convId, "STUDENT", actorId, "Test", "ACTIVE", Instant.parse("2026-12-07T10:00:00Z")
                )
        ));

        when(jdbc.query(anyString(), any(RowMapper.class), eq(convId), eq(Integer.valueOf(31)))).thenAnswer(inv -> {
            ResultSet rs = mock(ResultSet.class);
            when(rs.getObject("id")).thenReturn(legacyTurnId);
            when(rs.getInt("turn_index")).thenReturn(1);
            when(rs.getObject("ai_run_id")).thenReturn(null);
            when(rs.getString("user_message")).thenReturn("Legacy question");
            when(rs.getString("assistant_message")).thenReturn("Legacy answer");
            when(rs.getString("clarification_question")).thenReturn(null);
            when(rs.getString("result_type")).thenReturn("INFORMATION");
            when(rs.getString("reason_code")).thenReturn("NONE");
            when(rs.getString("citations_text")).thenReturn("[]");
            when(rs.getString("draft_text")).thenReturn(null);
            when(rs.getString("status")).thenReturn("SUCCEEDED");
            when(rs.getTimestamp("created_at")).thenReturn(Timestamp.from(Instant.parse("2026-12-07T10:00:00Z")));
            when(rs.getObject("attached_media_id")).thenReturn(null);
            when(rs.getString("time_context_text")).thenReturn(null);
            RowMapper<?> mapper = inv.getArgument(1);
            return List.of(mapper.mapRow(rs, 0));
        });

        AiAgentConversationService service = new AiAgentConversationService(
                jdbc,
                mock(AiRunF01UseCase.class),
                mock(AiRunRepository.class),
                providerOf(null),
                mock(KnowledgeRetrievalUseCase.class),
                new AiServiceProperties(true, "simulated", "http://localhost:8000", "k", 2000, 5000),
                objectMapper,
                Clock.fixed(Instant.parse("2026-12-07T10:00:00Z"), ZoneOffset.UTC),
                txManager,
                new F01RunEvidenceTracker(),
                new AgentCitationValidator(new F01RunEvidenceTracker(), mock(KnowledgeRetrievalUseCase.class)),
                providerOf(null),
                providerOf(null),
                providerOf(null),
                true,
                false,
                false
        );

        var detail = service.getConversation(actorId, convId);
        assertEquals(1, detail.turns().size());
        assertNull(detail.turns().get(0).timeContext());

        // Now corrupt non-null JSON (missing localToday) must fail closed, never return null or fallback to today
        when(jdbc.query(anyString(), any(RowMapper.class), eq(convId), eq(Integer.valueOf(31)))).thenAnswer(inv -> {
            ResultSet rs = mock(ResultSet.class);
            when(rs.getObject("id")).thenReturn(corruptTurnId);
            when(rs.getInt("turn_index")).thenReturn(1);
            when(rs.getObject("ai_run_id")).thenReturn(null);
            when(rs.getString("user_message")).thenReturn("Corrupt question");
            when(rs.getString("assistant_message")).thenReturn("Answer");
            when(rs.getString("clarification_question")).thenReturn(null);
            when(rs.getString("result_type")).thenReturn("INFORMATION");
            when(rs.getString("reason_code")).thenReturn("NONE");
            when(rs.getString("citations_text")).thenReturn("[]");
            when(rs.getString("draft_text")).thenReturn(null);
            when(rs.getString("status")).thenReturn("SUCCEEDED");
            when(rs.getTimestamp("created_at")).thenReturn(Timestamp.from(Instant.parse("2026-12-07T10:00:00Z")));
            when(rs.getObject("attached_media_id")).thenReturn(null);
            when(rs.getString("time_context_text")).thenReturn("{\"timezone\":\"Asia/Ho_Chi_Minh\"}");
            RowMapper<?> mapper = inv.getArgument(1);
            return List.of(mapper.mapRow(rs, 0));
        });

        IllegalStateException ex = assertThrows(IllegalStateException.class,
                () -> service.getConversation(actorId, convId));
        assertTrue(ex.getMessage().contains("CORRUPT_TIME_CONTEXT"));
    }
}
