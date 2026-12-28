package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import java.time.DayOfWeek;
import java.util.*;

/** Only reuse immutable components from an authorized revision of the same draft. */
final class PlanRevision {
    private static final Set<String> DIET = Set.of("allergies", "foodRestrictions", "dietaryPreferences",
            "noAllergiesReported", "temporaryGoal");
    private static final Set<String> SCHEDULE = Set.of("preferredDaysPerWeek", "unavailableWeekdays",
            "preferredWeekdays", "availableAllWeek");

    private PlanRevision() {}

    // Resolve only provisional meal suggestions, before the user reviews the combined draft.
    static Map<String,Object> scheduleMeals(Map<String,Object> payload, Map<String,Object> menu) {
        if (!Boolean.parseBoolean(System.getenv("AI_AGENT_V24_ENABLED"))) return menu;
        return alignSuggestions(payload,menu);
    }

    @SuppressWarnings("unchecked")
    static Map<String,Object> alignSuggestions(Map<String,Object> payload, Map<String,Object> menu) {
        if (!(payload.get("days") instanceof Map<?,?> workouts)
                || !(menu.get("days") instanceof Map<?,?> days)) return menu;
        var result = new LinkedHashMap<>(menu);
        var aligned = new LinkedHashMap<Object,Object>(days);
        for (var entry : days.entrySet()) {
            if (!(entry.getValue() instanceof Map<?,?> day) || !(day.get("meals") instanceof List<?> meals)
                    || !(workouts.get(entry.getKey()) instanceof Map<?,?> workout)
                    || !(workout.get("exercises") instanceof List<?> items) || items.isEmpty()) continue;
            Set<String> occupied = new HashSet<>();
            for (var item : items) {
                if (item instanceof Map<?,?> exercise && exercise.get("time") instanceof String time
                        && PlanGenerationGuard.validTime(time)) occupied.add(time);
            }
            if (occupied.isEmpty()) continue;
            var start = java.time.LocalTime.parse(Collections.min(occupied));
            if (workout.get("estimatedDurationMinutes") instanceof Number duration) {
                for (int i=0; i<Math.min(180,duration.intValue()); i++) occupied.add(start.plusMinutes(i).toString());
            }
            var copy = new LinkedHashMap<Object,Object>(day);
            copy.put("meals",com.fitnesscoaching.platform.modules.nutrition.MealTimeSuggestions.aroundWorkouts(
                    (List<Map<String,Object>>) meals,occupied));
            aligned.put(entry.getKey(),copy);
        }
        result.put("days",aligned);
        return result;
    }

    record Meals(Map<?,?> menu, Map<?,?> sources) {
        void copyTo(Map<String,Object> payload, Map<String,Object> versions, int revision) {
            var copy = new LinkedHashMap<String,Object>();
            menu.forEach((k,v) -> copy.put(k.toString(),v));
            copy.put("validatedRevision",revision);
            payload.put("nutritionPlan", PlanRevision.scheduleMeals(payload, copy));
            payload.remove("pendingMealProfile");
            versions.put("nutritionSources",sources);
        }
    }

    static boolean sameSources(Map<?,?> prior, Map<String,Object> current) {
        // JSON may narrow a small Long version to Integer on reload.
        return current != null && prior.keySet().equals(current.keySet()) && prior.entrySet().stream().allMatch(entry -> {
            var a = entry.getValue();
            var b = current.get(entry.getKey());
            return Objects.equals(a,b) || a instanceof Number && b instanceof Number && a.toString().equals(b.toString());
        });
    }

    static Map<String,Object> withDiet(Map<String,Object> payload, Map<String,Object> prefs) {
        Map<?,?> profile = payload.get("nutritionPlan") instanceof Map<?,?> menu
                && menu.get("dietaryProfile") instanceof Map<?,?> saved ? saved
                : payload.get("pendingMealProfile") instanceof Map<?,?> pending ? pending : null;
        return profile == null ? prefs : PlanReply.merge(MealPlanChatPreferences.fromProfile(profile),prefs);
    }

    private static boolean sameDates(AgentResolvedPeriod prior, AgentResolvedPeriod requested) {
        return prior != null && requested != null && requested.startDate() != null
                && requested.startDate().equals(prior.startDate()) && requested.endExclusive().equals(prior.endExclusive());
    }

    private static boolean matches(WorkflowDraftView current, WorkflowDraftView base, AgentResolvedPeriod requested,
                                   Map<?,?> component) {
        return base != null && Objects.equals(current.draftId(),base.draftId())
                && component.get("validatedRevision") instanceof Number revision && revision.intValue() == base.revision()
                && base.revision() <= current.revision() && sameDates(base.resolvedPeriod(),requested)
                && sameDates(current.resolvedPeriod(),requested);
    }

    static Meals meals(WorkflowDraftView current, WorkflowDraftView base, AgentResolvedPeriod requested,
                       Map<String,Object> patch) {
        if (!Boolean.TRUE.equals(current.payload().get("combinedRequested"))
                || !(current.payload().get("nutritionPlan") instanceof Map<?,?> menu)
                || !matches(current,base,requested,menu) || !Collections.disjoint(patch.keySet(),DIET)
                || !menu.equals(base.payload().get("nutritionPlan"))
                || !Boolean.FALSE.equals(menu.get("mealPlanValidationPending"))
                || !Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(menu.get("validationStatus")))
                || !PlanGenerationGuard.completeMeals(menu.get("days"),requested)
                || !(base.sourceVersions().get("nutritionSources") instanceof Map<?,?> sources) || sources.isEmpty()
                || current.sourceVersions().containsKey("nutritionSources")
                    && !sources.equals(current.sourceVersions().get("nutritionSources"))) return null;
        if (current.revision() != base.revision()) {
            Map<?,?> before = base.payload().get("preferences") instanceof Map<?,?> p ? p : Map.of();
            Map<?,?> now = current.payload().get("preferences") instanceof Map<?,?> p ? p : Map.of();
            if (DIET.stream().anyMatch(key -> !Objects.equals(before.get(key),now.get(key)))) return null;
        }
        return new Meals(menu,sources);
    }

    /** A six-day week has exactly one possible rest day when one weekday was excluded.
     * Rebuild only those dates and leave every other exercise, set, time and identity intact. */
    static Map<String,Object> restDays(WorkflowDraftView current, WorkflowDraftView base,
                                       AgentResolvedPeriod requested, Map<String,Object> next) {
        var payload = current.payload();
        if (!matches(current,base,requested,payload) || !"PASSED".equals(base.payload().get("validationStatus"))
                || !"PASSED".equals(payload.get("validationStatus"))
                || !(base.payload().get("preferences") instanceof Map<?,?> prior)
                || !Integer.valueOf(7).equals(prior.get("preferredDaysPerWeek"))
                || !Integer.valueOf(6).equals(next.get("preferredDaysPerWeek"))
                || !(next.get("unavailableWeekdays") instanceof List<?> excluded) || excluded.size() != 1
                || !(excluded.getFirst() instanceof String weekday)
                || !(payload.get("days") instanceof Map<?,?> days) || !days.equals(base.payload().get("days"))
                || days.size() != requested.totalDays() || !PlanSchedule.valid(days,prior)) return null;
        var keys = new HashSet<Object>(prior.keySet());
        keys.addAll(next.keySet());
        keys.removeAll(SCHEDULE);
        if (keys.stream().anyMatch(key -> !Objects.equals(prior.get(key),next.get(key)))) return null;
        DayOfWeek rest;
        try { rest = DayOfWeek.valueOf(weekday); }
        catch (IllegalArgumentException invalid) { return null; }
        var result = new LinkedHashMap<String,Object>();
        for (var date = requested.startDate(); date.isBefore(requested.endExclusive()); date = date.plusDays(1)) {
            String key = date.toString();
            if (!(days.get(key) instanceof Map<?,?> day) || !key.equals(day.get("date"))
                    || Boolean.TRUE.equals(day.get("isRestDay"))
                    || !(day.get("exercises") instanceof List<?> exercises) || exercises.isEmpty()) return null;
            result.put(key,date.getDayOfWeek() == rest
                    ? Map.of("date",key,"isRestDay",true,"focus","Nghỉ","exercises",List.of()) : day);
        }
        return PlanSchedule.valid(result,next) ? result : null;
    }
}
