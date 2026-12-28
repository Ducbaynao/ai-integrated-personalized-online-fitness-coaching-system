package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class V24MealScheduleTest {
    @Test void reserveWholeSessionAndKeepExplicitTimes() {
        var day = Map.of("exercises", List.of(Map.of("time","07:00"),Map.of("time","07:18")),
                         "estimatedDurationMinutes",45);
        var breakfast = Map.of("mealSlot","BREAKFAST","suggestedTime","07:00");
        var lunch = Map.of("mealSlot","LUNCH","time","11:50");
        var meals = Map.of("meals",List.of(breakfast,lunch));
        var aligned = PlanRevision.alignSuggestions(Map.of("days",Map.of("date",day)),
                Map.of("days",Map.of("date",meals)));
        var result = (Map<?,?>)((Map<?,?>)aligned.get("days")).get("date");
        var rows = (List<?>) result.get("meals");
        assertThat(((Map<?,?>) rows.get(0)).get("suggestedTime")).isEqualTo("08:00");
        assertThat(((Map<?,?>) rows.get(1)).get("time")).isEqualTo("11:50");
        assertThat(breakfast.get("suggestedTime")).isEqualTo("07:00");
    }
}
