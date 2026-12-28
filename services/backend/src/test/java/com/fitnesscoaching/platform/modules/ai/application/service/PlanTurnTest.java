package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.util.*;
import org.junit.jupiter.api.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;

class PlanTurnTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private HttpServer server;
    private PlanTurn client;
    private volatile JsonNode request;
    private volatile int calls;
    private volatile String response;
    private WorkflowOperationBudget budget;

    @BeforeEach void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/internal/v2/plans/turn", exchange -> {
            try (exchange) {
                if (!"POST".equals(exchange.getRequestMethod()) || exchange.getRequestHeaders().containsKey("Upgrade")
                        || !"test-key".equals(exchange.getRequestHeaders().getFirst("X-Internal-Service-Key"))) {
                    exchange.sendResponseHeaders(401, -1);
                    return;
                }
                request = mapper.readTree(exchange.getRequestBody().readAllBytes());
                exchange.getResponseHeaders().set("X-Edit-Model-Calls", String.valueOf(calls));
                if (calls > 0) {
                    exchange.getResponseHeaders().set("X-Edit-Input-Tokens", "120");
                    exchange.getResponseHeaders().set("X-Edit-Output-Tokens", "55");
                }
                byte[] bytes = response.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        server.start();
        client = new PlanTurn(new AiServiceProperties(true, "http",
                "http://127.0.0.1:" + server.getAddress().getPort(), "test-key", 500, 5000), mapper);
        budget = new WorkflowOperationBudget(1, 0, 4, 0, 30000, System.nanoTime());
    }

    @AfterEach void stop() { server.stop(0); }

    private PlanTurn.Decision decide(String message, String context, boolean memory) {
        return client.decide(message, context, false, List.of(), null, memory, budget);
    }

    private void answer(String action, String scope, List<PlanFacts.Fact> facts) {
        List<String> tasks = scope == null ? List.of() : "BOTH".equals(scope) ? List.of("WORKOUT", "MEALS") : List.of(scope);
        response = mapper.writeValueAsString(new PlanTurn.Decision(action, scope, tasks, facts, "OK"));
    }

    @Test void authenticatesAndConsumesOneSharedModelAttempt() {
        answer("CREATE", "BOTH", List.of(new PlanFacts.Fact("duration", "7", "7 ngày")));
        calls = 1;
        var d = decide("Lên lịch tập và thực đơn 7 ngày", "EMPTY", false);
        assertEquals("CREATE", d.action());
        assertEquals(List.of("WORKOUT", "MEALS"), d.tasks());
        assertEquals("7", d.facts().getFirst().value());
        assertNull(d.question());
        assertEquals(Set.of("message", "context", "collecting", "missing", "pendingScope", "canRemember", "allowModel"),
                request.propertyNames());
        assertTrue(request.path("pendingScope").isNull());
        assertTrue(request.path("allowModel").asBoolean());
        assertEquals(1, budget.usedModelCalls());
        assertEquals(55, budget.outputTokens());
        calls = 0;
        answer("CONTINUE", "BOTH", List.of());
        assertEquals("CONTINUE", client.decide("45 phút", "WORKOUT", true,
                List.of("preferredSessionMinutes"), "BOTH", false, budget).action());
        assertFalse(request.path("allowModel").asBoolean());
        assertEquals(1, budget.usedModelCalls());
    }

    @Test void onlyMissingLaneCanBeAddedAndOnlyAnActivePlanEdited() {
        answer("ADD", "MEALS", List.of());
        assertEquals("ADD", decide("Thêm thực đơn", "WORKOUT", false).action());
        for (String context : List.of("EMPTY", "MULTIPLE", "MEALS", "BOTH"))
            assertEquals("TARGET", decide("Thêm thực đơn", context, false).reason());
        answer("EDIT", "WORKOUT", List.of());
        assertEquals("EDIT", decide("Nghỉ tập ngày mai", "BOTH", false).action());
        assertEquals("ASK", decide("Nghỉ tập ngày mai", "EMPTY", false).action());
        response = mapper.writeValueAsString(PlanTurn.ask("TARGET"));
        assertNotNull(decide("Sửa lịch", "MULTIPLE", false).question());
    }

    @Test void changesScopeOnlyForAnExplicitPendingChoiceBeforeDraftCreation() {
        answer("CONTINUE", "BOTH", List.of());
        assertEquals("BOTH", client.decide("Cả ăn lẫn tập nhé", "PENDING", true,
                List.of("SCOPE"), null, false, budget).scope());
        assertEquals("CONTINUE", client.decide("Cả hai", "PENDING", true,
                List.of("START"), "WORKOUT", false, budget).action());
        assertEquals("ASK", client.decide("Cả hai", "WORKOUT", true,
                List.of("equipment"), "WORKOUT", false, budget).action());
        answer("CONTINUE", "MEALS", List.of());
        assertEquals("CONTINUE", client.decide("Chỉ cần thực đơn thôi", "PENDING", true,
                List.of("DURATION"), "BOTH", false, budget).action());
        assertEquals("ASK", client.decide("7 ngày", "PENDING", true,
                List.of("DURATION"), "BOTH", false, budget).action());
        assertEquals("ASK", client.decide("Chỉ cần thực đơn thôi", "BOTH", true,
                List.of("equipment"), "BOTH", false, budget).action());
        answer("ADD", "BOTH", List.of());
        assertEquals("ASK", decide("Thêm cả hai", "MEALS", false).action());
    }

    @Test void rejectsForeignQuotesInvalidLedgerUntrustedCommandsAndLateRequests() {
        answer("CREATE", "WORKOUT", List.of(new PlanFacts.Fact("sessions", "3", "3 buổi")));
        assertEquals("PASS", decide("Lịch tập 5 buổi", "EMPTY", false).action());
        answer("CREATE", "WORKOUT", List.of());
        response = response.replace("\"tasks\":[\"WORKOUT\"]", "\"tasks\":[\"MEALS\"]");
        assertEquals("PASS", decide("Lịch tập", "EMPTY", false).action());
        answer("APPLY", "BOTH", List.of());
        assertEquals("UNAVAILABLE", decide("Lịch tập", "EMPTY", false).reason());
        answer("CREATE", "BOTH", List.of());
        response = "{\"actorId\":\"unknown\"," + response.substring(1);
        assertEquals("UNAVAILABLE", decide("Lịch tập", "EMPTY", false).reason());
        request = null;
        budget = new WorkflowOperationBudget(1, 0, 1, 0, 1, System.nanoTime());
        assertEquals("UNAVAILABLE", decide("Lịch tập", "EMPTY", false).reason());
        assertNull(request);
    }

    @Test void recognizesExplicitWeeklyPreferenceInEitherOrderWithWordsOrDigits() {
        for (String message : List.of(
                "Nhớ giúp mình tập 4 buổi mỗi tuần, mỗi buổi 45 phút.",
                "Nhớ giùm mình nhé, mỗi tuần 4 buổi, 45 phút một buổi.",
                "Nhớ giùm mình nhé, mỗi tuần 4 buổi, 45 phút một buổi",
                "Ghi nhớ 4 buổi/tuần, 45 phút/buổi.",
                "Từ giờ cứ xếp cho mình 4 buổi một tuần, mỗi buổi 45 phút, nhớ nhé.",
                "Nhớ giúp mình tập bốn buổi mỗi tuần, mỗi buổi 45 phút.",
                "Nhớ giúp mình 45 phút mỗi buổi, 4 buổi mỗi tuần.")) {
            String quote = message.contains("bốn") ? "bốn buổi" : "4 buổi";
            answer("REMEMBER", "WORKOUT", List.of(new PlanFacts.Fact("sessions", "4", quote),
                    new PlanFacts.Fact("minutes", "45", "45 phút")));
            assertEquals(new PlanPreferenceMemory(4, 45), decide(message, "EMPTY", true).preference(), message);
        }
        answer("REMEMBER", "WORKOUT", List.of(new PlanFacts.Fact("minutes", "60", "một tiếng"),
                new PlanFacts.Fact("sessions", "3", "ba buổi")));
        assertEquals(new PlanPreferenceMemory(3, 60),
                decide("Nhớ giúp mình một tiếng mỗi buổi, ba buổi mỗi tuần", "EMPTY", true).preference());
    }

    @Test void memoryRequiresConsentPermissionAndMatchingNumbersWhileErasureRemainsAvailable() {
        String details = "4 buổi/tuần, 45 phút/buổi";
        var facts = List.of(new PlanFacts.Fact("sessions", "4", "4 buổi"), new PlanFacts.Fact("minutes", "45", "45 phút"));
        answer("REMEMBER", "WORKOUT", facts);
        assertNull(decide(details, "EMPTY", true).preference());
        assertNull(decide("Đừng ghi nhớ " + details, "EMPTY", true).preference());
        assertNull(decide("Ghi nhớ " + details, "EMPTY", false).preference());
        assertNull(decide("Ghi nhớ " + details + " hoặc 5 buổi/tuần", "EMPTY", true).preference());
        answer("REMEMBER", "WORKOUT", List.of(new PlanFacts.Fact("sessions", "3", "4 buổi"), facts.getLast()));
        assertNull(decide("Ghi nhớ " + details, "EMPTY", true).preference());
        answer("FORGET", "WORKOUT", List.of());
        assertNull(decide("Đừng quên sở thích tập", "EMPTY", false).preference());
        assertEquals(PlanPreferenceMemory.FORGET, decide("Quên sở thích tập", "EMPTY", false).preference());
    }
}
