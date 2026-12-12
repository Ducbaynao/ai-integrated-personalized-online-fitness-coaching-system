package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.List;
import java.util.Set;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.DeserializationFeature;

/** Optional implementation of the existing classifier port. No tools or draft references. */
public interface StructuredIntentClassifier extends WorkflowIntentFallbackClassifier {
    String classifyText(String message, long remainingMs);

    @Override
    default FallbackClassification classify(String message, boolean media, long remainingMs) {
        if (media || remainingMs<=0 || message.length()>1200) throw new IllegalArgumentException();
        String json=classifyText(message,remainingMs);
        String route=validate(json,message);
        return new FallbackClassification(route,List.of(),null,null,null,1,0,
                route==null?"INVALID_OUTPUT":null);
    }

    private static String validate(String json,String message) {
        if (json==null || json.length()>2048) return null;
        try {
            var node=JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS,
                    DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY).build().readTree(json);
            if (!node.isObject() || !node.propertyNames().equals(Set.of("intent","domain","scope","confidence",
                    "evidence","slots","negated","correction","requiresClarification"))) return null;
            var action=PlanIntent.Action.valueOf(node.path("intent").asString(""));
            PlanIntent.Scope.valueOf(node.path("scope").asString(""));
            AgentWorkflowRouter.PlanContent.valueOf(node.path("domain").asString(""));
            double score=node.path("confidence").asDouble(-1);
            String quote=node.path("evidence").asString("");
            if (!node.path("confidence").isNumber() || !(score>=0.85 && score<=1)
                    || !node.path("evidence").isString() || quote.isBlank() || !message.contains(quote)
                    || !node.path("slots").isArray() || !node.path("slots").isEmpty()) return null;
            for (String flag:List.of("negated","correction","requiresClarification"))
                if (!node.path(flag).isBoolean() || node.path(flag).asBoolean()) return null;
            // Only a read may proceed without independent evidence from the deterministic parser.
            return action==PlanIntent.Action.READ ? "KNOWLEDGE_QUERY" : "NEEDS_CLARIFICATION";
        } catch (IllegalArgumentException | tools.jackson.core.JacksonException invalid) {
            return null;
        }
    }
}
