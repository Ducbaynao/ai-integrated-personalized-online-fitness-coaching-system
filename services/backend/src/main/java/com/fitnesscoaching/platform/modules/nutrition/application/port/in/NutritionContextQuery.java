package com.fitnesscoaching.platform.modules.nutrition.application.port.in;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

/**
 * Read-only inbound port for WF-20 Context Builder to inspect a student's
 * nutrition goal/target and bounded log completeness without crossing module boundaries.
 */
public interface NutritionContextQuery {

    NutritionContextSnapshot queryContext(
            UUID actorId,
            UUID studentId,
            ZoneId timezone,
            Instant asOf,
            boolean includeActualIntake
    );

    enum NutritionAvailability {
        AVAILABLE,
        UNAVAILABLE,
        RESTRICTED,
        NOT_REQUESTED
    }

    record EffectiveTargetItem(
            int nutrientId,
            String nutrientCode,
            String nutrientName,
            String unitCode,
            String unitSymbol,
            String dayType,
            BigDecimal targetAmount
    ) {}

    record ActualIntakeCompletenessSummary(
            NutritionAvailability availability,
            LocalDate windowFrom,
            LocalDate windowTo,
            int loggedDaysCount,
            int completeDaysCount,
            int partialDaysCount,
            int notLoggedDaysCount,
            String latestCompleteness,
            String restrictionReason
    ) {}

    record NutritionContextSnapshot(
            NutritionAvailability goalAvailability,
            String availabilityReason,
            UUID nutritionGoalId,
            Long goalAggregateVersion,
            String goalStatus,
            String goalTypeCode,
            String goalTypeName,
            UUID activeTargetVersionId,
            Integer targetVersionNumber,
            LocalDate effectiveFrom,
            LocalDate effectiveUntil,
            List<EffectiveTargetItem> effectiveTargets,
            ActualIntakeCompletenessSummary actualIntake,
            String sourceWatermark,
            Instant readAt
    ) {}
}
