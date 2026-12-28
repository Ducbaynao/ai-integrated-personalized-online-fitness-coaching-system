package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.Map;

/** Failure metadata stays on the authorized revision. No model text or new permissions. */
final class AgentRecovery {
    private AgentRecovery() {}
    static boolean enabled() { return Boolean.parseBoolean(System.getenv("AI_AGENT_V25_ENABLED")); }
    static String category(String code) {
        return switch (String.valueOf(code)) {
            case "WF_PROVIDER_INVALID_OUTPUT","WF_GENERATOR_OUTPUT_INVALID","WF_PROVIDER_EMPTY_RESPONSE" -> "INVALID";
            case "WF_PROVIDER_TIMEOUT","WF_PROVIDER_ERROR","WF_PROVIDER_RATE_LIMITED",
                 "WF_PROVIDER_HTTP_ERROR","WF_BUDGET_EXCEEDED","WF_INSUFFICIENT_TOKEN_BUDGET" -> "TRANSIENT";
            default -> null;
        };
    }
    static Map<?,?> current(Map<String,Object> payload,int rev) {
        return payload.get("agentRecovery") instanceof Map<?,?> cp
                && "MEALS".equals(cp.get("task")) && cp.get("revision") instanceof Number r
                && r.intValue()==rev && "PASSED".equals(payload.get("validationStatus"))
                && payload.get("validatedRevision") instanceof Number v && v.intValue()==rev
                && !payload.containsKey("nutritionPlan") ? cp : Map.of();
    }
    static Map<String,Object> failure(Map<?,?> prior,int revision,String code,boolean newInput) {
        String kind = category(code);
        if (kind==null) return Map.of();
        int count = !newInput && prior.get("attempts") instanceof Number n ? n.intValue()+1 : 1;
        boolean repeated = count>=2 && "INVALID".equals(kind) && code.equals(prior.get("reason"));
        return Map.of("task","MEALS","revision",revision,"reason",code,"kind",kind,
                "attempts",count,"stopped", repeated || count>=3);
    }
    static String message(Map<?,?> cp) {
        String issue = "INVALID".equals(cp.get("kind")) ? "Thực đơn chưa đạt kiểm tra." : "Chưa thể tạo thực đơn lúc này.";
        return issue + " Lịch tập và thông tin ăn uống đã được giữ. "
                + (Boolean.TRUE.equals(cp.get("stopped"))
                ? "Đã dừng thử lại. Bạn có thể điều chỉnh yêu cầu ăn uống để tiếp tục."
                : "Bạn có thể nhắn “Thử lại” để tạo tiếp phần ăn.");
    }
}
