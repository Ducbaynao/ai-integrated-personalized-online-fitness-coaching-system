package com.fitnesscoaching.platform.modules.ai.application.service;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fitnesscoaching.platform.modules.exercise.domain.CatalogOption;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogItem;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class WorkoutCandidateSelectorTest {
    @Test
    void ranksDifferentPatternsAheadOfRepeatedAlphabeticalItems() {
        var pool = new ArrayList<ExerciseCatalogItem>();
        for (int i = 0; i < 16; i++) pool.add(item("MOBILITY", "BODYWEIGHT"));
        pool.add(item("PUSH", "BODYWEIGHT"));
        pool.add(item("PUSH", "DUMBBELL"));
        pool.add(item("HINGE", "BODYWEIGHT"));
        pool.add(item("LOCOMOTION", "BODYWEIGHT"));

        var ranked = WorkoutCandidateSelector.rank(pool, "MUSCLE_GAIN");
        assertEquals("DUMBBELL", ranked.getFirst().equipment().getFirst().code());
        assertEquals("HINGE", ranked.get(1).movementPattern());
        assertEquals("LOCOMOTION", WorkoutCandidateSelector.rank(pool, "WEIGHT_LOSS").get(2).movementPattern());
    }

    private ExerciseCatalogItem item(String pattern, String gear) {
        return new ExerciseCatalogItem(UUID.randomUUID(), pattern, pattern, null, null, null,
                pattern, false, List.of(), List.of(new CatalogOption(gear, gear)), List.of(), 1, false);
    }
}
