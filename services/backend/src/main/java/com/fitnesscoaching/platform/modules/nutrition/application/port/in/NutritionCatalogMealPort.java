package com.fitnesscoaching.platform.modules.nutrition.application.port.in;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Read-only inbound port for WF-26 meal plan Food DB matching, per-day effective target/day-type
 * resolution, and deterministic nutrient calculation.
 * Never mutates Food DB, Nutrition Targets, or Food Logs.
 */
public interface NutritionCatalogMealPort {

    enum CalculationStatus {
        COMPUTED,
        MISSING_NUTRIENT,
        CONVERSION_UNKNOWN,
        FOOD_NOT_FOUND
    }

    record PortionOption(
            UUID portionId,
            String label,
            BigDecimal gramsPerServing,
            BigDecimal gramsPerMl,
            String factorSource,
            String mlFactorSource
    ) {}

    record CatalogFoodSummary(
            UUID foodId,
            long fdcId,
            String name,
            String status,
            long aggregateVersion,
            UUID revisionId,
            int revisionNumber,
            BigDecimal energyKcalPer100g,
            BigDecimal proteinGPer100g,
            BigDecimal carbohydrateGPer100g,
            BigDecimal fatGPer100g,
            String sourceRecordVersion,
            String sourceUrl,
            List<PortionOption> portions
    ) {}

    record CatalogCalculationResult(
            CalculationStatus status,
            CatalogFoodSummary food,
            BigDecimal grams,
            BigDecimal energyKcal,
            BigDecimal proteinG,
            BigDecimal carbohydrateG,
            BigDecimal fatG,
            List<String> missingNutrients,
            String reasonCode
    ) {}

    record ResolvedDailyTargetNutrient(
            String nutrientCode,
            String unitCode,
            String unitSymbol,
            String configuredDayType,
            BigDecimal targetAmount,
            String resolutionSource
    ) {}

    record ResolvedDailyTargetContext(
            LocalDate date,
            boolean targetEffective,
            UUID goalId,
            UUID targetVersionId,
            Integer targetVersionNumber,
            LocalDate versionEffectiveFrom,
            LocalDate versionEffectiveUntil,
            String dateSemantics,
            String authoritativeDayType,
            String dayTypeSource,
            boolean scheduleContextVerified,
            List<ResolvedDailyTargetNutrient> targets
    ) {}

    List<CatalogFoodSummary> listPublishedFoods(int limit);

    CatalogCalculationResult calculateForFood(
            UUID foodId,
            BigDecimal quantity,
            String basis,
            UUID portionId
    );

    default Optional<Map<LocalDate, ResolvedDailyTargetContext>> resolveDailyTargetsForRange(
            UUID actorId,
            UUID studentId,
            LocalDate startDate,
            LocalDate endExclusive,
            ZoneId timezone
    ) {
        return Optional.empty();
    }
}
