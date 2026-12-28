package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.List;
import java.util.Map;
import java.util.Set;

/** Bind a graph decision to Spring-owned calendar and draft data. No model-provided ids or commands. */
final class PlanTurnBinding {
    private PlanTurnBinding() {}

    record State(String context, boolean collecting, List<String> missing, String pendingScope) {
        static State from(int count, AiWorkflowDraftModels.WorkflowDraftView draft, PendingPlan pending) {
            if (count == 0 && pending != null) {
                return new State("PENDING", true, List.of(pending.field().name()), scope(pending.content()));
            }
            if (draft == null) return new State(count == 0 ? "EMPTY" : "MULTIPLE", false, List.of(), null);
            String active = switch (draft.workflowType()) {
                case PLAN_RANGE_CREATE -> draft.payload().get("nutritionPlan") instanceof Map<?,?> ? "BOTH" : "WORKOUT";
                case NUTRITION_MEAL_PLAN -> "MEALS";
                default -> "MULTIPLE";
            };
            boolean needsInput = draft.status() == AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT;
            boolean both = Boolean.TRUE.equals(draft.payload().get("combinedRequested"));
            var missing = draft.missingData() == null ? List.<String>of() : draft.missingData().stream()
                    .filter(v -> v != null && v.matches("[a-zA-Z_]{1,48}")).distinct().limit(8).toList();
            return new State(active, needsInput, missing, needsInput ? both ? "BOTH" : scope(active) : null);
        }
        private static String scope(String value) {
            return value != null && Set.of("WORKOUT", "MEALS", "BOTH").contains(value) ? value : null;
        }
    }

    static PlanIntent intent(String raw, AgentTimeContext time, AgentDateResolver resolver, PlanTurn.Decision d) {
        if (d == null || !Set.of("CREATE", "CONTINUE", "ADD").contains(d.action()))
            return PlanIntent.parse(raw, time, resolver);
        // Preserve the user's evidence. Never rewrite "lên thêm" to "lên khác" for a graph decision.
        var words = PlanIntent.lexical(raw);
        var reply = PlanReply.parse(words, time, resolver);
        var domain = d.scope() == null ? AgentWorkflowRouter.PlanContent.WORKOUT
                : AgentWorkflowRouter.PlanContent.valueOf(d.scope());
        var action = "CREATE".equals(d.action()) ? PlanIntent.Action.CREATE : PlanIntent.Action.UPDATE;
        var intent = new PlanIntent(action, domain, PlanIntent.Scope.PLAN, words, raw, reply,
                false, false, null);
        return PlanFacts.enrich(intent, d.facts());
    }

    static PendingPlan bind(PlanTurn.Decision d, PlanIntent intent, PendingPlan pending) {
        if (d == null) return null;
        if ("CONTINUE".equals(d.action()) && pending != null) {
            // Bare numbers belong to the outstanding calendar question.
            if (intent.text().matches("[0-9]{1,4}[.!]?")) return pending.transition(intent, true);
            return pending.continueWith(intent.text(), intent.reply(), d.scope());
        }
        if (!"CREATE".equals(d.action())) return null;
        var input = intent.reply();
        var period = input.time();
        var duration = period.days();
        String question = input.question();
        if (duration == null && question == null) {
            if (period.start() != null) duration = 1;
            else if ("MEALS".equals(d.scope())) duration = 3;
            else question = "Bạn muốn giáo án kéo dài bao nhiêu ngày?";
        }
        return new PendingPlan(d.scope(), duration, period.start(), input.values(), question, false);
    }
}
