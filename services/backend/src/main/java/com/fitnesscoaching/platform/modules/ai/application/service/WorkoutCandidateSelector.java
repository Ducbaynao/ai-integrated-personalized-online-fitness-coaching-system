package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogItem;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

final class WorkoutCandidateSelector {
    private static final Set<String> MAIN = Set.of("PUSH", "PULL", "HINGE", "LUNGE", "SQUAT");

    private WorkoutCandidateSelector() {}

    static List<ExerciseCatalogItem> select(ExerciseCatalogUseCase catalog, List<String> equipment, String goal) {
        List<ExerciseCatalogItem> pool = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            var page = catalog.search(new ExerciseCatalogQuery(
                    null, null, null, equipment, null, null, null, i, 100));
            pool.addAll(page.items());
            if (i + 1 >= page.totalPages()) break;
        }
        return rank(pool, goal);
    }

    // Search metadata only influences ordering. Detail-level equipment and difficulty checks still apply.
    static List<ExerciseCatalogItem> rank(List<ExerciseCatalogItem> items, String goal) {
        List<ExerciseCatalogItem> remaining = new ArrayList<>(items);
        List<ExerciseCatalogItem> ranked = new ArrayList<>();
        Map<String, Integer> patterns = new HashMap<>();
        Map<String, Integer> muscles = new HashMap<>();
        Comparator<ExerciseCatalogItem> priority = Comparator.comparingInt(item ->
                score(item, goal) - 3 * patterns.getOrDefault(item.movementPattern(), 0)
                - 2 * item.primaryMuscles().stream().mapToInt(m -> muscles.getOrDefault(m.code(), 0)).max().orElse(0));
        while (!remaining.isEmpty() && ranked.size() < 32) {
            var next = remaining.stream().max(priority).orElseThrow();
            ranked.add(next);
            remaining.remove(next);
            patterns.merge(next.movementPattern(), 1, Integer::sum);
            next.primaryMuscles().forEach(m -> muscles.merge(m.code(), 1, Integer::sum));
        }
        return ranked;
    }

    private static int score(ExerciseCatalogItem item, String goal) {
        String pattern = String.valueOf(item.movementPattern());
        boolean gain = "MUSCLE_GAIN".equals(goal);
        int base = MAIN.contains(pattern) ? 10 : switch (pattern) {
            case "ISOLATION" -> gain ? 8 : 5;
            case "CORE_STABILITY", "CARRY" -> 6;
            case "LOCOMOTION" -> "WEIGHT_LOSS".equals(goal) ? 10 : 4;
            case "MOBILITY", "BALANCE" -> 1;
            default -> 4;
        };
        if (gain && item.equipment().stream().anyMatch(e -> !"BODYWEIGHT".equals(e.code()))) base += 2;
        return base;
    }
}
