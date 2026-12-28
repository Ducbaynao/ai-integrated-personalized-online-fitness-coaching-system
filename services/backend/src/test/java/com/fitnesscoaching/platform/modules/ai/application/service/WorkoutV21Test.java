package com.fitnesscoaching.platform.modules.ai.application.service;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class WorkoutV21Test {
    @Test void onlyExposeFixedCategories() {
        String code = "WF_PROVIDER_INVALID_OUTPUT";
        for (String rule : new String[]{"MISSING_RESISTANCE","INVALID_SELECTION","TOO_SHORT","RECOVERY_LOAD","SET_LIMIT","TOO_LONG"}) {
            String message = PlanRangeGenerationService.workoutFailure(code, "Workout validation failed: " + rule + " secret");
            assertFalse(message.contains("secret"));
            assertFalse(message.contains("chưa hợp lệ"));
            assertTrue(message.contains("Chưa áp dụng"));
        }
        assertFalse(PlanRangeGenerationService.workoutFailure(code,null).contains("null"));
    }
}
