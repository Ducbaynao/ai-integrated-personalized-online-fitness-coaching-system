package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.AllergyStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.WorkflowNutritionContextEnvelope;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.WorkflowRangeContextEnvelope;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/** Advisory plan sequencing. Only bounded facts leave Spring. The draft and its revision remain authoritative. */
@Component
@ConditionalOnProperty(name = "ai.agent.v2.enabled", havingValue = "true")
final class PlanGraph {
    private static final Set<String> WORKOUT_FIELDS = Set.of("preferredDaysPerWeek", "preferredSessionMinutes", "equipment", "limitations");
    private final AiServiceProperties config;
    private final ObjectMapper mapper;
    private final HttpClient client = HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
            .version(HttpClient.Version.HTTP_1_1)
            .followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofMillis(500)).build();

    PlanGraph(AiServiceProperties config, ObjectMapper mapper) {
        this.config = config;
        this.mapper = mapper;
    }

    // The originating turn is unique to one conversation and survives UI and chat revisions.
    static UUID cycle(AiWorkflowDraftModels.WorkflowDraftView view) {
        return view.sourceTurnId() != null ? view.sourceTurnId() : view.draftId();
    }

    record State(String threadId, String eventId, String source, String scope, Integer durationDays,
                 List<String> missing, boolean goalKnown, boolean allergyKnown, boolean workoutReady,
                 boolean mealsReady, int revision, String failedTask, String reason,
                 Integer availableDays, boolean parallelReady) {
        State(String threadId, String eventId, String source, String scope, Integer durationDays,
              List<String> missing, boolean goalKnown, boolean allergyKnown, boolean workoutReady,
              boolean mealsReady, int revision, String failedTask) {
            this(threadId, eventId, source, scope, durationDays, missing, goalKnown, allergyKnown,
                    workoutReady, mealsReady, revision, failedTask, null, null, false);
        }

        boolean permits(String action) {
            boolean meals = !"WORKOUT".equals(scope);
            boolean workout = !"MEALS".equals(scope);
            if (failedTask != null) return "RETRY".equals(action);
            if (durationDays == null) return "ASK_DURATION".equals(action);
            if ("INFEASIBLE_SCHEDULE".equals(reason)) return "ASK_SCHEDULE".equals(action);
            return switch (action) {
                case "ASK_DURATION" -> durationDays == null;
                case "ASK_GOAL" -> meals && !mealsReady && !goalKnown;
                case "ASK_WORKOUT" -> workout && !workoutReady && !missing.isEmpty();
                case "ASK_ALLERGY" -> meals && !mealsReady && goalKnown && !allergyKnown && (!workout || workoutReady);
                case "GENERATE_BOTH" -> parallelReady && meals && workout && !workoutReady && !mealsReady
                        && missing.isEmpty() && goalKnown && allergyKnown;
                case "GENERATE_WORKOUT" -> workout && !workoutReady && durationDays != null
                        && missing.isEmpty() && (!meals || mealsReady || goalKnown);
                case "GENERATE_MEALS" -> meals && !mealsReady && durationDays != null
                        && (!workout || workoutReady) && goalKnown && allergyKnown;
                case "COMPLETE" -> (!workout || workoutReady) && (!meals || mealsReady);
                case "RETRY" -> failedTask != null;
                default -> false;
            };
        }
    }

    record Step(State state, String action, String question) {
        boolean ask() { return action.startsWith("ASK_") || "RETRY".equals(action); }

        Step retryWorkout(String reason) {
            if (!Set.of("GENERATE_WORKOUT","GENERATE_BOTH").contains(action) || !Set.of("WF_PROVIDER_INVALID_OUTPUT",
                    "WF_GENERATOR_OUTPUT_INVALID", "WF_PROVIDER_TIMEOUT", "WF_PROVIDER_ERROR",
                    "WF_PROVIDER_HTTP_ERROR", "WF_PROVIDER_RATE_LIMITED").contains(String.valueOf(reason))) {
                return null;
            }
            return new Step(state, "RETRY",
                    "Mình chưa tạo được lịch tập hợp lệ. Mình đã giữ yêu cầu của bạn. Bạn có thể nhắn “thử lại”.");
        }

        void apply(List<String> missing, Map<String,Object> clarification) {
            clarification.remove("nextStep");
            clarification.put("graphAction", action);
            if ("ASK_SCHEDULE".equals(action)) clarification.put("availableDays", state.availableDays());
            clarification.put("message", question);
            if ("ASK_GOAL".equals(action)) {
                missing.addFirst("temporaryGoal");
                clarification.put("reasonCode", "WF_MISSING_NUTRITION_TARGET");
                clarification.put("prompts", List.of(Map.of("field","temporaryGoal","question",question)));
            } else {
                clarification.remove("reasonCode");
            }
        }
    }

    String duration(UUID actor, UUID subject, UUID period, UUID conversation, String key, String scope) {
        return next(actor, subject, period, conversation, key, true, 0, scope,
                null, List.of(), false, false, false).question();
    }

    Step workout(WorkflowRangeContextEnvelope context, UUID conversation, String key, boolean chat,
                 int revision, boolean both, Map<String,Object> prefs) {
        return workout(context, conversation, key, chat, revision, both, prefs, false, false);
    }

    Step workout(WorkflowRangeContextEnvelope context, UUID conversation, String key, boolean chat,
                 int revision, boolean both, Map<String,Object> prefs, boolean mealsReady) {
        return workout(context, conversation, key, chat, revision, both, prefs, mealsReady, false);
    }

    Step workout(WorkflowRangeContextEnvelope context, UUID conversation, String key, boolean chat,
                 int revision, boolean both, Map<String,Object> prefs, boolean mealsReady, boolean parallelReady) {
        if (context.readiness() != ReadinessStatus.READY && context.readiness() != ReadinessStatus.NEEDS_INPUT)
            return null;
        var missing = context.missingData().stream().filter(m -> "REQUIRED".equals(m.severity()))
                .map(m -> m.field()).distinct().toList();
        // Calendar conflicts and domain review prompts use the dedicated Spring resolver.
        if (!WORKOUT_FIELDS.containsAll(missing) || missing.isEmpty() && context.readiness() != ReadinessStatus.READY)
            return null;
        boolean conflict = context.clarifications().stream().anyMatch(item ->
                "INFEASIBLE_SCHEDULE".equals(item.reasonCode()));
        Integer available = conflict && prefs.get("unavailableWeekdays") instanceof List<?> days
                ? Math.max(0, 7 - new HashSet<>(days).size()) : null;
        return workout(context.actorId(), context.studentId(), context.coachingPeriodId(), conversation,
                key, chat, revision, both, context.requestedPeriod().totalDays(), missing, prefs,
                both && mealsReady, available, parallelReady);
    }

    Step workout(UUID actor, UUID subject, UUID period, UUID conversation, String key, boolean chat,
                 int revision, boolean both, int days, List<String> missing, Map<String,Object> prefs) {
        return workout(actor, subject, period, conversation, key, chat, revision, both, days, missing,
                prefs, false, null, false);
    }

    private Step workout(UUID actor, UUID subject, UUID period, UUID conversation, String key, boolean chat,
                 int revision, boolean both, int days, List<String> missing, Map<String,Object> prefs,
                 boolean mealsReady, Integer available, boolean parallelReady) {
        boolean goal = prefs.get("temporaryGoal") instanceof String s && !s.isBlank() || goalLabel(prefs) != null;
        boolean allergy = Boolean.TRUE.equals(prefs.get("noAllergiesReported"))
                || prefs.get("allergies") instanceof List<?> list && !list.isEmpty();
        return next(actor, subject, period, conversation, key, chat, revision, both ? "BOTH" : "WORKOUT",
                days, missing, goal, allergy, false, mealsReady, available, parallelReady);
    }

    private static String goalLabel(Map<String,Object> prefs) {
        return prefs.get("dietaryPreferences") instanceof List<?> notes
                ? MealPlanChatPreferences.goalFrom(notes.stream().map(String::valueOf).toList()) : null;
    }

    // Keep the user's canonical label when the workout generator has no legacy goal code.
    static Map<String,Object> workoutInput(Map<String,Object> prefs) {
        String goal = goalLabel(prefs);
        if (goal == null || prefs.containsKey("temporaryGoal")) return prefs;
        var input = new LinkedHashMap<>(prefs);
        input.put("temporaryGoal", goal);
        return input;
    }

    Step meals(WorkflowNutritionContextEnvelope context, UUID conversation,
            String key, boolean chat, int revision, boolean combined) {
        if (context.readiness() == ReadinessStatus.RESTRICTED || context.readiness() == ReadinessStatus.ERROR
                || context.nutritionTarget() == null || !"CHAT_ONLY".equals(context.nutritionTarget().availabilityReason()))
            return null;
        boolean goal = context.nutritionTarget().goalTypeName() != null;
        boolean allergy = context.dietaryProfile() != null && context.dietaryProfile().allergyStatus() != AllergyStatus.UNKNOWN;
        return next(context.actorId(), context.studentId(), context.coachingPeriodId(), conversation, key, chat,
                revision, combined ? "BOTH" : "MEALS", context.resolvedPeriod().totalDays(), List.of(), goal,
                allergy, combined);
    }

    static NutritionMealPlanService.MealPlanOutcome mealQuestion(Step step) {
        return step != null && step.ask() ? NutritionMealPlanService.MealPlanOutcome.nonProposed("NEEDS_INPUT",
                "ASK_ALLERGY".equals(step.action()) ? "WF_UNKNOWN_ALLERGIES" : "WF_MISSING_NUTRITION_TARGET", step.question()) : null;
    }

    static Map<String,Object> mealPrompt(Map<String,Object> original, NutritionMealPlanService.MealPlanOutcome outcome) {
        var prompt = new LinkedHashMap<>(original);
        prompt.put("graphAction", "WF_UNKNOWN_ALLERGIES".equals(outcome.reasonCode()) ? "ASK_ALLERGY" : "ASK_GOAL");
        prompt.put("message", outcome.message());
        return prompt;
    }

    // A terminal notification only describes tool output, never a save. A lost acknowledgement
    // must neither discard the validated output nor trigger another provider attempt.
    void localComplete(Step step) {
        if (step != null && !step.ask()) finish(step, true, step.state().mealsReady(), null);
    }

    void parallelFinished(Step step, boolean workout, boolean food) {
        String failed = workout ? food ? null : "MEALS" : food ? "WORKOUT" : "BOTH";
        finish(step, workout, food, failed);
    }

    void workoutFinished(Step step, PlanRangeGenerationService.GenerationOutcome outcome) {
        if (step == null || step.ask()) return;
        boolean generated = "GENERATED".equals(outcome.status());
        if (generated && ("BOTH".equals(step.state().scope()) && !step.state().mealsReady() || outcome.validationReport() == null
                || !outcome.validationReport().passed())) return;
        finish(step, generated, step.state().mealsReady(), generated ? null : "WORKOUT");
    }

    void mealsFinished(Step step, NutritionMealPlanService.MealPlanOutcome outcome, AgentResolvedPeriod period) {
        if (step == null || step.ask() || "BLOCKED".equals(outcome.status())) return;
        boolean complete = Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(outcome.validationStatus()))
                && PlanGenerationGuard.completeMeals(outcome.daysByIsoDate(), period);
        finish(step, step.state().workoutReady(), complete, complete ? null : "MEALS");
    }

    private void finish(Step step, boolean workout, boolean meals, String failure) {
        State input = step.state();
        try {
            send(new State(input.threadId(), digest(input.eventId() + "|result"), input.source(), input.scope(),
                    input.durationDays(), List.of(), input.goalKnown(), input.allergyKnown(), workout, meals,
                    input.revision(), failure));
        } catch (AiWorkflowException unavailable) {
            // The next event will refresh the graph from the authorized Spring revision.
        }
    }

    private Step next(UUID actor, UUID subject, UUID period, UUID conversation, String key, boolean chat,
                      int revision, String scope, Integer days, List<String> missing, boolean goal,
                      boolean allergy, boolean workoutReady) {
        return next(actor, subject, period, conversation, key, chat, revision, scope, days, missing,
                goal, allergy, workoutReady, false, null, false);
    }

    private Step next(UUID actor, UUID subject, UUID period, UUID conversation, String key, boolean chat,
                      int revision, String scope, Integer days, List<String> missing, boolean goal,
                      boolean allergy, boolean workoutReady, boolean mealsReady, Integer available,
                      boolean parallelReady) {
        String thread = digest(actor + "|" + subject + "|" + period + "|" + conversation);
        String source = chat ? "CHAT" : "UI";
        String phase = days == null ? "duration" : workoutReady || "MEALS".equals(scope) ? "meals" : "workout";
        String event = digest(thread + "|" + source + "|" + key + "|" + phase + "|" + revision);
        return send(new State(thread, event, source, scope, days, missing, goal, allergy,
                workoutReady, mealsReady, revision, null, available == null ? null : "INFEASIBLE_SCHEDULE",
                available, parallelReady));
    }

    PlanPatch.Decision edit(String message, AgentTimeContext time, AgentResolvedPeriod period, String reference,
                            WorkflowRouterModels.WorkflowOperationBudget budget) {
        return edit(message,time,period,reference,budget,null);
    }

    PlanPatch.Decision edit(String message, AgentTimeContext time, AgentResolvedPeriod period, String reference,
                            WorkflowRouterModels.WorkflowOperationBudget budget, List<String> workoutDates) {
        try {
            if (!Boolean.TRUE.equals(config.enabled()) || !"http".equalsIgnoreCase(config.mode())
                    || config.internalServiceKey().isBlank() || budget.remainingDeadlineMs()<100) throw new IOException();
            var body = new LinkedHashMap<String,Object>();
            body.put("message",message);
            body.put("today",time.localToday().toString());
            body.put("startDate",period.startDate().toString());
            body.put("endExclusive",period.endExclusive().toString());
            body.put("referenceDate",reference);
            if (workoutDates!=null) body.put("workoutDates",workoutDates);
            boolean allow = budget.hasBudgetForModelCall(false) && budget.remainingDeadlineMs()>3500;
            var request = HttpRequest.newBuilder(URI.create(config.baseUrl()+"/internal/v2/plans/edit"))
                    .header("Content-Type","application/json").header("X-Internal-Service-Key",config.internalServiceKey())
                    .header("X-Edit-Allow-Model",String.valueOf(allow))
                    .timeout(Duration.ofMillis(Math.min(4500,budget.remainingDeadlineMs())))
                    .POST(HttpRequest.BodyPublishers.ofByteArray(mapper.writeValueAsBytes(body))).build();
            var response=client.send(request,HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode()!=200 || response.body().length>16000) throw new IOException();
            int calls=header(response,"X-Edit-Model-Calls");
            if (calls>0) {
                int in=header(response,"X-Edit-Input-Tokens"),out=header(response,"X-Edit-Output-Tokens");
                boolean known=in>0 && out>0;
                budget.recordModelUsage(calls,0,0,0,calls,0,known ? in : null,known ? out : null,
                        known ? Math.addExact(in,out) : null);
            }
            var decision=mapper.readValue(response.body(),PlanPatch.Decision.class);
            if (decision==null || !Set.of("PATCH","ASK","PASS").contains(decision.action())) throw new IOException();
            org.slf4j.LoggerFactory.getLogger(PlanGraph.class).info("stage=V4_EDIT action={} calls={} operations={}",
                    decision.action(),calls,decision.operations()==null ? 0 : decision.operations().size());
            return decision;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (RuntimeException | IOException e) {
            org.slf4j.LoggerFactory.getLogger(PlanGraph.class).warn("stage=V4_EDIT status=UNAVAILABLE");
        }
        return new PlanPatch.Decision("ASK",List.of(),workoutDates!=null ? "PATCH_ERR:UNAVAILABLE" : "Mình chưa kiểm tra được yêu cầu. Bản nháp vẫn giữ nguyên, bạn thử lại nhé.");
    }

    private static int header(HttpResponse<?> response,String key) {
        return Math.toIntExact(response.headers().firstValueAsLong(key).orElse(0));
    }

    private Step send(State state) {
        try {
            if (!Boolean.TRUE.equals(config.enabled()) || !"http".equalsIgnoreCase(config.mode())
                    || config.internalServiceKey().isBlank()) throw new IOException();
            var request = HttpRequest.newBuilder(URI.create(config.baseUrl() + "/internal/v2/plans/next"))
                    .header("Content-Type","application/json").header("X-Internal-Service-Key",config.internalServiceKey())
                    .timeout(Duration.ofMillis(Math.min(3000, config.readTimeoutMs())))
                    .POST(HttpRequest.BodyPublishers.ofByteArray(mapper.writeValueAsBytes(state))).build();
            HttpResponse<byte[]> result;
            try {
                result=client.send(request,HttpResponse.BodyHandlers.ofByteArray());
            } catch (IOException transport) {
                // Same event and revision: graph returns its committed decision for an identical replay.
                if (!Boolean.parseBoolean(System.getenv("AI_AGENT_V29_ENABLED"))
                        || transport instanceof java.net.http.HttpTimeoutException
                        || !(transport instanceof java.net.ConnectException || transport instanceof java.net.SocketException
                            || transport.getCause() instanceof java.io.EOFException)) throw transport;
                org.slf4j.LoggerFactory.getLogger(PlanGraph.class).warn(
                        "stage=PLAN_GRAPH source={} status=REPLAY cause={}",state.source(),transport.getClass().getSimpleName());
                result=client.send(request,HttpResponse.BodyHandlers.ofByteArray());
            }
            if (result.statusCode() != 200 || result.body().length > 16384) {
                org.slf4j.LoggerFactory.getLogger(PlanGraph.class).warn(
                        "stage=PLAN_GRAPH source={} status=REJECTED http={}", state.source(), result.statusCode());
                throw new IOException();
            }
            var body = mapper.readTree(result.body());
            String action = body.path("action").asString("");
            List<String> dispatch = switch (action) {
                case "GENERATE_BOTH" -> List.of("WORKOUT", "MEALS");
                case "GENERATE_WORKOUT" -> List.of("WORKOUT");
                case "GENERATE_MEALS" -> List.of("MEALS");
                default -> List.of();
            };
            if (!state.permits(action) || !state.eventId().equals(body.path("eventId").asString(""))
                    || state.revision() != body.path("revision").asInt(-1)
                    || !mapper.valueToTree(dispatch).equals(body.path("dispatch"))) throw new IOException();
            String question = body.path("question").asString("");
            if (action.startsWith("ASK_") && (question.isBlank() || question.length() > 1000)) throw new IOException();
            org.slf4j.LoggerFactory.getLogger(PlanGraph.class).info(
                    "stage=PLAN_GRAPH source={} scope={} revision={} action={}", state.source(), state.scope(), state.revision(), action);
            return new Step(state, action, question);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (IOException | RuntimeException failure) {
            org.slf4j.LoggerFactory.getLogger(PlanGraph.class).warn("stage=PLAN_GRAPH source={} status=UNAVAILABLE cause={} nested={}", state.source(),
                    failure.getClass().getSimpleName(),failure.getCause()==null?"none":failure.getCause().getClass().getSimpleName());
        }
        throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_CONTEXT_QUERY_FAILED",
                "Chưa thể tiếp tục lập kế hoạch. Bạn vui lòng thử lại.");
    }

    private static String digest(String text) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
