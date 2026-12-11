package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Deterministic date/period resolution result produced by {@link AgentDateResolver}.
 * Uses half-open interval [startDate, endExclusive) and never invokes an LLM.
 */
public record AgentResolvedPeriod(
        Status status,
        LocalDate startDate,
        LocalDate endExclusive,
        LocalDate inclusiveEndDate,
        Integer totalDays,
        boolean containsPastDates,
        String rawExpression,
        String resolutionRule,
        String clarificationReason,
        String clarificationQuestion,
        List<ClarificationOption> clarificationOptions
) {
    public enum Status {
        RESOLVED,
        NEEDS_CLARIFICATION,
        INVALID,
        NO_DATE_EXPRESSION
    }

    public record ClarificationOption(
            String optionId,
            String label,
            LocalDate startDate,
            LocalDate endExclusive,
            LocalDate inclusiveEndDate,
            int totalDays,
            boolean containsPastDates
    ) {
        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("optionId", optionId);
            map.put("label", label);
            if (startDate != null) map.put("startDate", startDate.toString());
            if (endExclusive != null) map.put("endExclusive", endExclusive.toString());
            if (inclusiveEndDate != null) map.put("inclusiveEndDate", inclusiveEndDate.toString());
            map.put("totalDays", totalDays);
            map.put("containsPastDates", containsPastDates);
            return map;
        }
    }

    public AgentResolvedPeriod {
        Objects.requireNonNull(status, "status must not be null");
        Objects.requireNonNull(resolutionRule, "resolutionRule must not be null");
        clarificationOptions = clarificationOptions != null ? List.copyOf(clarificationOptions) : List.of();
        if (status == Status.RESOLVED) {
            Objects.requireNonNull(startDate, "startDate required for RESOLVED");
            Objects.requireNonNull(endExclusive, "endExclusive required for RESOLVED");
            Objects.requireNonNull(inclusiveEndDate, "inclusiveEndDate required for RESOLVED");
            Objects.requireNonNull(totalDays, "totalDays required for RESOLVED");
            if (!endExclusive.isAfter(startDate)) {
                throw new IllegalArgumentException("endExclusive must be after startDate");
            }
            if (!inclusiveEndDate.equals(endExclusive.minusDays(1))) {
                throw new IllegalArgumentException("inclusiveEndDate must equal endExclusive - 1 day");
            }
            long expectedDays = ChronoUnit.DAYS.between(startDate, endExclusive);
            if (totalDays != expectedDays) {
                throw new IllegalArgumentException("totalDays must equal days between startDate and endExclusive");
            }
        }
    }

    public static AgentResolvedPeriod noDateExpression() {
        return new AgentResolvedPeriod(
                Status.NO_DATE_EXPRESSION, null, null, null, null,
                false, null, "NONE", null, null, List.of()
        );
    }

    public static AgentResolvedPeriod resolved(
            LocalDate startDate,
            LocalDate endExclusive,
            AgentTimeContext timeContext,
            String rawExpression,
            String resolutionRule
    ) {
        LocalDate inclusiveEnd = endExclusive.minusDays(1);
        int days = (int) ChronoUnit.DAYS.between(startDate, endExclusive);
        boolean past = timeContext != null && startDate.isBefore(timeContext.localToday());
        return new AgentResolvedPeriod(
                Status.RESOLVED, startDate, endExclusive, inclusiveEnd, days,
                past, rawExpression, resolutionRule, null, null, List.of()
        );
    }

    public static AgentResolvedPeriod needsClarification(
            String rawExpression,
            String resolutionRule,
            String clarificationReason,
            String clarificationQuestion,
            List<ClarificationOption> options
    ) {
        return new AgentResolvedPeriod(
                Status.NEEDS_CLARIFICATION, null, null, null, null,
                false, rawExpression, resolutionRule, clarificationReason, clarificationQuestion, options
        );
    }

    public static AgentResolvedPeriod invalid(
            String rawExpression,
            String resolutionRule,
            String clarificationReason,
            String clarificationQuestion
    ) {
        return new AgentResolvedPeriod(
                Status.INVALID, null, null, null, null,
                false, rawExpression, resolutionRule, clarificationReason, clarificationQuestion, List.of()
        );
    }

    public Map<String, Object> toBindingMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("status", status.name());
        if (startDate != null) map.put("startDate", startDate.toString());
        if (endExclusive != null) map.put("endExclusive", endExclusive.toString());
        if (inclusiveEndDate != null) map.put("inclusiveEndDate", inclusiveEndDate.toString());
        if (totalDays != null) map.put("totalDays", totalDays);
        map.put("containsPastDates", containsPastDates);
        if (rawExpression != null) map.put("rawExpression", rawExpression);
        map.put("resolutionRule", resolutionRule);
        if (clarificationReason != null) map.put("clarificationReason", clarificationReason);
        if (!clarificationOptions.isEmpty()) {
            map.put("clarificationOptions", clarificationOptions.stream().map(ClarificationOption::toMap).toList());
        }
        return map;
    }
}
