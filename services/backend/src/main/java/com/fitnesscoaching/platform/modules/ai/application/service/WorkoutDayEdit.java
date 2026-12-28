package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.time.LocalTime;

/** Move the entire training day only. Meals and all other days retain their original values. */
final class WorkoutDayEdit {
    private static void require(boolean condition) {
        if (!condition) throw PlanPatch.dayError(false);
    }

    static PlanPatch.Result apply(Map<String,Object> workouts, Map<String,Object> meals, PlanPatch.Op op) {
        require(op.dayEdit() && op.destination()!=null && !op.date().equals(op.destination()));
        String a=op.date().toString(), b=op.destination().toString();
        require(workouts.containsKey(a) && workouts.containsKey(b));
        var source=PlanPatch.map(workouts.get(a));
        var target=PlanPatch.map(workouts.get(b));
        require(a.equals(source.get("date")) && b.equals(target.get("date"))
                && !PlanPatch.skipped(target) && !PlanPatch.skipped(source)
                && source.get("exercises") instanceof List<?> from && !from.isEmpty()
                && target.get("exercises") instanceof List<?>);
        boolean occupied=!((List<?>)target.get("exercises")).isEmpty();
        if (occupied && op.kind().equals("MOVE_WORKOUT_DAY")) throw PlanPatch.dayError(true);
        require(occupied==op.kind().equals("SWAP_WORKOUT_DAY"));
        var result=new LinkedHashMap<>(workouts);
        result.put(a,relocate(target,b,a,meals));
        result.put(b,relocate(source,a,b,meals));
        // Align only provisional times on the two touched dates before review.
        var touched=Map.of(a,result.get(a),b,result.get(b));
        var aligned=PlanRevision.alignSuggestions(Map.of("days",touched),Map.of("days",meals));
        var food=PlanPatch.map(aligned.get("days"));
        return new PlanPatch.Result(result,food,true,!food.equals(meals),false,b,op.kind()+" "+a+" → "+b);
    }

    private static Map<String,Object> relocate(Map<String,Object> old,String from,String to,Map<String,Object> meals) {
        var day=new LinkedHashMap<>(old);
        day.put("date",to);
        var rows=new ArrayList<Map<String,Object>>();
        var times=new HashSet<String>();
        if (meals.get(to) instanceof Map<?,?> menu && menu.get("meals") instanceof List<?> list)
            for (Object meal:list) times.add((String)PlanPatch.map(meal).get("time"));
        if (old.get("estimatedDurationMinutes") instanceof Number duration) {
            var start=((List<?>)old.get("exercises")).stream().map(PlanPatch::map)
                    .map(row->(String)row.get("time")).filter(Objects::nonNull).min(String::compareTo);
            if (start.isPresent() && PlanGenerationGuard.validTime(start.get())) {
                var clock=LocalTime.parse(start.get());
                for (int i=0; i<Math.min(180,duration.intValue()); i++) require(!times.contains(clock.plusMinutes(i).toString()));
            }
        }
        for (Object value:(List<?>)old.get("exercises")) {
            var row=new LinkedHashMap<>(PlanPatch.map(value));
            require(row.get("time") instanceof String t && PlanGenerationGuard.validTime(t) && times.add(t));
            if (row.get("sessionId") instanceof String id) row.put("sessionId",id.replace(from,to));
            rows.add(row);
        }
        day.put("exercises",rows);
        return day;
    }
}
