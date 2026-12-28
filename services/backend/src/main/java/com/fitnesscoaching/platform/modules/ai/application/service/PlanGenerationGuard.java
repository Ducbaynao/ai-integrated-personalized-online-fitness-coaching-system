package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.List;
import java.util.Map;

final class PlanGenerationGuard {
    private PlanGenerationGuard() {}

    static boolean completeMeals(Object raw, AgentResolvedPeriod period) {
        if (!(raw instanceof Map<?,?> days) || period==null || period.startDate()==null
                || period.endExclusive()==null || days.size()!=period.totalDays() || days.isEmpty()) return false;
        return period.startDate().datesUntil(period.endExclusive()).allMatch(date -> {
            String key=date.toString();
            if (PlanPatch.skipped(days.get(key))) return PlanPatch.mealSkip(key).equals(days.get(key));
            if (!(days.get(key) instanceof Map<?,?> day) || !key.equals(day.get("date"))
                    || !(day.get("meals") instanceof List<?> meals) || meals.isEmpty()) return false;
            return meals.stream().allMatch(value -> value instanceof Map<?,?> meal
                    && meal.get("items") instanceof List<?> items && !items.isEmpty()
                    && (meal.get("time")==null || meal.get("time").toString().isBlank()
                    || validTime(meal.get("time"))));
        });
    }

    static boolean validTime(Object value) {
        return value instanceof String time && time.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]");
    }

    static String providerFailure(Throwable error) {
        for (Throwable cause=error; cause!=null; cause=cause.getCause()) {
            if (cause instanceof java.net.SocketTimeoutException || cause instanceof java.net.http.HttpTimeoutException)
                return "PROVIDER_TIMEOUT";
            if (cause instanceof org.springframework.web.client.RestClientResponseException response
                    && response.getStatusCode().value()==429) return "RATE_LIMITED";
            if (cause instanceof tools.jackson.core.JacksonException
                    || cause instanceof org.springframework.http.converter.HttpMessageNotReadableException) return "INVALID_JSON";
        }
        return error instanceof org.springframework.web.client.RestClientException ? "PROVIDER_UNAVAILABLE" : "UNKNOWN";
    }
}
