package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.nutrition.MealTimeSuggestions;
import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.Map;
import static org.assertj.core.api.Assertions.assertThat;

class MealTimeSuggestionsTest {
    @Test void suggestedMealsAvoidWorkoutSlotsButExplicitMealsAreNeverMoved() {
        var suggested = Map.<String,Object>of("mealSlot", "BREAKFAST", "suggestedTime", "07:00");
        var fixed = Map.<String,Object>of("mealSlot", "LUNCH", "time", "12:00");
        var rows = MealTimeSuggestions.aroundWorkouts(List.of(suggested, fixed),
                java.util.Set.of("07:00", "07:30", "12:00"));
        assertThat(rows.getFirst()).containsEntry("suggestedTime", "08:00").doesNotContainKey("time");
        assertThat(rows.getLast()).containsEntry("time", "12:00").doesNotContainKey("suggestedTime");
        assertThat(suggested).containsEntry("suggestedTime", "07:00");
    }

    private Map<String, Object> meal(String slot) { return Map.of("mealSlot", slot); }
    @Test void defaultsAreDistinctAndDoNotBecomeFactsOnRead() {
        var input = List.of(meal("BREAKFAST"), meal("LUNCH"), meal("SNACK"), meal("SNACK"), meal("DINNER"));
        var rows = MealTimeSuggestions.suggest(input, List.of());
        assertThat(rows).extracting(m -> m.get("suggestedTime")).containsExactly("07:00", "12:00", "15:30", "16:00", "19:30");
        assertThat(rows).allSatisfy(m -> assertThat(m).containsEntry("timeStatus", "SUGGESTED").doesNotContainKey("time"));
        assertThat(MealTimeSuggestions.suggest(rows, List.of())).isEqualTo(rows);
        assertThat(input.getFirst()).hasSize(1);
    }

    @Test void relativeDaysAreNotMixedAndExplicit24HourClocksAreNotConverted() {
        var input = List.of(meal("LUNCH"));
        var preferences = List.of("ngày 1 trưa 10:15, ngày 2 trưa 12:45");
        assertThat(MealTimeSuggestions.suggest(input, preferences, 1).getFirst()).containsEntry("suggestedTime", "10:15");
        assertThat(MealTimeSuggestions.suggest(input, preferences, 2).getFirst()).containsEntry("suggestedTime", "12:45");
        assertThat(MealTimeSuggestions.suggest(input, preferences, 3).getFirst()).containsEntry("suggestedTime", "12:00");
    }

    @Test void requestedHoursWinOverProfileAndDoNotOverrideManualEdits() {
        var rows = MealTimeSuggestions.suggest(List.of(meal("BREAKFAST"), meal("LUNCH"), meal("SNACK"),
                Map.of("time", "20:20", "mealSlot", "DINNER", "mealId", "custom", "timeStatus", "EDITED")),
                List.of("ăn sáng lúc 07:30", "sáng 08:15, trưa 12h45, phụ 16:10, tối 19:00"));
        assertThat(rows).extracting(m -> m.get("suggestedTime")).containsExactly("08:15", "12:45", "16:10", null);
        assertThat(rows.getLast()).containsEntry("mealId", "custom").containsEntry("time", "20:20").containsEntry("timeStatus", "EDITED");
    }
}
