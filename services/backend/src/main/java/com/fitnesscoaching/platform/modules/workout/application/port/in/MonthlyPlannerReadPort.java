package com.fitnesscoaching.platform.modules.workout.application.port.in;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Read-only domain port exposing owned planner templates and monthly calendars
 * without granting write/apply authority or exposing workout repositories.
 */
public interface MonthlyPlannerReadPort {

    record PlannerExerciseSnapshot(
            String id,
            String name,
            String sets,
            String kind,
            String count,
            String load,
            String time,
            String source,
            String itemId,
            Integer order,
            String catalogVariationId,
            String variantLabel,
            String loadUnit,
            String loadGuidance,
            Integer restSeconds,
            String notes,
            Map<String, String> parameterSources,
            String sessionId
    ) {
        public PlannerExerciseSnapshot(String id,
            String name,
            String sets,
            String kind,
            String count,
            String load,
            String time,
            String source,
            String itemId,
            Integer order,
            String catalogVariationId,
            String variantLabel,
            String loadUnit,
            String loadGuidance,
            Integer restSeconds,
            String notes,
            Map<String, String> parameterSources) {
            this(id, name, sets, kind, count, load, time, source, itemId, order, catalogVariationId, variantLabel, loadUnit, loadGuidance, restSeconds, notes, parameterSources, null);
        }

        public PlannerExerciseSnapshot(
                String id,
                String name,
                String sets,
                String kind,
                String count,
                String load,
                String time,
                String source,
                String itemId,
                Integer order
        ) {
            this(id, name, sets, kind, count, load, time, source, itemId, order,
                    null, null, null, null, null, null, null);
        }
    }

    record WorkoutSession(String id, String start, Integer durationMinutes) {}
    record MealItem(String id, String name, String quantity, String unit) {}

    record PlannerMealSnapshot(
            String name,
            String food,
            String time,
            String kcal,
            String itemId,
            Integer order, List<MealItem> items, String mealType
    ) {
        public PlannerMealSnapshot(String name, String food, String time, String kcal, String itemId, Integer order) {
            this(name, food, time, kcal, itemId, order, null, null);
        }
    }

    record PlannerDaySnapshot(
            String title,
            String workoutTime,
            List<PlannerExerciseSnapshot> exercises,
            List<PlannerMealSnapshot> meals,
            Map<String,Object> nutritionDay, List<WorkoutSession> workoutSessions
    ) {
        public PlannerDaySnapshot(String title, String workoutTime, List<PlannerExerciseSnapshot> exercises,
                List<PlannerMealSnapshot> meals, Map<String,Object> nutritionDay) {
            this(title, workoutTime, exercises, meals, nutritionDay, null);
        }
        public PlannerDaySnapshot(String title, String workoutTime, List<PlannerExerciseSnapshot> exercises,
                List<PlannerMealSnapshot> meals) {
            this(title, workoutTime, exercises, meals, null);
        }
    }

    record PlannerTemplateSnapshot(
            UUID id,
            String name,
            long version,
            Map<String, PlannerDaySnapshot> days,
            Integer schemaVersion,
            String templateKind,
            LocalDate startDate,
            LocalDate endExclusive,
            String timezone
    ) {
        public PlannerTemplateSnapshot(
                UUID id,
                String name,
                long version,
                Map<String, PlannerDaySnapshot> days
        ) {
            this(id, name, version, days, null, null, null, null, null);
        }
    }

    record PlannerMonthSnapshot(
            String month,
            long version,
            Map<String, PlannerDaySnapshot> days,
            boolean replacesMonth,
            UUID sourceTemplateId
    ) {}

    List<PlannerTemplateSnapshot> listOwnedTemplates(UUID actorId);

    Optional<PlannerTemplateSnapshot> findOwnedTemplate(UUID actorId, UUID templateId);

    /** Re-read after the student lock at proposal acceptance. Legacy entries have only a start. New sessions occupy a half-open interval. */
    boolean hasPersonalWorkoutStart(UUID student, java.time.Instant start, java.time.Instant end);

    PlannerMonthSnapshot readOwnedMonth(UUID actorId, YearMonth month);
}
