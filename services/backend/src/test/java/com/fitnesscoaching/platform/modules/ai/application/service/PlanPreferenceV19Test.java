package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PlanPreferenceV19Test {
    private final String input="Ghi nhớ tập 3 buổi mỗi tuần, 30 phút, tăng cơ, 16:30, tại nhà không dụng cụ, món hấp";

    @Test void explicitOnly() {
        assertNull(PlanPreferenceMemory.extended("Đừng "+input));
        assertNull(PlanPreferenceMemory.extended(input+" và áp dụng"));
        assertNull(PlanPreferenceMemory.extended(input.replace("16:30","23:50")));
        assertNull(PlanPreferenceMemory.extended(input.replace("món hấp","dị ứng cá")));
    }
    @Test void scopedDefaults() {
        var p=PlanPreferenceMemory.extended(input);
        var defaults=p.supply19(Map.of(),true,true);
        assertEquals("16:30",defaults.get("preferredTime"));
        assertEquals("MUSCLE_GAIN",defaults.get("temporaryGoal"));
        assertEquals(true,defaults.get("bodyweightOnly"));
        assertEquals(3,defaults.get("preferredDaysPerWeek"));
        assertEquals(Map.of("dietaryPreferences",java.util.List.of("Tăng cơ","món hấp")),
            p.supply19(Map.of(),false,true));
    }
    @Test void userOverrides() {
        var p=PlanPreferenceMemory.extended(input);
        var slots=p.supply19(Map.of("temporaryGoal","WEIGHT_LOSS","preferredTime","10:00",
            "trainingLocation","GYM","preferredSessionMinutes",45),true,true);
        assertEquals("WEIGHT_LOSS",slots.get("temporaryGoal"));
        assertEquals("10:00",slots.get("preferredTime"));
        assertFalse(slots.containsKey("bodyweightOnly"));
        assertFalse(slots.containsKey("dietaryPreferences"));
        assertEquals(45,slots.get("preferredSessionMinutes"));
    }
}
