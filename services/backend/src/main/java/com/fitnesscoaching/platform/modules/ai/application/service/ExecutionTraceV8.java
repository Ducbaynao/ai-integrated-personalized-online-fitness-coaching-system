package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Per-turn metadata for steps_json. Never retain prompts, drafts, quotes or identifiers. */
final class ExecutionTraceV8 {
    private final List<Map<String,Object>> events = new ArrayList<>();
    private final String mode;
    private final int version;
    private String reviewStatus;

    boolean needsReview() {
        return "FAIL".equals(reviewStatus) || "UNKNOWN".equals(reviewStatus);
    }

    String annotate(String reply) {
        if (!needsReview()) return reply;
        String notice = "FAIL".equals(reviewStatus)
                ? "Bản nháp còn điểm chưa khớp với yêu cầu. "
                : "Một số thông tin trong bản nháp chưa được xác minh. ";
        return notice + reply;
    }

    ExecutionTraceV8(String mode) {
        this(mode, 8);
    }

    ExecutionTraceV8(String mode, int version) {
        if (version != 8 && version != 14) throw new IllegalArgumentException("Invalid trace version");
        this.version = version;
        if (!Set.of("LOCAL","ROUTE","INHERIT","WORKOUT","MEALS","SERIAL","INDEPENDENT","REJECTED").contains(mode))
            throw new IllegalArgumentException("Invalid plan mode");
        this.mode = mode;
    }

    boolean allowsParallel() {
        return "INDEPENDENT".equals(mode);
    }

    ExecutionTraceV8 branch() {
        return new ExecutionTraceV8(mode,version);
    }

    void join(ExecutionTraceV8 child) {
        events.addAll(child.events);
    }

    private static String tag(String value) {
        return value != null && value.matches("[A-Za-z0-9_.:-]{1,96}") ? value : "UNKNOWN";
    }

    void model(String worker, String model, String version, int calls, Integer input,
               Integer output, long latency, String status) {
        var row = new LinkedHashMap<String,Object>();
        row.put("action", worker);
        row.put("status", tag(status));
        row.put("model", tag(model));
        row.put("promptVersion", tag(version));
        row.put("modelCalls", calls);
        if (input != null && input > 0) row.put("inputTokens", input);
        if (output != null && output > 0) row.put("outputTokens", output);
        row.put("latencyMs", Math.max(0, latency));
        row.put("planMode", mode);
        events.add(row);
    }

    void recovery(String worker, int retries, String reason, boolean success) {
        if (version != 14 || (retries == 0 && reason == null)) return;
        var row = new LinkedHashMap<String,Object>();
        row.put("action",worker+"_RECOVERY");
        row.put("status",success ? "PASS" : "FAIL");
        row.put("retryCount",retries);
        row.put("stopReason",tag(reason == null ? "PROVIDER_RETRY" : reason));
        events.add(row);
    }

    void check(String checker, String status, String reason) {
        events.add(Map.of("action", checker, "status", status, "stopReason", tag(reason)));
    }

    void review(Map<String,Object> audit, String scope, int days, boolean workout, boolean meals) {
        boolean failed = false;
        boolean unknown = false;
        if ("BOTH".equals(scope) || "WORKOUT".equals(scope)) {
            String reason = "NONE";
            if (!workout) reason = "MISSING_WORKOUT";
            else if (audit.get("expectedWorkouts") instanceof Number expected
                    && !expected.equals(audit.get("actualWorkouts"))) reason = "SESSION_COUNT";
            else if (audit.get("requestedMinutes") instanceof Number target) {
                if (!(audit.get("minMinutes") instanceof Number low)
                        || !(audit.get("maxMinutes") instanceof Number high)
                        || !java.util.Objects.equals(audit.get("timedWorkouts"),audit.get("actualWorkouts")))
                    unknown = true;
                else if (low.doubleValue() < 0.8 * target.doubleValue() || high.intValue() > target.intValue())
                    reason = "SESSION_DURATION";
            }
            failed = !"NONE".equals(reason);
            check("WORKOUT_CHECK", failed ? "FAIL" : unknown ? "UNKNOWN" : "PASS",
                    unknown ? "MISSING_DURATION" : reason);
        }
        if ("BOTH".equals(scope) || "MEALS".equals(scope)) {
            boolean missing = !meals || days < 1 || !Integer.valueOf(days).equals(audit.get("mealDays"));
            boolean unverified = !Boolean.FALSE.equals(audit.get("unverified"));
            failed |= missing;
            unknown |= unverified;
            check("MEALS_CHECK", missing ? "FAIL" : unverified ? "UNKNOWN" : "PASS",
                    missing ? "MEAL_COVERAGE" : unverified ? "UNVERIFIED_NUTRITION" : "NONE");
        }
        reviewStatus = failed ? "FAIL" : unknown ? "UNKNOWN" : "PASS";
        check("FINAL_CHECK", reviewStatus,
                failed ? "CHECK_FAILED" : unknown ? "INCOMPLETE_EVIDENCE" : "NONE");
    }

    List<Map<String,Object>> appendTo(List<Map<String,Object>> steps) {
        var result = new ArrayList<>(steps);
        for (var event : events) {
            var entry = new LinkedHashMap<>(event);
            entry.put("step", result.size()+1);
            entry.put("version", version);
            result.add(entry);
        }
        return result;
    }
}
