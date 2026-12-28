package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

class DialogueV6Test {
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 22);
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Map<String,Object> PREFERENCE = Map.of(
            "preferredDaysPerWeek", 4, "preferredSessionMinutes", 45);
    private HttpServer server;
    private DialogueV6 client;
    private WorkflowOperationBudget budget;
    private volatile int calls;
    private volatile boolean version7;
    private volatile String planMode;
    private volatile boolean version14;
    private volatile boolean metered = true;
    private volatile String response;
    private volatile JsonNode sent;

    @BeforeEach void setup() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/internal/v2/dialogue/", exchange -> {
            try (exchange) {
                if (!"POST".equals(exchange.getRequestMethod())
                        || !"key".equals(exchange.getRequestHeaders().getFirst("X-Internal-Service-Key"))) {
                    exchange.sendResponseHeaders(401, -1);
                    return;
                }
                sent = JSON.readTree(exchange.getRequestBody().readAllBytes());
                if (version14) exchange.getResponseHeaders().set("X-Plan-Version", "14");
                if (planMode != null) exchange.getResponseHeaders().set("X-Plan-Mode",planMode);
                if (version7) exchange.getResponseHeaders().set("X-Agent-Version","7");
                if (exchange.getRequestURI().getPath().endsWith("/turn")) {
                    exchange.getResponseHeaders().set("X-Edit-Model-Calls", String.valueOf(calls));
                    if (metered && calls > 0) {
                        exchange.getResponseHeaders().set("X-Edit-Input-Tokens", "300");
                        exchange.getResponseHeaders().set("X-Edit-Output-Tokens", "45");
                    }
                } else if (!exchange.getRequestURI().getPath().endsWith("/render")) {
                    exchange.sendResponseHeaders(404, -1);
                    return;
                }
                byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        server.start();
        client = new DialogueV6(new AiServiceProperties(true, "http", "http://127.0.0.1:" + server.getAddress().getPort(),
                "key", 500, 5000));
        budget = new WorkflowOperationBudget(1, 0, 6, 0, 30000L, System.nanoTime());
    }

    @AfterEach void stop() { server.stop(0); }

    private DialogueV6.Decision decide(String context, boolean collecting, String role, String media) {
        return client.decide(new DialogueV6.Request("Dữ liệu thử", TODAY, context, collecting,
                List.of("equipment", "not a field", "equipment"), null, true, true, role, media, null, null), budget);
    }

    private DialogueV6.Decision student(String context) {
        return decide(context, false, "STUDENT", "NONE");
    }

    private void answer(String action, String scope, Map<String,Object> slots) {
        response = JSON.writeValueAsString(new DialogueV6.Decision(action, scope, null, null, slots, null));
    }

    @Test void v8RequiresMatchingPlannerAndMetersSerialDispatch() {
        version7 = client.v7Enabled = client.v8Enabled = true;
        response = JSON.writeValueAsString(new DialogueV6.Decision("CREATE","BOTH",7,TODAY,Map.of(),null));
        assertNotEquals("CREATE",student("EMPTY").action());
        assertNull(budget.trace);
        calls = 1;
        planMode = "SERIAL";
        assertEquals("CREATE", student("EMPTY").action());
        assertFalse(budget.trace.allowsParallel());
        assertEquals(45,budget.trace.appendTo(List.of()).getFirst().get("outputTokens"));
        assertEquals(1,budget.usedModelCalls());
    }

    @Test void v14FailsClosedOnVersionMismatchAndAcceptsLocalPlan() {
        client.v7Enabled = client.v8Enabled = client.v14Enabled = version7 = true;
        planMode = "INDEPENDENT";
        response = JSON.writeValueAsString(new DialogueV6.Decision("CREATE","BOTH",7,TODAY,Map.of(),null));
        assertEquals("ASK", student("EMPTY").action());
        version14 = true;
        assertEquals("CREATE", student("EMPTY").action());
        assertEquals(14, budget.trace.appendTo(List.of()).getFirst().get("version"));
        assertTrue(budget.trace.allowsParallel());
    }

    @Test void sendsOnlyTheContractAndDebitsSharedBudget() {
        response = JSON.writeValueAsString(new DialogueV6.Decision("CREATE", "BOTH", 19, TODAY.plusDays(1),
                Map.of("preferredTime","16:00","equipment",List.of("DUMBBELL"),"weightPerDumbbellKg",4.5), null));
        calls = 1;
        var d = student("EMPTY");
        assertEquals("CREATE", d.action());
        assertEquals(19, d.durationDays());
        assertEquals(TODAY.plusDays(1), d.startDate());
        assertEquals(List.of("DUMBBELL"), d.slots().get("equipment"));
        assertEquals("4.5", d.slots().get("weightPerDumbbellKg").toString());
        assertEquals("2026-12-22", sent.path("today").asString());
        assertEquals(Set.of("message","today","context","collecting","missing","pendingScope","canRemember",
                "allowModel","role","media","durationDays","startDate","currentFrequency"), sent.propertyNames());
        assertTrue(sent.path("allowModel").asBoolean());
        assertEquals(1, sent.path("missing").size());
        assertEquals(45, budget.outputTokens());
        calls = 0;
        student("EMPTY");
        assertFalse(sent.path("allowModel").asBoolean());
        assertEquals(1, budget.usedModelCalls());
    }

    @Test void reservesTheFullBoundOnMissingUsage() {
        answer("KNOWLEDGE", null, Map.of());
        calls = 1;
        metered = false;
        assertEquals("KNOWLEDGE", student("EMPTY").action());
        assertEquals(744, budget.outputAllowance(1000));
        assertFalse(budget.tokensComplete());
        assertEquals(0, budget.remainingModelCalls());
    }

    @Test void noImplicitOrModelTriggeredPersistence() {
        answer("REMEMBER","WORKOUT",PREFERENCE);
        assertEquals(new PlanPreferenceMemory(4,45), student("EMPTY").preference());
        assertNull(decide("EMPTY", false, "TRAINER", "NONE").preference());
        assertFalse(sent.path("canRemember").asBoolean());
        assertFalse(sent.path("allowModel").asBoolean());
        assertNull(client.decide(new DialogueV6.Request("Mẫu", TODAY, "EMPTY", false, List.of(), null,
                false, true, "STUDENT","NONE", null,null),budget).preference());
        calls = 1;
        assertNull(student("EMPTY").preference());
        calls = 0;
        answer("FORGET","WORKOUT",Map.of());
        assertEquals(PlanPreferenceMemory.FORGET, client.decide(new DialogueV6.Request("Mẫu", TODAY,
                "EMPTY", false, List.of(), null, false, true, "STUDENT","NONE", null,null),budget).preference());
    }

    @Test void approvalsRequireASingleEligibleDraftAndNoProvider() {
        answer("ACCEPT","WORKOUT",Map.of());
        assertEquals("ACCEPT", student("WORKOUT").action());
        for (String context : List.of("MULTIPLE","PENDING","EMPTY","MEALS"))
            assertEquals("ASK", student(context).action());
        assertEquals("ASK", decide("WORKOUT", true, "STUDENT", "NONE").action());
        assertEquals("ASK", decide("WORKOUT", false, "TRAINER", "NONE").action());
        calls = 1;
        assertEquals("ASK", student("WORKOUT").action());
    }

    @Test void rejectsUnknownToolsDuplicateKeysAndArbitraryPayloads() {
        answer("APPLY","WORKOUT",Map.of());
        assertEquals("ASK", student("WORKOUT").action());
        answer("EDIT","WORKOUT",Map.of());
        response = response.replaceFirst("[{]", "{\"action\":\"EDIT\",");
        assertEquals("ASK", student("WORKOUT").action());
        answer("EDIT","WORKOUT",Map.of());
        response = response.replaceFirst("[{]", "{\"draftId\":\"untrusted\",");
        assertEquals("ASK", student("WORKOUT").action());
        for (var patch : List.<Map<String,Object>>of(
                Map.of("studentId", "untrusted"), Map.of("preferredSessionMinutes", 600),
                Map.of("preferredDaysPerWeek", "4"), Map.of("allergies", List.of("egg"), "noAllergiesReported", true),
                Map.of("preferredWeekdays",List.of("WEDNESDAY"),"unavailableWeekdays",List.of("WEDNESDAY")),
                Map.of("preferredTime","25:00"), Map.of("equipment",List.of("other")))) {
            answer("CONTINUE","WORKOUT",patch);
            assertEquals("ASK", decide("WORKOUT", true, "STUDENT", "NONE").action());
        }
    }

    @Test void draftUpdatesCannotSwitchTargets() {
        answer("ADD","MEALS",Map.of());
        assertEquals("ADD", decide("WORKOUT", true,"STUDENT","NONE").action());
        assertEquals("ASK", student("BOTH").action());
        answer("RESCHEDULE","BOTH",Map.of("unavailableWeekdays",List.of("MONDAY")));
        assertEquals("RESCHEDULE", student("BOTH").action());
        assertEquals("ASK", student("MEALS").action());
        answer("RESCHEDULE","BOTH",Map.of("noLimitations",true, "unavailableWeekdays",List.of("MONDAY")));
        assertEquals("ASK",student("BOTH").action());
    }

    @Test void onlyTheBoundStudentMediaCanReachTheTool() {
        answer("EXERCISE",null,Map.of());
        assertEquals("ASK", student("EMPTY").action());
        assertEquals("ASK", decide("EMPTY",false,"STUDENT","INBODY").action());
        assertEquals("ASK", decide("EMPTY",false,"TRAINER","EXERCISE").action());
        assertEquals("EXERCISE", decide("EMPTY",false,"STUDENT","EXERCISE").action());
        assertFalse(sent.path("allowModel").asBoolean());
    }

    @Test void rendererCannotRequestAnotherActionOrSeeTheMessage() {
        var body = new DialogueV6.Render("CREATE","BOTH","PROPOSAL_DRAFT","NONE",List.of(),19,true,true,true,null);
        response = "{\"reply\":\"Đã tạo đủ hai phần\"}";
        assertEquals("Đã tạo đủ hai phần",client.render(body,budget));
        assertFalse(sent.has("message"));
        response = "{\"reply\":\"Mẫu\",\"action\":\"ACCEPT\"}";
        assertNull(client.render(body,budget));
        assertEquals(0,budget.usedModelCalls());
    }

    @Test void v7RejectsUnversionedResponsesAndBoundsAttempts() {
        client.v7Enabled=true;
        answer("CREATE","BOTH",Map.of());
        assertEquals("ASK", student("EMPTY").action());
        version7=true;
        budget=new WorkflowOperationBudget(5,0,8,1,30000,System.nanoTime());
        calls=2;
        answer("CONTINUE","WORKOUT",PREFERENCE);
        assertEquals("CONTINUE",decide("WORKOUT",true,"STUDENT","NONE").action());
        assertEquals(2,sent.path("memory").path("maxCalls").asInt());
        assertEquals(2,budget.usedModelCalls());
        assertEquals(1,budget.retryCount());
        assertEquals(45,budget.outputTokens());
        assertEquals("ASK",decide("WORKOUT",true,"STUDENT","NONE").action());
        assertEquals(1,sent.path("memory").path("maxCalls").asInt());
    }

    @Test void v7TypedEditsCannotSmuggleTargetsOrMixSwap() {
        client.v7Enabled=version7=true;
        answer("EDIT","BOTH",Map.of());
        String edit=response;
        String op="{\"kind\":\"MOVE_WORKOUT\",\"date\":\"2026-12-23\",\"time\":\"16:00\"}";
        response=edit.substring(0,edit.length()-1)+",\"operations\":["+op+"]}";
        assertEquals("16:00",student("BOTH").patch().operations().getFirst().time());
        assertEquals("ASK",decide("BOTH",false,"TRAINER","NONE").action());
        String withOps=response;
        response=withOps.replace("MOVE_WORKOUT","MOVE_WORKOUT\",\"targetId\":\"foreign");
        assertEquals("ASK",student("BOTH").action());
        response=withOps.substring(0,withOps.length()-1)+",\"swap\":{\"kind\":\"REPLACE_FOOD\"}}";
        assertEquals("ASK",student("BOTH").action());
        response=withOps.replace("\"EDIT\"","\"SHOW\"");
        assertEquals("ASK",student("BOTH").action());
        client.v7Enabled=false;
        response=withOps;
        assertEquals("ASK",student("BOTH").action());
    }
}
