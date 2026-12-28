package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * V6 transport and domain boundary. No utterance matching. The graph cannot select an
 * identity, draft, revision, execution mode, approval bypass, or arbitrary payload path.
 */
@Component
@ConditionalOnProperty(name = "ai.agent.v6.enabled", havingValue = "true")
final class DialogueV6 {
    record Request(String message, LocalDate today, String context, boolean collecting, List<String> missing,
                   String pendingScope, boolean canRemember, boolean allowModel, String role, String media,
                   Integer durationDays, LocalDate startDate, Integer currentFrequency,
                   @JsonInclude(JsonInclude.Include.NON_NULL) Map<String,Object> memory) {
        Request(String message, LocalDate today, String context, boolean collecting, List<String> missing,
                String pendingScope, boolean canRemember, boolean allowModel, String role, String media,
                Integer durationDays, LocalDate startDate) {
            this(message,today,context,collecting,missing,pendingScope,canRemember,allowModel,role,media,durationDays,startDate,null,null);
        }
    }

    record Decision(String action, String scope, Integer durationDays, LocalDate startDate,
                    Map<String,Object> slots, String reply,
                    @JsonInclude(JsonInclude.Include.NON_NULL) List<PlanPatch.Op> operations,
                    @JsonInclude(JsonInclude.Include.NON_NULL) PlanPatch.Swap swap) {
        Decision(String action, String scope, Integer durationDays, LocalDate startDate,
                 Map<String,Object> slots, String reply) {
            this(action,scope,durationDays,startDate,slots,reply,null,null);
        }

        PlanPatch.Decision patch() {
            if (swap==null && (operations==null || operations.isEmpty())) return null;
            return new PlanPatch.Decision("PATCH",operations==null ? List.of() : operations,null,swap);
        }

        PlanPreferenceMemory preference() {
            return switch (action) {
                case "REMEMBER" -> new PlanPreferenceMemory((Integer) slots.get("preferredDaysPerWeek"),
                        (Integer) slots.get("preferredSessionMinutes"));
                case "FORGET" -> PlanPreferenceMemory.FORGET;
                default -> null;
            };
        }
    }

    record Render(String action, String scope, String result, String reason, List<String> missing,
                  Integer days, boolean workoutReady, boolean mealsReady, boolean combined, String detail,
                  @JsonInclude(JsonInclude.Include.NON_NULL) Map<String,Object> audit) {
        Render(String action, String scope, String result, String reason, List<String> missing,
               Integer days, boolean workoutReady, boolean mealsReady, boolean combined, String detail) {
            this(action,scope,result,reason,missing,days,workoutReady,mealsReady,combined,detail,null);
        }
    }

    private static final Decision UNAVAILABLE = new Decision("ASK", null, null, null, Map.of(),
            "Mình chưa kết nối được với trợ lý. Bạn thử lại sau nhé.");
    private static final Set<String> CONTEXTS = Set.of("EMPTY", "PENDING", "MULTIPLE", "WORKOUT", "MEALS", "BOTH");
    private static final Set<String> SCOPES = Set.of("WORKOUT", "MEALS", "BOTH");
    private static final Set<String> WEEKDAYS = Set.of("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY",
            "FRIDAY", "SATURDAY", "SUNDAY");
    private static final Set<String> EQUIPMENT = Set.of("DUMBBELL", "BARBELL", "BENCH", "RESISTANCE_BAND",
            "CABLE_MACHINE", "MACHINE", "BODYWEIGHT");
    private static final Set<String> MEMORY = Set.of("preferredDaysPerWeek", "preferredSessionMinutes");
    private static final Set<String> DECISION = Set.of("action", "scope", "durationDays", "startDate", "slots", "reply");
    private static final JsonMapper JSON = JsonMapper.builder()
            .enable(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY, DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .build();

    @org.springframework.beans.factory.annotation.Value("${ai.agent.v7.enabled:false}")
    boolean v7Enabled;

    @org.springframework.beans.factory.annotation.Value("${ai.agent.v8.enabled:false}")
    boolean v8Enabled;

    @org.springframework.beans.factory.annotation.Value("${ai.agent.v14.enabled:false}")
    boolean v14Enabled;

    private final AiServiceProperties config;
    private final HttpClient client;

    DialogueV6(AiServiceProperties config) {
        this.config = config;
        client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
                .proxy(HttpClient.Builder.NO_PROXY).followRedirects(HttpClient.Redirect.NEVER)
                .connectTimeout(Duration.ofMillis(Math.min(config.connectTimeoutMs(), 500))).build();
    }

    Decision decide(Request input, WorkflowOperationBudget budget) {
        long started = System.nanoTime();
        int outstanding = 0;
        try {
            check(input.today() != null && CONTEXTS.contains(input.context()) && validScope(input.pendingScope()));
            check(Set.of("STUDENT", "TRAINER").contains(input.role()));
            check(Set.of("NONE", "EXERCISE", "INBODY").contains(input.media()));
            check(input.message() != null && !input.message().isBlank()
                    && input.message().codePointCount(0, input.message().length()) <= 4000);
            check(validDays(input.durationDays()));
            long timeout = timeout(budget, v7Enabled ? 8500 : 4800);
            boolean owner = "STUDENT".equals(input.role());
            boolean allow = input.allowModel() && owner && "NONE".equals(input.media()) && timeout >= 4000
                    && budget.tokensComplete() && budget.hasBudgetForModelCall(false);
            int limit = allow ? 1 : 0;
            Map<String,Object> memory = null;
            if (v7Enabled) {
                if (allow && budget.remainingModelCalls()>=4 && budget.remainingRetries()>0) limit=2;
                memory = new LinkedHashMap<>();
                if (owner && "NONE".equals(input.media()) && input.memory()!=null) memory.putAll(input.memory());
                if (ExerciseTaskV33.v36() && limit==2 && memory.containsKey("waitingExercise")
                        && budget.remainingModelCalls()>=5 && budget.remainingRetries()>=2) limit=3;
                memory.put("maxCalls",limit);
                memory.put("timeoutMs",Math.max(0,timeout-500));
            }
            var request = new Request(input.message(), input.today(), input.context(), input.collecting(),
                    fields(input.missing()), input.pendingScope(), owner && input.canRemember(), allow,
                    input.role(), input.media(), input.durationDays(), input.startDate(), input.currentFrequency(), memory);
            var post = post("turn", request, timeout);
            outstanding = limit;
            var response = client.send(post, HttpResponse.BodyHandlers.ofByteArray());
            check(response.statusCode() == 200);
            if (v7Enabled) check("7".equals(response.headers().firstValue("X-Agent-Version").orElse("")));
            long count = response.headers().firstValueAsLong("X-Edit-Model-Calls").orElse(-1);
            check(count>=0 && count<=limit);
            int calls=(int)count;
            if (calls>0) {
                int in=tokens(response,"Input",8192*calls);
                int out=tokens(response,"Output",(v7Enabled ? 480 : 256)*calls);
                if (in>0 && out>0) budget.recordModelUsage(calls,0,0,0,calls,calls-1,in,out,in+out);
                else budget.recordUnmeteredTurn(calls,v7Enabled ? 480 : 256);
            }
            outstanding = 0;
            check(response.body().length <= 16384 && budget.remainingDeadlineMs() > 0);
            var d = decode(JSON.readTree(response.body()));
            check(permitted(d, request, calls));
            if (v8Enabled || v14Enabled) {
                check(v7Enabled);
                check(response.headers().firstValue("X-Plan-Version").orElse("8")
                        .equals(v14Enabled ? "14" : "8"));
                var mode = response.headers().firstValue("X-Plan-Mode").orElseThrow();
                check(!"REJECTED".equals(mode) || "ASK".equals(d.action()));
                if ("CREATE".equals(d.action()) && calls > 0) {
                    check("BOTH".equals(d.scope()) ? Set.of("SERIAL","INDEPENDENT").contains(mode)
                            : mode.equals(d.scope()));
                }
                var trace = new ExecutionTraceV8(mode,v14Enabled ? 14 : 8);
                trace.model("PLANNER", response.headers().firstValue("X-Plan-Model").orElse(null),
                        v14Enabled ? "v14" : "v8", calls, calls > 0 ? tokens(response,"Input",8192*calls) : null,
                        calls > 0 ? tokens(response,"Output",480*calls) : null,
                        (System.nanoTime()-started)/1_000_000, mode);
                response.headers().firstValue("X-Plan-Rejection")
                        .ifPresent(code -> trace.check("PLAN_ATTEMPT", "FAIL", code));
                trace.check("PLAN_CHECK", "REJECTED".equals(mode) ? "FAIL" :
                        Set.of("LOCAL","ROUTE").contains(mode) ? "SKIP" : "PASS", d.action());
                budget.trace = trace;
            }
            LoggerFactory.getLogger(DialogueV6.class).info(
                    "stage={} context={} action={} scope={} calls={}", v14Enabled ? "V14_TURN" : v7Enabled ? "V7_TURN" : "V6_TURN", request.context(), d.action(), d.scope(), calls);
            return d;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (IOException | RuntimeException error) {
            LoggerFactory.getLogger(DialogueV6.class).warn("stage={} status=UNAVAILABLE type={}", v7Enabled ? "V7_TURN" : "V6_TURN",
                    error.getClass().getSimpleName());
        } finally {
            // Bound unknown usage conservatively without counting a second provider attempt.
            if (outstanding>0) budget.recordUnmeteredTurn(outstanding,v7Enabled ? 480 : 256);
        }
        return UNAVAILABLE;
    }

    String render(Render input, WorkflowOperationBudget budget) {
        try {
            check(validScope(input.scope()) && validDays(input.days()));
            check(code(input.action()) && code(input.result()) && code(input.reason()));
            check(input.detail() == null || input.detail().length() <= 2000);
            var body = new Render(input.action(), input.scope(), input.result(), input.reason(), fields(input.missing()),
                    input.days(), input.workoutReady(), input.mealsReady(), input.combined(), input.detail(), v7Enabled ? input.audit() : null);
            var response = client.send(post("render", body, timeout(budget, 1500)), HttpResponse.BodyHandlers.ofByteArray());
            check(response.statusCode() == 200 && response.body().length <= 12288 && budget.remainingDeadlineMs() > 0);
            var json = JSON.readTree(response.body());
            check(json.isObject() && json.propertyNames().equals(Set.of("reply")));
            return text(json.path("reply"), 3000);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (IOException | RuntimeException error) {
            LoggerFactory.getLogger(DialogueV6.class).warn("stage=V6_RENDER status=UNAVAILABLE type={}",
                    error.getClass().getSimpleName());
        }
        return null;
    }

    private static boolean code(String value) {
        return value != null && value.matches("[A-Z][A-Z0-9_]{0,95}");
    }

    private static List<String> fields(List<String> names) {
        return names == null ? List.of() : names.stream().filter(
                s -> s != null && s.matches("[a-zA-Z][a-zA-Z0-9_.-]{0,63}")).distinct().limit(32).toList();
    }

    private long timeout(WorkflowOperationBudget budget, long cap) {
        long timeout = Math.min(Math.min(config.readTimeoutMs(), budget.remainingDeadlineMs()), cap);
        check(config.enabled() && "http".equalsIgnoreCase(config.mode()) && !config.internalServiceKey().isBlank()
                && timeout >= 100);
        return timeout;
    }

    private HttpRequest post(String path, Object payload, long timeout) {
        return HttpRequest.newBuilder(URI.create(config.baseUrl() + "/internal/v2/dialogue/" + path))
                .timeout(Duration.ofMillis(timeout))
                .header("Content-Type", "application/json")
                .header("X-Internal-Service-Key", config.internalServiceKey())
                .POST(HttpRequest.BodyPublishers.ofByteArray(JSON.writeValueAsBytes(payload))).build();
    }

    private static int tokens(HttpResponse<?> response, String side, int max) {
        long count = response.headers().firstValueAsLong("X-Edit-" + side + "-Tokens").orElse(0);
        check(count >= 0 && count <= max);
        return (int) count;
    }

    private Decision decode(JsonNode json) {
        check(json.isObject() && json.propertyNames().containsAll(DECISION));
        var extra = new HashSet<>(json.propertyNames());
        extra.removeAll(DECISION);
        check(extra.isEmpty() || v7Enabled && Set.of("operations","swap").containsAll(extra));
        var action = text(json.path("action"), 32);
        var scope = json.path("scope").isNull() ? null : text(json.path("scope"), 16);
        check(validScope(scope));
        Integer days = json.path("durationDays").isNull() ? null : integer(json.path("durationDays"), 1, 90);
        LocalDate date = json.path("startDate").isNull() ? null : LocalDate.parse(text(json.path("startDate"), 10));
        var reply = json.path("reply").isNull() ? null : text(json.path("reply"), 3000);
        var raw = json.path("slots");
        check(raw.isObject());
        var slots = new LinkedHashMap<String,Object>();
        if (raw.has("exerciseTask")) {
            check(ExerciseTaskV33.v34() && "ASK".equals(action) && raw.size()==1);
            var waiting=JSON.treeToValue(raw.path("exerciseTask"),ExerciseTaskV33.Pending.class);
            check(waiting.valid());
            slots.put("exerciseTask",waiting);
        } else for (String name : raw.propertyNames()) slots.put(name, slot(name, raw.path(name)));
        check(!conflict(slots, "noAllergiesReported", "allergies") && !conflict(slots, "noLimitations", "limitations"));
        check(!conflict(slots, "bodyweightOnly", "equipment"));
        check(separate(slots, "preferredWeekdays", "unavailableWeekdays"));
        check(separate(slots, "equipment", "excludedEquipment"));
        var ops=new ArrayList<PlanPatch.Op>();
        PlanPatch.Swap swap=null;
        if (json.has("operations") && !json.path("operations").isNull()) {
            var rows=json.path("operations");
            check(rows.isArray() && rows.size()<=8);
            for (var row:rows) {
                check(row.isObject() && Set.of("kind","date","time","slot","ingredient","percent","exercise","sets","destination","amount","unit").containsAll(row.propertyNames()));
                if (row.has("percent") && !row.path("percent").isNull()) integer(row.path("percent"),-99,99);
                for (String name : List.of("kind","date","time","slot","ingredient"))
                    if (row.has(name) && !row.path(name).isNull()) text(row.path(name),60);
                var op=JSON.treeToValue(row,PlanPatch.Op.class);
                check(op.kind()!=null && op.date()!=null);
                check(op.dayEdit()==(op.destination()!=null));
                if (op.dayEdit()) check(Boolean.parseBoolean(System.getenv("AI_AGENT_V27_ENABLED")) && rows.size()==1
                        && op.slot()==null && op.time()==null && op.percent()==null && op.ingredient()==null);
                if (op.amount()!=null || op.unit()!=null) {
                    check(Boolean.parseBoolean(System.getenv("AI_AGENT_V28_ENABLED")) && op.exerciseEdit()
                            && !"REMOVE_EXERCISE".equals(op.kind()) && op.amount()!=null && op.unit()!=null);
                    check(Set.of("REPS","DURATION").contains(op.unit()));
                    integer(row.path("amount"),1,"REPS".equals(op.unit())?20:60);
                }
                if (op.exerciseEdit()) {
                    check((rows.size()==1 || ExerciseTaskV33.enabled()) && op.slot()==null && op.ingredient()==null && op.percent()==null);
                    text(row.path("exercise"),60);
                    if (op.sets()!=null) integer(row.path("sets"),1,5);
                } else check(op.exercise()==null && op.sets()==null);
                ops.add(op);
            }
        }
        if (ops.size()>1 && ops.stream().anyMatch(PlanPatch.Op::exerciseEdit)) check(ExerciseTaskV33.batch(ops));
        if (json.has("swap") && !json.path("swap").isNull()) {
            var item=json.path("swap");
            check(item.isObject() && ops.isEmpty() && Set.of("kind","date","source","replacement","slot","quantity","basis")
                    .containsAll(item.propertyNames()));
            for (String name : List.of("kind","date","source","replacement")) text(item.path(name),80);
            if (item.has("quantity") && !item.path("quantity").isNull()) integer(item.path("quantity"),1,9999);
            swap=JSON.treeToValue(item,PlanPatch.Swap.class);
        }
        check((ops.isEmpty() && swap==null) || "EDIT".equals(action) && reply==null);
        return new Decision(action,scope,days,date,Map.copyOf(slots),reply,List.copyOf(ops),swap);
    }

    private static boolean conflict(Map<String,Object> slots, String flag, String key) {
        return Boolean.TRUE.equals(slots.get(flag)) && slots.get(key) instanceof List<?> values && !values.isEmpty();
    }

    private static boolean separate(Map<String,Object> slots, String left, String right) {
        return !(slots.get(left) instanceof List<?> a && slots.get(right) instanceof List<?> b)
                || Collections.disjoint(a, b);
    }

    private static Object slot(String key, JsonNode value) {
        return switch (key) {
            case "preferredDaysPerWeek" -> integer(value, 1, 7);
            case "preferredSessionMinutes" -> integer(value, 15, 180);
            case "dumbbellQuantity" -> integer(value, 1, 100);
            case "weightPerDumbbellKg" -> {
                check(value.isNumber());
                BigDecimal kg = value.decimalValue();
                check(kg.signum() > 0 && kg.compareTo(BigDecimal.valueOf(1000)) < 0);
                yield kg;
            }
            case "preferredTime" -> {
                var time = text(value, 5);
                check(time.length() == 5);
                LocalTime.parse(time);
                yield time;
            }
            case "temporaryGoal" -> member(value, Set.of("MUSCLE_GAIN", "WEIGHT_LOSS"));
            case "trainingLocation" -> member(value, Set.of("HOME", "GYM"));
            case "equipment", "excludedEquipment" -> list(value, EQUIPMENT);
            case "preferredWeekdays", "unavailableWeekdays" -> list(value, WEEKDAYS);
            case "limitations", "allergies", "foodRestrictions", "dietaryPreferences" -> list(value, null);
            case "noAllergiesReported", "noLimitations", "availableAllWeek", "bodyweightOnly", "allowBodyweight" -> {
                check(value.isBoolean());
                yield value.asBoolean();
            }
            default -> throw new IllegalArgumentException();
        };
    }

    private static String member(JsonNode node, Set<String> allowed) {
        var value = text(node, 64);
        check(allowed.contains(value));
        return value;
    }

    private static List<String> list(JsonNode node, Set<String> allowed) {
        check(node.isArray() && node.size() <= 32);
        var values = new LinkedHashSet<String>();
        for (var child : node) values.add(allowed == null ? text(child, 256) : member(child, allowed));
        return List.copyOf(values);
    }

    private static String text(JsonNode node, int max) {
        check(node.isString());
        String value = node.asString();
        check(!value.isBlank() && value.length() <= max && value.indexOf('\0') < 0);
        return value;
    }

    private static int integer(JsonNode node, int min, int max) {
        check(node.isIntegralNumber() && node.canConvertToInt());
        int value = node.asInt();
        check(value >= min && value <= max);
        return value;
    }

    private static boolean validScope(String scope) {
        return scope == null || SCOPES.contains(scope);
    }

    private static boolean validDays(Integer days) {
        return days == null || days >= 1 && days <= 90;
    }

    private static boolean permitted(Decision d, Request r, long calls) {
        boolean single = SCOPES.contains(r.context());
        boolean active = single && (d.scope() == null || d.scope().equals(r.context())
                || d.scope().equals(r.pendingScope()) || "BOTH".equals(r.context()));
        boolean calendar = d.durationDays() != null || d.startDate() != null;
        if (calendar && !Set.of("CREATE", "CONTINUE").contains(d.action())) return false;
        if(d.slots().containsKey("exerciseTask")) return active && "STUDENT".equals(r.role())
                && "ASK".equals(d.action()) && d.reply()!=null && !r.collecting();
        if (!d.slots().isEmpty() && !Set.of("CREATE", "CONTINUE", "ADD", "RESCHEDULE", "REMEMBER").contains(d.action()))
            return false;
        if (Set.of("BLOCK", "INFO", "ASK").contains(d.action())) return d.reply() != null;
        if (!"NONE".equals(r.media())) return r.media().equals(d.action()) && "STUDENT".equals(r.role());
        if ("KNOWLEDGE".equals(d.action())) return true;
        if (!"STUDENT".equals(r.role())) return false;
        return switch (d.action()) {
            case "CREATE" -> Set.of("EMPTY", "PENDING").contains(r.context()) && d.scope() != null
                    && (d.durationDays() != null || d.reply() != null);
            case "CONTINUE" -> "PENDING".equals(r.context())
                    ? d.scope() != null && (d.durationDays() != null || d.reply() != null)
                    : active && r.collecting() && !calendar;
            case "ADD" -> "WORKOUT".equals(r.context()) && "MEALS".equals(d.scope())
                    || "MEALS".equals(r.context()) && "WORKOUT".equals(d.scope());
            case "EDIT", "UNDO" -> active && !r.collecting();
            case "RETRY", "SHOW" -> active;
            case "ACCEPT", "REJECT", "CANCEL" -> active && calls == 0
                    && (!"ACCEPT".equals(d.action()) || !r.collecting());
            case "CANCEL_PENDING" -> "PENDING".equals(r.context()) && calls == 0;
            case "RESCHEDULE" -> active && !r.collecting() && !"MEALS".equals(r.context())
                    && Set.of("unavailableWeekdays", "preferredDaysPerWeek").containsAll(d.slots().keySet())
                    && d.slots().get("unavailableWeekdays") instanceof List<?> days && !days.isEmpty();
            case "REMEMBER" -> calls == 0 && r.canRemember() && "WORKOUT".equals(d.scope())
                    && d.slots().keySet().equals(MEMORY);
            case "FORGET" -> calls == 0 && "WORKOUT".equals(d.scope());
            default -> false;
        };
    }

    private static void check(boolean valid) {
        if (!valid) throw new IllegalArgumentException();
    }
}
