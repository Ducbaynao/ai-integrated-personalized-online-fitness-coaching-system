package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;

class PlanPatchTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final LocalDate first = LocalDate.of(2026,12,22);
    private final LocalDate end = first.plusDays(12);
    private final Map<String,Object> training = new LinkedHashMap<>();
    private final Map<String,Object> meals = new LinkedHashMap<>();

    PlanPatchTest() {
        first.datesUntil(end).forEach(day -> {
            var key=day.toString();
            training.put(key,Map.of("date",key,"isRestDay",false,"estimatedDurationMinutes",40,
                    "exercises",List.of(Map.of("time","07:00","sets",3), Map.of("time","07:20","sets",2))));
            meals.put(key,Map.of("date",key,"meals",List.of(Map.of("mealSlot","LUNCH","time","12:00",
                    "items",List.of(Map.of("quantity",150,"foodNameQuery","cơm","basis","GRAM"))))));
        });
    }
    private PlanPatch.Op skip(String kind) { return new PlanPatch.Op(kind,first,null,null,null,null); }
    private PlanPatch.Result apply(PlanPatch.Op... ops) {
        return PlanPatch.apply(training,meals,List.of(ops),first,end);
    }
    @Test void oneOffCrossMonthKeepsAllOtherFieldsAndFrequency() {
        var firstOnly=apply(skip("SKIP_WORKOUT"));
        assertEquals(meals,firstOnly.food());
        assertTrue(PlanSchedule.valid(firstOnly.days(),Map.of("preferredDaysPerWeek",7)));
        var both=apply(skip("SKIP_WORKOUT"),skip("SKIP_MEALS"));
        String key=first.toString();
        assertEquals(PlanPatch.workoutSkip(key),both.days().get(key));
        assertEquals(PlanPatch.mealSkip(key),both.food().get(key));
        assertEquals(12,both.days().size());
        first.plusDays(1).datesUntil(end).forEach(day -> {
            assertSame(meals.get(day.toString()),both.food().get(day.toString()));
            assertSame(training.get(day.toString()),both.days().get(day.toString()));
        });
        var again=PlanPatch.apply(both.days(),both.food(),List.of(skip("SKIP_WORKOUT"),skip("SKIP_MEALS")),first,end);
        assertFalse(again.trainingChanged());
        assertFalse(again.mealsChanged());
    }
    @Test void implicitMissingDayCannotBypassFrequency() {
        training.put(first.toString(),Map.of("date",first.toString(),"isRestDay",true,"exercises",List.of()));
        assertFalse(PlanSchedule.valid(training,Map.of("preferredDaysPerWeek",7)));
        training.put(first.toString(),Map.of("date",first.toString(),PlanPatch.SKIP,true,"exercises",List.of(1)));
        assertFalse(PlanSchedule.valid(training,Map.of("preferredDaysPerWeek",7)));
    }
    @Test void atomicBatchKeepsOffsetsAndScalesOnlyTarget() {
        var res=apply(new PlanPatch.Op("MOVE_WORKOUT",first,"16:00",null,null,null),
                new PlanPatch.Op("MOVE_MEAL",first,"11:30","LUNCH",null,null),
                new PlanPatch.Op("SCALE_PORTION",first,null,"LUNCH","cơm",-20));
        var workout=mapper.valueToTree(res.days().get(first.toString()));
        var lunch=mapper.valueToTree(res.food().get(first.toString()));
        assertEquals("16:20",workout.at("/exercises/1/time").asString());
        assertEquals(3,workout.at("/exercises/0/sets").asInt());
        assertEquals("11:30",lunch.at("/meals/0/time").asString());
        assertEquals(120,lunch.at("/meals/0/items/0/quantity").asInt());
        assertEquals(150,mapper.valueToTree(meals.get(first.toString())).at("/meals/0/items/0/quantity").asInt());
    }
    @ParameterizedTest @ValueSource(strings={"12:00","11:40","23:50","29:55"})
    void rejectTimeCollisionOrOverflow(String time) {
        assertThrows(PlanPatch.Invalid.class,()->apply(new PlanPatch.Op("MOVE_WORKOUT",first,time,null,null,null)));
    }
    @Test void rejectUnexpectedChangesEvenWhenTargetIsCorrect() {
        var op=skip("SKIP_WORKOUT");
        var result=apply(op);
        var outside=new LinkedHashMap<>(result.days());
        outside.put(first.plusDays(2).toString(),PlanPatch.workoutSkip(first.plusDays(2).toString()));
        assertThrows(PlanPatch.Invalid.class,()->PlanPatch.verifyDelta(List.of(op),training,meals,outside,meals));
        var changed=new LinkedHashMap<>(meals);
        changed.put(first.toString(), PlanPatch.mealSkip(first.toString()));
        assertThrows(PlanPatch.Invalid.class,()->PlanPatch.verifyDelta(List.of(op),training,meals,result.days(),changed));
    }

    @Test void rejectPartialGroupAndStaleRevisionTargets() {
        var old=mapper.writeValueAsString(training);
        assertThrows(PlanPatch.Invalid.class,()->apply(skip("SKIP_WORKOUT"),
                new PlanPatch.Op("MOVE_MEAL",end,"11:30","LUNCH",null,null)));
        assertThrows(PlanPatch.Invalid.class,()->apply(skip("SKIP_MEALS"),new PlanPatch.Op("MOVE_MEAL",first,"11:30","LUNCH",null,null)));
        assertThrows(PlanPatch.Invalid.class,()->apply(skip("SKIP_WORKOUT"),skip("SKIP_WORKOUT")));
        assertThrows(PlanPatch.Invalid.class,()->apply(skip("UNKNOWN")));
        assertEquals(old,mapper.writeValueAsString(training));
        assertThrows(PlanPatch.Invalid.class,()->PlanPatch.verify(List.of(skip("SKIP_WORKOUT")),training,meals));
    }
}
