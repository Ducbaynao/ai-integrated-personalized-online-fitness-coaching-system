package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.util.*;

/** Recurring constraints belong to the draft. Week 1 starts on the requested local date. */
final class PlanSchedule {
    private PlanSchedule() {}

    static Map<String,Object> forChat(Map<String,Object> slots) {
        var input=new LinkedHashMap<>(slots);
        input.put("confirmSchedule",true);
        return input;
    }

    static void merge(Map<String,Object> old, Map<String,Object> change, Map<String,Object> result) {
        Object prior=old.get("unavailableWeekdays");
        Object next=change.get("unavailableWeekdays");
        if (prior instanceof List<?> left && next instanceof List<?> right && !left.isEmpty()
                && !new HashSet<>(left).equals(new HashSet<>(right))) {
            result.put("unavailableWeekdays",left);
            result.put("pendingExclusions",right);
        }
        Object action=result.remove("scheduleResolution");
        if (action!=null && result.get("pendingExclusions") instanceof List<?> pending) {
            var selected=new LinkedHashSet<Object>();
            if ("ADD".equals(action) && prior instanceof List<?> previous) selected.addAll(previous);
            selected.addAll(pending);
            result.put("unavailableWeekdays",List.copyOf(selected));
            result.remove("pendingExclusions");
        }
        if (result.get("preferredWeekdays") instanceof List<?> preferred
                && result.get("unavailableWeekdays") instanceof List<?> blocked)
            result.put("preferredWeekdays",preferred.stream().filter(d->!blocked.contains(d)).toList());
    }

    static boolean valid(Map<?,?> days, Object preferences) {
        if (!(preferences instanceof Map<?,?> prefs)) return true;
        if (prefs.containsKey("pendingExclusions")) return false;
        var blocked=prefs.get("unavailableWeekdays") instanceof List<?> list ? list : List.of();
        int frequency=prefs.get("preferredDaysPerWeek") instanceof Number n ? n.intValue() : 0;
        int workouts=0, index=0, exceptions=0;
        LocalDate last=null;
        for (String key:days.keySet().stream().map(Object::toString).sorted().toList()) {
            LocalDate date;
            try { date=LocalDate.parse(key); }
            catch (java.time.DateTimeException e) { return false; }
            if (last!=null && !last.plusDays(1).equals(date)) return false;
            last=date;
            if (!(days.get(key) instanceof Map<?,?> day)) return false;
            if (PlanPatch.skipped(day)) {
                if (!PlanPatch.workoutSkip(key).equals(day) || blocked.contains(date.getDayOfWeek().name())) return false;
                exceptions++;
            }
            if (day.get("exercises") instanceof List<?> items && !items.isEmpty()) {
                if (blocked.contains(date.getDayOfWeek().name())) return false;
                workouts++;
            }
            if (frequency>0 && workouts+exceptions>frequency) return false;
            if (++index%7==0) {
                if (frequency>0 && workouts+exceptions!=frequency) return false;
                workouts=0;
                exceptions=0;
            }
        }
        return true;
    }
}
