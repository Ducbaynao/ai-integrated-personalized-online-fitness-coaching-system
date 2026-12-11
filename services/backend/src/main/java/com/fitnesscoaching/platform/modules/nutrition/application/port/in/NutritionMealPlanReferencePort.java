package com.fitnesscoaching.platform.modules.nutrition.application.port.in;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Domain port for persisting and reading independent reference meal plans
 * owned by a Student (WF-27b). Distinct from Food Log, Nutrition Target,
 * and Workout Planner templates.
 */
public interface NutritionMealPlanReferencePort {

    record SaveMealPlanReferenceCommand(
            UUID ownerId,
            UUID confirmedByActorId,
            String title,
            LocalDate startDate,
            LocalDate endExclusive,
            String timezone,
            boolean totalsComplete,
            String validationStatus,
            boolean fullyValidated,
            List<Map<String, Object>> unverifiedChecks,
            List<Map<String, Object>> findings,
            Map<String, Object> targetReferences,
            Map<String, Object> provenance,
            Map<String, Object> days,
            UUID sourceDraftId,
            int sourceDraftRevision,
            String commandKey
    ) {}

    record MealPlanReferenceSummary(
            UUID id,
            String title,
            LocalDate startDate,
            LocalDate endExclusive,
            String timezone,
            boolean totalsComplete,
            String validationStatus,
            boolean fullyValidated,
            int unverifiedCount,
            int findingsCount,
            UUID sourceDraftId,
            int sourceDraftRevision,
            long version,
            Instant createdAt
    ) {}

    record MealPlanReferenceDetail(
            UUID id,
            UUID ownerId,
            UUID confirmedByActorId,
            String title,
            LocalDate startDate,
            LocalDate endExclusive,
            String timezone,
            boolean totalsComplete,
            String validationStatus,
            boolean fullyValidated,
            List<Map<String, Object>> unverifiedChecks,
            List<Map<String, Object>> findings,
            Map<String, Object> targetReferences,
            Map<String, Object> provenance,
            Map<String, Object> days,
            UUID sourceDraftId,
            int sourceDraftRevision,
            long version,
            Instant createdAt,
            Instant updatedAt
    ) {}

    MealPlanReferenceDetail saveReference(SaveMealPlanReferenceCommand command);

    List<MealPlanReferenceSummary> listOwnedReferences(UUID actorId);

    Optional<MealPlanReferenceDetail> findOwnedReference(UUID actorId, UUID planId);
}
