package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.*;
import tools.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;

class PlanGraphTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final AtomicReference<String> response = new AtomicReference<>();
    private final AtomicReference<String> request = new AtomicReference<>();
    private final UUID actor = UUID.randomUUID(), conversation = UUID.randomUUID(), period = UUID.randomUUID();
    private HttpServer server;
    private PlanGraph graph;

    @BeforeEach void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/internal/v2/plans/next", exchange -> {
            try (exchange) {
                // Uvicorn does not accept an HTTP/2 upgrade with a request body.
                if (exchange.getRequestHeaders().containsKey("Upgrade")) {
                    exchange.sendResponseHeaders(422, -1);
                    return;
                }
                if (!"private-key".equals(exchange.getRequestHeaders().getFirst("X-Internal-Service-Key"))) {
                    exchange.sendResponseHeaders(401, -1);
                    return;
                }
                request.set(new String(exchange.getRequestBody().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
                var input = mapper.readTree(request.get());
                var reply = (tools.jackson.databind.node.ObjectNode) mapper.readTree(response.get());
                reply.put("eventId",input.path("eventId").asString());
                reply.put("revision",input.path("revision").asInt());
                var dispatch = reply.putArray("dispatch");
                if ("GENERATE_WORKOUT".equals(reply.path("action").asString())) dispatch.add("WORKOUT");
                if ("GENERATE_BOTH".equals(reply.path("action").asString())) dispatch.add("WORKOUT").add("MEALS");
                byte[] body = mapper.writeValueAsBytes(reply);
                exchange.sendResponseHeaders(200, body.length);
                exchange.getResponseBody().write(body);
            }
        });
        server.start();
        graph = new PlanGraph(new AiServiceProperties(true, "http", "http://127.0.0.1:" + server.getAddress().getPort(),
                "private-key", 500, 2000), mapper);
    }

    @AfterEach void stop() { server.stop(0); }

    private PlanGraph.Step decide(boolean chat, UUID coachingPeriod, Map<String,Object> prefs) {
        return graph.workout(actor, actor, coachingPeriod, conversation, "private-command", chat, 2,
                true, 7, List.of(), prefs);
    }

    @Test void uiDoesNotGenerateWithoutSharedGoalAndChatResumesSameThread() {
        response.set(mapper.writeValueAsString(Map.of("action","ASK_GOAL","question","Mục tiêu của bạn là gì?","tasks", Map.of())));
        var goal = decide(false, period, Map.of("limitations", List.of("private-note")));
        var missing = new ArrayList<>(List.of("equipment"));
        var clarification = new LinkedHashMap<String,Object>();
        goal.apply(missing, clarification);
        assertEquals(List.of("temporaryGoal","equipment"), missing);
        assertEquals("WF_MISSING_NUTRITION_TARGET", clarification.get("reasonCode"));
        assertEquals(goal.question(), PlanQuestions.next(Map.of(), missing, clarification, "fallback"));
        var ui = mapper.readTree(request.get());
        assertEquals("UI", ui.get("source").asString());
        assertFalse(request.get().contains(actor.toString()));
        assertFalse(request.get().contains("private-"));
        assertFalse(ui.get("goalKnown").asBoolean());
        decide(false, period, Map.of());
        assertEquals(ui, mapper.readTree(request.get()));
        response.set(mapper.writeValueAsString(Map.of("action","GENERATE_WORKOUT")));
        var chat = decide(true, period, Map.of("dietaryPreferences", List.of("Giảm mỡ")));
        assertFalse(chat.ask());
        var next = mapper.readTree(request.get());
        assertTrue(next.get("goalKnown").asBoolean());
        assertEquals("CHAT", next.get("source").asString());
        assertEquals(ui.get("threadId"),next.get("threadId"));
        assertNotEquals(ui.get("eventId"),next.get("eventId"));
        decide(true, UUID.randomUUID(), Map.of("temporaryGoal","MUSCLE_GAIN"));
        assertNotEquals(next.get("threadId"),mapper.readTree(request.get()).get("threadId"));
    }

    @Test void chatAnswerPreservesGoalForWorkoutAndUiCanRequestOnlyRemainingDetails() {
        for (String label : List.of("Tăng cơ","Giảm mỡ","Giữ cân","Ăn cân bằng")) {
            var prefs = new LinkedHashMap<String,Object>();
            MealPlanChatPreferences.capture(prefs, label.toLowerCase(Locale.ROOT));
            assertEquals(label, PlanGraph.workoutInput(prefs).get("temporaryGoal"));
            assertFalse(prefs.containsKey("temporaryGoal"));
            response.set(mapper.writeValueAsString(Map.of("action","ASK_WORKOUT","question","Bạn có dụng cụ gì?")));
            var step = graph.workout(actor, actor, period, conversation, "ui-clarify", false, 3, true, 7,
                    List.of("equipment"), prefs);
            assertTrue(step.state().goalKnown());
            assertFalse(step.state().allergyKnown());
            var clarification = new LinkedHashMap<String,Object>();
            clarification.put("reasonCode", "WF_MISSING_NUTRITION_TARGET");
            step.apply(new ArrayList<>(List.of("equipment")), clarification);
            assertFalse(clarification.containsKey("reasonCode"));
            assertEquals("ASK_WORKOUT", clarification.get("graphAction"));
        }
    }

    @Test void noMealGenerationBeforeAllergyAnswerOrWorkoutValidation() {
        var state = new PlanGraph.State("thread","event","CHAT","BOTH",7,List.of(),true,false,true,false,3,null);
        assertTrue(state.permits("ASK_ALLERGY"));
        assertFalse(state.permits("GENERATE_MEALS"));
        assertFalse(state.permits("GENERATE_WORKOUT"));
        assertFalse(state.permits("COMPLETE"));
        var notReady = new PlanGraph.State("thread","event","UI","BOTH",7,List.of(),true,true,false,false,2,null);
        assertFalse(notReady.permits("GENERATE_MEALS"));
        assertTrue(notReady.permits("GENERATE_WORKOUT"));
    }

    @Test void failedToolReportsRetryWithoutSendingProviderMessage() {
        response.set(mapper.writeValueAsString(Map.of("action","GENERATE_WORKOUT")));
        var step = decide(false, period, Map.of("temporaryGoal","MUSCLE_GAIN"));
        response.set(mapper.writeValueAsString(Map.of("action","RETRY")));
        graph.workoutFinished(step, PlanRangeGenerationService.GenerationOutcome.nonGenerated(
                "PROVIDER_ERROR", "WF_PROVIDER_TIMEOUT", "private-note"));
        var report = mapper.readTree(request.get());
        assertEquals("WORKOUT", report.get("failedTask").asString());
        assertFalse(request.get().contains("private-note"));
        assertEquals(step.state().threadId(), report.get("threadId").asString());
        assertNotEquals(step.state().eventId(), report.get("eventId").asString());
    }

    @Test void invalidOutputKeepsPreferencesAndAsksForRetryInsteadOfEquipment() {
        response.set(mapper.writeValueAsString(Map.of("action","GENERATE_WORKOUT")));
        var step = decide(true, period, Map.of("temporaryGoal","MUSCLE_GAIN"));
        var retry = step.retryWorkout("WF_PROVIDER_INVALID_OUTPUT");
        var clarification = new LinkedHashMap<String,Object>();
        var missing = new ArrayList<String>();
        retry.apply(missing, clarification);
        assertTrue(retry.ask());
        assertTrue(missing.isEmpty());
        assertEquals("RETRY", clarification.get("graphAction"));
        assertTrue(PlanQuestions.next(Map.of(),missing,clarification,"equipment").contains("thử lại"));
        assertNull(step.retryWorkout("WF_SCOPE_FORBIDDEN"));
        assertNull(step.retryWorkout("NO_SUITABLE_EXERCISE_CANDIDATES"));
    }

    @Test void shortDenialIsBoundOnlyToLatestChatOrUiPrompt() {
        String prompt = "Bạn có dị ứng thực phẩm nào không?";
        var revision = java.time.Instant.parse("2026-12-20T12:00:00Z");
        assertTrue(MealPlanChatPreferences.denial("ko"));
        assertEquals(prompt.toLowerCase(Locale.ROOT), PlanQuestions.latest(
                "bạn có dụng cụ nào?", revision.minusSeconds(1), prompt, revision));
        assertEquals("", PlanQuestions.latest("", revision.plusSeconds(1), prompt, revision));
        assertEquals("", PlanQuestions.latest("", revision, prompt, revision));
        assertEquals(prompt, PlanQuestions.latest(prompt, revision.plusSeconds(1), prompt, revision));
    }

    @Test void rejectsPrematureGenerationOrUnknownActions() {
        for (String action : List.of("GENERATE_WORKOUT","GENERATE_MEALS","SAVE","ASK_GOAL")) {
            response.set(mapper.writeValueAsString(Map.of("action", action)));
            assertThrows(AiWorkflowException.class, () -> decide(false, period, Map.of()));
        }
    }
}
