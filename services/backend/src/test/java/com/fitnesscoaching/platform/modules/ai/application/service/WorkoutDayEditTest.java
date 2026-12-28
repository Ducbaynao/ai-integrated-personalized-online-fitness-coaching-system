package com.fitnesscoaching.platform.modules.ai.application.service;

import org.junit.jupiter.api.Test;
import java.time.LocalDate;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class WorkoutDayEditTest {
    String a="2026-12-29", b="2026-12-30";
    Map<String,Object> session(String date,String time) {
        return Map.of("date",date,"exercises",List.of(Map.of("time",time,"sessionId","range-"+date)));
    }
    PlanPatch.Op op(String kind) {
        return new PlanPatch.Op(kind,LocalDate.parse(a),null,null,null,null,null,null,LocalDate.parse(b));
    }
    @Test void move() {
        Map<String,Object> w=Map.of(a,session(a,"06:00"),b,Map.of("date",b,"exercises",List.of(),"isRestDay",true));
        var result=WorkoutDayEdit.apply(w,Map.of(),op("MOVE_WORKOUT_DAY"));
        assertEquals(session(b,"06:00"),result.days().get(b));
        assertEquals(session(a,"06:00"),w.get(a));
        assertEquals(true,PlanPatch.map(result.days().get(a)).get("isRestDay"));
        assertThrows(PlanPatch.Invalid.class,()->WorkoutDayEdit.apply(w,Map.of(b,Map.of("meals",List.of(Map.of("time","06:00")))),op("MOVE_WORKOUT_DAY")));
    }
    @Test void suggestionMovesWithNewWorkoutButConfirmedTimeBlocks() {
        Map<String,Object> days=Map.of(a,session(a,"07:00"),b,Map.of("date",b,"exercises",List.of(),"isRestDay",true));
        Map<String,Object> menu=Map.of(b,Map.of("meals",List.of(Map.of(
                "mealId","id","mealSlot","BREAKFAST","suggestedTime","07:00","timeStatus","SUGGESTED"))));
        var p=WorkoutDayEdit.apply(days,menu,op("MOVE_WORKOUT_DAY"));
        assertTrue(p.mealsChanged());
        assertEquals("07:30",PlanPatch.map(((List<?>)PlanPatch.map(p.food().get(b)).get("meals")).getFirst()).get("suggestedTime"));
        assertThrows(PlanPatch.Invalid.class,()->WorkoutDayEdit.apply(days,Map.of(b,Map.of("meals",
                List.of(Map.of("mealSlot","BREAKFAST","time","07:00")))),op("MOVE_WORKOUT_DAY")));
    }
    @Test void occupiedRequiresSwap() {
        Map<String,Object> w=Map.of(a,session(a,"06:00"),b,session(b,"08:00"));
        assertThrows(PlanPatch.Invalid.class,()->WorkoutDayEdit.apply(w,Map.of(),op("MOVE_WORKOUT_DAY")));
        var result=WorkoutDayEdit.apply(w,Map.of(),op("SWAP_WORKOUT_DAY"));
        assertEquals(session(a,"08:00"),result.days().get(a));
        assertEquals(session(b,"06:00"),result.days().get(b));
    }
}
