package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class DialogueContextV7Test {
    @Test void privateFieldsAndIdentifiersAreDropped() {
        var result=DialogueContextV7.facts(Map.of("subjectId","foreign","weight",81,
                "preferredDaysPerWeek",4,"dietaryPreferences",List.of("nặng 81kg"),"equipment",List.of("BENCH")));
        assertEquals(Map.of("preferredDaysPerWeek",4,"equipment",List.of("BENCH")),result);
        assertFalse(DialogueContextV7.safe(UUID.randomUUID().toString()));
        assertFalse(DialogueContextV7.safe("student@example.invalid"));
        assertTrue(DialogueContextV7.safe("Mỗi buổi 45 phút, nhé"));
    }

    @Test void distinguishesShortWorkoutsAndMissingMeals() {
        Map<String,Object> dates=new LinkedHashMap<>();
        for (int i=1; i<=7; i++)
            dates.put("2026-12-0"+i,Map.of("exercises",i<=3?List.of("a"):List.of(),"estimatedDurationMinutes",15));
        var out=DialogueContextV7.audit(Map.of("days",dates,
                "preferences",Map.of("preferredDaysPerWeek",4,"preferredSessionMinutes",45)),"BOTH",true,false);
        assertEquals(3,out.get("actualWorkouts"));
        assertEquals(4,out.get("expectedWorkouts"));
        assertEquals(15,out.get("minMinutes"));
        assertEquals(45,out.get("requestedMinutes"));
        assertEquals(List.of("MEALS"),out.get("openTasks"));
    }
}
